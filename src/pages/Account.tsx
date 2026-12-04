import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../App";
import { api, send } from "../api";
import Modal from "../components/Modal";

export default function Account() {
  const { user, setUser, config, notify } = useApp();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const preview = config.demo && user?.id === "demo-user";
  return (
    <section className="prose">
      <h1>내 계정</h1>
      <label>
        이름<div className="readonly">{user?.name}</div>
      </label>
      <label>
        이메일
        <div className="readonly" style={{ overflowWrap: "anywhere" }}>
          {user?.email}
        </div>
      </label>
      <div className="section">
        <button
          className="danger"
          onClick={() => {
            setError("");
            setOpen(true);
          }}
        >
          회원 탈퇴
        </button>
      </div>
      {open && (
        <Modal title="회원 탈퇴" onClose={() => !busy && setOpen(false)}>
          <p>
            계정과 공고 접근 권한이 삭제됩니다. 공고 자료는 남은 담당자가 계속
            관리합니다.
          </p>
          <p>혼자 관리하는 공고가 있다면 다른 관리자를 먼저 지정해 주세요.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              const body = Object.fromEntries(new FormData(e.currentTarget));
              try {
                const r = await api("/auth/withdraw", send("POST", body));
                sessionStorage.removeItem("opal-invite");
                setUser(null);
                notify(r.message);
                nav("/login", { replace: true });
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {!preview && (
              <label>
                현재 비밀번호
                <input
                  type="password"
                  name="password"
                  autoComplete="current-password"
                  required
                  maxLength={128}
                />
              </label>
            )}
            <label>
              확인을 위해 ‘탈퇴’ 입력
              <input
                name="confirmation"
                required
                pattern="탈퇴"
                autoComplete="off"
              />
            </label>
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <footer>
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                취소
              </button>
              <button className="danger" disabled={busy}>
                {busy ? "처리 중…" : "탈퇴하기"}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </section>
  );
}
