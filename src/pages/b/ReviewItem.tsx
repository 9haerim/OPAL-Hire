// 판정 한 건(근거 연결·수행 주체·필수요건·자격). 현재 판정 → 판정 선택 + 사유 → 저장 → 이력.
// 작성 중 내용은 메모리에만 둔다(브라우저 저장소 사용 안 함). 저장 실패 시 그대로 남는다.
import { useState } from "react";
import { getDecisionHistory, type DecisionBody } from "./resultsApi";
import { registerDrafts } from "../tenant/drafts";
import Lines from "./Lines";
import { canSubmit, reviewerLabel, submitDecision, type Draft } from "./reviewLogic";
import {
  decisionName,
  decisionOptions,
  isOpen,
  newRequestId,
  when,
  type ApplicantDetail,
  type DecisionKind,
  type DecisionState,
  type HistoryRow,
} from "./types";

const drafts = registerDrafts(new Map<string, Draft>());

export function DecisionChip({ kind, state }: { kind: DecisionKind; state?: DecisionState }) {
  if (!state) return <span className="b-chip off">판정 대상 아님</span>;
  const open = isOpen(state);
  const tone = open ? "wait" : ["EXCLUDE", "NOT_SELF", "CONFIRM_INELIGIBLE", "NOT_RECOGNIZE"].includes(state.decision) ? "off" : "ok";
  return <span className={"b-chip " + tone}>{decisionName(kind, state.decision)}</span>;
}

export default function DecisionControl({
  jobId,
  candidateId,
  kind,
  target,
  body,
  state,
  canDecide,
  options,
  label,
  onSaved,
  onStale,
}: {
  jobId: string;
  candidateId: string;
  kind: DecisionKind;
  target: string;
  body: Omit<DecisionBody, "kind" | "reason" | "decision" | "request_id" | "expected_revision">;
  state?: DecisionState;
  canDecide: boolean;
  options?: [string, string][];
  label?: string;
  onSaved: (d: ApplicantDetail) => void;
  onStale: () => void;
}) {
  const key = `${jobId}|${candidateId}|${target}`;
  const [draft, setDraftState] = useState<Draft>(
    () => drafts.get(key) || { decision: "", reason: "", requestId: newRequestId() },
  );
  const [open, setOpen] = useState(() => drafts.has(key)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [history, setHistory] = useState<HistoryRow[] | null>(null);
  const setDraft = (d: Draft) => {
    drafts.set(key, d);
    setDraftState(d);
  };
  const choices = options || decisionOptions[kind];
  const rev = state?.revision ?? 0;

  return (
    <div className={"b-decision" + (isOpen(state) ? " open" : "")}>
      <div className="row wrap b-decision-head">
        {label && <span className="b-decision-label">{label}</span>}
        <DecisionChip kind={kind} state={state} />
        {state && state.revision > 0 && (
          <small>
            {reviewerLabel(state)} · {when(state.decided_at)}
            {state.reason ? ` · ${state.reason}` : ""}
          </small>
        )}
        <span className="spacer" />
        {canDecide && !open && (
          <button className="quiet b-inline" onClick={() => setOpen(true)}>
            {state && state.revision > 0 ? "판정 변경" : "판정하기"}
          </button>
        )}
        {state && state.revision > 0 && (
          <button
            className="quiet b-inline"
            aria-expanded={!!history}
            onClick={async () => {
              if (history) return setHistory(null);
              try {
                setHistory(await getDecisionHistory(jobId, candidateId, target));
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            {history ? "이력 닫기" : "이력"}
          </button>
        )}
      </div>
      {open && canDecide && (
        <form
          className="b-decide"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError("");
            const res = await submitDecision(
              jobId,
              candidateId,
              { ...body, kind, expected_revision: rev },
              draft,
            );
            setBusy(false);
            if (res.ok) {
              drafts.delete(key);
              setDraftState({ decision: "", reason: "", requestId: newRequestId() });
              setOpen(false);
              setHistory(null);
              onSaved(res.detail);
            } else {
              if (res.saved) {
                drafts.delete(key);
                setDraftState({ decision: "", reason: "", requestId: newRequestId() });
                setOpen(false);
              }
              setError(res.message);
              if (res.stale) onStale();
            }
          }}
        >
          <fieldset>
            <legend>판정</legend>
            {choices.map(([v, name]) => (
              <label key={v} className="b-option">
                <input
                  type="radio"
                  name={"d-" + key}
                  checked={draft.decision === v}
                  onChange={() => setDraft({ ...draft, decision: v })}
                />
                {name}
              </label>
            ))}
          </fieldset>
          <label>
            사유 (필수)
            <textarea
              required
              maxLength={2000}
              value={draft.reason}
              onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
            />
          </label>
          {error && (
            <p className="error" role="alert">
              <Lines text={error} />
            </p>
          )}
          <div className="row">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                drafts.delete(key);
                setDraftState({ decision: "", reason: "", requestId: newRequestId() });
                setOpen(false);
                setError("");
              }}
            >
              취소
            </button>
            <button className="primary" disabled={busy || !canSubmit(draft)}>
              {busy ? "저장 중…" : "저장"}
            </button>
          </div>
        </form>
      )}
      {!open && error && (
        <p className="error" role="alert">
          <Lines text={error} />
        </p>
      )}
      {history && (
        <ol className="b-history">
          {history.map((h) => (
            <li key={h.revision}>
              <span className="b-chip">{decisionName(kind, h.decision)}</span>
              <span>
                {h.reviewer_name ?? "탈퇴한 담당자"} · {h.reason}
              </span>
              <small>
                {when(h.decided_at)} · revision {h.revision}
              </small>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
