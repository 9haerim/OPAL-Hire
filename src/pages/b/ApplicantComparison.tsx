import { useEffect, useState } from 'react';
import { axes } from './CompetencyRadar';
import { getCompetencyResults, type CompetencyItem, type CompetencyResults } from './resultsApi';
import type { RankRow } from './types';
import './applicant-comparison.css';

const colors = ['var(--compare-teal)','var(--compare-purple)','#459ce7','#df8236','#d86690','#7386e8',
  '#819834','#af7192','#4b9fa9','#a98244','#77849a','#bc6351'];
type Profile = { items: CompetencyItem[]; message?: string; state?: '비공개' | '결과 없음' | '조회 실패' };

function profile(result: CompetencyResults): Profile {
  if (!result.levels_visible) return { items: [], state: '비공개', message: '비공개' };
  if (!result.available) return { items: [], state: '결과 없음', message: result.message || '결과 없음' };
  return { items: result.items || [] };
}

function level(item?: CompetencyItem) {
  return item && !item.stale && item.status === 'EVALUABLE' ? item.level : null;
}

function cell(item?: CompetencyItem) {
  if (item?.stale) return '재분석 필요';
  const value = level(item);
  const label = value == null ? '미평가' : value + '단계';
  return item?.needs_review ? label + ' · 확인 필요' : label;
}

function point(index: number, radius: number) {
  const angle = index * 2 * Math.PI / axes.length;
  return { x: 220 + radius * Math.sin(angle), y: 168 - radius * Math.cos(angle) };
}

function AxisComparison({ axis, rows, profiles, onDetail }: {
  axis: string; rows: RankRow[]; profiles: Record<string, Profile>; onDetail: (id: string) => void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const label = axes.find(([id]) => id === axis)?.[1];
  const groups = new Map<string, RankRow[]>(['3단계', '2단계', '1단계', '미평가', '재분석 필요'].map(name => [name, []]));
  const itemFor = (id: string) => profiles[id]?.items.find(item => item.axis_id === axis);
  for (const row of rows) {
    const id = row.candidate_id, result = profiles[id], item = itemFor(id);
    const value = level(item);
    const name = !result ? '불러오는 중' : result.state ?? (item?.stale ? '재분석 필요' : value == null ? '미평가' : value + '단계');
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(row);
  }
  const selectedRow = rows.find(row => row.candidate_id === chosen);
  const selectedItem = chosen ? itemFor(chosen) : undefined;
  return <section className="comparison-axis" aria-label={label + ' 단계별 분포'}>
    <h4>{label} <small>전체 {rows.length}명</small></h4>
    <div className={'comparison-axis-layout' + (selectedRow ? ' expanded' : '')}><div>
    {Array.from(groups, ([name, members]) => <div className="comparison-band" key={name}>
      <strong>{name} <small>{members.length}명</small></strong>
      <div>{members.map(row => <button key={row.candidate_id} aria-pressed={chosen === row.candidate_id}
        onClick={() => setChosen(chosen === row.candidate_id ? null : row.candidate_id)}>{row.alias || row.candidate_id}
        {itemFor(row.candidate_id)?.needs_review && <span className="comparison-alert" role="img" aria-label="확인 필요" title="확인 필요">!</span>}</button>)}</div>
    </div>)}
    </div>
    {chosen && selectedRow && <div className="comparison-evidence" aria-live="polite">
      <div className="row wrap between"><h4>{selectedRow.alias || chosen} · {label} 근거</h4>
        <button onClick={() => onDetail(chosen)}>지원자 상세</button></div>
      <p>{profiles[chosen]?.message || (profiles[chosen] ? cell(selectedItem) : '불러오는 중…')}</p>
      {selectedItem && !selectedItem.stale && <>
        {selectedItem.citations.length > 0 && <section><h5>지원서 구절</h5>
          {selectedItem.citations.map((citation, i) => <blockquote key={i}>{citation.quote}</blockquote>)}</section>}
        {selectedItem.reason && <section className="comparison-reason"><h5>판단 이유</h5>
          <p>{selectedItem.reason}</p></section>}
        {!selectedItem.citations.length && <p>표시할 승인 근거가 없습니다.</p>}
      </>}
    </div>}</div>
  </section>;
}

export default function ApplicantComparison({ jobId, rows, onDetail }: {
  jobId: string; rows: RankRow[]; onDetail: (id: string) => void;
}) {
  const [shown, setShown] = useState(() => new Set(rows.slice(0, 2).map(r => r.candidate_id)));
  const [axis, setAxis] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  useEffect(() => {
    let active = true;
    setProfiles({});
    async function load() {
      for (let i = 0; active && i < rows.length; i += 4) {
        const batch = await Promise.all(rows.slice(i, i + 4).map(async row => {
          const id = row.candidate_id;
          try { return [id, profile(await getCompetencyResults(jobId, id))] as const; }
          catch { return [id, { items: [], state: '조회 실패', message: '조회 실패' }] as const; }
        }));
        if (active) setProfiles(prev => ({ ...prev, ...Object.fromEntries(batch) }));
      }
    }
    void load();
    return () => { active = false; };
  }, [jobId, rows]);
  const selected = rows.filter(r => shown.has(r.candidate_id)).length;
  function toggle(id: string) {
    setShown(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  return <section className="comparison">
    <header><h3>지원자 역량 비교</h3>
      <p className="muted">자기소개서 기반 AI 제안 · 1~3단계 · 총점 산정 제외</p></header>
    <div role="group" aria-label="비교할 역량" className="comparison-tabs">
      <button aria-pressed={axis === null} onClick={() => setAxis(null)}>전체 역량</button>
      {axes.map(([id, name]) => <button key={id} aria-pressed={axis === id} onClick={() => setAxis(id)}>{name}</button>)}
    </div>
    {axis ? <AxisComparison key={axis} axis={axis} rows={rows} profiles={profiles} onDetail={onDetail}/> :
    <div className="comparison-grid">
      <div>
        <div className="comparison-legend" aria-label="선택한 지원자">{rows.map((row, index) => shown.has(row.candidate_id) &&
          <span key={row.candidate_id}><i style={{borderColor: colors[index % colors.length], borderTopStyle: (['solid','dashed','dotted'] as const)[index % 3]}}/>
            {row.alias || row.candidate_id}</span>)}</div>
        <svg viewBox="0 0 440 326" role="img" aria-label={'지원자 ' + selected + '명의 역량 비교. 각 축은 1~3단계입니다.'}>
          {[1, 2, 3].map(n => <polygon key={n} points={axes.map((_, i) => {
            const p = point(i, n * 41); return [p.x, p.y].join(',');
          }).join(' ')} fill="none" stroke="var(--line)" />)}
          {axes.map(([id, label], i) => {
            const end = point(i, 123), pos = point(i, 151);
            return <g key={id}><line x1="220" y1="168" x2={end.x} y2={end.y} stroke="var(--line)" />
              <text x={pos.x} y={pos.y} textAnchor="middle">{label}</text></g>;
          })}
          {rows.map((row, index) => {
            const id = row.candidate_id;
            if (!shown.has(id)) return null;
            const values = axes.map(([axis]) => level(profiles[id]?.items.find(item => item.axis_id === axis)));
            return <g key={id} stroke={colors[index % colors.length]} fill={colors[index % colors.length]}>
              <title>{row.alias || id}</title>
              {values.map((value, i) => {
                if (value == null) return null;
                const p = point(i, value * 41), next = (i + 1) % axes.length;
                const adjacent = values[next], q = point(next, (adjacent ?? 0) * 41);
                return <g key={i}>{adjacent != null && <line x1={p.x} y1={p.y} x2={q.x} y2={q.y}
                  strokeWidth="2" strokeDasharray={['none','6 3','2 3'][index % 3]} />}
                  <circle cx={p.x} cy={p.y} r="3.2" /></g>;
              })}
            </g>;
          })}
          {[1, 2, 3].map(n => <text key={n} x="227" y={168 - n * 41 + 4}>{n}</text>)}
        </svg>
        <p className="muted">{selected ? '단계가 있는 축에만 점을 표시합니다.' : '비교할 지원자를 선택하세요.'}</p>
      </div>
      <section className="comparison-picker" aria-label="지원자 선택">
        <h4>지원자 선택 <small>{selected} / {rows.length}명</small></h4>
        <div className="comparison-buttons">{rows.map((row, index) => {
          const id = row.candidate_id, active = shown.has(id);
          return <button key={id} aria-pressed={active} onClick={() => toggle(id)}
            style={active ? {borderColor: colors[index % colors.length]} : undefined}>
            <span aria-hidden="true" style={{color: colors[index % colors.length]}}>{active ? '✓' : ''}</span>
            {row.alias || id}</button>;
        })}</div>
        <div className="comparison-actions">
          <button onClick={() => setShown(new Set(rows.map(r => r.candidate_id)))}>전체 선택</button>
          <button onClick={() => setShown(new Set())}>전체 해제</button>
        </div>
        {rows.filter(r => shown.has(r.candidate_id) && (!profiles[r.candidate_id] || profiles[r.candidate_id].message)).map(r =>
          <p className="muted" key={r.candidate_id}>{r.alias || r.candidate_id} · {profiles[r.candidate_id]?.message || '불러오는 중…'}</p>)}
      </section>
    </div>}
  </section>;
}
