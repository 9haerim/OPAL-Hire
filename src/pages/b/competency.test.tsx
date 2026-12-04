import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CompetencyView, levelText } from "./CompetencyTab";
import type { CompetencyItem, CompetencyResults } from "./resultsApi";
import CompetencyRadar from './CompetencyRadar';

const item = (over: Partial<CompetencyItem> = {}): CompetencyItem => ({
  axis_id: "learning",
  axis_name: "학습·적응",
  status: "EVALUABLE",
  level: 3,
  stale: false,
  broken_citations: 0,
  citations: [{ evidence_id: "ev-1", quote: "자료를 관리하고 싶습니다.", unit: "SI03", plan_like: true }],
  action: "",
  reason: "",
  missing: "",
  question: "",
  review_flags: ["PLAN_OR_MOTIVATION"],
  needs_review: true,
  ...over,
});
const data = (items: CompetencyItem[], over: Partial<CompetencyResults> = {}): CompetencyResults => ({
  candidate_id: "R009",
  available: true,
  data_source: "stored_demo",
  label: "AI 미검토 제안",
  included_in_total: false,
  levels_visible: true,
  items,
  ...over,
});

describe("역량 제안 화면", () => {
  it('레이더는 비공개 수준을 노출하지 않고 미평가를 0단계로 만들지 않는다',()=>{
    const html=renderToStaticMarkup(<CompetencyRadar items={[item()]} visible={false} onSelect={()=>{}}/>);
    expect(html).toContain('비공개');
    expect(html).not.toContain('3단계 ·');
    expect(html).not.toContain('0단계');
    const missing=renderToStaticMarkup(<CompetencyRadar items={[item({level:null,status:'INSUFFICIENT'})]} visible={true} onSelect={()=>{}}/>);
    expect(missing).toContain('미평가');
    expect(missing).not.toContain('0단계');
  });
  it("점수 없음은 0점이 아니고, 비공개·오래된 결과를 구분한다", () => {
    expect(levelText(item({ status: "INSUFFICIENT", level: null }), true)).toBe("점수 없음");
    expect(levelText(item(), false)).toBe("수준 비공개");
    expect(levelText(item({ stale: true, level: null }), true)).toContain("다시 분석");
    expect(levelText(item(), true)).toBe("3단계");
  });
  it("AI 미검토 제안·총점 미합산 안내와 각오 문장 표시", () => {
    const html = renderToStaticMarkup(<CompetencyView data={data([item()])} />);
    expect(html).toContain("AI 미검토 제안");
    expect(html).toContain("합산하지 않습니다");
    expect(html).toContain("각오·지원 동기 문장");
    expect(html).not.toMatch(/총점 \d|평균/);
  });
  it("근거가 바뀌면 경고, 결과가 없으면 안내 문구", () => {
    expect(renderToStaticMarkup(<CompetencyView data={data([item({ stale: true, citations: [] })], { stale: true })} />)).toContain("다시 분석");
    expect(renderToStaticMarkup(<CompetencyView data={data([], { available: false, message: "결과가 아직 없습니다." })} />)).toContain("결과가 아직 없습니다.");
  });
});

describe("역량 화면 문구·색 정리 (팀 문구 수정안)", () => {
  it("판단 이유는 상자로 보이고, 추가 질문·부족한 정보 문구는 보이지 않는다", () => {
    const html = renderToStaticMarkup(
      <CompetencyView data={data([item({ reason: "근거 문장으로 확인됨", missing: "이해 확인", question: "어떻게 확인했나요?" })])} />,
    );
    expect(html).toContain("b-reason-box");
    expect(html).toContain("판단 이유");
    expect(html).not.toMatch(/제안 사유|추가 질문|부족한 정보|어떻게 확인했나요/);
  });
  it("레이더: 항목 버튼·범례가 상태색을 쓰고 긴 안내 문구는 없다", () => {
    const html = renderToStaticMarkup(
      <CompetencyRadar
        visible
        onSelect={() => {}}
        items={[item({ axis_id: "learning", status: "INSUFFICIENT", level: null, needs_review: false }), item({ axis_id: "problem_solving", needs_review: false }), item({ axis_id: "communication", status: "INTERPRETATION_REQUIRED", level: null, needs_review: true })]}
      />,
    );
    expect(html).toContain("항목을 눌러 근거 확인");
    expect(html).toMatch(/b-radar-choice missing/);
    expect(html).toMatch(/b-radar-choice ok/);
    expect(html).toMatch(/b-radar-choice wait/);
    expect(html).toContain("b-radar-legend");
    expect(html).not.toMatch(/선으로 연결하지 않습니다|합산하지 않습니다/);
  });
});
