import type { CompetencyItem } from './resultsApi';

export const axes = [['problem_solving','문제해결'],['collaboration','협업'],['communication','의사소통'],['responsibility','책임 있는 수행'],['learning','학습·적응']];
type State = 'ok' | 'wait' | 'missing';
// 레이더 점·글자·아래 항목 버튼·범례가 모두 같은 색을 쓴다(미평가 회색 / 확인 필요 주황 / 수준 제안 민트).
const COLOR: Record<State, string> = { ok: 'var(--focus)', wait: 'var(--b-radar-wait)', missing: 'var(--b-radar-missing)' };

export default function CompetencyRadar({ items, visible, onSelect, selected }: { items: CompetencyItem[]; visible: boolean; onSelect: (id: string) => void; selected?: string | null }) {
  const point = (i: number, r: number) => [210 + Math.sin(i * Math.PI * 2 / 5) * r, 174 - Math.cos(i * Math.PI * 2 / 5) * r];
  const values = axes.map(([id]) => {
    const item = items.find(x => x.axis_id === id);
    return visible && item && !item.stale && item.status === 'EVALUABLE' ? item.level : null;
  });
  const state = (i: number): State => {
    const item = items.find(x => x.axis_id === axes[i][0]);
    if (item?.needs_review) return 'wait';
    return values[i] == null ? 'missing' : 'ok';
  };
  const stateText = (i: number) => {
    const n = values[i], s = state(i);
    if (!visible) return '비공개';
    if (n == null) return s === 'wait' ? '미평가 · 확인 필요' : '미평가';
    return `${n}단계${s === 'wait' ? ' · 확인 필요' : ''}`;
  };
  return <div className="b-radar-wrap"><h3>자기소개서 기반 역량</h3><p className="b-note">AI 제안 · 항목을 눌러 근거 확인</p>
    {/* 좌우 여백을 넓혀 "책임 있는 수행 · 확인 필요" 같은 긴 글자가 잘리지 않게 한다 */}
    <svg viewBox="-70 -6 560 368" role="img" aria-label="5개 역량의 1~3단계 제안. 미평가는 회색이며 0점이 아닙니다.">
      {[1,2,3].map(n => <g key={n}><polygon points={axes.map((_,i)=>point(i,n*36).join(',')).join(' ')} fill="none" stroke="var(--line)"/><text x="216" y={174-n*36+14} className="b-radar-tick">{n}</text></g>)}
      {axes.map(([id,name],i)=>{
        const n=values[i], end=point(i,108), p=point(i,(n??3)*36), label=point(i,150), next=values[(i+1)%5], q=point((i+1)%5,(next??0)*36);
        const color=COLOR[state(i)];
        return <g key={id} onClick={()=>onSelect(id)} style={{cursor:'pointer'}}><line x1="210" y1="174" x2={end[0]} y2={end[1]} stroke="var(--line)" strokeDasharray={n==null?'4 4':undefined}/>
          {n!=null&&next!=null&&<line x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke="var(--focus)" strokeWidth="2"/>}
          <circle cx={p[0]} cy={p[1]} r="5" fill={n==null?'var(--surface)':color} stroke={color} strokeWidth="2"/>
          <text x={label[0]} y={label[1]} textAnchor="middle" fill="var(--text)" fontWeight={selected===id?700:400}>{name}</text><text x={label[0]} y={label[1]+24} textAnchor="middle" fill={color} fontWeight="600">{stateText(i)}</text>
        </g>;
      })}
    </svg>
    <div className="b-radar-choices">{axes.map(([id,name],i)=><button key={id} className={'b-radar-choice '+state(i)+(selected===id?' selected':'')} aria-pressed={selected===id} onClick={()=>onSelect(id)}>{name}</button>)}</div>
    <p className="b-radar-legend">
      <span className="missing"><i aria-hidden="true" />미평가</span>
      <span className="wait"><i aria-hidden="true" />확인 필요</span>
      <span className="ok"><i aria-hidden="true" />수준 제안</span>
    </p>
  </div>;
}
