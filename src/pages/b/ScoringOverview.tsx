import { useEffect, useState } from 'react';
import type { Job } from '../../api';
import { type ApplicantDetail, gateNames, points, sectionStatusNames, targetKey } from './types';
import { getCompetencyResults, type CompetencyResults } from './resultsApi';
import CompetencyRadar from './CompetencyRadar';
import { flagNames, levelText, competencyStatusNames } from './CompetencyTab';
import './scoring-overview.css';

type Choice = {kind:'score'|'axis'; id:string; label:string};
export default function ScoringOverview({job,data}:{job:Job;data:ApplicantDetail}) {
  const [competency,setCompetency]=useState<CompetencyResults|null>(null);
  const [error,setError]=useState('');
  const [choice,setChoice]=useState<Choice|null>(null);
  useEffect(()=>{let active=true; getCompetencyResults(job.id,data.candidate_id).then(v=>{if(active)setCompetency(v)}).catch(e=>{if(active)setError(e.message)});return()=>{active=false}},[job.id,data.candidate_id,data.event_count]);
  const e=data.evaluation,s=e.document_score,admin=data.my_role==='admin';
  const draft = admin ? data.scoring_draft : null;
  const sectionsForDisplay = s.sections.map(section => {
    const useDraft = !!draft && section.status === 'UNSCORED' && section.points == null;
    const value = useDraft ? draft![section.item] : section.points;
    return {...section, value, useDraft};
  });
  const pending = sectionsForDisplay.some(section => section.value == null);
  const provisional = sectionsForDisplay.some(section => section.useDraft);
  const base = s.base_score ?? (provisional && !pending && s.quantitative.points != null
    ? sectionsForDisplay.reduce((sum, section) => sum + (section.value ?? 0), s.quantitative.points)
    : null);
  const total = s.total ?? (base != null && s.bonus.points != null ? base + s.bonus.points : null);
  const axis=choice?.kind==='axis'?competency?.items?.find(i=>i.axis_id===choice.id):null;
  const select=(id:string,label:string)=>setChoice({kind:'score',id,label});
  const card=(id:string,label:string,value:string,bad=false)=><button key={id} className={'b-result-value'+(choice?.id===id?' selected':'')+(bad?' bad':'')} aria-pressed={choice?.id===id} onClick={()=>select(id,label)}><span>{label}</span><strong>{value}</strong></button>;
  const sections=data.section.filter(x=>x.score_item===choice?.id);
  const cited=choice?.kind==='score'?data.decisions[targetKey.score(choice.id as 'EDU'|'EXP'|'SI')]?.elements?.flatMap(x=>x.cited.map(c=>c.evidence_id))||[]:[];
  const ids=new Set(cited.length?cited:sections.flatMap(x=>x.evidence_ids));
  const quotes=data.evidence.filter(x=>ids.has(x.evidence_id)&&x.display_quote&&x.display_status==='APPROVED');
  return <div className="b-compact-dashboard">
    <div className="b-compact-results">
      <section className="b-compact-scores" aria-label="서류평가 결과">
        <h3>서류평가 <small>항목을 눌러 근거 확인</small></h3>
        <div className="b-result-values">
          {card('quant','자격',admin?points(s.quantitative.points,s.quantitative.max):'비공개')}
          {sectionsForDisplay.map(x=>card(x.item,x.label,admin ? (x.useDraft ? (x.value == null ? '검토 대기' : points(x.value,x.max)) : points(x.value,x.max)) : '비공개'))}
        </div>
        <div className="b-result-totals">
          {card('base','기본점수',admin?(base == null && provisional ? '검토 대기' : points(base,s.base_max)):'비공개')}
          {card('bonus','가점',admin?(s.bonus.points == null ? '미확인' : points(s.bonus.points)):'비공개')}
          {e.gate.status === 'INELIGIBLE'
            ? <button className="b-result-value b-ineligible-total" onClick={()=>select('required','필수요건')}><span>총점</span><strong>부적격 <small>({e.gate.decision === 'CONFIRM_INELIGIBLE' ? '확인 완료' : '확인 필요'})</small></strong></button>
            : card('total', admin && draft && total == null && base != null ? '총점 (가점 제외)' : '총점',
              admin ? points(total ?? (draft ? base : null)) : '비공개')}
        </div>
         {admin && (provisional || (draft && s.bonus.points == null)) && (
          <p className="b-hitl-message"><strong>심사위원 확인 필요</strong>
            {provisional && ' 표시된 검토안은 심사위원이 근거를 확인한 뒤 확정합니다.'}
            {s.bonus.points == null && ' 가점은 확인 후 총점에 반영됩니다.'}
          </p>
        )}
        {e.gate.status === 'INELIGIBLE' && (
          <p className="b-gate-warning"><strong>필수요건 미충족</strong> · {e.gate.decision === 'CONFIRM_INELIGIBLE' ? '담당자 확인 완료' : '담당자 판정 필요'}</p>
        )}
        <div className="b-result-conditions">
          {card('required','필수요건',gateNames[e.gate.status]||e.gate.status,e.gate.status==='INELIGIBLE')}
          {card('preferred','우대요건','기준 확인')}
          {card('coverage','직무 근거 연결',admin?`${e.relevance.coverage.current}%`:'비공개')}
        </div>
        <small className="muted">— 미채점 · 직무 근거 연결은 참고 지표</small>
      </section>
      <section className="b-compact-radar" aria-label="역량 결과">
        {error?<p role="alert">{error}</p>:competency?.available?<CompetencyRadar items={competency.items||[]} visible={competency.levels_visible} selected={choice?.kind==='axis'?choice.id:null} onSelect={id=>setChoice({kind:'axis',id,label:competency.items?.find(x=>x.axis_id===id)?.axis_name||id})}/>:<p>{competency?.message||'역량 결과 불러오는 중…'}</p>}
      </section>
    </div>
    {choice && <section className="b-selected-evidence" aria-label="선택한 항목의 근거">
      <header className="row between"><h3>{choice.label} · 근거</h3><button className="quiet" onClick={()=>setChoice(null)}>닫기</button></header>
      <div className="b-selected-evidence-body">
        {axis && <>
          <p>{competencyStatusNames[axis.status]} · {levelText(axis,!!competency?.levels_visible)}{axis.needs_review?' · 확인 필요':''}</p>
          {axis.review_flags.length>0&&<p className="b-wait-text">{axis.review_flags.map(f=>flagNames[f]||f).join(' · ')}</p>}
          {axis.citations.map(c=><blockquote key={c.evidence_id} className="b-quote">{c.quote}{c.plan_like&&<small className="b-wait-text">각오·동기 문장 여부 확인 필요</small>}</blockquote>)}
          {axis.reason&&<div className="b-reason-box"><h4>판단 이유</h4><p>{axis.reason}</p></div>}
          {!axis.citations.length&&<p>{axis.stale?'근거가 변경되어 다시 분석해야 합니다.':'표시할 근거가 없습니다.'}</p>}
        </>}
        {choice.kind==='score'&&<>
          {choice.id==='quant'&&<>{e.quantitative.items.map(x=><p key={x.item_id}><b>{x.name}</b> · {admin?`${x.points}점`:'점수 비공개'}<br/>{x.rule}{x.reason&&` · ${x.reason}`}</p>)}{!e.quantitative.items.length&&<p>등록된 자격 근거가 없습니다.</p>}</>}
          {['EDU','EXP','SI'].includes(choice.id)&&<>
            <p>{sectionStatusNames[s.sections.find(x=>x.item===choice.id)!.status]} · {cited.length?'채점에 인용된 근거':'채점 전 참고 근거'}</p>
            {quotes.map(x=><blockquote className="b-quote" key={x.evidence_id}>{x.display_quote}</blockquote>)}
            {!quotes.length&&<p>표시 승인된 근거가 없습니다.</p>}
          </>}
          {choice.id==='required'&&<><p>{job.required||'등록된 필수요건이 없습니다.'}</p><p>{gateNames[e.gate.status]}</p>{e.gate.checks.map((x,i)=><p key={i}>{x}</p>)}{e.gate.review_items.map((x,i)=><p key={i}>{x}</p>)}</>}
          {choice.id==='preferred'&&<><p>{job.preferred||'등록된 우대요건이 없습니다.'}</p><p>우대요건 충족 여부와 가점 적용은 각각 확인합니다.</p></>}
          {choice.id==='bonus'&&<><p>{s.bonus.status==='CONFIRMED'?'가점 확인 완료':'가점 확인 대기'}</p>{s.bonus.applied.map(x=><p key={x}>{x}</p>)}{s.bonus.not_applied.map(x=><p key={x.code}>{x.code} · {x.reason}</p>)}</>}
          {choice.id==='coverage'&&<><p>공고 요건에 연결된 근거의 참고 지표입니다. 공식 점수에 합산하지 않습니다.</p>{data.score.map(r=><div key={r.requirement_id}><b>{r.label}</b>{r.evidence_ids.map(id=>{const x=data.evidence.find(v=>v.evidence_id===id);return x?.display_quote&&x.display_status==='APPROVED'?<blockquote className="b-quote" key={id}>{x.display_quote}</blockquote>:null})}</div>)}</>}
          {['base','total'].includes(choice.id)&&<p>기본점수는 자격·교육·경험·자기소개서 점수의 합계이며 총점에는 확정된 가점이 반영됩니다. 미채점 항목은 0점으로 계산하지 않습니다. 각 점수 항목을 누르면 해당 근거를 볼 수 있습니다.</p>}
        </>}
      </div>
    </section>}
  </div>;
}
