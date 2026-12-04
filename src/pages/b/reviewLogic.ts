// 판정 저장 흐름. 화면(DecisionControl·채점·가점)과 분리해 테스트할 수 있게 둔다.
import type { ApiError } from "../../api";
import { postDecision, type DecisionBody } from "./resultsApi";
import type { ApplicantDetail, DecisionState } from "./types";

export type Draft = { decision: string; reason: string; requestId: string };
export type SubmitOutcome =
  | { ok: true; detail: ApplicantDetail }
  | { ok: false; message: string; stale: boolean; saved?: boolean };

export function canSubmit(draft: Draft) {
  return !!draft.decision && draft.decision !== "PENDING" && !!draft.reason.trim();
}

// 실패 후 다시 저장해도 같은 request_id를 보내므로 서버에서 한 번만 저장된다.
export async function submitDecision(
  jobId: string,
  candidateId: string,
  body: Omit<DecisionBody, "reason" | "decision" | "request_id">,
  draft: Draft,
  post: typeof postDecision = postDecision,
): Promise<SubmitOutcome> {
  if (!canSubmit(draft))
    return { ok: false, message: "판정과 사유를 입력해 주세요.", stale: false };
  try {
    const detail = await post(jobId, candidateId, {
      ...body,
      decision: draft.decision,
      reason: draft.reason.trim(),
      request_id: draft.requestId,
    });
    // 판정은 저장됐지만 평가 갱신만 실패(합의 ⑨). 같은 요청 번호로 다시 보내면 저장 없이 다시 계산한다.
    const pending = detail as unknown as { evaluation_pending?: boolean; message?: string };
    if (pending.evaluation_pending)
      return { ok: false, saved: true, stale: true, message: pending.message || "판정은 저장했습니다. 평가 갱신에 실패했습니다." };
    return { ok: true, detail };
  } catch (err) {
    const status = (err as ApiError).status;
    return {
      ok: false,
      stale: status === 409,
      message:
        status === 401
          ? "세션이 만료되어 저장하지 못했습니다. 다시 로그인하면 작성한 사유가 이 화면에 남아 있습니다."
          : (err as Error).message + " 작성한 내용은 그대로 남아 있습니다.",
    };
  }
}

// 판정 처리자 표시. 탈퇴로 계정이 지워졌으면 이름 대신 안내 문구.
export function reviewerLabel(d: Pick<DecisionState, "reviewer_name" | "revision">) {
  if (d.revision === 0) return "시스템";
  return d.reviewer_name || "탈퇴한 담당자";
}
