"""기존 사이트 앱에 비밀번호 재설정 API 연결."""

import os
import re
import string

import httpx
from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator

from .site_app import app
from .app import (
    COOKIE,
    Email,
    audit,
    db,
    fail,
    supabase,
    throttle,
)


router = APIRouter(prefix="/api/auth/password-reset")


class ResetPassword(BaseModel):
    token_hash: str = Field(min_length=10, max_length=2048)
    password: str = Field(min_length=10, max_length=128)

    @field_validator("password")
    @classmethod
    def check_password(cls, value):
        groups = sum(
            (
                bool(re.search(r"[A-Za-z]", value)),
                bool(re.search(r"[0-9]", value)),
                any(character in string.punctuation for character in value),
            )
        )

        if groups < 2:
            raise ValueError(
                "영문·숫자·특수문자 중 2종 이상 사용해 주세요."
            )

        return value


def client_address(request):
    return request.client.host if request.client else "unknown"


@router.post("/request")
def request_reset(data: Email, request: Request):
    """계정 존재 여부를 노출하지 않는 재설정 메일 요청."""
    throttle(
        "password-reset-ip:" + client_address(request),
        10,
        3600,
    )
    throttle(
        "password-reset-email:" + data.email,
        1,
        60,
    )

    try:
        supabase("recover", {"email": data.email})
    except HTTPException as exc:
        # 존재하지 않는 계정 등 일반적인 요청 거절은 동일하게 안내.
        # 발송 제한·서비스 장애는 사용자에게 전달.
        if exc.status_code != 400:
            raise

    return {
        "message": (
            "입력한 이메일이 가입된 계정이면 재설정 안내가 발송됩니다. "
            "스팸함도 확인해 주세요."
        )
    }


@router.post("/complete")
def complete_reset(
    data: ResetPassword,
    request: Request,
    response: Response,
):
    """복구용 링크 검증 후 해당 계정의 비밀번호만 변경."""
    throttle(
        "password-reset-complete:" + client_address(request),
        10,
        600,
    )

    # 링크를 열기만 해서는 인증을 소비하지 않음.
    # 사용자가 새 비밀번호를 제출할 때 recovery 유형으로 검증.
    verified = supabase(
        "verify",
        {
            "token_hash": data.token_hash,
            "type": "recovery",
        },
    )

    access_token = verified.get("access_token")
    account = verified.get("user") or {}
    uid = account.get("id")

    if not access_token or not uid:
        fail(
            400,
            "재설정 링크를 확인할 수 없습니다. 새 메일을 요청해 주세요.",
        )

    # 탈퇴 처리 중인 계정은 복구하지 않음.
    with db() as connection:
        withdrawn = connection.execute(
            "SELECT 1 FROM withdrawals WHERE user_id=?",
            (uid,),
        ).fetchone()

    if withdrawn:
        fail(
            400,
            "재설정을 진행할 수 없습니다. 계정 상태를 확인해 주세요.",
        )

    url = os.getenv("SUPABASE_URL", "").rstrip("/")
    key = os.getenv("SUPABASE_ANON_KEY", "")

    headers = {
        "apikey": key,
        "Authorization": "Bearer " + access_token,
    }

    # 비밀번호 변경 시도부터 이전 웹 로그인 세션 회수.
    # 외부 요청 결과가 불명확해도 이전 세션은 유지하지 않음.
    with db() as connection:
        connection.execute(
            "DELETE FROM sessions WHERE user_id=?",
            (uid,),
        )

    try:
        result = httpx.put(
            url + "/auth/v1/user",
            json={"password": data.password},
            headers=headers,
            timeout=15,
        )
    except httpx.HTTPError:
        fail(
            503,
            "저장 결과를 확인하지 못했습니다. "
            "새 비밀번호로 로그인해 보고, 실패하면 재설정 메일을 "
            "다시 요청해 주세요.",
        )
    finally:
        # 복구 검증으로 생성된 Supabase 세션도 종료 요청.
        # 토큰은 브라우저에 전달하거나 로컬 DB에 저장하지 않음.
        try:
            httpx.post(
                url + "/auth/v1/logout?scope=global",
                headers=headers,
                timeout=10,
            )
        except httpx.HTTPError:
            pass

    if not result.is_success:
        if result.status_code == 429:
            fail(
                429,
                "요청이 많습니다. 잠시 후 재설정 메일을 다시 요청해 주세요.",
            )

        fail(
            400,
            "비밀번호를 저장하지 못했습니다. "
            "기존과 다른 비밀번호를 사용하고 재설정 메일을 "
            "다시 요청해 주세요.",
        )

    with db() as connection:
        # 처리 중 만들어진 로컬 세션도 다시 회수.
        connection.execute(
            "DELETE FROM sessions WHERE user_id=?",
            (uid,),
        )

        # 올바른 재설정 후 기존 이메일별 로그인 실패 제한 해제.
        email = str(account.get("email", "")).strip().lower()
        if email:
            connection.execute(
                "DELETE FROM limits WHERE key=?",
                ("login:" + email,),
            )

        audit(
            connection,
            uid,
            None,
            "account.password_reset",
            uid,
        )

    response.delete_cookie(COOKIE, path="/")

    return {
        "message": (
            "비밀번호를 변경했습니다. "
            "기존 웹 로그인 세션을 종료했으니 다시 로그인해 주세요."
        )
    }


# 화면 경로보다 API가 먼저 처리되도록 등록.
frontend_routes = [
    route
    for route in app.router.routes
    if getattr(route, "path", None) == "/{path:path}"
]

for route in frontend_routes:
    app.router.routes.remove(route)

app.include_router(router)
app.router.routes.extend(frontend_routes)
app.openapi_schema = None