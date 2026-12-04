import { useEffect, useRef, useState } from 'react';
import { api, send, type Job } from '../api';
import useRefreshOnFocus from '../pages/b/useRefreshOnFocus';
import './competency.css';

type Status = 'EVALUABLE' | 'INSUFFICIENT' | 'INTERPRETATION_REQUIRED' | 'PROCESSING_REQUIRED';
type Decision = 'APPROVE' | 'MODIFY' | 'HOLD';
type Axis = { id: string; label: string; levels: string[]; question: string };
type Proposal = { axis_id: string; status: Status; level: number | null; citations: { evidence_id: string; quote: string }[]; action: string; reason: string; missing: string; question: string };
type Review = { id: string; axis_id: string; revision: number; decision: Decision; status: Status; level: number | null; evidence_ids: string[]; reason: string; created: number };
type View = {
  criteria: { version: string; axes: Axis[] }; source_hash: string; stale: boolean; can_review: boolean; model_configured: boolean;
  sources: { evidence_id: string; quote: string; eligible: boolean }[];
  proposal: { id: string; items: Proposal[]; model: string; created: number; criteria_version: string } | null;
  history: Review[];
  analyses: { id: string; created: number; model: string; criteria_version: string; current_source: boolean }[];
  reference: { candidate_id: string; eligibility: string; base: number | null; review_suggestion: number | null; parts: { label: string; value: number | null; max: number }[] } | null;
  reference_error: string | null;
};
const states: Record<Status, string> = { EVALUABLE: '평가 가능', INSUFFICIENT: '자료 부족', INTERPRETATION_REQUIRED: '해석 확인 필요', PROCESSING_REQUIRED: '처리 확인 필요' };
const decisions: Record<Decision, string> = { APPROVE: '제안 승인', MODIFY: '수정', HOLD: '보류' };
const textLevel = (n: number | null | undefined) => n == null ? '—' : `${n}단계`;
const score = (n: number | null | undefined) => n == null ? '—' : `${n}점`;
const latest = (data: View, id: string) => data.history.filter(x => x.axis_id === id).sort((a, b) => b.revision - a.revision)[0];

function Radar({ data, selected, select }: { data: View; selected: string; select: (id: string) => void }) {
  const axes = data.criteria.axes;
  const point = (i: number, radius: number) => {
    const angle = -Math.PI / 2 + i * 2 * Math.PI / axes.length;
    return [200 + Math.cos(angle) * radius, 170 + Math.sin(angle) * radius];
  };
  const values = axes.map(a => {
    if (data.stale) return null;
    const review = latest(data, a.id);
    return review ? review.level : data.proposal?.items.find(x => x.axis_id === a.id)?.level ?? null;
  });
  return <svg viewBox="0 0 400 340" className="cp-radar" role="group" aria-label="5개 역량의 행동 수준. 회색 축은 미평가이며 0점이 아닙니다.">
    {[1, 2, 3].map(level => <g key={level}><polygon points={axes.map((_, i) => point(i, level * 35).join(',')).join(' ')} fill="none" stroke="var(--line)" /><text x="206" y={170 - level * 35 + 14} className="cp-tick">{level}</text></g>)}
    {axes.map((a, i) => {
      const end = point(i, 105), label = point(i, 143), n = values[i];
      const p = point(i, n == null ? 105 : n * 35);
      const next = values[(i + 1) % axes.length];
      const q = point((i + 1) % axes.length, (next ?? 0) * 35);
      return <g key={a.id}>
        <line x1="200" y1="170" x2={end[0]} y2={end[1]} stroke={n == null ? 'var(--cp-missing)' : 'var(--line)'} strokeDasharray={n == null ? '4 4' : undefined} />
        {n != null && next != null && <line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="var(--focus)" strokeWidth="2" />}
        <g role="button" tabIndex={0} aria-label={`${a.label}: ${n == null ? '미평가' : textLevel(n)}. 근거 보기`} aria-pressed={selected === a.id} className="cp-axis" onClick={() => select(a.id)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(a.id); } }}>
          <circle cx={p[0]} cy={p[1]} r="14" fill="transparent" />
          <circle cx={p[0]} cy={p[1]} r={selected === a.id ? 6 : 4} fill={n == null ? 'var(--surface)' : 'var(--focus)'} stroke={n == null ? 'var(--cp-missing)' : 'var(--focus)'} />
          <text x={label[0]} y={label[1]} textAnchor="middle" fill={n == null ? 'var(--cp-missing)' : 'var(--text)'}>{a.id === 'responsibility' ? '책임 있는 수행' : a.label}</text>
          <text x={label[0]} y={label[1] + 17} textAnchor="middle" fill="var(--muted)">{n == null ? '미평가' : textLevel(n)}</text>
        </g>
      </g>;
    })}
  </svg>;
}

export default function CompetencyPanel({ job, candidateId }: { job: Job; candidateId: string }) {
  const path = `/jobs/${encodeURIComponent(job.id)}/applicants/${encodeURIComponent(candidateId)}/competencies`;
  const [data, setData] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState('problem_solving');
  const request = useRef({ hash: '', id: '' });
  const generation = useRef(0);
  const load = async () => {
    const current = ++generation.current;
    try { const result = await api<View>(path); if (current === generation.current) { setData(result); setError(''); } }
    catch (e) { if (current === generation.current) setError((e as Error).message); }
  };
  useEffect(() => { setData(null); setError(''); request.current = { hash: '', id: '' }; void load(); return () => { generation.current++; }; }, [path]);
  useRefreshOnFocus(() => { if (!busy) void load(); });
  const analyze = async () => {
    if (!data) return;
    if (request.current.hash !== data.source_hash) request.current = { hash: data.source_hash, id: crypto.randomUUID() };
    setBusy(true); setError('');
    try { setData(await api<View>(path + '/analyze', { ...send('POST', { expected_source_hash: data.source_hash, request_id: request.current.id }), timeoutMs: 110000 })); request.current = { hash: '', id: '' }; }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  if (!data) return <section className="cp-panel"><p role="status">{error || '평가 정보를 불러오는 중…'}</p>{error && <button onClick={load}>다시 불러오기</button>}</section>;
  const axis = data.criteria.axes.find(x => x.id === selected) || data.criteria.axes[0];
  const proposal = data.stale ? undefined : data.proposal?.items.find(x => x.axis_id === axis.id);
  const review = data.stale ? undefined : latest(data, axis.id);
  return <section className="cp-panel" aria-label="서류평가와 자기소개서 기반 역량 분석">
    <div className="cp-heading"><h3>서류평가 및 공고 요건</h3><button onClick={load} disabled={busy}>평가 정보 새로고침</button></div>
    {data.reference_error && <p role="alert" className="error">{data.reference_error}</p>}
    <p className="cp-note">서류평가와 역량 분석은 별도입니다. 역량 수준은 총점·순위에 반영하지 않습니다.</p>
    <div className="cp-metrics">
      {(data.reference?.parts || [{ label: '자격', value: null, max: 30 }, { label: '교육', value: null, max: 20 }, { label: '경험', value: null, max: 20 }, { label: '자기소개서', value: null, max: 30 }]).map(x => <div key={x.label}><span>{x.label}</span><strong>{score(x.value)} <small>/ {x.max}</small></strong><small>{data.reference ? 'CSV 잠정 점수' : '점수 연결 대기'}</small></div>)}
    </div>
    {data.reference ? <p className="cp-note">잠정 기본점수 <b>{score(data.reference.base)}</b> / 100 · 검토 제안 <b>{score(data.reference.review_suggestion)}</b><br />가점 제외 · 심사위원 승인 전 · CSV 검토 제안은 확정 점수가 아닙니다.</p> : <p className="cp-note">발표용 배점 초안: 자격 30 · 교육 20 · 경험 20 · 자기소개서 30. 실제 CSV 대응을 등록한 뒤 표시합니다.</p>}
    <div className="cp-requirements"><div><h4>필수요건</h4><p>{job.required || '등록된 요건 없음'}</p><small>충족 여부: {data.reference?.eligibility || '확인 결과 연결 대기'}</small></div><div><h4>우대요건</h4><p>{job.preferred || '등록된 요건 없음'}</p><small>충족 여부·가점: 별도 판정 연결 대기</small></div></div>
    <div className="cp-heading"><div><h3>자기소개서 기반 역량 분석</h3><p className="cp-note">확인된 행동의 수준을 보여 주는 참고 정보입니다.</p></div>{data.can_review && <button onClick={analyze} disabled={busy || !data.model_configured || !data.sources.length}>{busy ? '분석 중…' : data.proposal ? '역량 다시 분석' : '역량 분석'}</button>}</div>
    <p className="cp-note">승인된 근거 범위에서 분석 · 문항 및 전체 맥락 연결 전 · 기준 {data.criteria.version}</p>
    {!!data.analyses.length && <details><summary>분석 기록 ({data.analyses.length})</summary>{data.analyses.map(x => <p className="cp-note" key={x.id}>{new Date(x.created * 1000).toLocaleString('ko-KR')} · {x.model} · {x.criteria_version} · {x.current_source ? '현재 근거 버전' : '이전 근거 버전'}</p>)}</details>}
    {!data.model_configured && <p className="notice">로컬 모델 연결 대기. 설정 후 승인된 근거로 분석할 수 있습니다.</p>}
    {error && <p className="error" role="alert">{error}</p>}
    {data.stale && <p className="notice" role="status">근거 또는 기준이 변경됐습니다. 이전 결과는 참고용으로만 남으며 다시 분석해야 합니다.</p>}
    <div className="cp-layout"><div className="cp-chart"><Radar data={data} selected={axis.id} select={setSelected} /><p className="cp-note">회색 ○ 미평가 · 빈 항목은 0점이 아닙니다.<br />1~3은 행동 수준 구분이며 점수 간 간격·차트 면적을 비교하지 않습니다.</p>
      <div className="cp-axis-list">{data.criteria.axes.map(a => {
        const r = latest(data, a.id), p = data.proposal?.items.find(x => x.axis_id === a.id), value = r || p;
        return <button key={a.id} aria-pressed={a.id === axis.id} onClick={() => setSelected(a.id)}><span>{a.label}</span><span>{data.stale ? '재분석 필요' : value?.level != null ? `${textLevel(value.level)} · ${r ? '검토 후' : 'AI 제안'}` : value ? states[value.status] : '분석 전'}</span></button>;
      })}</div></div>
      <div className="cp-detail"><h4>{axis.label}</h4>
        <p><b>AI 제안: {textLevel(proposal?.level)}</b>{proposal && ` · ${states[proposal.status]}`}</p>
        {review && <p><b>담당자 검토: {textLevel(review.level)}</b> · {decisions[review.decision]} · {states[review.status]}</p>}
        <details><summary>행동 수준 기준 보기</summary><ol>{axis.levels.map(x => <li key={x}>{x}</li>)}</ol><p className="cp-note">초안 기준입니다. 높은 수준의 행동이 없다는 이유로 낮은 수준을 부여하지 않습니다.</p></details>
        <h5>판단 근거</h5>
        {proposal?.citations.length ? proposal.citations.map((x, i) => <blockquote key={`${x.evidence_id}-${i}`}><p>{x.quote}</p><small>승인된 근거 · {x.evidence_id}</small></blockquote>) : <p className="cp-note">{proposal ? '평가에 사용할 근거가 확인되지 않았습니다.' : '분석 후 근거와 판단 사유가 표시됩니다.'}</p>}
        {proposal && <><h5>확인된 본인 행동</h5><p>{proposal.action || '확인 필요'}</p><h5>판단 사유</h5><p>{proposal.reason}</p>{proposal.missing && <><h5>부족한 정보</h5><p>{proposal.missing}</p></>}</>}
        <h5>추가 확인 질문</h5><p>{proposal?.question || axis.question}</p>
        {review && <><h5>검토 사유·선택 근거</h5><p>{review.reason}</p>{review.evidence_ids.map(id => <blockquote key={id}>{data.sources.find(x => x.evidence_id === id)?.quote || '현재 표시 승인된 근거 없음'}</blockquote>)}</>}
        {data.proposal && proposal && <ReviewForm key={`${path}/${data.proposal.id}/${axis.id}`} data={data} axis={axis} proposal={proposal} path={path} saved={setData} />}
        {!data.stale && <details><summary>현재 분석의 검토 이력 ({data.history.filter(x => x.axis_id === axis.id).length})</summary>{data.history.filter(x => x.axis_id === axis.id).sort((a,b) => b.revision-a.revision).map(x => <article key={x.id}><b>{decisions[x.decision]} · {textLevel(x.level)} · 수정 {x.revision}</b><p>{x.reason}</p><small>{new Date(x.created * 1000).toLocaleString('ko-KR')}</small></article>)}</details>}
      </div></div>
  </section>;
}

function ReviewForm({ data, axis, proposal, path, saved }: { data: View; axis: Axis; proposal: Proposal; path: string; saved: (v: View) => void }) {
  const [decision, setDecision] = useState<Decision>('APPROVE');
  const [status, setStatus] = useState<Status>(proposal.status);
  const [level, setLevel] = useState<number | null>(proposal.level);
  const [ids, setIds] = useState(proposal.citations.map(x => x.evidence_id));
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<{ signature: string; id: string } | null>(null);
  const [baseRevision, setBaseRevision] = useState(latest(data, axis.id)?.revision || 0);
  const changed = (latest(data, axis.id)?.revision || 0) !== baseRevision;
  const submit = async () => {
    const body = { proposal_id: data.proposal!.id, axis_id: axis.id, expected_revision: baseRevision, decision, status, level: status === 'EVALUABLE' ? level : null, evidence_ids: ids, reason: reason.trim() };
    const signature = JSON.stringify(body);
    if (pending.current?.signature !== signature) pending.current = { signature, id: crypto.randomUUID() };
    setBusy(true); setError('');
    try { const result = await api<View>(path + '/reviews', send('POST', { ...body, request_id: pending.current.id })); saved(result); setBaseRevision(latest(result, axis.id)?.revision || 0); pending.current = null; setReason(''); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  if (!data.can_review) return <p className="cp-note">현재 역량 검토 저장은 공고 관리자에게만 허용됩니다.</p>;
  return <form className="cp-form" onSubmit={e => { e.preventDefault(); void submit(); }}><h5>담당자 검토</h5>
    <fieldset disabled={busy || data.stale}><legend>제안 검토 결과</legend><select aria-label="검토 방식" value={decision} onChange={e => { const next = e.target.value as Decision; setDecision(next); if (next === 'HOLD' && status === 'EVALUABLE') setStatus('INTERPRETATION_REQUIRED'); }}>{Object.entries(decisions).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
      {decision !== 'APPROVE' && <><select aria-label="평가 상태" value={status} onChange={e => setStatus(e.target.value as Status)}>{Object.entries(states).filter(([v]) => decision !== 'HOLD' || v !== 'EVALUABLE').map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select>
        {decision === 'MODIFY' && status === 'EVALUABLE' && <select aria-label="수정 수준" value={level ?? ''} required onChange={e => setLevel(e.target.value ? Number(e.target.value) : null)}><option value="">수준 선택</option>{axis.levels.map((label, i) => <option key={i} value={i+1}>{i+1}단계: {label}</option>)}</select>}
        <div className="cp-source-options">{data.sources.map(s => <label key={s.evidence_id}><input type="checkbox" checked={ids.includes(s.evidence_id)} onChange={e => setIds(e.target.checked ? [...ids, s.evidence_id] : ids.filter(x => x !== s.evidence_id))} />{s.quote}{!s.eligible && <small> · 본인 수행 확인 필요: 수준 부여에 사용 불가</small>}</label>)}</div></>}
      <label>검토 사유 (필수)<textarea maxLength={2000} required value={reason} onChange={e => setReason(e.target.value)} placeholder="선택한 근거와 행동 기준이 어떻게 대응하는지 적어 주세요." /></label>
      {changed && <p className="notice">다른 판정이 저장됐습니다. 위 이력을 확인한 뒤 <button type="button" onClick={() => setBaseRevision(latest(data, axis.id)?.revision || 0)}>최신 판정 확인 완료</button></p>}
      <button type="submit" disabled={!reason.trim() || changed}>{busy ? '저장 중…' : '검토 저장'}</button>
    </fieldset>{error && <p className="error" role="alert">{error}</p>}</form>;
}
