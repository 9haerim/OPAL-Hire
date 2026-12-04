// 기관 관리 API(기관 관리 기능명세서 3·4장). 현재 작업 기관은 서버에 저장하고 매 요청 서버가 소속을 다시 확인한다.
import { api, send } from "../../api";

export type TenantRole = "admin" | "member" | "guest";
export interface TenantSummary {
  tenant_id: string;
  name: string;
  role: TenantRole;
  can_create_jobs: boolean;
  relation: "member" | "guest";
  demo: boolean;
  eval_connected: boolean;
  last_access: number | null;
  guest_until: number | null;
}
export interface TenantList {
  tenants: TenantSummary[];
  active: string | null;
  is_operator: boolean;
  pending_invites: number;
  open_applications: number;
  demo_mode?: boolean;
}
export interface TenantDetail {
  tenant_id: string;
  name: string;
  my_role: TenantRole;
  org_type?: string;
  homepage?: string;
  contact?: string;
  department?: string;
  pending_name?: string | null;
  version?: number;
  status?: string;
  can_create_jobs?: boolean;
  demo?: boolean;
  eval_connected?: boolean;
  job_count?: number;
}
export interface Member {
  id: string;
  name: string;
  email: string;
  role: "admin" | "member";
  can_create_jobs: number;
  version: number;
  joined: number;
  jobs: number;
}
export interface Guest {
  job_id: string;
  user_id: string;
  access_until: number;
  name: string;
  email: string;
  title: string | null;
  job_role: string | null;
  active: boolean;
}
export interface Invite {
  id: string;
  email: string;
  kind: "member" | "guest";
  role: string;
  can_create_jobs: number;
  job_id: string | null;
  access_until: number | null;
  expires: number;
  state: string;
  created: number;
  title: string | null;
}
export interface MyInvite {
  id: string;
  kind: "member" | "guest";
  role: string;
  expires: number;
  access_until: number | null;
  name: string;
  title: string | null;
}
export interface Application {
  id: string;
  name: string;
  org_type: string;
  homepage: string;
  contact: string;
  department: string;
  reason: string;
  state: "pending" | "needs_info" | "approved" | "rejected" | "cancelled";
  review_reason: string | null;
  version: number;
  created: number;
  updated: number;
  tenant_id: string | null;
  email: string;
  domain_match: boolean;
  similar?: { name: string; kind: string }[];
}
export interface AuditRow {
  action: string;
  created: number;
  name: string | null;
  detail: { before?: Record<string, unknown>; after?: Record<string, unknown>; reason?: string };
}
export interface OpsTenant {
  tenant_id: string;
  name: string;
  org_type: string;
  status: "active" | "suspended";
  status_reason: string | null;
  pending_name: string | null;
  eval_tenant_id: string | null;
  demo: number;
  members: number;
  jobs: number;
}
export type ApplicationBody = {
  name: string;
  org_type: string;
  homepage: string;
  contact: string;
  department: string;
  reason: string;
  version?: number;
};

export const roleNames: Record<string, string> = {
  admin: "기관 관리자",
  member: "기관 구성원",
  guest: "외부 담당자",
};
export const jobRoleNames: Record<string, string> = {
  admin: "공고 관리자",
  reviewer: "서류 검토자",
};
export const typeNames: Record<string, string> = {
  public: "공공기관",
  company: "기업",
  other: "기타",
};
export const appStateNames: Record<Application["state"], string> = {
  pending: "심사 대기",
  needs_info: "보완 요청",
  approved: "승인",
  rejected: "반려",
  cancelled: "신청 취소",
};
export const actionNames: Record<string, string> = {
  "tenant.create": "기관 생성",
  "tenant.update": "기관 정보 수정",
  "tenant.status": "이용 상태 변경",
  "tenant.name.approve": "기관명 변경 승인",
  "tenant.name.reject": "기관명 변경 반려",
  "member.update": "구성원 권한 변경",
  "member.remove": "구성원 제외",
  "member.leave": "기관 나가기",
  "member.withdraw": "계정 탈퇴",
  "invite.create": "구성원 초대",
  "invite.cancel": "초대 취소",
  "invite.resend": "초대 재발송",
  "invite.accept": "초대 수락",
  "guest.invite": "외부 담당자 초대",
  "guest.join": "외부 담당자 등록",
  "guest.period": "외부 접근 기간 변경",
  "guest.remove": "외부 접근 종료",
  "job.create": "공고 생성",
  "job.transfer": "기존 공고 이전",
  "application.approved": "개설 승인",
};
export const when = (t: number | null | undefined) =>
  t
    ? new Date(t * 1000).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
        dateStyle: "short",
        timeStyle: "short",
      })
    : "";
// datetime-local 입력값(한국 시간) ↔ 서버 ISO
export const toLocalInput = (t: number) => {
  const d = new Date(t * 1000 + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 16);
};

const enc = encodeURIComponent;
export const getTenants = () => api<TenantList>("/tenants");
export const chooseTenant = (tenant_id: string) => api("/tenants/active", send("POST", { tenant_id }));
export const getTenant = (id: string) => api<TenantDetail>(`/tenants/${enc(id)}`);
export const editTenant = (id: string, body: { name: string; homepage: string; contact: string; department: string; version: number }) =>
  api<{ name_review: boolean }>(`/tenants/${enc(id)}`, send("PUT", body));
export const getAudit = (id: string, days: number, action: string) =>
  api<AuditRow[]>(`/tenants/${enc(id)}/audit?days=${days}&action=${enc(action)}`);
export const getMembers = (id: string) =>
  api<{ members: Member[]; guests: Guest[]; invites: Invite[] }>(`/tenants/${enc(id)}/members`);
export const editMember = (id: string, uid: string, body: { role: string; can_create_jobs: boolean; reason: string; version: number }) =>
  api(`/tenants/${enc(id)}/members/${enc(uid)}`, send("PUT", body));
export const removeMember = (id: string, uid: string, reason: string) =>
  api<{ released_jobs: number }>(`/tenants/${enc(id)}/members/${enc(uid)}/remove`, send("POST", { reason }));
export const leaveTenant = (id: string, confirm: string) => api(`/tenants/${enc(id)}/leave`, send("POST", { confirm }));
export const inviteMember = (id: string, body: { email: string; role: string; can_create_jobs: boolean }) =>
  api<{ id: string; link: string; delivery: string }>(`/tenants/${enc(id)}/invites`, send("POST", body));
export const inviteAction = (id: string, iid: string, action: "cancel" | "resend") =>
  api<{ link?: string; delivery?: string }>(`/tenants/${enc(id)}/invites/${enc(iid)}/${action}`, send("POST", {}));
export const inviteGuest = (jid: string, body: { email: string; job_role: string; access_until: string }) =>
  api<{ id: string; link: string; delivery: string }>(`/jobs/${enc(jid)}/guests`, send("POST", body));
export const guestPeriod = (jid: string, uid: string, access_until: string, reason: string) =>
  api(`/jobs/${enc(jid)}/guests/${enc(uid)}`, send("PUT", { access_until, reason }));
export const guestRemove = (jid: string, uid: string, reason: string) =>
  api(`/jobs/${enc(jid)}/guests/${enc(uid)}/remove`, send("POST", { reason }));
export const myInvites = () => api<MyInvite[]>("/tenant-invites/mine");
export const acceptInvite = (iid: string) =>
  api<{ tenant_id: string; name: string; kind: string; job_id: string | null }>(`/tenant-invites/${enc(iid)}/accept`, send("POST", {}));
export const acceptInviteToken = (token: string) =>
  api<{ tenant_id: string; name: string; kind: string; job_id: string | null }>("/tenant-invites/accept", send("POST", { token }));
export const similarNames = (name: string) => api<{ name: string; kind: string }[]>("/tenant-applications/similar?name=" + enc(name));
export const apply = (body: ApplicationBody) =>
  api<{ id: string; similar: { name: string }[] }>("/tenant-applications", send("POST", body));
export const myApplications = () => api<Application[]>("/tenant-applications/mine");
export const resubmit = (id: string, body: ApplicationBody) => api(`/tenant-applications/${enc(id)}`, send("PUT", body));
export const cancelApplication = (id: string) => api(`/tenant-applications/${enc(id)}/cancel`, send("POST", {}));
export const reviewList = (state: string) => api<Application[]>("/admin/tenant-applications?state=" + state);
export const review = (id: string, body: { decision: string; reason: string; eval_tenant_id?: string }) =>
  api<{ state: string }>(`/admin/tenant-applications/${enc(id)}`, send("POST", body));
export const opsTenants = () => api<OpsTenant[]>("/admin/tenants");
export const setStatus = (id: string, status: string, reason: string) =>
  api(`/admin/tenants/${enc(id)}/status`, send("POST", { status, reason }));
export const confirmName = (id: string, decision: string, reason: string) =>
  api(`/admin/tenants/${enc(id)}/name`, send("POST", { decision, reason }));
export const legacyJobs = () => api<{ id: string; title: string; created: number; admin_email: string | null }[]>("/admin/legacy-jobs");
export const moveLegacy = (jid: string, tenant_id: string) => api(`/admin/legacy-jobs/${enc(jid)}`, send("POST", { tenant_id }));

// ── 서비스 운영: 웹 공고 ↔ 평가 서버 공고 연결 등록(DB 기준). 서버 등록 파일이 있는 공고는 파일이 우선 ──
export interface OpsJobLink {
  job_id: string;
  title: string;
  status: string;
  tenant_name: string;
  eval_tenant_id: string | null;
  posting_id: string | null;
  origin: "operator" | "web" | null;
  linked_at: number | null;
  events: number;
  file_binding: { tenant_id: string; posting_id: string } | null;
}
export const opsJobLinks = () => api<OpsJobLink[]>("/admin/job-links");
export const opsLink = (jid: string, posting_id: string, reason: string) =>
  api(`/admin/job-links/${enc(jid)}`, send("POST", { posting_id, reason }));
export const opsUnlink = (jid: string, reason: string) => api(`/admin/job-links/${enc(jid)}/unlink`, send("POST", { reason }));

// ── 시연 계정(개발 모드 전용, 합의 ⑩) ──
export interface DemoAccount {
  key: string;
  user_id?: string;
  name: string;
  desc: string;
}
export const demoAccounts = () => api<{ current: string; accounts: DemoAccount[] }>("/demo/accounts");
export const demoLogin = (key: string) => api(`/demo/login/${enc(key)}`, send("POST", {}));
export const demoScenario = () =>
  api<{ job_id: string; title: string; posting_id: string; accounts: DemoAccount[] }>("/demo/scenario", send("POST", {}));
