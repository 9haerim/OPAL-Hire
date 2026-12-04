"""사이트 초대와 웹 회원가입 정책을 기존 앱에 연결."""

import re
import string
import time

from fastapi import APIRouter, Depends, Request
from pydantic import field_validator

from .app import (
    Signup,
    app,
    audit,
    db,
    fail,
    signup as original_signup,
    throttle,
    user,
)


router = APIRouter(prefix="/api")


class SiteSignup(Signup):
    """기존 이메일·이름 검사는 유지하고 비밀번호 기준만 통일."""

    @field_validator("password")
    @classmethod
    def strength(cls, value):
        # 부모 Signup의 같은 이름 검증기를 새 기준으로 교체.
        groups = sum(
            (
                bool(re.search(r"[A-Za-z]", value)),
                bool(re.search(r"[0-9]", value)),
                any(character in string.punctuation for character in value),
            )
        )

        if len(value) < 10 or groups < 2:
            raise ValueError(
                "비밀번호는 10자 이상, 영문·숫자·특수문자 중 "
                "2종 이상 사용해 주세요."
            )

        return value


@router.post("/auth/signup")
def site_signup(data: SiteSignup, request: Request):
    # 기존 가입 제한·Supabase 호출·응답 로직 재사용.
    return original_signup(data, request)


def checked_account(c, uid):
    """현재 계정의 이메일과 탈퇴 상태를 서버에서 확인."""
    if c.execute(
        "SELECT 1 FROM withdrawals WHERE user_id=?",
        (uid,),
    ).fetchone():
        fail(401, "탈퇴 처리된 계정입니다.")

    account = c.execute(
        "SELECT id,email FROM users WHERE id=?",
        (uid,),
    ).fetchone()

    if not account:
        fail(401, "로그인이 필요합니다.")

    return account


@router.get("/account/invitations")
def my_invitations(u=Depends(user)):
    """로그인한 계정으로 온 유효한 초대만 반환."""
    with db() as c:
        account = checked_account(c, u["id"])

        rows = c.execute(
            """
            SELECT
                i.id,
                i.job_id,
                j.title AS job_title,
                i.role,
                i.expires,
                i.created
            FROM invites i
            JOIN jobs j ON j.id=i.job_id
            WHERE lower(i.email)=lower(?)
              AND i.state='pending'
              AND i.expires>?
              AND NOT EXISTS (
                  SELECT 1
                  FROM members m
                  WHERE m.job_id=i.job_id
                    AND m.user_id=?
              )
            ORDER BY i.created DESC
            """,
            (account["email"], time.time(), account["id"]),
        ).fetchall()

    return {"items": [dict(row) for row in rows]}


@router.post("/account/invitations/{invitation_id}/accept")
def accept_site_invitation(invitation_id: str, u=Depends(user)):
    """초대받은 계정으로 사이트에서 수락."""
    throttle("site-invite-accept:" + u["id"], 60, 3600)

    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        account = checked_account(c, u["id"])

        invitation = c.execute(
            """
            SELECT i.*
            FROM invites i
            JOIN jobs j ON j.id=i.job_id
            WHERE i.id=?
              AND lower(i.email)=lower(?)
            """,
            (invitation_id, account["email"]),
        ).fetchone()

        if not invitation:
            fail(404, "초대를 찾을 수 없습니다.")

        membership = c.execute(
            "SELECT 1 FROM members WHERE job_id=? AND user_id=?",
            (invitation["job_id"], account["id"]),
        ).fetchone()

        if invitation["state"] == "accepted":
            if membership:
                return {
                    "job_id": invitation["job_id"],
                    "already_accepted": True,
                }

            fail(
                409,
                "이미 처리된 초대입니다. 관리자에게 새 초대를 요청해 주세요.",
            )

        if invitation["state"] != "pending":
            fail(409, "취소되었거나 이미 처리된 초대입니다.")

        if invitation["expires"] <= time.time():
            fail(
                409,
                "초대가 만료되었습니다. 관리자에게 재발급을 요청해 주세요.",
            )

        # 기존 구성원이면 현재 역할·권한 유지.
        c.execute(
            """
            INSERT OR IGNORE INTO members
                (job_id,user_id,role,source_read)
            VALUES(?,?,?,?)
            """,
            (
                invitation["job_id"],
                account["id"],
                invitation["role"],
                int(invitation["role"] == "admin"),
            ),
        )

        c.execute(
            "UPDATE invites SET state='accepted' WHERE id=?",
            (invitation_id,),
        )

        audit(
            c,
            account["id"],
            invitation["job_id"],
            "invite.accept",
            invitation_id,
        )

    return {
        "job_id": invitation["job_id"],
        "already_accepted": False,
    }


# 화면 전체 경로보다 API가 먼저 처리되도록 등록 순서 정리.
frontend_routes = [
    route
    for route in app.router.routes
    if getattr(route, "path", None) == "/{path:path}"
]

for route in frontend_routes:
    app.router.routes.remove(route)

# 기존 가입 API를 새 비밀번호 정책을 사용하는 API로 교체.
# 로그인 API와 기존 계정은 변경하지 않음.
for route in list(app.router.routes):
    if (
        getattr(route, "path", None) == "/api/auth/signup"
        and "POST" in (getattr(route, "methods", None) or set())
    ):
        app.router.routes.remove(route)

app.include_router(router)
app.router.routes.extend(frontend_routes)
app.openapi_schema = None