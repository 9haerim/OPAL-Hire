import { describe, it, expect } from "vitest";
import { clearDrafts, hasUnsavedDrafts, registerDrafts } from "./drafts";
import { roleNames, toLocalInput } from "./tenantApi";

describe("기관 관리 화면 규칙", () => {
  it("기관 전환·소속 해제 시 임시 입력 초기화", () => {
    const m = registerDrafts(new Map<string, string>());
    m.set("job|R004|gate", "작성 중 사유");
    expect(hasUnsavedDrafts()).toBe(true);
    clearDrafts();
    expect(hasUnsavedDrafts()).toBe(false);
  });
  it("기관 역할 이름은 공고 역할과 겹치지 않는다", () => {
    expect(Object.values(roleNames)).not.toContain("공고 관리자");
    expect(roleNames.guest).toBe("외부 담당자");
  });
  it("접근 종료 시각은 한국 시간으로 입력칸에 채운다", () => {
    expect(toLocalInput(Date.UTC(2026, 11, 1, 0, 0) / 1000)).toBe("2026-12-01T09:00");
  });
});
