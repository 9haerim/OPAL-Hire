import { useEffect, useState } from "react";
import { api } from "../api";

type Element = { id: string; label: string; levels: number[]; criteria: string };
type Criteria = {
  criteria_version: string;
  rubric: { source: string; sections: Record<string, { label: string; max: number; elements: Element[] }> };
  scoring_model: { rule: string; reconfirm: string };
  open_issues: { id: string; rule: string; current: string; status: string }[];
};

export default function SuppliedCriteria({ jobId }: { jobId: string }) {
  const [data, setData] = useState<Criteria | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setData(null); setError("");
    api<Criteria>(`/jobs/${jobId}/scoring-config`, { signal: controller.signal, timeoutMs: 35000 })
      .then(result => { if (!controller.signal.aborted) setData({...result, criteria_version: result.criteria_version || (result.rubric as Criteria['rubric'] & {rubric_version?:string}).rubric_version || '기준 버전 확인 필요'}); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [jobId, reload]);
  return <section>
    <div className="toolbar"><h2>평가 기준</h2><span className="spacer" />
      <button disabled={loading} onClick={() => setReload(n => n + 1)}>다시 불러오기</button></div>
    {loading && <p role="status">평가 기준 확인 중…</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {data && <>
      <p>기준 버전 · {data.criteria_version}</p>
      <p>{data.rubric.source}</p>
      {Object.entries(data.rubric.sections).map(([id, section]) => <section className="section" key={id}>
        <h3>{section.label} · {section.max}점</h3>
        <div className="table-scroll"><table><thead><tr><th>평가 요소</th><th>등급별 점수</th><th>판단 기준</th></tr></thead>
          <tbody>{section.elements.map(element => <tr key={element.id}>
            <td>{element.label}</td><td>{element.levels.join(" · ")}</td><td>{element.criteria}</td>
          </tr>)}</tbody></table></div>
      </section>)}
      <section className="section"><h3>채점 방식</h3><p>{data.scoring_model.rule}</p><p>{data.scoring_model.reconfirm}</p></section>
      {!!data.open_issues.length && <section className="section"><h3>잠정 기준</h3>
        <div className="table-scroll"><table><thead><tr><th>항목</th><th>현재 기준</th><th>확인 사항</th></tr></thead>
          <tbody>{data.open_issues.map(issue => <tr key={issue.id}><td>{issue.rule}</td><td>{issue.current}</td><td>{issue.status}</td></tr>)}</tbody>
        </table></div></section>}
    </>}
  </section>;
}
