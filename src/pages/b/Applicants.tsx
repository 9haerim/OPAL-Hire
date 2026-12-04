// 공고별 지원자 대시보드(내부 평가 API POST /ranking) + 오른쪽 상세 패널.
// 검색·필터·정렬·선택·넓게 보기를 주소(query)에 담아 뒤로 가기로 목록 상태를 복원한다.
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Search, Users, RefreshCw, Link2 } from "lucide-react";
import { useApp } from "../../App";
import type { Job } from "../../api";
import { getApplicants, getEvaluationLink, linkEvaluation, type EvaluationLink } from "./resultsApi";
import ApplicantComparison from "./ApplicantComparison";
import ApplicantDetail from "./ApplicantDetail";
import useRefreshOnFocus from "./useRefreshOnFocus";
import Lines, { Items } from "./Lines";
import {
  assessmentNames,
  points,
  queueText,
  queueTotal,
  sectionStatusNames,
  type ApplicantList,
  type Item,
  type RankRow,
} from "./types";
import "./results.css";

const ITEMS: Item[] = ["EDU", "EXP", "SI"];
const SHORT: Record<Item, string> = { EDU: "교육", EXP: "경험", SI: "자소서" };

export default function Applicants({ job }: { job: Job }) {
  const { notify } = useApp();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<ApplicantList | null>(null),
    [linkInfo, setLinkInfo] = useState<EvaluationLink | null>(null),
    [posting, setPosting] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const get = (k: string, d = "") => params.get(k) || d;
  const set = (patch: Record<string, string>, replace = true) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v ? next.set(k, v) : next.delete(k)));
    setParams(next, { replace });
  };
  const q = get("q"),
    filter = get("f", "all"),
    sort = get("sort", "rank"),
    selected = get("a"),
    full = get("view") === "full";

  const load = () =>
    getApplicants(job.id)
      .then((d) => {
        setData(d);
        setError("");
        if (!d.linked)
          getEvaluationLink(job.id)
            .then((l) => {
              setLinkInfo(l);
              setPosting((p) => p || l.suggested_posting || "");
            })
            .catch(() => setLinkInfo(null));
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    setData(null);
    load();
  }, [job.id]);
  useRefreshOnFocus(load);
  // 지원자를 고르면 결과를 맨 위부터 보여 준다.
  // - 좁은 화면(한 줄 배치): 상세로 이동한다.
  // - 넓은 화면: 상세 칸의 스크롤을 맨 위로 되돌리고, 목록·상세 작업 공간이 위쪽 고정 메뉴 바로 아래에 꽉 차도록 페이지를 맞춘다.
  //   상세 내용을 불러오면서 위쪽 높이가 조금 바뀔 수 있어 잠시 뒤 한 번 더 맞춘다.
  useEffect(() => {
    if (!selected || typeof window === "undefined") return;
    const narrow = window.matchMedia?.("(max-width: 1100px)").matches;
    const align = (behavior: ScrollBehavior) => {
      const layout = document.querySelector<HTMLElement>(".b-layout.has-detail");
      if (!layout) return;
      const gap = layout.getBoundingClientRect().top - 76; // 고정 메뉴 64px + 여백 12px
      if (Math.abs(gap) > 4) window.scrollTo({ top: window.scrollY + gap, behavior });
    };
    const frame = requestAnimationFrame(() => {
      const detail = document.querySelector<HTMLElement>(".b-detail");
      if (!detail) return;
      if (narrow) return detail.scrollIntoView({ behavior: "smooth", block: "start" });
      detail.scrollTop = 0;
      // 왼쪽 목록 칸에서 고른 카드가 보이게 한다(목록이 칸으로 바뀌면서 맨 위로 돌아가도 고른 카드를 놓치지 않게).
      const list = document.querySelector<HTMLElement>(".b-layout.has-detail .b-cards");
      const card = list?.querySelector<HTMLElement>(".b-card.selected");
      if (list && card) {
        const top = card.getBoundingClientRect().top - list.getBoundingClientRect().top;
        if (top < 0 || top + card.offsetHeight > list.clientHeight) list.scrollTop += top - 8;
      }
      align("smooth");
    });
    const later = narrow ? 0 : window.setTimeout(() => align("smooth"), 600);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(later);
    };
  }, [selected]);

  const rows = useMemo(() => {
    if (!data) return [];
    const list = data.rows.filter(
      (r) =>
        (r.candidate_id + " " + (r.alias || "")).toLowerCase().includes(q.trim().toLowerCase()) &&
        (filter === "all" ||
          (filter === "open" && queueTotal(r.review_queue) > 0) ||
          (filter === "eligible" && r.eligible) ||
          (filter === "blocked" && !r.eligible && !r.excluded) ||
          (filter === "excluded" && r.excluded)),
    );
    const byName = (a: RankRow, b: RankRow) => (a.alias || a.candidate_id).localeCompare(b.alias || b.candidate_id, "ko", { numeric: true });
    if (sort === "name") return [...list].sort(byName);
    if (sort === "review")
      return [...list].sort((a, b) => queueTotal(b.review_queue) - queueTotal(a.review_queue) || byName(a, b));
    return list; // 서버(내부 순위 규칙) 순서 그대로
  }, [data, q, filter, sort]);

  const scores = !!data?.scores_visible;

  const comparing = scores && get("view") === "compare";

  return (
    <div className="b-scope">
      <div className="row between wrap">
        <div>
          <h2>지원자</h2>
        </div>
        <span className="spacer" />
        {data?.linked && scores && data.rows.length > 0 && (
          <button aria-pressed={comparing} onClick={() => set({ view: comparing ? "" : "compare" }, false)}>
            {comparing ? "지원자 목록 보기" : "지원자 역량 비교"}
          </button>
        )}
        <button className="quiet" onClick={load} aria-label="지원자 목록 새로고침">
          <RefreshCw size={16} />
          새로고침
        </button>
      </div>

      {error && (
        <div className="error" role="alert">
          <Lines text={error} /> <button onClick={load}>다시 불러오기</button>
        </div>
      )}

      {data && !data.linked && (
        <div className="empty">
          <Link2 size={30} />
          <h2>평가 서버의 공고와 아직 연결되지 않았습니다</h2>
          <p className="muted">
            <Lines text="이 공고를 평가 서버에 등록된 공고 ID와 연결하면 지원자와 평가 결과가 표시됩니다. 같은 기관의 다른 공고 지원자는 섞이지 않습니다." />
          </p>
          {linkInfo?.can_link ? (
            <form
              className="row wrap b-link-form"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                try {
                  const r = await linkEvaluation(job.id, posting.trim());
                  notify(
                    `평가 서버 공고 ${r.posting_id}에 연결했습니다.` + (linkInfo.demo ? " (합성 지원자 시연 데이터)" : ""),
                  );
                  await load();
                } catch (err) {
                  notify((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                평가 서버 공고 ID
                <input required value={posting} onChange={(e) => setPosting(e.target.value)} placeholder="예: KEIS202603" />
              </label>
              <small className="muted">평가 서버 기관 {linkInfo.target_tenant}</small>
              <button className="primary" disabled={busy || !posting.trim()}>
                연결
              </button>
            </form>
          ) : (
            <p className="b-note">
              <Lines
                text={
                  linkInfo && !linkInfo.target_tenant
                    ? "기관에 평가 서버 기관 ID가 지정되지 않았습니다. 서비스 운영자에게 요청해 주세요."
                    : "공고 관리자가 연결할 수 있습니다."
                }
              />
            </p>
          )}
        </div>
      )}

      {data?.linked && (
        <>
          <div className="b-list-status">
            {[
              data.data_source === "stored_demo" ? "저장된 시연 데이터" : "",
              scores && data.head ? `순위 ${data.head.replace("잠정", "미확정")}` : "",
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          {comparing ? <ApplicantComparison key={job.id} jobId={job.id} rows={data.rows}
            onDetail={id => set({ a: id, view: "" }, false)} /> : <div className={"b-layout" + (selected ? " has-detail" : "") + (full && selected ? " full" : "")}>
            {!(full && selected) && (
              <section className="b-list" aria-label="지원자 목록">
                <div className="toolbar b-toolbar">
                  <label className="search">
                    <Search size={18} />
                    <input
                      aria-label="가명 번호 검색"
                      placeholder="가명 번호 검색"
                      value={q}
                      onChange={(e) => set({ q: e.target.value })}
                    />
                  </label>
                  <select aria-label="상태" value={filter} onChange={(e) => set({ f: e.target.value === "all" ? "" : e.target.value })}>
                    <option value="all">상태 전체</option>
                    <option value="open">확인할 항목 있음</option>
                    <option value="eligible">순위 조건 충족</option>
                    <option value="blocked">순위 보류</option>
                    <option value="excluded">선발 대상 제외</option>
                  </select>
                  <select aria-label="정렬" value={sort} onChange={(e) => set({ sort: e.target.value === "rank" ? "" : e.target.value })}>
                    <option value="rank">{scores ? "순위순" : "기본 순서"}</option>
                    <option value="review">확인할 항목 많은순</option>
                    <option value="name">가명 번호순</option>
                  </select>
                </div>
                <p className="b-count">
                  전체 {data.rows.length}명{rows.length !== data.rows.length ? ` · 조건에 맞는 ${rows.length}명` : ""}
                </p>
                {rows.length ? (
                  <ul className="b-cards">
                    {rows.map((r) => (
                      <li key={r.candidate_id}>
                        <button
                          className={"b-card" + (selected === r.candidate_id ? " selected" : "") + (r.gate_status === "INELIGIBLE" ? " ineligible" : "")}
                          aria-pressed={selected === r.candidate_id}
                          onClick={() => set({ a: r.candidate_id }, false)}
                        >
                          <strong className="b-alias">{r.alias || r.candidate_id}</strong>
                          <span className="b-card-line">
                            <Items items={ITEMS.map((i) => `${SHORT[i]} ${scores && r.sections[i].points !== null ? r.sections[i].points : sectionStatusNames[r.sections[i].status]}`)} />
                          </span>
                          {scores && (
                            <span className="b-card-line">
                              자격 {points(r.quantitative)} · 가점 {r.bonus_status === "CONFIRMED" ? points(r.bonus) : "미확인"} · 총점{" "}
                              <strong>{points(r.total)}</strong>
                              {r.coverage_percent !== null ? ` · 커버리지 ${r.coverage_percent}%` : ""}
                            </span>
                          )}
                          <div className="row wrap b-card-foot">
                            {r.gate_status === "INELIGIBLE" && <span className="b-chip bad">필수요건 미충족</span>}
                            {scores && r.rank !== null ? (
                              <span className="b-chip ok">{r.rank}위</span>
                            ) : r.excluded ? (
                              <span className="b-chip off">선발 대상 제외</span>
                            ) : !r.eligible ? (
                              <span className="b-chip wait">순위 보류</span>
                            ) : null}
                            {queueTotal(r.review_queue) > 0 && <span className="b-chip wait">확인 {queueText(r.review_queue)}</span>}
                            {data.final && r.selection && <span className="b-chip ok">{r.selection}</span>}
                            <span className="b-chip">{r.assessment ? assessmentNames[r.assessment.state] : "평가 미작성"}</span>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="empty">
                    <Users size={30} />
                    <h2>조건에 맞는 지원자가 없습니다</h2>
                    <button onClick={() => setParams(selected ? { a: selected } : {}, { replace: true })}>필터 초기화</button>
                  </div>
                )}
              </section>
            )}
            {selected && (
              <ApplicantDetail
                job={job}
                candidateId={selected}
                full={full}
                onClose={() => set({ a: "", view: "" }, false)}
                onToggleFull={() => set({ view: full ? "" : "full" }, false)}
                onChanged={load}
              />
            )}
          </div>}
        </>
      )}
      {!data && !error && <p role="status">지원자를 불러오는 중…</p>}
    </div>
  );
}
