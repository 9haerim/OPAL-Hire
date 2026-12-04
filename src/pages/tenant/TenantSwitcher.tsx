// 사이드바 기관 선택(TEN-05·06) + 로그인 후 진입 안내(5장).
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Building2 } from "lucide-react";
import { useApp } from "../../App";
import { clearDrafts, hasUnsavedDrafts } from "./drafts";
import { chooseTenant, getTenants, roleNames, type TenantList } from "./tenantApi";
import "./tenant.css";

export default function TenantSwitcher() {
  const { refresh, notify, jobs, config } = useApp();
  const nav = useNavigate(),
    loc = useLocation();
  const [data, setData] = useState<TenantList | null>(null);
  const load = () =>
    getTenants()
      .then((d) => {
        setData((prev) => {
          // 현재 기관이 사라짐(소속 해제·정지·외부 기간 만료) → 이전 기관의 임시 입력 초기화
          if (prev?.active && prev.active !== d.active) clearDrafts();
          return d;
        });
      })
      .catch(() => setData(null));
  useEffect(() => {
    load();
    const again = () => load();
    window.addEventListener("tenant-changed", again);
    window.addEventListener("focus", again);
    return () => {
      window.removeEventListener("tenant-changed", again);
      window.removeEventListener("focus", again);
    };
  }, []);
  useEffect(() => {
    if (data && !data.active && jobs.length) load();
  }, [jobs.length]);
  // 로그인 후 진입: 복수 소속인데 선택 전이거나, 소속이 없으면(개발 모드 제외) 기관 시작 화면으로
  useEffect(() => {
    if (!data || data.active || loc.pathname !== "/jobs") return;
    if (data.tenants.length > 1 || (!data.tenants.length && !config.demo)) nav("/tenants");
  }, [data, loc.pathname]);
  if (!data) return null;
  const current = data.tenants.find((t) => t.tenant_id === data.active);

  return (
    <div className="tenant-switch">
      <label className="tenant-switch-label" htmlFor="tenant-select">
        <Building2 size={15} />
        기관
      </label>
      {data.tenants.length ? (
        <select
          id="tenant-select"
          value={data.active || ""}
          onChange={async (e) => {
            const next = e.target.value;
            if (hasUnsavedDrafts() && !window.confirm("저장하지 않은 입력이 있습니다. 기관을 전환하면 지워집니다. 전환할까요?")) {
              e.target.value = data.active || "";
              return;
            }
            try {
              await chooseTenant(next);
              clearDrafts();
              await load();
              await refresh();
              window.dispatchEvent(new Event("tenant-changed"));
              nav("/jobs");
            } catch (err) {
              notify((err as Error).message);
            }
          }}
        >
          {!data.active && <option value="">기관을 선택해 주세요</option>}
          {data.tenants.map((t) => (
            <option key={t.tenant_id} value={t.tenant_id}>
              {t.name}
              {t.relation === "guest" ? " (외부 담당)" : ""}
            </option>
          ))}
        </select>
      ) : (
        <small className="muted">소속 기관 없음</small>
      )}
      {current && (
        <small className="muted">
          {roleNames[current.role]}
          {current.relation === "member" && !current.can_create_jobs ? " · 배정된 공고만" : ""}
        </small>
      )}
      <Link className="tenant-switch-link" to="/tenants">
        {data.tenants.length ? "기관 관리" : "기관 시작하기"}
        {data.pending_invites ? ` · 받은 초대 ${data.pending_invites}` : ""}
      </Link>
    </div>
  );
}
