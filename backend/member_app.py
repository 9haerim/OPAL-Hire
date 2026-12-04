"""담당자 권한 변경·제외에 버전 검사 적용."""

import json
import secrets
import time
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .pdf_app import app
from .app import db, user, member, fail, audit


router = APIRouter(prefix="/api")


def revision(connection, job_id, user_id):
    connection.execute(
        """
        INSERT OR IGNORE INTO member_revisions
            (job_id, user_id, revision)
        VALUES (?, ?, ?)
        """,
        (job_id, user_id, secrets.token_hex(16)),
    )

    return connection.execute(
        """
        SELECT revision
        FROM member_revisions
        WHERE job_id=? AND user_id=?
        """,
        (job_id, user_id),
    ).fetchone()["revision"]


# 기존 담당자 테이블은 유지하고 버전 정보만 별도로 저장.
with db() as connection:
    connection.execute(
        """
        CREATE TABLE IF NOT EXISTS member_revisions(
            job_id TEXT NOT NULL,
            user_id TEXT NOT NULL,
            revision TEXT NOT NULL,
            PRIMARY KEY(job_id, user_id)
        )
        """
    )


class MemberChange(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["admin", "reviewer"]
    source_read: bool
    reason: str = Field(min_length=1, max_length=500)
    expected_revision: str = Field(pattern=r"^[0-9a-f]{32}$")

    @field_validator("reason")
    @classmethod
    def valid_reason(cls, value):
        value = value.strip()

        if not value:
            raise ValueError("사유를 입력해 주세요.")

        return value


@router.get("/jobs/{jid}/members")
def list_members(jid: str, u=Depends(user)):
    with db() as connection:
        connection.execute("BEGIN IMMEDIATE")
        member(connection, jid, u["id"], True)

        rows = connection.execute(
            """
            SELECT u.id, u.name, u.email, m.role, m.source_read
            FROM members m
            JOIN users u ON m.user_id=u.id
            WHERE m.job_id=?
            """,
            (jid,),
        ).fetchall()

        items = [
            {
                **dict(row),
                "revision": revision(connection, jid, row["id"]),
            }
            for row in rows
        ]

        invitations = connection.execute(
            """
            SELECT
                i.id, i.email, i.role, i.expires, i.state,
                COALESCE(d.status, 'copy_link') AS delivery
            FROM invites i
            LEFT JOIN mail_delivery d ON d.invite_id=i.id
            WHERE i.job_id=?
            ORDER BY i.created DESC
            """,
            (jid,),
        ).fetchall()

        now = time.time()

        return {
            "members": items,
            "invites": [
                {
                    **dict(row),
                    "state": (
                        "expired"
                        if row["state"] == "pending"
                        and row["expires"] < now
                        else row["state"]
                    ),
                }
                for row in invitations
            ],
        }


def check_target(connection, jid, uid, actor, expected):
    member(connection, jid, actor["id"], True)

    if uid == actor["id"]:
        fail(
            400,
            "본인 권한 변경·제외는 직접 처리할 수 없습니다.",
        )

    target = connection.execute(
        """
        SELECT *
        FROM members
        WHERE job_id=? AND user_id=?
        """,
        (jid, uid),
    ).fetchone()

    if not target:
        fail(
            409,
            "이미 제외된 담당자입니다. 목록을 새로고침해 주세요.",
        )

    if revision(connection, jid, uid) != expected:
        fail(
            409,
            "다른 담당자가 먼저 변경했습니다. "
            "최신 권한을 확인한 뒤 다시 처리해 주세요.",
        )

    return target


@router.put("/jobs/{jid}/members/{uid}")
def update_member(
    jid: str,
    uid: str,
    data: MemberChange,
    u=Depends(user),
):
    with db() as connection:
        # 버전 확인과 저장을 같은 트랜잭션에서 수행.
        connection.execute("BEGIN IMMEDIATE")

        target = check_target(
            connection,
            jid,
            uid,
            u,
            data.expected_revision,
        )

        if target["role"] == "admin" and data.role != "admin":
            count = connection.execute(
                """
                SELECT count(*)
                FROM members
                WHERE job_id=? AND role='admin'
                """,
                (jid,),
            ).fetchone()[0]

            if count <= 1:
                fail(400, "마지막 관리자는 유지해야 합니다.")

        new_revision = secrets.token_hex(16)

        connection.execute(
            """
            UPDATE members
            SET role=?, source_read=?
            WHERE job_id=? AND user_id=?
            """,
            (data.role, int(data.source_read), jid, uid),
        )

        connection.execute(
            """
            UPDATE member_revisions
            SET revision=?
            WHERE job_id=? AND user_id=?
            """,
            (new_revision, jid, uid),
        )

        audit(
            connection,
            u["id"],
            jid,
            "member.update",
            json.dumps(
                {
                    "target": uid,
                    "before": dict(target),
                    "after": {
                        "role": data.role,
                        "source_read": data.source_read,
                    },
                    "reason": data.reason,
                    "previous_revision": data.expected_revision,
                    "revision": new_revision,
                },
                ensure_ascii=False,
            ),
        )

    return {"ok": True, "revision": new_revision}


@router.post("/jobs/{jid}/members/{uid}/remove")
def delete_member(
    jid: str,
    uid: str,
    data: MemberChange,
    u=Depends(user),
):
    with db() as connection:
        connection.execute("BEGIN IMMEDIATE")

        target = check_target(
            connection,
            jid,
            uid,
            u,
            data.expected_revision,
        )

        if target["role"] == "admin":
            count = connection.execute(
                """
                SELECT count(*)
                FROM members
                WHERE job_id=? AND role='admin'
                """,
                (jid,),
            ).fetchone()[0]

            if count <= 1:
                fail(400, "마지막 관리자는 유지해야 합니다.")

        connection.execute(
            """
            DELETE FROM members
            WHERE job_id=? AND user_id=?
            """,
            (jid, uid),
        )

        # 재초대 후에도 이전 창에서 보낸 요청은 차단.
        connection.execute(
            """
            UPDATE member_revisions
            SET revision=?
            WHERE job_id=? AND user_id=?
            """,
            (secrets.token_hex(16), jid, uid),
        )

        audit(
            connection,
            u["id"],
            jid,
            "member.remove",
            json.dumps(
                {
                    "target": uid,
                    "before": dict(target),
                    "reason": data.reason,
                    "previous_revision": data.expected_revision,
                },
                ensure_ascii=False,
            ),
        )

    return {"ok": True}


# 기존 담당자 API 3개만 교체.
replaced = {
    ("/api/jobs/{jid}/members", "GET"),
    ("/api/jobs/{jid}/members/{uid}", "PUT"),
    ("/api/jobs/{jid}/members/{uid}/remove", "POST"),
}

frontend = [
    route
    for route in app.router.routes
    if getattr(route, "path", None) == "/{path:path}"
]

for route in list(app.router.routes):
    path = getattr(route, "path", None)
    methods = getattr(route, "methods", None) or set()

    if route in frontend or any(
        (path, method) in replaced
        for method in methods
    ):
        app.router.routes.remove(route)

app.include_router(router)
app.router.routes.extend(frontend)
app.openapi_schema = None