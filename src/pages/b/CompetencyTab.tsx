// 지원자 상세 > 역량: 자기소개서 승인 구절 기반 AI 미검토 제안(5개 역량).
// 연결·인용 검증은 B(서버 competency-results), 레이더·검토 저장은 해림 화면이 이 자리를 이어받는다.
// 점수 없음(null)은 0점이 아니며, 총점·순위·평균을 만들지 않는다.
import { useEffect, useRef, useState, type ReactNode } from "react";
import Lines, { Items } from "./Lines";
import CompetencyRadar from './CompetencyRadar';
import useRefreshOnFocus from './useRefreshOnFocus';
import './scoring-overview.css';
import { getCompetencyResults, type CompetencyItem, type CompetencyResults } from "./resultsApi";

export const competencyStatusNames: Record<CompetencyItem["status"], string> = {
  EVALUABLE: "수준 제안",
  INSUFFICIENT: "근거 부족",
  INTERPRETATION_REQUIRED: "담당자 해석 필요",
  PROCESSING_REQUIRED: "시스템 처리 확인 필요",
};
export const flagNames: Record<string, string> = {
  PLAN_OR_MOTIVATION: "각오·지원 동기 문장이 근거에 포함됨",
  DUPLICATE_CITATION: "같은 인용 중복",
  SAME_CITATIONS_AS_OTHER_AXIS: "다른 역량과 같은 인용 묶음",
};

export function levelText(i: CompetencyItem, levelsVisible: boolean) {
  if (i.stale) return "근거 변경 · 다시 분석 필요";
  if (i.status !== "EVALUABLE") return "점수 없음";
  if (!levelsVisible) return "수준 비공개";
  return i.level ? `${i.level}단계` : "점수 없음";
}

export function CompetencyView({ data, summary }: { data: CompetencyResults; summary?: ReactNode }) {
  const [selected,setSelected] = useState<string|null>(null);
  const panels = useRef<Record<string,HTMLDetailsElement|null>>({});
  const choose = (id:string) => { setSelected(id); panels.current[id]?.scrollIntoView({behavior:'smooth',block:'nearest'}); };
  if (!data.available)
    return (
      <>
        {summary}
        <p className="b-note">
          <Lines text={data.message || ""} />
        </p>
      </>
    );
  const items = data.items || [];
  return (
    <>
      <p className="notice b-wait-notice" role="status">
        <Lines
          lead={<strong>{data.label}</strong>}
          text={
            "승인된 자기소개서 구절만으로 만든 제안입니다. 서류 총점·순위에 합산하지 않습니다." +
            (data.data_source === "stored_demo" ? " 합성 지원자 저장 시연 데이터입니다." : "")
          }
        />
      </p>
      {data.stale && (
        <p className="error" role="alert">
          <Lines
            text={
              data.run_changed
                ? "평가 데이터가 바뀌어 이 제안은 오래된 결과입니다. 인용과 서술을 표시하지 않습니다. 다시 분석해 주세요."
                : "일부 근거가 바뀌거나 표시 승인이 풀려 해당 역량의 인용과 서술을 내렸습니다. 다시 분석해 주세요."
            }
          />
        </p>
      )}
      <div className={summary ? 'b-scoring-grid' : ''}>{summary}<CompetencyRadar items={items} visible={data.levels_visible} onSelect={choose}/></div>
      <h3>역량별 근거와 확인 사항</h3>
      <ul className="b-comp-list" aria-label="역량별 제안">
        {items.map((i) => (
          <li key={i.axis_id}>
            <details ref={el=>{panels.current[i.axis_id]=el;}} open={selected===i.axis_id} onToggle={e=>{if(e.currentTarget.open && selected!==i.axis_id)setSelected(i.axis_id);}}>
              <summary className="row between">
                <strong>{i.axis_name}</strong>
                <span className="row b-tags">
                  {i.needs_review && <span className="b-chip wait">확인 필요</span>}
                  <span className={"b-chip " + (i.status === "EVALUABLE" && !i.stale ? "ok" : "off")}>
                    {competencyStatusNames[i.status]}
                  </span>
                  <span className="b-comp-level">{levelText(i, data.levels_visible)}</span>
                </span>
              </summary>
              <div className="b-comp-body">
                {i.review_flags.length > 0 && (
                  <p className="b-wait-text"><Items items={i.review_flags.map((f) => flagNames[f] || f)} /></p>
                )}
                {i.citations.length > 0 && (
                  <ol className="b-evidence">
                    {i.citations.map((c) => (
                      <li key={c.evidence_id}>
                        <blockquote className={"b-quote" + (c.plan_like ? " pending" : "")}>{c.quote}</blockquote>
                        {c.plan_like && <small className="b-wait-text">실제 수행이 아닌 각오·동기·일반론으로 보입니다.</small>}
                      </li>
                    ))}
                  </ol>
                )}
                {i.action && (
                  <p>
                    <b>본인 행동</b> {i.action}
                  </p>
                )}
                {i.reason && (
                  <div className="b-reason-box">
                    <h4>판단 이유</h4>
                    <p>{i.reason}</p>
                  </div>
                )}
              </div>
            </details>
          </li>
        ))}
      </ul>
      {data.meta && (
        <p className="b-note">
          기준 {data.meta.criteria_version} · 모델 {data.meta.model} · 프롬프트 {data.meta.prompt_version}
          {data.meta.output_revision ? ` · 수정본 ${data.meta.output_revision}` : ""}
        </p>
      )}
    </>
  );
}

export default function CompetencyTab({ jobId, candidateId, summary }: { jobId: string; candidateId: string; summary?: ReactNode }) {
  const [data, setData] = useState<CompetencyResults | null>(null),
    [error, setError] = useState("");
  const generation = useRef(0);
  const load=()=>{const seq=++generation.current; getCompetencyResults(jobId,candidateId).then(v=>{if(seq===generation.current){setData(v);setError('');}}).catch(e=>{if(seq===generation.current)setError(e.message);});};
  useEffect(() => {
    setData(null);
    setError("");
    load();
    return ()=>{generation.current++;};
  }, [jobId, candidateId]);
  useRefreshOnFocus(load);
  if (error)
    return (
      <p className="error" role="alert">
        <Lines text={error} />
      </p>
    );
  if (!data) return <p role="status">역량 분석 결과를 불러오는 중…</p>;
  return (
    <section className="b-block" aria-label="역량">
      <button className="quiet" onClick={load}>역량 결과 새로고침</button>
      <CompetencyView data={data} summary={summary} />
    </section>
  );
}
