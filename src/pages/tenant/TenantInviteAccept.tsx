// 초대 링크 수락(TM-03). 토큰은 주소의 # 뒤에 있어 서버 로그에 남지 않는다. 받은 초대 목록에서도 수락 가능.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useApp } from "../../App";
import { clearDrafts } from "./drafts";
import { acceptInviteToken } from "./tenantApi";
import Lines from "../b/Lines";

export default function TenantInviteAccept() {
  const { user, refresh, notify } = useApp();
  const nav = useNavigate();
  const [token] = useState(() => {
    const incoming = new URLSearchParams(location.hash.slice(1)).get("token");
    try {
      if (incoming) sessionStorage.setItem("opal-tenant-invite", incoming);
      return incoming || sessionStorage.getItem("opal-tenant-invite") || "";
    } catch {
      return incoming || "";
    }
  });
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <section className="auth">
      <h1>기관 초대</h1>
      {error && (
        <p role="alert" className="error">
          <Lines text={error} />
        </p>
      )}
      {!user ? (
        <div className="stack">
          <p>
            <Lines text="초대받은 이메일로 로그인해 주세요. 로그인 후 기관 관리 > 받은 초대에서도 수락할 수 있습니다." />
          </p>
          <Link className="button primary" to="/login">
            로그인
          </Link>
        </div>
      ) : (
        <div className="stack">
          <p>{user.email}</p>
          <button
            className="primary"
            disabled={!token || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await acceptInviteToken(token);
                try {
                  sessionStorage.removeItem("opal-tenant-invite");
                } catch {
                  /* 저장소를 쓸 수 없는 환경 */
                }
                clearDrafts();
                await refresh();
                window.dispatchEvent(new Event("tenant-changed"));
                notify(`${r.name} 초대를 수락했습니다.`);
                nav(r.job_id ? "/jobs/" + r.job_id : "/jobs");
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            초대 수락
          </button>
          {!token && <p>전달받은 초대 링크를 다시 확인해 주세요.</p>}
        </div>
      )}
    </section>
  );
}
