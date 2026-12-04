import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { Auth as BaseAuth } from "./AuthBase";
import { api, send } from "../api";

export { Verify, InviteAccept } from "./AuthBase";

const PASSWORD_HELP =
  "10자 이상, 영문·숫자·특수문자 중 2종 이상 사용";

const SPECIAL_CHARACTERS =
  "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";

function validPassword(value: string) {
  const length = Array.from(value).length;
  const groups = [
    /[A-Za-z]/.test(value),
    /[0-9]/.test(value),
    Array.from(value).some((character) =>
      SPECIAL_CHARACTERS.includes(character),
    ),
  ].filter(Boolean).length;

  return length >= 10 && length <= 128 && groups >= 2;
}

function PasswordRecovery({ reset }: { reset: boolean }) {
  const [token] = useState(
    () =>
      new URLSearchParams(window.location.hash.slice(1)).get(
        "token_hash",
      ) || "",
  );

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [newLinkNeeded, setNewLinkNeeded] = useState(false);

  // 링크의 비밀값은 화면 메모리에서만 사용.
  // 브라우저 주소에서는 제거하고 별도 저장하지 않음.
  useEffect(() => {
    if (reset && window.location.hash) {
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
    }
  }, [reset]);

  async function requestEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const result = await api<{ message: string }>(
        "/auth/password-reset/request",
        send("POST", { email: String(form.get("email") || "") }),
      );
      setMessage(result.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !token || newLinkNeeded) return;

    const element = event.currentTarget;
    const form = new FormData(element);
    const password = String(form.get("password") || "");
    const confirmation = String(form.get("confirmation") || "");

    setError("");

    if (!validPassword(password)) {
      setError("비밀번호는 " + PASSWORD_HELP + "해 주세요.");
      return;
    }

    if (password !== confirmation) {
      setError("새 비밀번호와 확인 값이 일치하지 않습니다.");
      return;
    }

    setBusy(true);

    try {
      const result = await api<{ message: string }>(
        "/auth/password-reset/complete",
        send("POST", { token_hash: token, password }),
      );

      element.reset();
      setMessage(result.message);
      setDone(true);
    } catch (err) {
      // 인증 후 저장 과정에서 실패하면 링크가 이미 사용됐을 수 있음.
      // 새 링크로 다시 진행하도록 안내.
      setError((err as Error).message);
      setNewLinkNeeded(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth">
      <h1>{reset ? "새 비밀번호 설정" : "비밀번호 찾기"}</h1>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}

      {done ? (
        <div className="stack">
          <p>새 비밀번호로 다시 로그인해 주세요.</p>
          {/* 전체 화면을 다시 열어 이전 계정의 메모리 상태 제거 */}
          <a className="button primary" href="/login">
            로그인으로 이동
          </a>
        </div>
      ) : reset ? (
        !token || newLinkNeeded ? (
          <div className="stack">
            <p>
              재설정 링크를 다시 요청해 주세요.
              저장이 완료됐을 가능성이 있다면 새 비밀번호로
              먼저 로그인해 볼 수 있습니다.
            </p>
            <Link
              className="button primary"
              to="/login?mode=forgot"
            >
              재설정 메일 다시 받기
            </Link>
            <a className="button" href="/login">
              로그인으로 이동
            </a>
          </div>
        ) : (
          <form onSubmit={changePassword}>
            <p className="email-help">
              이전에 사용하던 비밀번호와 다른 비밀번호를 입력해 주세요.
            </p>

            <label>
              새 비밀번호
              <input
                type="password"
                name="password"
                required
                minLength={10}
                maxLength={128}
                autoComplete="new-password"
                aria-describedby="reset-password-help"
                disabled={busy}
              />
              <small id="reset-password-help">
                {PASSWORD_HELP}
              </small>
            </label>

            <label>
              새 비밀번호 확인
              <input
                type="password"
                name="confirmation"
                required
                minLength={10}
                maxLength={128}
                autoComplete="new-password"
                disabled={busy}
              />
            </label>

            <button className="primary" disabled={busy}>
              {busy ? "저장 중…" : "비밀번호 저장"}
            </button>

            <p className="email-help">
              저장하는 동안 창을 닫지 말아 주세요.
              이 화면을 새로고침했다면 메일의 링크를 다시 열어 주세요.
            </p>
          </form>
        )
      ) : (
        <form onSubmit={requestEmail}>
          <p className="email-help">
            가입한 이메일로 비밀번호 재설정 링크를 보내드립니다.
          </p>

          <label>
            이메일
            <input
              type="email"
              name="email"
              required
              maxLength={254}
              autoComplete="email"
              disabled={busy}
            />
          </label>

          <button className="primary" disabled={busy}>
            {busy ? "요청 중…" : "재설정 메일 받기"}
          </button>

          <p className="email-help">
            메일이 보이지 않으면 스팸함을 확인해 주세요.
            재요청은 1분 뒤에 가능합니다.
          </p>
        </form>
      )}

      {!done && (
        <div className="auth-links">
          <Link to="/login">로그인으로 돌아가기</Link>
        </div>
      )}
    </section>
  );
}

export function Auth({ signup = false }: { signup?: boolean }) {
  const location = useLocation();
  const mode = new URLSearchParams(location.search).get("mode");

  if (!signup && (mode === "forgot" || mode === "reset")) {
    return (
      <PasswordRecovery
        key={mode}
        reset={mode === "reset"}
      />
    );
  }

  return (
    <>
      <BaseAuth signup={signup} />
      {!signup && (
        <div
          className="auth"
          style={{ marginTop: 0, paddingTop: 0 }}
        >
          <Link to="/login?mode=forgot">
            비밀번호를 잊으셨나요?
          </Link>
        </div>
      )}
    </>
  );
}