// 파트 B 데이터 형식. 내부 계약 0.4.0(내부 평가 API 0.4.1)의 화면 데이터·평가·순위와 웹 백엔드 응답.
export type Actor =
  "self" | "other" | "joint" | "organization" | "none" | "unknown";
export type DecisionKind =
  "review" | "state_review" | "gate" | "quant" | "score" | "bonus";
export type AssessmentState = "candidate" | "hold" | "exclude";
export type Unit = "EDU" | "EXP" | "SI01" | "SI02" | "SI03" | string;
export type Item = "EDU" | "EXP" | "SI";

export interface Evidence {
  evidence_id: string;
  unit: Unit;
  actor: Actor;
  action_status: string;
  scope: string;
  needs_review: boolean;
  review_reasons: string[];
  display_status: string;
  display_quote: string | null;
}
export interface Link {
  evidence_id: string;
  requirement_id: string;
  task_id: string;
  task_label: string;
  relation: string;
  path: [string, string, string][];
  match_tier: "AUTO" | "REVIEW";
  tier_reasons: string[];
  ontology_version: string;
}
export interface Requirement {
  requirement_id: string;
  label: string;
  match_status: "MATCHED" | "UNCERTAIN" | "NOT_FOUND";
  evidence_ids: string[];
}
export interface Section {
  unit: Unit;
  score_item: Item;
  question: string;
  evidence_ids: string[];
}
export interface QuantItem {
  item_id: string;
  name: string;
  date: string | null;
  exam: string;
  rule: string;
  points: number;
  status: "RECOGNIZED" | "HOLD" | "EXCLUDED" | string;
  reason: string | null;
}
export interface DocSection {
  item: Item;
  label: string;
  max: number;
  status: "UNSCORED" | "SCORED" | "LOWEST_APPLIED" | "RECONFIRM_REQUIRED";
  points: number | null;
  reconfirm_evidence_ids: string[];
  changed_evidence_ids: string[];
  revision: number | null;
}
export interface DocumentScore {
  rubric_version: string;
  bonus_policy_version: string;
  quantitative: { points: number; max: number; status: string };
  sections: DocSection[];
  qualitative_points: number | null;
  base_score: number | null;
  base_max: number;
  bonus: {
    status: "UNCONFIRMED" | "CONFIRMED" | string;
    points: number | null;
    applied: string[];
    not_applied: { code: string; reason?: string }[];
  };
  total: number | null;
  provisional: boolean;
  rank_eligibility: { eligible: boolean; blockers: string[] };
}
export interface Queue {
  gate: number;
  quant: number;
  l4: number;
  l3_state: number;
}
export interface Evaluation {
  policy_version: string;
  applied_event_count: number;
  evaluation_state:
    | "PROVISIONAL"
    | "FINAL"
    | "EXCLUDED_INELIGIBLE"
    | "INELIGIBLE_PENDING_CONFIRMATION";
  gate: {
    status: "ELIGIBLE" | "INELIGIBLE" | "REVIEW_REQUIRED";
    checks: string[];
    review_items: string[];
    decision: string | null;
  };
  quantitative: {
    score: number;
    max_if_holds_recognized: number;
    max_points: number;
    status: string;
    items: QuantItem[];
  };
  relevance: {
    display_name: string;
    official_score: false;
    coverage: { current: number; max: number; provisional: boolean };
    areas: Record<string, { requirements: number; current: number; max: number; weight: number }>;
  };
  review_queue: Queue;
  deferred_reviews: { l4: number; l3_state: number } | null;
  document_score: DocumentScore;
}
export interface ScoreElement {
  element_id: string;
  points: number;
  cited: { evidence_id: string; l3_revision: number; l4_revision: number }[];
  no_content_reason: string | null;
}
export interface DecisionState {
  decision: string;
  revision: number;
  reason: string | null;
  reviewer_name: string | null;
  withdrawn?: boolean;
  decided_at: string | null;
  elements?: ScoreElement[];
  items?: string[];
}
export interface AssessmentView {
  id: string;
  state: AssessmentState;
  reason: string;
  user_name: string | null;
  created: number;
  revision: number;
  run_id: string;
}
export interface RankRow {
  candidate_id: string;
  status: string;
  eligible: boolean;
  excluded: boolean;
  base_score: number | null;
  bonus: number | null;
  total: number | null;
  rank: number | null;
  selection: string | null;
  gate_status: string;
  gate_decision: string | null;
  quantitative: number | null;
  sections: Record<Item, { status: DocSection["status"]; points: number | null }>;
  bonus_status: string;
  blockers: string[];
  evaluation_state: Evaluation["evaluation_state"];
  review_queue: Queue;
  coverage_percent: number | null;
  assessment: AssessmentView | null;
  alias?: string | null;
}
export interface ApplicantList {
  linked: boolean;
  tenant_id?: string;
  head: string | null;
  final?: boolean;
  rows: RankRow[];
  note?: string;
  my_role: string;
  scores_visible?: boolean;
  posting_id?: string | null;
  data_source?: "live" | "stored_demo";
}
export interface ApplicantDetail {
  scoring_draft?: Record<Item, number | null> | null;
  candidate_id: string;
  alias?: string | null;
  data_source?: "live" | "stored_demo";
  run_id: string;
  document_id: string;
  section: Section[];
  evidence: Evidence[];
  link: Link[];
  score: Requirement[];
  state_targets: string[];
  evaluation: Evaluation;
  decisions: Record<string, DecisionState>;
  event_count: number;
  assessment: AssessmentView | null;
  my_role: string;
  can_decide: Record<DecisionKind, boolean>;
}
export interface RubricElement {
  id: string;
  label: string;
  levels: number[];
  units: Unit[];
  criteria: string;
}
export interface ScoringConfig {
  rubric: {
    rubric_version: string;
    source: string;
    lowest_points_note: string;
    sections: Record<Item, { label: string; max: number; elements: RubricElement[] }>;
  };
  bonus: {
    bonus_policy_version: string;
    rule: string;
    full_marks_note: string;
    items: { code: string; label: string; group: "SOCIAL" | "OPTIONAL"; percent: number; document_stage: boolean }[];
  };
  scoring_model: { rule: string; reconfirm: string };
  roles: { event: string; role: string }[];
  open_issues: { id: string; rule: string; current: string; status: string }[];
}
export interface ReviewInboxItem {
  alias?: string | null;
  job_id: string;
  job_title: string;
  candidate_id: string;
  status: string;
  review_queue: Queue;
  blockers: string[];
  evaluation_state: Evaluation["evaluation_state"];
}
export interface HistoryRow {
  decision: string;
  reason: string;
  decided_at: string;
  revision: number;
  reviewer_name: string | null;
  elements?: ScoreElement[];
  items?: string[];
}

// ── 화면 표시 라벨 ──
export const actorNames: Record<Actor, string> = {
  self: "본인",
  other: "타인",
  joint: "공동 수행",
  organization: "기관",
  none: "해당 없음",
  unknown: "불명",
};
// 판정 유형별 선택지와 이름. 합격·불합격 버튼은 두지 않는다.
export const decisionOptions: Record<DecisionKind, [string, string][]> = {
  review: [
    ["INCLUDE", "연결 반영"],
    ["EXCLUDE", "연결 제외"],
    ["HOLD", "보류"],
  ],
  state_review: [
    ["SELF", "본인 수행"],
    ["NOT_SELF", "본인 수행 아님"],
    ["HOLD", "보류"],
  ],
  gate: [
    ["CONFIRM_INELIGIBLE", "미충족 확인"],
    ["CONFIRM_ELIGIBLE", "적격으로 정정"],
    ["HOLD", "보류"],
  ],
  quant: [
    ["RECOGNIZE", "인정"],
    ["NOT_RECOGNIZE", "불인정"],
    ["HOLD", "보류"],
  ],
  score: [
    ["SCORED", "채점"],
    ["LOWEST_APPLIED", "최하점 적용"],
  ],
  bonus: [
    ["CONFIRM", "가점 확정"],
    ["HOLD", "보류"],
  ],
};
export function decisionName(kind: DecisionKind, d: string) {
  if (d === "PENDING") return "판정 대기";
  if (kind === "gate" && d === "CONFIRM_ELIGIBLE") return "적격 확인";
  return decisionOptions[kind].find(([v]) => v === d)?.[1] || d;
}
export const kindNames: Record<DecisionKind, string> = {
  review: "근거 연결",
  state_review: "수행 주체",
  gate: "필수요건",
  quant: "자격",
  score: "채점",
  bonus: "가점",
};
export const evalStateNames: Record<Evaluation["evaluation_state"], string> = {
  PROVISIONAL: "평가 진행 중",
  FINAL: "검토 완료",
  EXCLUDED_INELIGIBLE: "필수요건 미충족(선발 대상 제외)",
  INELIGIBLE_PENDING_CONFIRMATION: "필수요건 미충족 확인 대기",
};
export const gateNames: Record<string, string> = {
  ELIGIBLE: "적격",
  INELIGIBLE: "미충족",
  REVIEW_REQUIRED: "확인 필요",
};
export const sectionStatusNames: Record<DocSection["status"], string> = {
  UNSCORED: "미채점",
  SCORED: "채점 완료",
  LOWEST_APPLIED: "최하점 적용",
  RECONFIRM_REQUIRED: "재확인 필요",
};
export const itemNames: Record<Item, string> = {
  EDU: "교육사항",
  EXP: "경험·경력기술서",
  SI: "자기소개서",
};
export const unitNames: Record<string, string> = {
  EDU: "교육사항",
  EXP: "경험·경력기술서",
  SI01: "자기소개서 1",
  SI02: "자기소개서 2",
  SI03: "자기소개서 3",
};
export const assessmentNames: Record<AssessmentState, string> = {
  candidate: "다음 단계 후보",
  hold: "보류",
  exclude: "제외 후보",
};
// 순위를 막는 이유(rank_eligibility.blockers)
export function blockerText(b: string) {
  const [code, item] = b.split(":");
  const name = item ? itemNames[item as Item] || item : "";
  return (
    {
      GATE_PENDING: "필수요건 확인 전",
      EXCLUDED_INELIGIBLE: "선발 대상 제외",
      UNSCORED: `${name} 미채점`,
      RECONFIRM: `${name} 재확인 필요`,
      QUANT_PENDING: "자격 확인 대기",
      BONUS_UNCONFIRMED: "가점 미확인",
    }[code] || b
  );
}
export const queueTotal = (q: Queue) => q.gate + q.quant + q.l4 + q.l3_state;
export function queueText(q: Queue) {
  return [
    q.gate && `필수요건 ${q.gate}`,
    q.quant && `자격 ${q.quant}`,
    q.l4 && `근거 연결 ${q.l4}`,
    q.l3_state && `수행 주체 ${q.l3_state}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
// 판정 대상 키. 백엔드 results.target_of()와 같은 규칙.
export const targetKey = {
  review: (evidenceId: string, requirementId: string) =>
    `review:${evidenceId}:${requirementId}`,
  state: (evidenceId: string) => `state:${evidenceId}`,
  gate: () => "gate",
  quant: (itemId: string) => `quant:${itemId}`,
  score: (item: Item) => `score:${item}`,
  bonus: () => "bonus",
};
export const isOpen = (d?: DecisionState) =>
  !!d && (d.decision === "PENDING" || d.decision === "HOLD");
export function points(n: number | null | undefined, max?: number) {
  if (n === null || n === undefined) return "—";
  return max !== undefined ? `${n} / ${max}` : String(n);
}
export function when(value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "";
  const d = new Date(typeof value === "number" ? value * 1000 : value);
  return d.toLocaleString("ko-KR", {
    timeZone: "Asia/Seoul",
    dateStyle: "short",
    timeStyle: "short",
  });
}
export function newRequestId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "req-" +
        Date.now().toString(36) +
        "-" +
        Math.random().toString(36).slice(2, 12);
}
