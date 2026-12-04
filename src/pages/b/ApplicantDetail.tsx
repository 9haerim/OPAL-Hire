// 지원자 상세(내부 계약 0.4.0). 요약·평가 / 문항·근거 / 확인할 항목 / 채점 / 가점 / 역량 / 담당자 평가.
// 새로고침·재접속 시 서버가 bundle → DB 판정 이력 전부로 평가 재계산 → 대상별 최신 판정 순서로 채워 준다.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { X, Maximize2, Minimize2, RefreshCw } from "lucide-react";
import Modal from "../../components/Modal";
import { ApiError, type Job } from "../../api";
import { getApplicant, getAssessments, getScoringConfig, saveAssessment } from "./resultsApi";
import DecisionControl, { DecisionChip } from "./ReviewItem";
import CompetencyTab from "./CompetencyTab";
import Lines, { Items } from "./Lines";
import ScoringOverview from './ScoringOverview';
import { reviewerLabel, submitDecision } from "./reviewLogic";
import useRefreshOnFocus from "./useRefreshOnFocus";
import { registerDrafts } from "../tenant/drafts";
import {
  actorNames,
  assessmentNames,
  blockerText,
  evalStateNames,
  gateNames,
  isOpen,
  newRequestId,
  points,
  queueText,
  queueTotal,
  sectionStatusNames,
  targetKey,
  unitNames,
  when,
  type ApplicantDetail as Detail,
  type AssessmentState,
  type AssessmentView,
  type Evidence,
  type Item,
  type ScoringConfig,
} from "./types";

type Tab = "dashboard" | "summary" | "evidence" | "todo" | "score" | "bonus" | "competency" | "assess";
const ITEMS: Item[] = ["EDU", "EXP", "SI"];

export default function ApplicantDetail({
  job,
  candidateId,
  full,
  onClose,
  onToggleFull,
  onChanged,
}: {
  job: Job;
  candidateId: string;
  full: boolean;
  onClose: () => void;
  onToggleFull: () => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<Detail | null>(null),
    [config, setConfig] = useState<ScoringConfig | null>(null),
    [error, setError] = useState(""),
    [tab, setTab] = useState<Tab>("dashboard");
  const load = () =>
    getApplicant(job.id, candidateId)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e) => setError(e.message));
  useEffect(() => {
    setData(null);
    load();
  }, [job.id, candidateId]);
  useEffect(() => {
    getScoringConfig(job.id).then(setConfig).catch(() => setConfig(null));
  }, [job.id]);
  useRefreshOnFocus(load);
  const saved = (d: Detail) => {
    setData(d);
    onChanged();
  };

  const evidenceById = useMemo(
    () => new Map(data?.evidence.map((e) => [e.evidence_id, e]) || []),
    [data],
  );
  const reqLabel = useMemo(
    () => new Map(data?.score.map((s) => [s.requirement_id, s.label]) || []),
    [data],
  );

  if (error)
    return (
      <section className="b-detail" aria-label="지원자 상세">
        <div className="error" role="alert">
          <Lines text={error} />
        </div>
        <button onClick={load}>다시 불러오기</button>
      </section>
    );
  if (!data)
    return (
      <section className="b-detail" aria-label="지원자 상세">
        <p role="status">지원자 정보를 불러오는 중…</p>
      </section>
    );

  const ev = data.evaluation;
  const ds = ev.document_score;
  const q = ev.review_queue;
  const common = {
    jobId: job.id,
    candidateId,
    onSaved: saved,
    onStale: load,
  };

  return (
    <section className={"b-detail" + (full ? " full" : "")} aria-label={candidateId + " 상세"}>
      <header className="b-detail-head">
        <div>
          <h2>{data.alias || candidateId}</h2>
          <small>
            {evalStateNames[ev.evaluation_state]}{data.data_source === 'stored_demo' ? ' · 저장된 시연 데이터' : ''}
          </small>
        </div>
        <div className="row">
          <button className="icon quiet" aria-label="상세 새로고침" title="다른 담당자의 변경 내용 불러오기" onClick={load}>
            <RefreshCw size={18} />
          </button>
          <button className="icon quiet" aria-label={full ? "목록과 함께 보기" : "넓게 보기"} onClick={onToggleFull}>
            {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
          </button>
          <button className="icon quiet" aria-label="상세 닫기" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
      </header>

      <div className="b-detail-actions">
        {tab !== "dashboard" && <button onClick={() => setTab("dashboard")}>결과로 돌아가기</button>}
        <select aria-label="평가 관리" value={tab} onChange={e=>setTab(e.target.value as Tab)}>
          <option value="dashboard">평가 관리…</option>
          <option value="todo">확인할 항목 {queueTotal(q)}</option>
          <option value="score">채점 입력</option>
          <option value="bonus">가점 입력</option>
          <option value="summary">세부 판정 관리</option>
        </select>
      </div>
      {tab === "dashboard" && <>
        <ScoringOverview key={candidateId} job={job} data={data}/>
        <AssessmentBlock job={job} candidateId={candidateId} data={data} onSaved={() => { load(); onChanged(); }} />
      </>}
      {tab === "summary" && (
        <>
          {queueTotal(q) > 0 && (
            <p className="notice b-wait-notice">
              확인할 항목 {queueText(q)}{" "}
              <button className="quiet b-inline" onClick={() => setTab("todo")}>
                바로 가기
              </button>
            </p>
          )}
          {ev.deferred_reviews && (
            <p className="b-note">
              <span className="ln">
                필수요건 미충족으로 근거 검토를 미뤄 두었습니다(연결 {ev.deferred_reviews.l4} · 수행 주체 {ev.deferred_reviews.l3_state}).
              </span>{" "}
              <span className="ln">적격으로 정정하면 다시 확인할 항목으로 돌아옵니다.</span>
            </p>
          )}

          <section className="b-block" aria-labelledby="b-gate">
            <div className="row between">
              <h3 id="b-gate">필수요건</h3>
              <span className={"b-chip " + (ev.gate.status === "ELIGIBLE" ? "ok" : "wait")}>
                {gateNames[ev.gate.status] || ev.gate.status}
              </span>
            </div>
            <ul className="b-list-plain">
              {ev.gate.checks.map((c) => (
                <li key={c}>{c}</li>
              ))}
              {ev.gate.review_items.map((c) => (
                <li key={c} className="b-wait-text">
                  확인 필요: {c}
                </li>
              ))}
            </ul>
            <DecisionControl
              {...common}
              kind="gate"
              target={targetKey.gate()}
              body={{}}
              state={data.decisions.gate}
              canDecide={data.can_decide.gate}
              options={gateOptions(ev.gate.status, data.decisions.gate?.decision)}
            />
            <p className="b-note">
              <Lines text="합격·불합격을 정하는 화면이 아닙니다. 필수요건 충족 여부만 확인합니다." />
            </p>
          </section>

          <section className="b-block" aria-labelledby="b-quant">
            <div className="row between">
              <h3 id="b-quant">자격(정량)</h3>
              <strong>
                {ev.quantitative.score} / {ev.quantitative.max_points}점
                {ev.quantitative.max_if_holds_recognized !== ev.quantitative.score
                  ? ` (보류 인정 시 최대 ${ev.quantitative.max_if_holds_recognized})`
                  : ""}
              </strong>
            </div>
            {ev.quantitative.items.length ? (
              <ul className="b-cards">
                {ev.quantitative.items.map((it) => (
                  <li key={it.item_id} className="b-quant">
                    <div className="row wrap">
                      <strong>{it.name}</strong>
                      <small>
                        {it.date || "취득일 없음"} · {it.rule} · {it.points}점 · {it.reason || ""}
                      </small>
                    </div>
                    <DecisionControl
                      {...common}
                      kind="quant"
                      target={targetKey.quant(it.item_id)}
                      body={{ item_id: it.item_id }}
                      state={
                        data.decisions[targetKey.quant(it.item_id)] || {
                          decision: it.status === "RECOGNIZED" ? "RECOGNIZE" : it.status === "HOLD" ? "HOLD" : "NOT_RECOGNIZE",
                          revision: 0,
                          reason: null,
                          reviewer_name: null,
                          decided_at: null,
                        }
                      }
                      canDecide={data.can_decide.quant}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">기재된 자격이 없습니다.</p>
            )}
            <p className="b-note">
              <Lines text="지원서 기재사항 기준입니다. 증빙 확인은 서류 제출 뒤에 합니다." />
            </p>
          </section>

          <section className="b-block" aria-labelledby="b-cov">
            <div className="row between">
              <h3 id="b-cov">{ev.relevance.display_name}</h3>
              <span className="b-chip off">공식 점수 아님</span>
            </div>
            <p>
              <strong>{ev.relevance.coverage.current}%</strong>
              {ev.relevance.coverage.provisional ? ` ~ 최대 ${ev.relevance.coverage.max}%` : ""}
              <small className="muted"> · 확인할 근거가 반영되면 달라질 수 있는 범위</small>
            </p>
            <ul className="b-areas">
              {Object.entries(ev.relevance.areas).map(([k, a]) => (
                <li key={k}>
                  <span>{{ duties: "주요 업무", knowledge: "필요 지식", skills: "필요 기술" }[k] || k}</span>
                  <small>
                    요건 {a.requirements}개 · {a.current}% ~ {a.max}%
                  </small>
                </li>
              ))}
            </ul>
            <p className="b-note">
              <Lines text="온톨로지(직무 지도)에 연결된 근거 비율입니다. 영역별 값은 더하지 않으며 순위에 쓰지 않습니다." />
            </p>
          </section>

          <section className="b-block" aria-labelledby="b-doc">
            <div className="row between">
              <h3 id="b-doc">서류전형 점수</h3>
              <Link className="b-inline" to={`/jobs/${job.id}/criteria`}>
                채점 기준
              </Link>
            </div>
            <table className="b-table">
              <tbody>
                <tr>
                  <th>자격</th>
                  <td>{points(ds.quantitative.points, ds.quantitative.max)}</td>
                  <td />
                </tr>
                {ds.sections.map((s) => (
                  <tr key={s.item}>
                    <th>{s.label}</th>
                    <td>{points(s.points, s.max)}</td>
                    <td>
                      <span className={"b-chip " + (s.status === "SCORED" || s.status === "LOWEST_APPLIED" ? "ok" : "wait")}>
                        {sectionStatusNames[s.status]}
                      </span>
                    </td>
                  </tr>
                ))}
                <tr>
                  <th>기본점수</th>
                  <td>{points(ds.base_score, ds.base_max)}</td>
                  <td />
                </tr>
                <tr>
                  <th>가점</th>
                  <td>{points(ds.bonus.points)}</td>
                  <td>
                    <span className={"b-chip " + (ds.bonus.status === "CONFIRMED" ? "ok" : "wait")}>
                      {ds.bonus.status === "CONFIRMED" ? "확정" : "미확인"}
                    </span>
                  </td>
                </tr>
                <tr className="b-total">
                  <th>총점</th>
                  <td>{points(ds.total)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
            {ds.rank_eligibility.eligible ? (
              <p className="b-ok-text">순위 조건 충족</p>
            ) : (
              <p className="b-note">순위 보류: <Items items={ds.rank_eligibility.blockers.map(blockerText)} /></p>
            )}
            <p className="b-note">
              <Lines text="미채점은 0점이 아닙니다. 정성 점수는 심사위원이 넣은 점수만 쓰고 시스템은 점수를 만들지 않습니다." />
            </p>
          </section>
        </>
      )}

      {(tab === "evidence" || tab === "todo") && (
        <EvidenceView
          data={data}
          onlyOpen={tab === "todo"}
          evidenceById={evidenceById}
          reqLabel={reqLabel}
          common={common}
          goScore={() => setTab("score")}
        />
      )}

      {tab === "score" &&
        (config ? (
          <section className="b-block">
            <p className="b-note">
              채점표 {config.rubric.rubric_version} · {config.scoring_model.rule} 다른 지원자의 점수·순위는 이 화면에 보이지
              않습니다.
            </p>
            {ITEMS.map((item) => (
              <ScoreForm
                key={item + (data.decisions[targetKey.score(item)]?.revision ?? 0)}
                data={data}
                config={config}
                item={item}
                evidenceById={evidenceById}
                onSaved={saved}
                onStale={load}
                jobId={job.id}
              />
            ))}
          </section>
        ) : (
          <p role="status">채점표를 불러오는 중…</p>
        ))}

      {tab === "bonus" &&
        (config ? (
          <BonusForm
            key={data.decisions.bonus?.revision ?? 0}
            data={data}
            config={config}
            jobId={job.id}
            onSaved={saved}
            onStale={load}
          />
        ) : (
          <p role="status">가점 기준을 불러오는 중…</p>
        ))}

      {tab === "competency" && <CompetencyTab jobId={job.id} candidateId={candidateId} />}
      {tab === "assess" && <AssessmentBlock job={job} candidateId={candidateId} data={data} onSaved={() => { load(); onChanged(); }} />}

    </section>
  );
}

function gateOptions(status: string, decision?: string): [string, string][] {
  const ineligibleSide = status === "INELIGIBLE" || decision === "CONFIRM_INELIGIBLE";
  return ineligibleSide
    ? [
        ["CONFIRM_INELIGIBLE", "미충족 확인"],
        ["CONFIRM_ELIGIBLE", "적격으로 정정"],
        ["HOLD", "보류"],
      ]
    : [
        ["CONFIRM_ELIGIBLE", "적격 확인"],
        ["CONFIRM_INELIGIBLE", "미충족 확인"],
        ["HOLD", "보류"],
      ];
}

type Common = {
  jobId: string;
  candidateId: string;
  onSaved: (d: Detail) => void;
  onStale: () => void;
};

// 문항 순서대로 모든 구절. 연결이 있으면 근거 → 요건 → 업무 경로와 판정, 없으면 '시스템이 연결하지 않은 서술'.
function EvidenceView({
  data,
  onlyOpen,
  evidenceById,
  reqLabel,
  common,
  goScore,
}: {
  data: Detail;
  onlyOpen: boolean;
  evidenceById: Map<string, Evidence>;
  reqLabel: Map<string, string>;
  common: Common;
  goScore: () => void;
}) {
  const stateTargets = new Set(data.state_targets);
  const linksOf = (id: string) => data.link.filter((l) => l.evidence_id === id);
  const openOf = (id: string) =>
    linksOf(id).some((l) => isOpen(data.decisions[targetKey.review(id, l.requirement_id)])) ||
    (stateTargets.has(id) && isOpen(data.decisions[targetKey.state(id)]));
  const reconfirm = data.evaluation.document_score.sections.filter((s) => s.status === "RECONFIRM_REQUIRED");
  const gateOpen = isOpen(data.decisions.gate);
  let shownCount = 0;

  return (
    <section className="b-block">
      {onlyOpen && (
        <>
          {gateOpen && <p className="notice b-wait-notice"><Lines text="필수요건 판정이 남아 있습니다. 요약·평가 탭에서 처리해 주세요." /></p>}
          {data.evaluation.deferred_reviews && (
            <p className="b-note">필수요건 미충족 확인 대기 중이라 근거 검토는 미뤄 두었습니다.</p>
          )}
          {reconfirm.map((s) => (
            <p key={s.item} className="notice b-wait-notice">
              {s.label} 재확인 필요 · 점수가 인용한 구절의 수행 주체 판정이 바뀌었습니다.{" "}
              <button className="quiet b-inline" onClick={goScore}>
                채점 탭에서 다시 저장
              </button>
            </p>
          ))}
        </>
      )}
      {data.section.map((sec) => {
        const ids = sec.evidence_ids.filter((id) => !onlyOpen || (!data.evaluation.deferred_reviews && openOf(id)));
        if (onlyOpen && !ids.length) return null;
        shownCount += ids.length;
        const linked = sec.evidence_ids.filter((id) => linksOf(id).length).length;
        return (
          <div key={sec.unit} className="b-unit">
            <h3>
              {unitNames[sec.unit] || sec.unit}
              <small className="muted">
                {" "}
                · 구절 {sec.evidence_ids.length}개 · 연결 {linked}개
              </small>
            </h3>
            <p className="b-question">{sec.question}</p>
            <ol className="b-evidence">
              {ids.map((id) => {
                const e = evidenceById.get(id);
                const links = linksOf(id);
                return (
                  <li key={id} className={openOf(id) ? "open" : ""}>
                    {e?.display_quote ? (
                      <blockquote className="b-quote">{e.display_quote}</blockquote>
                    ) : (
                      <p className="b-quote pending">근거 표시 승인 대기</p>
                    )}
                    {e && (
                      <div className="row wrap b-tags">
                        <span className="b-chip">주체 {actorNames[e.actor] || e.actor}</span>
                        {e.review_reasons.map((r) => (
                          <span key={r} className="b-chip wait">
                            {r}
                          </span>
                        ))}
                      </div>
                    )}
                    {stateTargets.has(id) && (
                      <DecisionControl
                        {...common}
                        kind="state_review"
                        label="수행 주체"
                        target={targetKey.state(id)}
                        body={{ evidence_id: id }}
                        state={data.decisions[targetKey.state(id)]}
                        canDecide={data.can_decide.state_review && !data.evaluation.deferred_reviews}
                      />
                    )}
                    {links.length ? (
                      links.map((l) => (
                        <div key={l.requirement_id} className="b-link">
                          <p className="b-path">
                            <span>이 구절</span> → <span>{l.task_label}</span> →{" "}
                            <strong>{reqLabel.get(l.requirement_id) || l.requirement_id}</strong>
                          </p>
                          <div className="row wrap b-tags">
                            <span className={"b-chip " + (l.match_tier === "AUTO" ? "ok" : "wait")}>
                              {l.match_tier === "AUTO" ? "자동 연결" : "확인 필요 연결"}
                            </span>
                            {l.tier_reasons.map((r) => (
                              <span key={r} className="b-chip">
                                {r}
                              </span>
                            ))}
                            <small>온톨로지 {l.ontology_version}</small>
                          </div>
                          {data.decisions[targetKey.review(id, l.requirement_id)] && (
                            <DecisionControl
                              {...common}
                              kind="review"
                              label="근거 연결"
                              target={targetKey.review(id, l.requirement_id)}
                              body={{ evidence_id: id, requirement_id: l.requirement_id }}
                              state={data.decisions[targetKey.review(id, l.requirement_id)]}
                              canDecide={data.can_decide.review && !data.evaluation.deferred_reviews}
                            />
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="b-note">시스템이 연결하지 않은 서술 · 약점이나 감점 사유가 아닙니다.</p>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
      {onlyOpen && shownCount === 0 && !gateOpen && !reconfirm.length && (
        <p className="muted">확인할 근거가 없습니다.</p>
      )}
    </section>
  );
}

// 항목별 채점(EDU·EXP·SI). 요소마다 등급 하나, 0점보다 크면 그 요소 문항의 구절을 인용.
function ScoreForm({
  data,
  config,
  item,
  evidenceById,
  onSaved,
  onStale,
  jobId,
}: {
  data: Detail;
  config: ScoringConfig;
  item: Item;
  evidenceById: Map<string, Evidence>;
  onSaved: (d: Detail) => void;
  onStale: () => void;
  jobId: string;
}) {
  const rub = config.rubric.sections[item];
  const sec = data.evaluation.document_score.sections.find((s) => s.item === item);
  const cur = data.decisions[targetKey.score(item)];
  const init = () =>
    Object.fromEntries(
      rub.elements.map((el) => {
        const c = cur?.elements?.find((x) => x.element_id === el.id);
        return [
          el.id,
          {
            points: c ? c.points : null,
            cited: c ? c.cited.map((x) => x.evidence_id) : [],
            none: c?.no_content_reason || "",
          },
        ];
      }),
    ) as Record<string, { points: number | null; cited: string[]; none: string }>;
  const [form, setForm] = useState(init),
    [mode, setMode] = useState<"SCORED" | "LOWEST_APPLIED">(cur?.decision === "LOWEST_APPLIED" ? "LOWEST_APPLIED" : "SCORED"),
    [reason, setReason] = useState(""),
    [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [requestId] = useState(newRequestId);
  const unitsOf = (units: string[]) =>
    data.section.filter((s) => units.includes(s.unit)).flatMap((s) => s.evidence_ids);
  const total = rub.elements.reduce((n, el) => n + (form[el.id]?.points ?? 0), 0);
  const missing =
    mode === "SCORED" &&
    rub.elements.some((el) => {
      const f = form[el.id];
      return f.points === null || (f.points > 0 && !f.cited.length) || (f.points === 0 && !f.cited.length && !f.none.trim());
    });
  const canScore = data.can_decide.score;

  return (
    <div className={"b-score-item" + (sec?.status === "RECONFIRM_REQUIRED" ? " open" : "")}>
      <div className="row wrap between">
        <h3>
          {rub.label} <small className="muted">만점 {rub.max}</small>
        </h3>
        <div className="row wrap">
          {sec && (
            <span className={"b-chip " + (sec.status === "SCORED" || sec.status === "LOWEST_APPLIED" ? "ok" : "wait")}>
              {sectionStatusNames[sec.status]}
            </span>
          )}
          <strong>{points(sec?.points ?? null, rub.max)}</strong>
        </div>
      </div>
      {cur && cur.revision > 0 && (
        <small className="muted">
          {reviewerLabel(cur)} · {when(cur.decided_at)} · revision {cur.revision} · {cur.reason}
        </small>
      )}
      {sec?.status === "RECONFIRM_REQUIRED" && (
        <p className="notice b-wait-notice">
          <span className="ln">인용한 구절 {sec.reconfirm_evidence_ids.length}개가 '본인 수행 아님'으로 판정되었습니다.</span>{" "}
          <span className="ln">점수를 유지하거나 고쳐서 다시 저장해 주세요.</span>
        </p>
      )}
      {!!sec?.changed_evidence_ids.length && sec.status !== "RECONFIRM_REQUIRED" && (
        <p className="b-note">인용한 구절의 판정이 바뀌었습니다(순위 영향 없음).</p>
      )}
      {canScore && !open && (
        <button className="b-inline quiet" onClick={() => setOpen(true)}>
          {cur && cur.revision > 0 ? "다시 채점" : "채점하기"}
        </button>
      )}
      {open && (
        <form
          className="b-decide"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            const res = await submitDecision(
              jobId,
              data.candidate_id,
              {
                kind: "score",
                item_id: item,
                expected_revision: cur?.revision ?? 0,
                elements:
                  mode === "SCORED"
                    ? rub.elements.map((el) => ({
                        element_id: el.id,
                        points: form[el.id].points ?? 0,
                        cited: form[el.id].cited,
                        no_content_reason: form[el.id].none.trim() || null,
                      }))
                    : [],
              },
              { decision: mode, reason, requestId },
            );
            setBusy(false);
            if (res.ok) onSaved(res.detail);
            else {
              setError(res.message);
              if (res.stale) onStale();
            }
          }}
        >
          <fieldset>
            <legend>채점 방식</legend>
            <label className="b-option">
              <input type="radio" checked={mode === "SCORED"} onChange={() => setMode("SCORED")} />
              요소별 채점
            </label>
            <label className="b-option">
              <input type="radio" checked={mode === "LOWEST_APPLIED"} onChange={() => setMode("LOWEST_APPLIED")} />
              최하점 적용(블라인드 위배·불성실 기입)
            </label>
          </fieldset>
          {mode === "SCORED" &&
            rub.elements.map((el) => {
              const f = form[el.id];
              const set = (patch: Partial<typeof f>) => setForm({ ...form, [el.id]: { ...f, ...patch } });
              const cands = unitsOf(el.units);
              return (
                <fieldset key={el.id} className="b-element">
                  <legend>
                    {el.label} <small className="muted">({el.units.map((u) => unitNames[u] || u).join(", ")})</small>
                  </legend>
                  <p className="b-note">{el.criteria}</p>
                  <div className="row wrap">
                    {el.levels.map((lv) => (
                      <label key={lv} className="b-option">
                        <input type="radio" name={item + el.id} checked={f.points === lv} onChange={() => set({ points: lv })} />
                        {lv}점
                      </label>
                    ))}
                  </div>
                  <details>
                    <summary className={f.points !== null && f.points > 0 && !f.cited.length ? "b-wait-text" : ""}>
                      인용 구절 {f.cited.length}개 선택{f.points !== null && f.points > 0 && !f.cited.length ? " · 0점보다 크면 인용 필수" : ""}
                    </summary>
                    <ul className="b-cite">
                      {cands.map((id) => (
                        <li key={id}>
                          <label className="b-option">
                            <input
                              type="checkbox"
                              checked={f.cited.includes(id)}
                              onChange={(e) =>
                                set({ cited: e.target.checked ? [...f.cited, id] : f.cited.filter((x) => x !== id) })
                              }
                            />
                            <span>{evidenceById.get(id)?.display_quote || "근거 표시 승인 대기"}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </details>
                  {f.points === 0 && !f.cited.length && (
                    <label>
                      해당 내용 없음 사유
                      <input value={f.none} maxLength={500} onChange={(e) => set({ none: e.target.value })} />
                    </label>
                  )}
                </fieldset>
              );
            })}
          {mode === "SCORED" && <p>소계 {total} / {rub.max}</p>}
          <label>
            사유 (필수)
            <textarea required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error && (
            <p className="error" role="alert">
              <Lines text={error} />
            </p>
          )}
          <div className="row">
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setForm(init()); setError(""); }}>
              취소
            </button>
            <button className="primary" disabled={busy || !reason.trim() || missing}>
              {busy ? "저장 중…" : "저장"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function BonusForm({
  data,
  config,
  jobId,
  onSaved,
  onStale,
}: {
  data: Detail;
  config: ScoringConfig;
  jobId: string;
  onSaved: (d: Detail) => void;
  onStale: () => void;
}) {
  const cur = data.decisions.bonus;
  const b = data.evaluation.document_score.bonus;
  const [items, setItems] = useState<string[]>(cur?.items || []),
    [decision, setDecision] = useState<"CONFIRM" | "HOLD">("CONFIRM"),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [requestId] = useState(newRequestId);
  const label = (code: string) => config.bonus.items.find((i) => i.code === code)?.label || code;
  return (
    <section className="b-block">
      <div className="row between">
        <h3>가점</h3>
        <div className="row">
          <DecisionChip kind="bonus" state={cur} />
          <strong>{points(b.points)}</strong>
        </div>
      </div>
      <p className="b-note">
        {config.bonus.rule} {config.bonus.full_marks_note}
      </p>
      {b.status === "CONFIRMED" && (
        <p>
          적용: {b.applied.map(label).join(", ") || "없음"}
          {b.not_applied.length ? ` · 미적용: ${b.not_applied.map((x) => label(x.code)).join(", ")}` : ""}
        </p>
      )}
      {cur && cur.revision > 0 && (
        <small className="muted">
          {reviewerLabel(cur)} · {when(cur.decided_at)} · {cur.reason}
        </small>
      )}
      {data.can_decide.bonus ? (
        <form
          className="b-decide"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            const res = await submitDecision(
              jobId,
              data.candidate_id,
              { kind: "bonus", expected_revision: cur?.revision ?? 0, items: decision === "CONFIRM" ? items : [] },
              { decision, reason, requestId },
            );
            setBusy(false);
            if (res.ok) onSaved(res.detail);
            else {
              setError(res.message);
              if (res.stale) onStale();
            }
          }}
        >
          {(["SOCIAL", "OPTIONAL"] as const).map((g) => (
            <fieldset key={g}>
              <legend>{g === "SOCIAL" ? "사회형평 우대(가장 유리한 1개)" : "선택 우대(가장 유리한 1개)"}</legend>
              {config.bonus.items
                .filter((i) => i.group === g)
                .map((i) => (
                  <label key={i.code} className="b-option">
                    <input
                      type="checkbox"
                      disabled={decision === "HOLD"}
                      checked={items.includes(i.code)}
                      onChange={(e) => setItems(e.target.checked ? [...items, i.code] : items.filter((x) => x !== i.code))}
                    />
                    {i.label} ({i.percent}%)
                  </label>
                ))}
            </fieldset>
          ))}
          <fieldset>
            <legend>판정</legend>
            <label className="b-option">
              <input type="radio" checked={decision === "CONFIRM"} onChange={() => setDecision("CONFIRM")} />
              가점 확정{items.length ? "" : " (해당 없음)"}
            </label>
            <label className="b-option">
              <input type="radio" checked={decision === "HOLD"} onChange={() => setDecision("HOLD")} />
              보류
            </label>
          </fieldset>
          <label>
            사유 (필수)
            <textarea required maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
          {error && (
            <p className="error" role="alert">
              <Lines text={error} />
            </p>
          )}
          <button className="primary" disabled={busy || !reason.trim()}>
            {busy ? "저장 중…" : "저장"}
          </button>
        </form>
      ) : (
        <p className="muted">가점 담당만 저장할 수 있습니다.</p>
      )}
    </section>
  );
}

function AssessmentBlock({
  job,
  candidateId,
  data,
  onSaved,
}: {
  job: Job;
  candidateId: string;
  data: Detail;
  onSaved: () => void;
}) {
  const [modal, setModal] = useState(false),
    [history, setHistory] = useState<AssessmentView[] | null>(null),
    [error, setError] = useState("");
  return (
    <section className="b-block" aria-labelledby="b-as-title">
      <div className="row between">
        <h3 id="b-as-title">담당자 평가</h3>
        <button onClick={() => setModal(true)}>{data.assessment ? "평가 수정" : "평가 남기기"}</button>
      </div>
      {data.assessment ? (
        <div className="b-assess">
          <div className="row wrap">
            <span className="b-chip ok">{assessmentNames[data.assessment.state]}</span>
            <small>
              {data.assessment.user_name ?? "탈퇴한 담당자"} · {when(data.assessment.created)}
            </small>
          </div>
          <p>{data.assessment.reason}</p>
        </div>
      ) : (
        <p className="muted">아직 작성된 평가가 없습니다.</p>
      )}
      {error && (
        <p className="error" role="alert">
          <Lines text={error} />
        </p>
      )}
      <button
        className="quiet b-inline"
        onClick={async () => {
          if (history) return setHistory(null);
          try {
            setHistory(await getAssessments(job.id, candidateId));
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        {history ? "평가 이력 닫기" : "평가 이력"}
      </button>
      {history && (
        <ol className="b-history">
          {history.map((h) => (
            <li key={h.id}>
              <span className="b-chip">{assessmentNames[h.state]}</span>
              <span>
                {h.user_name ?? "탈퇴한 담당자"} · {h.reason}
              </span>
              <small>{when(h.created)}</small>
            </li>
          ))}
          {!history.length && <li className="muted">이력이 없습니다.</li>}
        </ol>
      )}
      {modal && (
        <AssessmentModal
          job={job}
          candidateId={candidateId}
          current={data.assessment}
          onClose={() => setModal(false)}
          onSaved={() => {
            setModal(false);
            setHistory(null);
            onSaved();
          }}
        />
      )}
    </section>
  );
}

// 평가 작성 중 내용은 메모리에만 둔다(새로고침 전까지 유지).
const assessmentDrafts = registerDrafts(new Map<string, { state: AssessmentState; reason: string }>());

function AssessmentModal({
  job,
  candidateId,
  current,
  onClose,
  onSaved,
}: {
  job: Job;
  candidateId: string;
  current: AssessmentView | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const key = job.id + "|" + candidateId;
  const [form, setFormState] = useState(
    () => assessmentDrafts.get(key) || { state: current?.state || ("candidate" as AssessmentState), reason: "" },
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const setForm = (f: typeof form) => {
    assessmentDrafts.set(key, f);
    setFormState(f);
  };
  return (
    <Modal title={candidateId + " 담당자 평가"} onClose={() => !busy && onClose()}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await saveAssessment(job.id, candidateId, {
              state: form.state,
              reason: form.reason.trim(),
              expected_revision: current?.revision || 0,
            });
            assessmentDrafts.delete(key);
            onSaved();
          } catch (err) {
            const status = (err as ApiError).status;
            setError(
              status === 401
                ? "세션이 만료되어 저장하지 못했습니다. 다시 로그인하면 작성한 내용이 남아 있습니다."
                : (err as Error).message + " 작성한 내용은 그대로 남아 있습니다.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset className="b-fieldset">
          <legend>평가 상태</legend>
          {(["candidate", "hold", "exclude"] as const).map((s) => (
            <label key={s} className="check">
              <input type="radio" name="assessment-state" checked={form.state === s} onChange={() => setForm({ ...form, state: s })} />
              {assessmentNames[s]}
            </label>
          ))}
        </fieldset>
        <label>
          사유 (필수)
          <textarea required maxLength={1000} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
        </label>
        {error && (
          <p className="error" role="alert">
            <Lines text={error} />
          </p>
        )}
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            취소
          </button>
          <button className="primary" disabled={busy || !form.reason.trim()}>
            {busy ? "저장 중…" : "저장"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
