import { useState, type FormEvent } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { api, send, type User } from "../api";
import { useApp } from "../App";
import "../styles/interactions.css";

const PASSWORD_HELP =
  "10자 이상, 영문·숫자·특수문자 중 2종 이상 사용";

const SPECIAL_CHARACTERS =
  "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";

function validSignupPassword(password: string): boolean {
  const groups = [
    /[A-Za-z]/.test(password),
    /[0-9]/.test(password),
    Array.from(password).some((character) =>
      SPECIAL_CHARACTERS.includes(character),
    ),
  ].filter(Boolean).length;

  const length = Array.from(password).length;
  return length >= 10 && length <= 128 && groups >= 2;
}

function getReturnPath(state: unknown): string {
  if (!state || typeof state !== "object") {
    return "/jobs";
  }

  const value = (state as { returnTo?: unknown }).returnTo;

  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u0020]/.test(value)
  ) {
    return "/jobs";
  }

  try {
    const url = new URL(value, window.location.origin);

    const allowed =
      url.pathname === "/jobs" ||
      url.pathname.startsWith("/jobs/") ||
      url.pathname === "/review" ||
      url.pathname === "/account";

    if (url.origin !== window.location.origin || !allowed) {
      return "/jobs";
    }

    return url.pathname + url.search;
  } catch {
    return "/jobs";
  }
}

export function Auth({ signup = false }: { signup?: boolean }) {
  const { setUser, config } = useApp();
  const nav = useNavigate();
  const location = useLocation();

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState("");
  const [resendMessage, setResendMessage] = useState("");

  function loginDestination() {
    return sessionStorage.getItem("opal-invite")
      ? "/invite"
      : getReturnPath(location.state);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");

    const data = Object.fromEntries(new FormData(event.currentTarget));

    if (
      signup &&
      !validSignupPassword(String(data.password || ""))
    ) {
      setError("비밀번호는 " + PASSWORD_HELP + "해 주세요.");
      return;
    }

    setBusy(true);

    try {
      if (signup) {
        await api("/auth/signup", send("POST", data));
        setSent(String(data.email));
      } else {
        const user = await api<User>(
          "/auth/login",
          send("POST", data),
        );

        setUser(user);
        nav(loginDestination(), { replace: true });
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function preview() {
    setError("");
    setBusy(true);

    try {
      const user = await api<User>("/auth/demo", {
        method: "POST",
      });

      setUser(user);
      nav(loginDestination(), { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError("");
    setResendMessage("");

    try {
      const result = await api<{ message: string }>(
        "/auth/resend",
        send("POST", { email: sent }),
      );

      setResendMessage(result.message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth">
      <h1>
        {sent ? "이메일 확인" : signup ? "회원가입" : "로그인"}
      </h1>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}

      {sent ? (
        <div className="stack">
          <p>{sent} 주소로 안내를 보냈습니다.</p>

          <p className="email-help">
            메일이 보이지 않으면 스팸함을 확인해 주세요.
            메일의 인증 링크를 열어 이메일 확인을 완료하면
            로그인할 수 있습니다.
          </p>

          {resendMessage && (
            <p className="resend-result" role="status">
              {resendMessage}
            </p>
          )}

          <button disabled={busy} onClick={resend}>
            {busy ? "처리 중…" : "인증 메일 다시 받기"}
          </button>

          <Link
            to="/login"
            state={location.state}
            className="button"
          >
            로그인
          </Link>
        </div>
      ) : (
        <>
          <form onSubmit={submit}>
            {signup && (
              <label>
                이름
                <input
                  name="name"
                  required
                  maxLength={80}
                  autoComplete="name"
                />
              </label>
            )}

            <label>
              이메일
              <input
                type="email"
                name="email"
                required
                maxLength={254}
                autoComplete="email"
              />
            </label>

            <label>
              비밀번호
              <input
                type="password"
                name="password"
                required
                minLength={signup ? 10 : undefined}
                maxLength={128}
                autoComplete={
                  signup ? "new-password" : "current-password"
                }
                aria-describedby={
                  signup ? "signup-password-help" : undefined
                }
              />

              {signup && (
                <small id="signup-password-help">
                  {PASSWORD_HELP}
                </small>
              )}
            </label>

            <button
              className="primary"
              disabled={busy || !config.auth_configured}
            >
              {busy ? "처리 중…" : signup ? "가입하기" : "로그인"}
            </button>
          </form>

          {!config.auth_configured && (
            <p className="auth-status">
              현재 로그인 준비 중입니다.
            </p>
          )}

          <div className="auth-links">
            <Link
              to={signup ? "/login" : "/signup"}
              state={location.state}
              onClick={() => setError("")}
            >
              {signup ? "이미 계정이 있나요? 로그인" : "회원가입"}
            </Link>

            <Link to="/verify" state={location.state}>
              인증 메일 확인
            </Link>
          </div>

          {config.demo && (
            <button
              className="button"
              style={{ width: "100%", marginTop: 32 }}
              disabled={busy}
              onClick={preview}
            >
              개발 화면 미리보기
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function Verify() {
  const location = useLocation();
  const nav = useNavigate();

  const [token, setToken] = useState(
    () =>
      new URLSearchParams(window.location.hash.slice(1)).get(
        "token_hash",
      ) ||
      new URLSearchParams(window.location.search).get(
        "token_hash",
      ) ||
      "",
  );

  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState(false);

  async function verifyEmail() {
    setBusy(true);
    setMessage("");

    try {
      const result = await api<{ message: string }>(
        "/auth/verify",
        send("POST", { token_hash: token }),
      );

      setMessage(result.message);
      setVerified(true);
      setToken("");

      nav("/verify", {
        replace: true,
        state: location.state,
      });
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resendEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const email = new FormData(event.currentTarget).get("email");
    setBusy(true);
    setMessage("");

    try {
      const result = await api<{ message: string }>(
        "/auth/resend",
        send("POST", { email }),
      );

      setMessage(result.message);
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth">
      <h1>이메일 인증</h1>

      {message && (
        <div className="notice" role="status">
          {message}
        </div>
      )}

      {verified ? (
        <p className="email-help">
          인증이 완료되었습니다. 가입한 계정으로 로그인해 주세요.
        </p>
      ) : token ? (
        <button
          disabled={busy}
          className="primary"
          onClick={verifyEmail}
        >
          {busy ? "확인 중…" : "이메일 확인"}
        </button>
      ) : (
        <form onSubmit={resendEmail}>
          <p className="email-help">
            가입한 이메일로 인증 메일을 다시 요청할 수 있습니다.
            메일이 보이지 않으면 스팸함을 확인해 주세요.
          </p>

          <label>
            이메일
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              autoComplete="email"
            />
          </label>

          <button disabled={busy}>
            {busy ? "처리 중…" : "인증 메일 다시 받기"}
          </button>
        </form>
      )}

      <div className="auth-links">
        <Link to="/login" state={location.state}>
          로그인으로 이동
        </Link>
      </div>
    </section>
  );
}

export function InviteAccept() {
  const { user, refresh } = useApp();
  const nav = useNavigate();

  const [token] = useState(() => {
    const incoming = new URLSearchParams(
      window.location.hash.slice(1),
    ).get("token");

    if (incoming) {
      sessionStorage.setItem("opal-invite", incoming);
    }

    return incoming || sessionStorage.getItem("opal-invite") || "";
  });

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function acceptInvitation() {
    setBusy(true);
    setError("");

    try {
      const result = await api<{ job_id: string }>(
        "/invites/accept",
        send("POST", { token }),
      );

      sessionStorage.removeItem("opal-invite");
      await refresh();
      nav("/jobs/" + result.job_id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth">
      <h1>공고 초대</h1>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {!user ? (
        <div className="stack">
          <p>초대받은 이메일로 로그인해 주세요.</p>

          <Link className="button primary" to="/login">
            로그인
          </Link>

          <Link className="button" to="/signup">
            회원가입
          </Link>
        </div>
      ) : (
        <div className="stack">
          <p>{user.email}</p>

          <button
            disabled={!token || busy}
            className="primary"
            onClick={acceptInvitation}
          >
            {busy ? "처리 중…" : "초대 수락"}
          </button>

          {!token && (
            <p>
              받은 초대는 상단 종 아이콘에서 확인할 수 있습니다.
            </p>
          )}
        </div>
      )}
    </section>
  );
}