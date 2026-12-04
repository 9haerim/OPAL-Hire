// 기관 관리 화면(기관 관리 기능명세서 11장): 기관 시작·선택 / 기관 설정 / 개설 신청 / 서비스 운영 / 시연(개발 모드)
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Copy, ShieldCheck } from "lucide-react";
import { useApp } from "../../App";
import Modal from "../../components/Modal";
import { clearDrafts } from "./drafts";
import * as T from "./tenantApi";
import { actionNames, appStateNames, jobRoleNames, roleNames, typeNames, when } from "./tenantApi";
import "./tenant.css";
import Lines from "../b/Lines";

type Tab = "start" | "settings" | "apply" | "ops" | "demo";

function useErr() {
  const [error, setError] = useState("");
  const run = async (f: () => Promise<unknown>) => {
    setError("");
    try {
      await f();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  return { error, setError, run };
}
const Err = ({ error }: { error: string }) =>
  error ? (
    <p className="error" role="alert">
      <Lines text={error} />
    </p>
  ) : null;

export default function Tenants() {
  const { refresh } = useApp();
  const [params, setParams] = useSearchParams();
  const [list, setList] = useState<T.TenantList | null>(null),
    [error, setError] = useState("");
  const load = async () => {
    try {
      setList(await T.getTenants());
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const changed = async () => {
    await load();
    await refresh();
    window.dispatchEvent(new Event("tenant-changed"));
  };
  const active = list?.tenants.find((t) => t.tenant_id === list.active);
  const tab = (params.get("tab") as Tab) || "start";
  const tabs: [Tab, string][] = [
    ["start", "기관 시작"],
    ...(active ? ([["settings", "기관 설정"]] as [Tab, string][]) : []),
    ["apply", "개설 신청"],
    ...(list?.is_operator ? ([["ops", "서비스 운영"]] as [Tab, string][]) : []),
    ...(list?.demo_mode ? ([["demo", "시연"]] as [Tab, string][]) : []),
  ];

  return (
    <section className="tenant-page">
      <div className="pagehead">
        <h1>기관 관리</h1>
        <p className="muted">
          <Lines text="공고·지원자·판정은 기관마다 분리됩니다. 선택한 기관의 데이터만 보이고, 다른 기관 데이터는 주소를 알아도 열리지 않습니다." />
        </p>
      </div>
      <Err error={error} />
      <nav className="tabs" aria-label="기관 관리 메뉴">
        {tabs.map(([id, name]) => (
          <button
            key={id}
            className={"tab tenant-tab" + (tab === id ? " active" : "")}
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setParams({ tab: id }, { replace: true })}
          >
            {name}
            {id === "start" && list?.pending_invites ? ` ${list.pending_invites}` : ""}
          </button>
        ))}
      </nav>
      {!list && !error && <p role="status">불러오는 중…</p>}
      {list && tab === "start" && <Start list={list} onChanged={changed} goApply={() => setParams({ tab: "apply" })} />}
      {list && tab === "settings" && active && <Settings key={active.tenant_id} tenantId={active.tenant_id} onChanged={changed} />}
      {list && tab === "apply" && <Apply onChanged={changed} />}
      {list && tab === "ops" && list.is_operator && <Ops onChanged={changed} />}
      {list && tab === "demo" && list.demo_mode && <Demo />}
    </section>
  );
}

// ── 기관 시작·선택: 받은 초대, 내 기관(최근 접근 순), 신청 상태 ──
function Start({ list, onChanged, goApply }: { list: T.TenantList; onChanged: () => Promise<void>; goApply: () => void }) {
  const { notify } = useApp();
  const nav = useNavigate();
  const [invites, setInvites] = useState<T.MyInvite[] | null>(null);
  const { error, run } = useErr();
  const loadInv = () => T.myInvites().then(setInvites).catch(() => setInvites([]));
  useEffect(() => {
    loadInv();
  }, [list]);
  const choose = (t: T.TenantSummary) =>
    run(async () => {
      await T.chooseTenant(t.tenant_id);
      clearDrafts();
      await onChanged();
      notify(`${t.name}(으)로 전환했습니다.`);
      nav("/jobs");
    });

  return (
    <div className="tenant-stack">
      <Err error={error} />
      {!!invites?.length && (
        <div className="section">
          <h2>받은 초대</h2>
          <ul className="tenant-grid">
            {invites.map((i) => (
              <li key={i.id} className="tenant-card">
                <h3>{i.name}</h3>
                <p className="muted">
                  {i.kind === "guest"
                    ? `외부 담당자 · ${i.title || "공고"} · ${jobRoleNames[i.role] || i.role} · ${when(i.access_until)}까지`
                    : `${roleNames[i.role]}`}
                </p>
                <small className="muted">초대 만료 {when(i.expires)}</small>
                <button
                  className="primary"
                  onClick={() =>
                    run(async () => {
                      const r = await T.acceptInvite(i.id);
                      clearDrafts();
                      await onChanged();
                      notify(`${r.name} 초대를 수락했습니다.`);
                      nav(r.job_id ? "/jobs/" + r.job_id : "/jobs");
                    })
                  }
                >
                  초대 수락
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="section">
        <h2>내 기관</h2>
        {list.tenants.length ? (
          <ul className="tenant-grid">
            {list.tenants.map((t) => (
              <li key={t.tenant_id} className={"tenant-card" + (t.tenant_id === list.active ? " active" : "")}>
                <div className="row between">
                  <h3>{t.name}</h3>
                  {t.tenant_id === list.active && <span className="badge">현재 기관</span>}
                </div>
                <p className="muted">
                  {roleNames[t.role]}
                  {t.relation === "member" ? (t.can_create_jobs ? " · 공고 생성 가능" : " · 배정된 공고만") : ` · ${when(t.guest_until)}까지`}
                </p>
                <div className="row wrap tenant-flags">
                  {t.demo && <span className="badge">개발용 데모 기관</span>}
                  <span className="badge">{t.eval_connected ? "평가 서버 연결됨" : "평가 서버 미연결"}</span>
                  {t.last_access && <small className="muted">최근 접근 {when(t.last_access)}</small>}
                </div>
                {t.tenant_id !== list.active && <button onClick={() => choose(t)}>이 기관으로 전환</button>}
              </li>
            ))}
          </ul>
        ) : (
          <div className="empty">
            <h3>소속 기관이 없습니다</h3>
            <p className="muted">기관 관리자에게 초대를 받거나, 새 기관 개설을 신청해 주세요.</p>
            <button className="primary" onClick={goApply}>
              기관 개설 신청
            </button>
          </div>
        )}
      </div>
      {!!list.open_applications && (
        <p className="notice">
          진행 중인 개설 신청이 있습니다.{" "}
          <button className="quiet tenant-inline" onClick={goApply}>
            신청 상태 보기
          </button>
        </p>
      )}
    </div>
  );
}

// ── 기관 설정: 기본 정보·구성원·초대·외부 담당자·관리 이력 ──
function Settings({ tenantId, onChanged }: { tenantId: string; onChanged: () => Promise<void> }) {
  const { user, notify, jobs } = useApp();
  const nav = useNavigate();
  const [t, setT] = useState<T.TenantDetail | null>(null),
    [m, setM] = useState<Awaited<ReturnType<typeof T.getMembers>> | null>(null),
    [form, setForm] = useState({ name: "", homepage: "", contact: "", department: "" }),
    [q, setQ] = useState(""),
    [roleF, setRoleF] = useState("all"),
    [inv, setInv] = useState({ email: "", role: "member", can_create_jobs: false }),
    [guest, setGuest] = useState({ job: "", email: "", job_role: "reviewer", until: "" }),
    [link, setLink] = useState(""),
    [modal, setModal] = useState<null | { kind: "member"; m: T.Member } | { kind: "remove"; m: T.Member } | { kind: "period"; g: T.Guest } | { kind: "guestRemove"; g: T.Guest } | { kind: "leave" }>(null),
    [audit, setAudit] = useState<T.AuditRow[] | null>(null),
    [days, setDays] = useState(30),
    [actionF, setActionF] = useState("");
  const { error, run } = useErr();
  const admin = t?.my_role === "admin";
  const load = async () => {
    const d = await T.getTenant(tenantId);
    setT(d);
    setForm({ name: d.pending_name || d.name, homepage: d.homepage || "", contact: d.contact || "", department: d.department || "" });
    if (d.my_role === "admin") setM(await T.getMembers(tenantId));
  };
  useEffect(() => {
    run(load);
  }, [tenantId]);
  const loadAudit = () => run(async () => setAudit(await T.getAudit(tenantId, days, actionF)));
  const members = useMemo(
    () =>
      (m?.members || []).filter(
        (x) =>
          (roleF === "all" || x.role === roleF || (roleF === "creator" && (x.role === "admin" || x.can_create_jobs))) &&
          (x.name + x.email).toLowerCase().includes(q.trim().toLowerCase()),
      ),
    [m, q, roleF],
  );
  const showLink = (r: { link?: string; delivery?: string }) => {
    setLink(r.delivery === "sent" ? "" : r.link || "");
    notify(r.delivery === "sent" ? "초대 메일을 보냈습니다. 받은 초대 목록에서도 수락할 수 있습니다." : "초대를 만들었습니다. 상대가 로그인하면 받은 초대에 표시됩니다.");
  };
  if (!t) return <Err error={error} />;
  if (t.my_role === "guest")
    return (
      <div className="tenant-stack">
        <h2>{t.name}</h2>
        <p className="muted">
          <Lines text="외부 담당자는 초대된 공고만 이용할 수 있습니다. 기관 구성원 목록과 다른 공고는 보이지 않습니다." />
        </p>
      </div>
    );

  return (
    <div className="tenant-stack">
      <Err error={error} />
      <div className="section">
        <div className="row between wrap">
          <h2>
            {t.name} <small className="muted">{roleNames[t.my_role]}</small>
          </h2>
          <button className="quiet" onClick={() => setModal({ kind: "leave" })}>
            기관 나가기
          </button>
        </div>
        <p className="muted">
          {t.org_type ? typeNames[t.org_type] + " · " : ""}공고 {t.job_count}개 · {t.eval_connected ? "평가 서버 연결됨" : "평가 서버 미연결"}
          {t.demo ? " · 개발용 데모 기관" : ""}
        </p>
        {t.pending_name && <p className="notice">기관명 변경 요청 "{t.pending_name}" · 서비스 운영자 확인 대기</p>}
        {admin ? (
          <form
            className="tenant-form two"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(async () => {
                const r = await T.editTenant(tenantId, { ...form, version: t.version || 1 });
                notify(r.name_review ? "저장했습니다. 공식 기관명 변경은 서비스 운영자 확인 후 반영됩니다." : "기관 정보를 저장했습니다.");
                await load();
                await onChanged();
              });
            }}
          >
            <label>
              기관명
              <input required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>
              공식 홈페이지
              <input required value={form.homepage} onChange={(e) => setForm({ ...form, homepage: e.target.value })} />
            </label>
            <label>
              공식 연락처
              <input required value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
            </label>
            <label>
              담당 부서
              <input required value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} />
            </label>
            <button className="primary">기본 정보 저장</button>
          </form>
        ) : (
          <dl className="tenant-dl">
            <dt>홈페이지</dt>
            <dd>{t.homepage || "—"}</dd>
            <dt>연락처</dt>
            <dd>{t.contact || "—"}</dd>
            <dt>담당 부서</dt>
            <dd>{t.department || "—"}</dd>
          </dl>
        )}
      </div>

      {admin && m && (
        <>
          <div className="section">
            <h3>구성원 {m.members.length}명</h3>
            <div className="toolbar">
              <input aria-label="구성원 검색" placeholder="이름·이메일 검색" value={q} onChange={(e) => setQ(e.target.value)} />
              <select aria-label="역할 필터" value={roleF} onChange={(e) => setRoleF(e.target.value)}>
                <option value="all">역할 전체</option>
                <option value="admin">기관 관리자</option>
                <option value="member">기관 구성원</option>
                <option value="creator">공고 생성 가능</option>
              </select>
            </div>
            <div className="table-wrap">
              <table className="tenant-table">
                <thead>
                  <tr>
                    <th>이름</th>
                    <th>이메일</th>
                    <th>기관 역할</th>
                    <th>공고 생성</th>
                    <th>배정 공고</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {members.map((x) => (
                    <tr key={x.id}>
                      <td>{x.name}</td>
                      <td>{x.email}</td>
                      <td>{roleNames[x.role]}</td>
                      <td>{x.role === "admin" || x.can_create_jobs ? "가능" : "꺼짐"}</td>
                      <td>{x.jobs}</td>
                      <td className="row">
                        {x.id !== user?.id && (
                          <>
                            <button className="quiet" onClick={() => setModal({ kind: "member", m: x })}>
                              권한 변경
                            </button>
                            <button className="quiet" onClick={() => setModal({ kind: "remove", m: x })}>
                              제외
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted tenant-note">
              <Lines text="기관 역할과 공고 역할은 따로입니다. 공고 안의 권한은 각 공고의 담당자 화면에서 정합니다(공고 관리자·서류 검토자). 기관 관리자도 지원서는 공고에 배정된 뒤에만 볼 수 있습니다. 구성원을 제외하면 그 기관 공고의 권한도 함께 해제되고, 작성한 판정 기록은 보존됩니다." />
            </p>
          </div>

          <div className="section">
            <h3>구성원 초대</h3>
            <form
              className="tenant-form"
              onSubmit={async (e) => {
                e.preventDefault();
                await run(async () => {
                  showLink(await T.inviteMember(tenantId, { ...inv, email: inv.email.trim() }));
                  setInv({ email: "", role: "member", can_create_jobs: false });
                  await load();
                });
              }}
            >
              <label>
                이메일
                <input type="email" required value={inv.email} onChange={(e) => setInv({ ...inv, email: e.target.value })} />
              </label>
              <label>
                기관 역할
                <select value={inv.role} onChange={(e) => setInv({ ...inv, role: e.target.value })}>
                  <option value="member">기관 구성원 · 배정된 공고만</option>
                  <option value="admin">기관 관리자 · 구성원·초대·권한 관리</option>
                </select>
              </label>
              {inv.role === "member" && (
                <label className="check">
                  <input type="checkbox" checked={inv.can_create_jobs} onChange={(e) => setInv({ ...inv, can_create_jobs: e.target.checked })} />
                  공고 생성 권한 부여
                </label>
              )}
              <button className="primary" disabled={!inv.email.trim()}>
                초대하기
              </button>
            </form>
          </div>

          <div className="section">
            <h3>외부 담당자</h3>
            <p className="muted tenant-note">
              <Lines text="기관 밖 인원(외부 심사위원 등)을 특정 공고에 기간을 정해 초대합니다. 기간이 끝나면 다음 요청부터 접근이 막힙니다." />
            </p>
            <form
              className="tenant-form two"
              onSubmit={async (e) => {
                e.preventDefault();
                await run(async () => {
                  showLink(await T.inviteGuest(guest.job, { email: guest.email.trim(), job_role: guest.job_role, access_until: guest.until }));
                  setGuest({ ...guest, email: "" });
                  await load();
                });
              }}
            >
              <label>
                공고
                <select required value={guest.job} onChange={(e) => setGuest({ ...guest, job: e.target.value })}>
                  <option value="">공고 선택</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                이메일
                <input type="email" required value={guest.email} onChange={(e) => setGuest({ ...guest, email: e.target.value })} />
              </label>
              <label>
                공고 역할
                <select value={guest.job_role} onChange={(e) => setGuest({ ...guest, job_role: e.target.value })}>
                  <option value="reviewer">서류 검토자</option>
                  <option value="admin">공고 관리자</option>
                </select>
              </label>
              <label>
                접근 종료 시각
                <input type="datetime-local" required value={guest.until} onChange={(e) => setGuest({ ...guest, until: e.target.value })} />
              </label>
              <button className="primary" disabled={!guest.job || !guest.email.trim() || !guest.until}>
                외부 담당자 초대
              </button>
            </form>
            {!!m.guests.length && (
              <ul className="tenant-list">
                {m.guests.map((g) => (
                  <li key={g.job_id + g.user_id} className="row between wrap">
                    <span>
                      {g.name} ({g.email}) · {g.title || "공고"} · {jobRoleNames[g.job_role || ""] || "권한 없음"} ·{" "}
                      <strong>{g.active ? `${when(g.access_until)}까지` : "접근 종료"}</strong>
                    </span>
                    <span className="row">
                      <button className="quiet" onClick={() => setModal({ kind: "period", g })}>
                        기간 변경
                      </button>
                      {g.active && (
                        <button className="quiet" onClick={() => setModal({ kind: "guestRemove", g })}>
                          접근 종료
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {link && (
            <div className="tenant-link">
              <code>{link}</code>
              <button className="quiet" onClick={() => navigator.clipboard?.writeText(link).then(() => notify("링크를 복사했습니다."))}>
                <Copy size={15} />
                링크 복사
              </button>
            </div>
          )}

          {!!m.invites.length && (
            <div className="section">
              <h3>보낸 초대</h3>
              <ul className="tenant-list">
                {m.invites.map((i) => (
                  <li key={i.id} className="row between wrap">
                    <span>
                      {i.email} · {i.kind === "guest" ? `외부 담당자(${i.title || "공고"})` : roleNames[i.role]} ·{" "}
                      {{ pending: "수락 대기", accepted: "수락", cancelled: "취소", expired: "만료" }[i.state] || i.state}
                    </span>
                    <span className="row">
                      <small className="muted">{when(i.created)}</small>
                      {(i.state === "pending" || i.state === "expired") && (
                        <button className="quiet" onClick={() => run(async () => (showLink(await T.inviteAction(tenantId, i.id, "resend")), load()))}>
                          재발송
                        </button>
                      )}
                      {i.state === "pending" && (
                        <button className="quiet" onClick={() => run(async () => (await T.inviteAction(tenantId, i.id, "cancel"), load()))}>
                          취소
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="section">
            <h3>관리 이력</h3>
            <div className="toolbar">
              <select aria-label="기간" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                <option value={7}>최근 7일</option>
                <option value={30}>최근 30일</option>
                <option value={365}>최근 1년</option>
              </select>
              <select aria-label="행위" value={actionF} onChange={(e) => setActionF(e.target.value)}>
                <option value="">행위 전체</option>
                <option value="member">구성원</option>
                <option value="invite">초대</option>
                <option value="guest">외부 담당자</option>
                <option value="tenant">기관 정보·상태</option>
                <option value="job">공고</option>
              </select>
              <button onClick={loadAudit}>조회</button>
            </div>
            {audit && (
              <ul className="tenant-list">
                {audit.map((a, i) => (
                  <li key={i} className="row between wrap">
                    <span>
                      {a.name ?? "탈퇴한 담당자"} · {actionNames[a.action] || a.action}
                      {a.detail.reason ? ` · ${a.detail.reason}` : ""}
                      {a.detail.before || a.detail.after ? (
                        <small className="muted tenant-diff">
                          {a.detail.before ? " 전 " + JSON.stringify(a.detail.before) : ""}
                          {a.detail.after ? " 후 " + JSON.stringify(a.detail.after) : ""}
                        </small>
                      ) : null}
                    </span>
                    <small className="muted">{when(a.created)}</small>
                  </li>
                ))}
                {!audit.length && <li className="muted">기록이 없습니다.</li>}
              </ul>
            )}
          </div>
        </>
      )}

      {modal && (
        <ActionModal
          modal={modal}
          tenant={t}
          onClose={() => setModal(null)}
          onDone={async (msg, left) => {
            setModal(null);
            if (msg) notify(msg);
            if (left) {
              clearDrafts();
              await onChanged();
              nav("/tenants");
              return;
            }
            await load();
            await onChanged();
          }}
        />
      )}
    </div>
  );
}

function ActionModal({
  modal,
  tenant,
  onClose,
  onDone,
}: {
  modal: { kind: "member"; m: T.Member } | { kind: "remove"; m: T.Member } | { kind: "period"; g: T.Guest } | { kind: "guestRemove"; g: T.Guest } | { kind: "leave" };
  tenant: T.TenantDetail;
  onClose: () => void;
  onDone: (msg?: string, left?: boolean) => Promise<void>;
}) {
  const [reason, setReason] = useState(""),
    [role, setRole] = useState(modal.kind === "member" ? modal.m.role : "member"),
    [create, setCreate] = useState(modal.kind === "member" ? !!modal.m.can_create_jobs : false),
    [until, setUntil] = useState(modal.kind === "period" ? T.toLocalInput(Math.max(modal.g.access_until, Date.now() / 1000 + 3600)) : ""),
    [confirm, setConfirm] = useState(""),
    [busy, setBusy] = useState(false);
  const { error, run } = useErr();
  const title =
    modal.kind === "member"
      ? `${modal.m.name} 권한 변경`
      : modal.kind === "remove"
        ? `${modal.m.name} 기관에서 제외`
        : modal.kind === "period"
          ? `${modal.g.name} 접근 기간 변경`
          : modal.kind === "guestRemove"
            ? `${modal.g.name} 접근 종료`
            : `${tenant.name} 나가기`;
  const ready = modal.kind === "leave" ? confirm.trim() === tenant.name : !!reason.trim() && (modal.kind !== "period" || !!until);
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await run(async () => {
            if (modal.kind === "member") {
              await T.editMember(tenant.tenant_id, modal.m.id, { role, can_create_jobs: create, reason: reason.trim(), version: modal.m.version });
              await onDone("권한을 변경했습니다.");
            } else if (modal.kind === "remove") {
              const r = await T.removeMember(tenant.tenant_id, modal.m.id, reason.trim());
              await onDone(`기관에서 제외했습니다. 공고 권한 ${r.released_jobs}건을 해제했습니다.`);
            } else if (modal.kind === "period") {
              await T.guestPeriod(modal.g.job_id, modal.g.user_id, until, reason.trim());
              await onDone("접근 기간을 변경했습니다.");
            } else if (modal.kind === "guestRemove") {
              await T.guestRemove(modal.g.job_id, modal.g.user_id, reason.trim());
              await onDone("외부 담당자의 접근을 종료했습니다.");
            } else {
              await T.leaveTenant(tenant.tenant_id, confirm.trim());
              await onDone("기관에서 나왔습니다.", true);
            }
          });
          setBusy(false);
        }}
      >
        {modal.kind === "member" && (
          <fieldset className="tenant-roles">
            <legend>기관 역할</legend>
            <label className="check">
              <input type="radio" checked={role === "member"} onChange={() => setRole("member")} />
              기관 구성원
            </label>
            <label className="check">
              <input type="radio" checked={role === "admin"} onChange={() => setRole("admin")} />
              기관 관리자
            </label>
            {role === "member" && (
              <label className="check">
                <input type="checkbox" checked={create} onChange={(e) => setCreate(e.target.checked)} />
                공고 생성 권한
              </label>
            )}
          </fieldset>
        )}
        {modal.kind === "remove" && <p>
            <Lines text={`배정된 공고 ${modal.m.jobs}개의 권한도 함께 해제됩니다. 작성한 판정·기록은 보존됩니다.`} />
          </p>}
        {modal.kind === "period" && (
          <label>
            접근 종료 시각
            <input type="datetime-local" required value={until} onChange={(e) => setUntil(e.target.value)} />
          </label>
        )}
        {modal.kind === "leave" ? (
          <label>
            확인을 위해 기관명 "{tenant.name}"을 입력해 주세요
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </label>
        ) : (
          <label>
            사유 (필수)
            <textarea required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
        <Err error={error} />
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            취소
          </button>
          <button className="primary" disabled={busy || !ready}>
            {busy ? "처리 중…" : "확인"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

// ── 개설 신청(TEN-01·02): 신청·보완 재제출·취소 ──
const empty: T.ApplicationBody = { name: "", org_type: "public", homepage: "", contact: "", department: "", reason: "" };

function Apply({ onChanged }: { onChanged: () => Promise<void> }) {
  const { notify, user } = useApp();
  const [mine, setMine] = useState<T.Application[] | null>(null),
    [form, setForm] = useState<T.ApplicationBody>(empty),
    [editing, setEditing] = useState<T.Application | null>(null),
    [similar, setSimilar] = useState<{ name: string; kind: string }[]>([]);
  const { error, run } = useErr();
  const load = () => T.myApplications().then(setMine).catch(() => setMine([]));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (form.name.trim().length < 2) return setSimilar([]);
    const h = setTimeout(() => T.similarNames(form.name.trim()).then(setSimilar).catch(() => {}), 400);
    return () => clearTimeout(h);
  }, [form.name]);
  const open = mine?.find((a) => a.state === "pending" || a.state === "needs_info");
  const set = (k: keyof T.ApplicationBody) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const showForm = !open || editing;

  return (
    <div className="tenant-stack">
      <p className="notice">
        <ShieldCheck size={16} />{" "}
        <Lines text={`기관 개설은 서비스 운영자 심사 후 승인됩니다. 운영자가 공식 연락처로 신청자의 담당 권한을 확인합니다. 승인되면 신청자가 첫 기관 관리자가 됩니다. 신청 계정: ${user?.email ?? ""}`} />
      </p>
      {!!mine?.length && (
        <div className="section">
          <h3>내 신청</h3>
          <ul className="tenant-list">
            {mine.map((a) => (
              <li key={a.id} className="row between wrap">
                <span>
                  {a.name} · <strong>{appStateNames[a.state]}</strong>
                  {a.review_reason ? ` · ${a.review_reason}` : ""}
                </span>
                <span className="row">
                  <small className="muted">{when(a.updated)}</small>
                  {(a.state === "pending" || a.state === "needs_info") && (
                    <>
                      <button
                        className="quiet"
                        onClick={() => {
                          setEditing(a);
                          setForm({ name: a.name, org_type: a.org_type, homepage: a.homepage, contact: a.contact, department: a.department, reason: a.reason });
                        }}
                      >
                        {a.state === "needs_info" ? "보완해서 재제출" : "수정"}
                      </button>
                      <button className="quiet" onClick={() => run(async () => (await T.cancelApplication(a.id), await load(), notify("신청을 취소했습니다.")))}>
                        신청 취소
                      </button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {showForm ? (
        <form
          className="tenant-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await run(async () => {
              if (editing) await T.resubmit(editing.id, { ...form, version: editing.version });
              else await T.apply(form);
            });
            if (ok) {
              notify(editing ? "신청을 다시 제출했습니다." : "기관 개설을 신청했습니다. 심사 결과는 이 화면에서 확인할 수 있습니다.");
              setEditing(null);
              setForm(empty);
              await load();
              await onChanged();
            }
          }}
        >
          <h3>{editing ? "신청 수정" : "새 기관 개설 신청"}</h3>
          <label>
            기관명
            <input required maxLength={80} value={form.name} onChange={set("name")} />
            {!!similar.length && (
              <small className="notice-text">비슷한 이름의 기관이 있습니다: {similar.map((s) => s.name).join(", ")} · 이미 개설된 기관이면 기관 관리자에게 초대를 요청해 주세요.</small>
            )}
          </label>
          <label>
            기관 유형
            <select value={form.org_type} onChange={set("org_type")}>
              {Object.entries(typeNames).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            공식 홈페이지
            <input required placeholder="https://www.keis.or.kr" value={form.homepage} onChange={set("homepage")} />
          </label>
          <label>
            공식 연락처
            <input required placeholder="대표전화 또는 인사부서 전화" value={form.contact} onChange={set("contact")} />
          </label>
          <label>
            담당 부서
            <input required placeholder="인사팀" value={form.department} onChange={set("department")} />
          </label>
          <label>
            신청 사유
            <textarea required maxLength={1000} placeholder="예: 2026년 하반기 신입 공개채용 서류전형 검토" value={form.reason} onChange={set("reason")} />
          </label>
          <Err error={error} />
          <div className="row">
            {editing && (
              <button type="button" onClick={() => (setEditing(null), setForm(empty))}>
                취소
              </button>
            )}
            <button className="primary">{editing ? "다시 제출" : "개설 신청"}</button>
          </div>
        </form>
      ) : (
        <p className="muted">
          <Lines text="진행 중인 신청이 있습니다. 수정하거나 취소한 뒤 새로 신청할 수 있습니다." />
        </p>
      )}
    </div>
  );
}

// ── 서비스 운영(TEN-03·07·08, 기존 공고 이전) ──
function Ops({ onChanged }: { onChanged: () => Promise<void> }) {
  const { notify } = useApp();
  const [state, setState] = useState("pending"),
    [apps, setApps] = useState<T.Application[] | null>(null),
    [tenants, setTenants] = useState<T.OpsTenant[]>([]),
    [legacy, setLegacy] = useState<{ id: string; title: string; admin_email: string | null }[]>([]),
    [target, setTarget] = useState<Record<string, string>>({}),
    [dlg, setDlg] = useState<null | { kind: "review"; a: T.Application } | { kind: "status"; t: T.OpsTenant } | { kind: "name"; t: T.OpsTenant }>(null);
  const { error, run } = useErr();
  const load = () =>
    run(async () => {
      setApps(await T.reviewList(state));
      setTenants(await T.opsTenants());
      setLegacy(await T.legacyJobs());
    });
  useEffect(() => {
    load();
  }, [state]);

  return (
    <div className="tenant-stack">
      <Err error={error} />
      <p className="muted">
        <Lines text="서비스 운영자 화면입니다. 운영자는 지원서 원문을 볼 수 없습니다. 본인 신청은 직접 심사할 수 없습니다(개발 모드 제외)." />
      </p>
      <div className="section">
        <div className="row between wrap">
          <h3>개설 신청 심사</h3>
          <select aria-label="신청 상태" value={state} onChange={(e) => setState(e.target.value)}>
            {Object.entries(appStateNames).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
            <option value="all">전체</option>
          </select>
        </div>
        {apps && !apps.length && <p className="muted">해당하는 신청이 없습니다.</p>}
        <ul className="tenant-grid">
          {apps?.map((a) => (
            <li key={a.id} className="tenant-card">
              <div className="row between">
                <h3>{a.name}</h3>
                <span className="badge">{appStateNames[a.state]}</span>
              </div>
              <dl className="tenant-dl">
                <dt>유형</dt>
                <dd>{typeNames[a.org_type] || a.org_type}</dd>
                <dt>홈페이지</dt>
                <dd>
                  {a.homepage} {a.domain_match ? "· 신청자 이메일 도메인 일치" : "· 신청자 이메일 도메인 불일치"}
                </dd>
                <dt>연락처</dt>
                <dd>{a.contact}</dd>
                <dt>담당 부서</dt>
                <dd>{a.department}</dd>
                <dt>신청자</dt>
                <dd>{a.email}</dd>
                <dt>사유</dt>
                <dd>{a.reason}</dd>
                {!!a.similar?.length && (
                  <>
                    <dt>유사 기관</dt>
                    <dd className="notice-text">{a.similar.map((s) => s.name).join(", ")}</dd>
                  </>
                )}
              </dl>
              {a.state === "pending" && <button onClick={() => setDlg({ kind: "review", a })}>심사하기</button>}
            </li>
          ))}
        </ul>
      </div>

      <div className="section">
        <h3>기관 목록</h3>
        <div className="table-wrap">
          <table className="tenant-table">
            <thead>
              <tr>
                <th>기관</th>
                <th>상태</th>
                <th>구성원</th>
                <th>공고</th>
                <th>평가 서버 ID</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tenants.map((t) => (
                <tr key={t.tenant_id}>
                  <td>
                    {t.name}
                    {t.demo ? " (데모)" : ""}
                    {t.pending_name ? <small className="notice-text"> → {t.pending_name} 변경 요청</small> : null}
                  </td>
                  <td>{t.status === "active" ? "활성" : "이용 정지"}</td>
                  <td>{t.members || "관리자 없음"}</td>
                  <td>{t.jobs}</td>
                  <td>{t.eval_tenant_id || "—"}</td>
                  <td className="row">
                    {t.pending_name && (
                      <button className="quiet" onClick={() => setDlg({ kind: "name", t })}>
                        기관명 확인
                      </button>
                    )}
                    <button className="quiet" onClick={() => setDlg({ kind: "status", t })}>
                      {t.status === "active" ? "이용 정지" : "이용 재개"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <JobLinks />

      {!!legacy.length && (
        <div className="section">
          <h3>기존 공고 이전</h3>
          <p className="muted tenant-note">
            <Lines text="기관 기능 전에 만든 공고입니다. 귀속 기관을 확인한 뒤 이전하세요. 이전한 뒤에는 다른 기관으로 옮길 수 없습니다." />
          </p>
          <ul className="tenant-list">
            {legacy.map((j) => (
              <li key={j.id} className="row between wrap">
                <span>
                  {j.title} · 공고 관리자 {j.admin_email || "없음"}
                </span>
                <span className="row">
                  <select aria-label="귀속 기관" value={target[j.id] || ""} onChange={(e) => setTarget({ ...target, [j.id]: e.target.value })}>
                    <option value="">기관 선택</option>
                    {tenants
                      .filter((t) => t.status === "active")
                      .map((t) => (
                        <option key={t.tenant_id} value={t.tenant_id}>
                          {t.name}
                        </option>
                      ))}
                  </select>
                  <button disabled={!target[j.id]} onClick={() => run(async () => (await T.moveLegacy(j.id, target[j.id]), notify("공고를 이전했습니다."), await load()))}>
                    이전
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {dlg && (
        <OpsModal
          dlg={dlg}
          onClose={() => setDlg(null)}
          onDone={async (msg) => {
            setDlg(null);
            notify(msg);
            await load();
            await onChanged();
          }}
        />
      )}
    </div>
  );
}

function OpsModal({
  dlg,
  onClose,
  onDone,
}: {
  dlg: { kind: "review"; a: T.Application } | { kind: "status"; t: T.OpsTenant } | { kind: "name"; t: T.OpsTenant };
  onClose: () => void;
  onDone: (msg: string) => Promise<void>;
}) {
  const [decision, setDecision] = useState("approve"),
    [reason, setReason] = useState(""),
    [evalId, setEvalId] = useState(""),
    [busy, setBusy] = useState(false);
  const { error, run } = useErr();
  const title = dlg.kind === "review" ? `${dlg.a.name} 개설 심사` : dlg.kind === "status" ? `${dlg.t.name} 이용 상태` : `${dlg.t.name} 기관명 변경 확인`;
  const options: [string, string][] =
    dlg.kind === "review"
      ? [
          ["approve", "승인"],
          ["needs_info", "보완 요청"],
          ["reject", "반려"],
        ]
      : dlg.kind === "name"
        ? [
            ["approve", `"${dlg.t.pending_name}"으로 변경 승인`],
            ["reject", "반려(기존 이름 유지)"],
          ]
        : [];
  return (
    <Modal title={title} onClose={() => !busy && onClose()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          await run(async () => {
            if (dlg.kind === "review") {
              const r = await T.review(dlg.a.id, { decision, reason: reason.trim(), ...(decision === "approve" && evalId.trim() ? { eval_tenant_id: evalId.trim() } : {}) });
              await onDone(`심사 결과: ${appStateNames[r.state as T.Application["state"]]}`);
            } else if (dlg.kind === "status") {
              await T.setStatus(dlg.t.tenant_id, dlg.t.status === "active" ? "suspended" : "active", reason.trim());
              await onDone(dlg.t.status === "active" ? "기관 이용을 정지했습니다. 구성원의 일반 업무 접근이 차단됩니다." : "기관 이용을 재개했습니다.");
            } else {
              await T.confirmName(dlg.t.tenant_id, decision, reason.trim());
              await onDone("기관명 변경을 처리했습니다.");
            }
          });
          setBusy(false);
        }}
      >
        {!!options.length && (
          <fieldset className="tenant-roles">
            <legend>결정</legend>
            {options.map(([v, n]) => (
              <label key={v} className="check">
                <input type="radio" checked={decision === v} onChange={() => setDecision(v)} />
                {n}
              </label>
            ))}
          </fieldset>
        )}
        {dlg.kind === "review" && decision === "approve" && (
          <label>
            평가 서버 기관 ID (선택)
            <input placeholder="예: tenant-keis" value={evalId} onChange={(e) => setEvalId(e.target.value)} />
            <small className="muted">
              <Lines text="내부 평가 서버에 등록된 이 기관의 ID. 한 기관에만 연결됩니다." />
            </small>
          </label>
        )}
        {dlg.kind === "status" && (
          <p>{dlg.t.status === "active" ? "정지하면 이 기관의 공고·지원자 화면에 접근할 수 없습니다." : "이용을 재개하면 구성원이 다시 접근할 수 있습니다."}</p>
        )}
        <label>
          사유 (필수)
          <textarea required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <Err error={error} />
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            취소
          </button>
          <button className="primary" disabled={busy || !reason.trim()}>
            {busy ? "처리 중…" : "확인"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}

// ── 서비스 운영: 평가 서버 공고 연결(해림 합의 4, DB 기준) ──
function JobLinks() {
  const { notify } = useApp();
  const [rows, setRows] = useState<T.OpsJobLink[] | null>(null),
    [posting, setPosting] = useState<Record<string, string>>({}),
    [dlg, setDlg] = useState<null | { kind: "link" | "unlink"; row: T.OpsJobLink }>(null),
    [reason, setReason] = useState("");
  const { error, run } = useErr();
  const load = () => run(async () => setRows(await T.opsJobLinks()));
  useEffect(() => {
    load();
  }, []);
  const originName = (r: T.OpsJobLink) =>
    r.file_binding ? "서버 등록 파일" : r.origin === "operator" ? "운영자 등록" : r.origin === "web" ? "공고 관리자 연결" : "—";
  return (
    <div className="section">
      <h3>평가 서버 공고 연결</h3>
      <p className="muted tenant-note">
        <Lines text="웹 공고를 평가 서버의 공고와 연결합니다. 평가 서버 공고 하나는 웹 공고 하나에만 연결되고, 판정 이력이 있으면 바꾸거나 해제할 수 없습니다. 서버 등록 파일에 있는 공고는 파일 설정이 우선합니다." />
      </p>
      <Err error={error} />
      {rows && !rows.length && <p className="muted">기관에 속한 공고가 없습니다.</p>}
      {!!rows?.length && (
        <div className="table-wrap">
          <table className="tenant-table">
            <thead>
              <tr>
                <th>공고</th>
                <th>기관 · 평가 서버 ID</th>
                <th>연결된 공고</th>
                <th>연결 방식</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const current = r.file_binding?.posting_id || r.posting_id;
                return (
                  <tr key={r.job_id}>
                    <td>{r.title}</td>
                    <td>
                      {r.tenant_name} · {r.eval_tenant_id || "미지정"}
                    </td>
                    <td>
                      {current || "—"}
                      {r.events ? <small className="muted"> · 판정 {r.events}건</small> : null}
                    </td>
                    <td>{originName(r)}</td>
                    <td>
                      {!r.file_binding && (
                        <span className="row">
                          <input
                            aria-label={`${r.title} 평가 서버 공고 ID`}
                            placeholder="평가 서버 공고 ID"
                            value={posting[r.job_id] ?? r.posting_id ?? ""}
                            onChange={(e) => setPosting({ ...posting, [r.job_id]: e.target.value })}
                          />
                          <button
                            disabled={!(posting[r.job_id] ?? r.posting_id ?? "").trim()}
                            onClick={() => {
                              setReason("");
                              setDlg({ kind: "link", row: r });
                            }}
                          >
                            등록
                          </button>
                          {r.posting_id && !r.events && (
                            <button
                              className="quiet"
                              onClick={() => {
                                setReason("");
                                setDlg({ kind: "unlink", row: r });
                              }}
                            >
                              해제
                            </button>
                          )}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {dlg && (
        <Modal title={dlg.kind === "link" ? "평가 서버 공고 연결" : "연결 해제"} onClose={() => setDlg(null)}>
          <p>
            {dlg.row.title} →{" "}
            {dlg.kind === "link" ? <strong>{(posting[dlg.row.job_id] ?? dlg.row.posting_id ?? "").trim()}</strong> : "연결 해제"}
          </p>
          <label>
            사유
            <textarea required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 기관 공문으로 평가 서버 공고 확인" />
          </label>
          <footer>
            <button className="quiet" onClick={() => setDlg(null)}>
              취소
            </button>
            <button
              className="primary"
              disabled={!reason.trim()}
              onClick={async () => {
                const row = dlg.row;
                const ok = await run(async () =>
                  dlg.kind === "link"
                    ? T.opsLink(row.job_id, (posting[row.job_id] ?? row.posting_id ?? "").trim(), reason.trim())
                    : T.opsUnlink(row.job_id, reason.trim()),
                );
                setDlg(null);
                if (ok) {
                  notify(dlg.kind === "link" ? "평가 서버 공고를 연결했습니다." : "연결을 해제했습니다.");
                  load();
                }
              }}
            >
              {dlg.kind === "link" ? "연결" : "해제"}
            </button>
          </footer>
        </Modal>
      )}
    </div>
  );
}

// ── 시연(개발 모드 전용, 합의 ⑩): 역할별 시연 계정 전환과 R003·R004 시연 공고 준비 ──
function Demo() {
  const { notify } = useApp();
  const nav = useNavigate();
  const [info, setInfo] = useState<{ current: string; accounts: T.DemoAccount[] } | null>(null);
  const { error, run } = useErr();
  useEffect(() => {
    run(async () => setInfo(await T.demoAccounts()));
  }, []);
  const switchTo = (key: string) =>
    run(async () => {
      await T.demoLogin(key);
      clearDrafts();
      window.location.assign("/tenants?tab=demo");
    });
  return (
    <div className="tenant-stack">
      <Err error={error} />
      <p className="notice">
        <Lines text="개발 모드 전용입니다. 합성 지원자 12명으로 역할별 화면 차이를 보여 줍니다. 운영 서버에서는 이 메뉴와 시연 계정이 열리지 않습니다." />
      </p>
      <div className="section">
        <h3>R003·R004 시연 공고 준비</h3>
        <p className="muted tenant-note">
          <Lines text="시연 공고를 만들고 평가 서버 공고 KEIS202603에 연결한 뒤, 서류 검토자·외부 담당자(30일)·미배정 구성원을 배정합니다. 여러 번 눌러도 같은 공고를 씁니다." />
        </p>
        <button
          className="primary tenant-inline-btn"
          disabled={info?.current !== "demo-user"}
          onClick={() =>
            run(async () => {
              const r = await T.demoScenario();
              notify(`시연 공고를 준비했습니다: ${r.title}`);
              nav(`/jobs/${encodeURIComponent(r.job_id)}/applicants`);
            })
          }
        >
          시연 공고 준비
        </button>
        {info && info.current !== "demo-user" && <p className="muted">공고 관리자 계정으로 바꾼 뒤 준비할 수 있습니다.</p>}
      </div>
      <div className="section">
        <h3>시연 계정 전환</h3>
        <ul className="tenant-list">
          {info?.accounts.map((a) => (
            <li key={a.key} className="row between wrap">
              <span>
                <strong>{a.name}</strong> <small className="muted">{a.desc}</small>
              </span>
              {info.current === a.user_id ? (
                <span className="badge">현재 계정</span>
              ) : (
                <button onClick={() => switchTo(a.key)}>이 계정으로 보기</button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
