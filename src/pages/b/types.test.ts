import { describe, it, expect } from "vitest";
import { blockerText, decisionName, isOpen, points, queueText, queueTotal, targetKey } from "./types";

describe("표시 규칙", () => {
  it("미채점·미확인 점수는 0이 아니라 —", () => {
    expect(points(null, 20)).toBe("—");
    expect(points(0, 20)).toBe("0 / 20");
  });
  it("순위 보류 이유를 한국어로", () => {
    expect(blockerText("UNSCORED:EXP")).toBe("경험·경력기술서 미채점");
    expect(blockerText("RECONFIRM:EXP")).toBe("경험·경력기술서 재확인 필요");
    expect(blockerText("GATE_PENDING")).toBe("필수요건 확인 전");
  });
  it("대기열 합계와 문구", () => {
    const q = { gate: 0, quant: 0, l4: 16, l3_state: 3 };
    expect(queueTotal(q)).toBe(19);
    expect(queueText(q)).toBe("근거 연결 16 · 수행 주체 3");
  });
  it("판정 대상 키는 백엔드와 같은 규칙", () => {
    expect(targetKey.review("ev-1", "duties-01")).toBe("review:ev-1:duties-01");
    expect(targetKey.state("ev-1")).toBe("state:ev-1");
    expect(targetKey.score("SI")).toBe("score:SI");
  });
  it("판정 이름과 열린 판정", () => {
    expect(decisionName("gate", "PENDING")).toBe("판정 대기");
    expect(decisionName("gate", "CONFIRM_INELIGIBLE")).toBe("미충족 확인");
    expect(isOpen({ decision: "HOLD", revision: 2, reason: "x", reviewer_name: null, decided_at: null })).toBe(true);
    expect(isOpen({ decision: "SELF", revision: 1, reason: "x", reviewer_name: null, decided_at: null })).toBe(false);
  });
});
