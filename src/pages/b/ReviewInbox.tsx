// 확인할 사항: 내 공고의 지원자별 대기열(필수요건·자격·근거 연결·수행 주체)과 채점 재확인.
// 처리는 지원자 상세의 '확인할 항목' 탭에서 한다(같은 판정 화면을 한 곳에서만 유지).
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ClipboardCheck, RefreshCw } from "lucide-react";
import { getReviews } from "./resultsApi";
import Lines from "./Lines";
import useRefreshOnFocus from "./useRefreshOnFocus";
import { blockerText, evalStateNames, queueText, queueTotal, type ReviewInboxItem } from "./types";
import "./results.css";

export default function ReviewInbox() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<{ items: ReviewInboxItem[]; jobs: { id: string; title: string }[] } | null>(null),
    [error, setError] = useState("");
  const job = params.get("job") || "",
    kind = params.get("kind") || "all",
    cand = params.get("cand") || "";
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace: true });
  };
  const load = () =>
    getReviews()
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  useRefreshOnFocus(load);

  const visible = useMemo(
    () =>
      (data?.items || []).filter(
        (i) =>
          (!job || i.job_id === job) &&
          i.candidate_id.toLowerCase().includes(cand.trim().toLowerCase()) &&
          (kind === "all" ||
            (kind === "gate" && i.review_queue.gate > 0) ||
            (kind === "quant" && i.review_queue.quant > 0) ||
            (kind === "evidence" && i.review_queue.l4 + i.review_queue.l3_state > 0) ||
            (kind === "reconfirm" && i.blockers.some((b) => b.startsWith("RECONFIRM")))),
      ),
    [data, job, kind, cand],
  );
  const total = (data?.items || []).reduce((n, i) => n + queueTotal(i.review_queue), 0);

  return (
    <div className="b-scope">
      <div className="pagehead">
        <div className="row between wrap">
          <h1>확인할 사항</h1>
          <button className="quiet" onClick={load} aria-label="확인할 사항 새로고침">
            <RefreshCw size={16} />
            새로고침
          </button>
        </div>
        <p className="muted">
          <Lines
            text={"담당자 판단이 필요한 항목입니다. 처리 전까지 평가는 잠정으로 표시됩니다." + (data ? ` 처리 필요 ${total}건 · 지원자 ${data.items.length}명.` : "")}
          />
        </p>
      </div>
      {error && (
        <div className="error" role="alert">
          <Lines text={error} /> <button onClick={load}>다시 불러오기</button>
        </div>
      )}
      <div className="toolbar b-toolbar">
        <select aria-label="공고" value={job} onChange={(e) => set({ job: e.target.value })}>
          <option value="">전체 공고</option>
          {data?.jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.title}
            </option>
          ))}
        </select>
        <select aria-label="항목 종류" value={kind} onChange={(e) => set({ kind: e.target.value === "all" ? "" : e.target.value })}>
          <option value="all">항목 전체</option>
          <option value="gate">필수요건</option>
          <option value="quant">자격</option>
          <option value="evidence">근거 연결·수행 주체</option>
          <option value="reconfirm">채점 재확인</option>
        </select>
        <input aria-label="지원자 가명 번호" placeholder="지원자 가명 번호" value={cand} onChange={(e) => set({ cand: e.target.value })} />
      </div>
      {!data && !error && <p role="status">불러오는 중…</p>}
      {data && !visible.length ? (
        <div className="empty">
          <ClipboardCheck size={30} />
          <h2>{data.items.length ? "조건에 맞는 항목이 없습니다" : "확인할 사항이 없습니다"}</h2>
          {!data.jobs.length && <p className="muted">평가 데이터가 연결된 공고가 없습니다.</p>}
        </div>
      ) : (
        <ul className="b-cards">
          {visible.map((i) => (
            <li key={i.job_id + i.candidate_id}>
              <Link className="b-card" to={`/jobs/${i.job_id}/applicants?a=${encodeURIComponent(i.candidate_id)}`}>
                <div className="row between">
                  <strong className="b-alias">{i.alias || i.candidate_id}</strong>
                  <span className="b-chip wait">{i.status}</span>
                </div>
                <span className="b-card-line">
                  {i.job_title} · {evalStateNames[i.evaluation_state]}
                </span>
                <div className="row wrap b-card-foot">
                  {queueTotal(i.review_queue) > 0 && <span className="b-chip wait">{queueText(i.review_queue)}</span>}
                  {i.blockers
                    .filter((b) => b.startsWith("RECONFIRM"))
                    .map((b) => (
                      <span key={b} className="b-chip wait">
                        {blockerText(b)}
                      </span>
                    ))}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
