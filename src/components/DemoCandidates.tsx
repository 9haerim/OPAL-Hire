import { useEffect, useRef, useState } from "react";
import { api } from "../api";

type Candidate = {
  application_id: string;
  alias: string;
  candidate_id: string;
  document_id: string;
  run_id: string;
};

// 관리자용 연결 확인. 점수/판정은 B의 결과 API에서 별도로 조회.
export default function DemoCandidates({ jobId }: { jobId: string }) {
  const [items, setItems] = useState<Candidate[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    setItems([]); setError(""); setLoaded(false); setBusy(false);
    return () => active.current?.abort();
  }, [jobId]);

  async function load() {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true); setError(""); setItems([]); setLoaded(false);
    try {
      const data = await api<{ items: Candidate[] }>(`/jobs/${jobId}/internal-service/demo-candidates`, {
        signal: controller.signal, timeoutMs: 70000,
      });
      if (!controller.signal.aborted) { setItems(data.items); setLoaded(true); }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "조회에 실패했습니다.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="section" aria-label="시연 지원자 연결">
    <div className="toolbar"><h3>시연 지원자 연결</h3><span className="spacer" />
      <button disabled={busy} onClick={load}>{busy ? "확인 중…" : "기존 12건 연결 확인"}</button></div>
    <p>기분석된 합성 지원서의 연결 정보입니다. PDF 업로드 없이 조회합니다.</p>
    {error && <p role="alert" className="error">{error}</p>}
    {loaded && <>
      <p role="status">내부 API에서 {items.length}건의 기관·공고·문서·실행 연결을 확인했습니다.</p>
      <div className="table-scroll"><table>
        <thead><tr><th>가명 번호</th><th>내부 지원자 ID</th><th>문서 ID</th><th>실행 ID</th></tr></thead>
        <tbody>{items.map(item => <tr key={item.application_id}><td>{item.alias}</td>
          <td>{item.candidate_id}</td><td>{item.document_id}</td><td>{item.run_id}</td></tr>)}</tbody>
      </table></div>
    </>}
  </section>;
}
