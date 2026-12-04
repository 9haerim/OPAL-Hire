import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ApiError } from "../../api";
import DecisionControl, { DecisionChip } from "./ReviewItem";
import { submitDecision, reviewerLabel, canSubmit, type Draft } from "./reviewLogic";
import type { ApplicantDetail, DecisionState } from "./types";

const pending: DecisionState = {
  decision: "PENDING",
  revision: 0,
  reason: null,
  reviewer_name: null,
  decided_at: null,
};
const draft = (over: Partial<Draft> = {}): Draft => ({
  decision: "CONFIRM_INELIGIBLE",
  reason: "자격 취득 후 경력 부족",
  requestId: "req-1",
  ...over,
});
const detail = { candidate_id: "R004" } as ApplicantDetail;

describe("판정 화면", () => {
  it("R004 필수요건: 미충족 확인·적격으로 정정 선택지, 합격·불합격 없음", () => {
    const html = renderToStaticMarkup(
      <DecisionControl
        jobId="job"
        candidateId="R004"
        kind="gate"
        target="gate"
        body={{}}
        state={pending}
        canDecide
        options={[
          ["CONFIRM_INELIGIBLE", "미충족 확인"],
          ["CONFIRM_ELIGIBLE", "적격으로 정정"],
          ["HOLD", "보류"],
        ]}
        onSaved={() => {}}
        onStale={() => {}}
      />,
    );
    expect(html).toContain("판정 대기");
    expect(html).toContain("판정하기");
    expect(html).not.toMatch(/합격|불합격/);
  });
  it("권한이 없으면 판정 버튼 없음", () => {
    const html = renderToStaticMarkup(
      <DecisionControl
        jobId="job"
        candidateId="R004"
        kind="gate"
        target="gate"
        body={{}}
        state={pending}
        canDecide={false}
        onSaved={() => {}}
        onStale={() => {}}
      />,
    );
    expect(html).not.toContain("판정하기");
  });
  it("판정 표시: 제외 계열은 회색, 대기·보류는 강조", () => {
    expect(renderToStaticMarkup(<DecisionChip kind="state_review" state={{ ...pending, decision: "NOT_SELF", revision: 1 }} />)).toContain("off");
    expect(renderToStaticMarkup(<DecisionChip kind="review" state={{ ...pending, decision: "HOLD", revision: 1 }} />)).toContain("wait");
  });
});

describe("판정 저장", () => {
  it("판정·사유가 있어야 저장, PENDING은 사람 판정이 아님", () => {
    expect(canSubmit(draft())).toBe(true);
    expect(canSubmit(draft({ reason: "  " }))).toBe(false);
    expect(canSubmit(draft({ decision: "PENDING" }))).toBe(false);
  });
  it("기관 ID 없이 판정 유형·대상·revision·요청 번호를 보낸다", async () => {
    const post = vi.fn().mockResolvedValue(detail);
    const res = await submitDecision("job", "R004", { kind: "gate", expected_revision: 0 }, draft(), post);
    expect(res.ok).toBe(true);
    const body = post.mock.calls[0][2];
    expect(body).toEqual({
      kind: "gate",
      expected_revision: 0,
      decision: "CONFIRM_INELIGIBLE",
      reason: "자격 취득 후 경력 부족",
      request_id: "req-1",
    });
    expect(body).not.toHaveProperty("tenant_id");
  });
  it("실패 후 재시도도 같은 요청 번호(중복 저장 방지)", async () => {
    const post = vi.fn().mockRejectedValueOnce(new ApiError(503, "연결 실패")).mockResolvedValue(detail);
    const d = draft();
    await submitDecision("job", "R004", { kind: "gate", expected_revision: 0 }, d, post);
    await submitDecision("job", "R004", { kind: "gate", expected_revision: 0 }, d, post);
    expect(post.mock.calls[0][2].request_id).toBe(post.mock.calls[1][2].request_id);
  });
  it("409는 최신 내용 재조회 신호, 400은 서버 문구를 보여 주고 작성 내용 유지", async () => {
    const conflict = await submitDecision("job", "R004", { kind: "gate", expected_revision: 0 }, draft(),
      vi.fn().mockRejectedValue(new ApiError(409, "다른 담당자가 같은 항목을 먼저 저장했습니다.")));
    expect(conflict).toMatchObject({ ok: false, stale: true });
    const bad = await submitDecision("job", "R004", { kind: "gate", expected_revision: 1 }, draft(),
      vi.fn().mockRejectedValue(new ApiError(400, "판정 형식이 맞지 않아 저장하지 않았습니다")));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.message).toContain("작성한 내용은 그대로");
  });
  it("세션 만료(401) 안내", async () => {
    const res = await submitDecision("job", "R004", { kind: "gate", expected_revision: 0 }, draft(),
      vi.fn().mockRejectedValue(new ApiError(401, "로그인이 필요합니다.")));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.message).toContain("다시 로그인");
  });
  it("처리자 표시: 시스템 대기 / 탈퇴한 담당자", () => {
    expect(reviewerLabel({ reviewer_name: null, revision: 0 })).toBe("시스템");
    expect(reviewerLabel({ reviewer_name: null, revision: 2 })).toBe("탈퇴한 담당자");
    expect(reviewerLabel({ reviewer_name: "테스트 검토자", revision: 1 })).toBe("테스트 검토자");
  });
  it("판정은 저장됐지만 평가 갱신 실패: 저장됨으로 안내하고 다시 불러오기", async () => {
    const res = await submitDecision("job", "R004", { kind: "gate", expected_revision: 0 }, draft(),
      vi.fn().mockResolvedValue({ saved: { target: "gate", revision: 1 }, evaluation_pending: true, message: "판정은 저장했습니다." }));
    expect(res).toMatchObject({ ok: false, saved: true, stale: true });
  });
});
