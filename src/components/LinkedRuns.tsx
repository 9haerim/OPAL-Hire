import { useEffect, useState } from "react";
import { api } from "../api";

type Item = { application_id: string; alias: string; link_status: string; run_id: string | null };
const names: Record<string, string> = { UNMAPPED: "연결 대기", REGISTERED: "실행 연결됨", NOT_REGISTERED: "등록 확인 필요", AMBIGUOUS: "실행 지정 필요" };

export default function LinkedRuns({ jobId }: { jobId: string }) {
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [request, setRequest] = useState(0);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    setItems([]); setError(""); setLoading(true);
    api<{ items: Item[] }>(`/jobs/${jobId}/internal-service/runs`, { signal: controller.signal, timeoutMs: 25000 })
      .then(data => { if (!controller.signal.aborted) setItems(data.items); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [jobId, request]);
  return <section className="section">
    <div className="toolbar"><h3>기존 분석 실행</h3><span className="spacer" />
      <button disabled={loading} onClick={() => setRequest(n => n + 1)}>연결된 실행 조회</button></div>
    {loading && <p role="status">실행 정보 확인 중…</p>}
    {error && <p role="alert" className="error">{error}</p>}
    {!!items.length && <div className="table-scroll"><table><thead><tr><th>지원자</th><th>연결 상태</th><th>실행 ID</th></tr></thead>
      <tbody>{items.map(item => <tr key={item.application_id}><td>{item.alias}</td>
        <td>{names[item.link_status] || "확인 필요"}</td><td>{item.run_id || "—"}</td></tr>)}</tbody></table>
      <p>실행 연결 정보입니다. 분석 진행 상태와 결과 가져오기는 별도 연동이 필요합니다.</p>
    </div>}
    {request > 0 && !loading && !error && !items.length && <p>등록된 이력서가 없습니다.</p>}
  </section>;
}
