// 파트 B API 호출. 공통 api()·send()를 그대로 써서 세션 만료·오류 처리를 공유한다.
// 기관 ID는 보내지 않는다. 서버가 공고에 연결된 값을 쓴다.
import { api, send } from "../../api";
import type {
  ApplicantList,
  ApplicantDetail,
  AssessmentState,
  AssessmentView,
  DecisionKind,
  HistoryRow,
  ReviewInboxItem,
  ScoringConfig,
} from "./types";

const enc = encodeURIComponent;
const base = (jobId: string) => `/jobs/${enc(jobId)}`;
const cand = (jobId: string, cid: string) =>
  `${base(jobId)}/applicants/${enc(cid)}`;

export type EvaluationLink = {
  linked: boolean;
  tenant_id: string | null;
  posting_id: string | null;
  source: "binding" | "web" | null;
  target_tenant: string | null;
  can_link: boolean;
  suggested_posting: string | null;
  demo: boolean;
};
export const getEvaluationLink = (jobId: string) =>
  api<EvaluationLink>(`${base(jobId)}/evaluation-link`);
// 웹 공고 ↔ 평가 서버 공고 연결. 기관 ID는 서버가 기관 설정에서 정한다(보내지 않음).
export const linkEvaluation = (jobId: string, posting_id: string) =>
  api<{ linked: boolean; tenant_id: string; posting_id: string }>(
    `${base(jobId)}/evaluation-link`,
    send("POST", { posting_id }),
  );
export const getApplicants = (jobId: string) =>
  api<ApplicantList>(`${base(jobId)}/applicants`);
export const getApplicant = (jobId: string, cid: string) =>
  api<ApplicantDetail>(cand(jobId, cid));
export const getScoringConfig = (jobId: string) =>
  api<ScoringConfig>(`${base(jobId)}/scoring-config`);

export type DecisionBody = {
  kind: DecisionKind;
  decision: string;
  reason: string;
  expected_revision: number;
  request_id: string;
  evidence_id?: string;
  requirement_id?: string;
  item_id?: string;
  elements?: {
    element_id: string;
    points: number;
    cited: string[];
    no_content_reason?: string | null;
  }[];
  items?: string[];
};
export const postDecision = (jobId: string, cid: string, body: DecisionBody) =>
  api<ApplicantDetail & { saved?: { target: string; revision: number } }>(
    `${cand(jobId, cid)}/decisions`,
    send("POST", body),
  );
export const getDecisionHistory = (jobId: string, cid: string, target: string) =>
  api<HistoryRow[]>(`${cand(jobId, cid)}/decisions?target=${enc(target)}`);

export const getAssessments = (jobId: string, cid: string) =>
  api<AssessmentView[]>(`${cand(jobId, cid)}/assessments`);
export const saveAssessment = (
  jobId: string,
  cid: string,
  body: { state: AssessmentState; reason: string; expected_revision: number },
) => api<AssessmentView>(`${cand(jobId, cid)}/assessments`, send("POST", body));

export const getReviews = (jobId?: string) =>
  api<{ items: ReviewInboxItem[]; jobs: { id: string; title: string }[] }>(
    "/reviews" + (jobId ? "?job_id=" + enc(jobId) : ""),
  );

// 역량 분석 결과(AI 미검토 제안). 인용은 서버가 지금 평가 데이터의 승인 구절로 바꿔 준다. 총점·순위에 합산하지 않는다.
export type CompetencyStatus = "EVALUABLE" | "INSUFFICIENT" | "INTERPRETATION_REQUIRED" | "PROCESSING_REQUIRED";
export type CompetencyFlag = "PLAN_OR_MOTIVATION" | "DUPLICATE_CITATION" | "SAME_CITATIONS_AS_OTHER_AXIS";
export type CompetencyItem = {
  axis_id: string;
  axis_name: string;
  status: CompetencyStatus;
  level: 1 | 2 | 3 | null;
  stale: boolean;
  broken_citations: number;
  citations: { evidence_id: string; quote: string; unit: string | null; plan_like: boolean }[];
  action: string;
  reason: string;
  missing: string;
  question: string;
  review_flags: CompetencyFlag[];
  needs_review: boolean;
};
export type CompetencyResults = {
  candidate_id: string;
  available: boolean;
  /** 결과 버전 ID(결과 파일 내용 해시). 교체되면 바뀐다. 역량 검토는 이 값과 함께 저장해 버전이 다르면 다시 확인. */
  result_id?: string;
  data_source: "stored_demo" | "file" | null;
  label: string;
  included_in_total: false;
  levels_visible: boolean;
  message?: string;
  stale?: boolean;
  run_changed?: boolean;
  items?: CompetencyItem[];
  meta?: { criteria_version: string; prompt_version: string; output_revision?: string | null; model: string; created: number };
};
export const getCompetencyResults = (jobId: string, cid: string) =>
  api<CompetencyResults>(`${cand(jobId, cid)}/competency-results`);
