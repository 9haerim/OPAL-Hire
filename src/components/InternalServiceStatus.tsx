import { useEffect, useRef, useState } from "react";
import { api } from "../api";

type Status = { connected: boolean; binding_ready: boolean; message: string };
type Item = { application_id: string; alias: string; state: "UNMAPPED" | "REGISTERED" | "NOT_REGISTERED" | "AMBIGUOUS" };
const labels = { UNMAPPED: "문서 연결 대기", REGISTERED: "기존 실행에 등록됨", NOT_REGISTERED: "문서·실행 등록 확인 필요", AMBIGUOUS: "실행이 여러 개입니다. 연결할 실행 지정 필요" };

// Documents의 계정·공고별 key로 상태 분리. 사용자 요청 시에만 내부 서버 점검.
export default function InternalServiceStatus({ jobId, selected }: { jobId: string; selected: string[] }) {
  const [message, setMessage] = useState("새 PDF 분석 연결 대기");
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const selection = selected.join(",");
  useEffect(() => { generation.current++; setItems([]); setBusy(false); }, [selection]);
  useEffect(() => () => { generation.current++; }, []);

  async function check(documents: boolean) {
    const ticket = ++generation.current;
    setBusy(true); setItems([]);
    try {
      if (documents) {
        const data = await api<{ message: string; items: Item[] }>(`/jobs/${jobId}/internal-service/preflight`, {
          method: "POST", body: JSON.stringify({ application_ids: selected }), timeoutMs: 70000,
        });
        if (ticket === generation.current) { setItems(data.items); setMessage(data.message); }
      } else {
        const data = await api<Status>(`/jobs/${jobId}/internal-service`, { timeoutMs: 70000 });
        if (ticket === generation.current) setMessage(data.message);
      }
    } catch (error) {
      if (ticket === generation.current) setMessage(error instanceof Error ? error.message : "연결 확인에 실패했습니다.");
    } finally {
      if (ticket === generation.current) setBusy(false);
    }
  }
  return <section aria-label="내부 서비스 연결">
    <div className="toolbar">
      <button disabled={busy} onClick={() => check(false)}>연결 확인</button>
      <button disabled={busy || !selected.length} onClick={() => check(true)}>선택 문서 연결 확인</button>
    </div>
    <p role="status">{busy ? "확인 중…" : message}</p>
    {!!items.length && <ul>{items.map(item => <li key={item.application_id}>{item.alias} · {labels[item.state]}</li>)}</ul>}
  </section>;
}
