// 온톨로지 보기 5종: 유형별 목록 · 계층 · 지식 지도 · 관계 탐색기 · 구성 통계
import { useMemo, useState } from "react";
import { ChevronRight, ChevronDown, Search } from "lucide-react";
import {
  type Graph,
  type ONode,
  colorOf,
  typeLabel,
  relationText,
  search,
  countByType,
  countByRelation,
  descendantCount,
  pathTo,
  radialLayout,
  ego,
  forceLayout,
  short,
} from "./model";

export interface ViewProps {
  g: Graph;
  selected: string | undefined;
  onSelect: (id: string) => void;
  onOpen: (id: string, view: "map" | "explore") => void;
}

function Dot({ color }: { color: string }) {
  return <span className="ix-dot" style={{ background: color }} aria-hidden />;
}

export function TypeChip({ g, node }: { g: Graph; node: ONode }) {
  return (
    <span className="ix-chip">
      <Dot color={colorOf(g, node)} />
      {typeLabel(g, node)}
    </span>
  );
}

/* ───────── 개념 상세(오른쪽 패널) ───────── */
export function NodeDetail({ g, selected, onSelect, onOpen }: ViewProps) {
  const node = selected ? g.byId.get(selected) : undefined;
  if (!node)
    return (
      <aside className="ix-detail ix-detail-empty">
        <p>개념을 선택하면 정의와 연결된 개념이 여기에 나타납니다.</p>
      </aside>
    );
  const groups = new Map<
    string,
    { id: string; label: string; node: ONode }[]
  >();
  for (const l of g.links.get(node.id) ?? []) {
    const key = relationText(g, l);
    const list = groups.get(key) ?? [];
    list.push({ id: l.other.id, label: l.other.label, node: l.other });
    groups.set(key, list);
  }
  const path = pathTo(g, node.id);
  return (
    <aside className="ix-detail" aria-label="개념 상세">
      <TypeChip g={g} node={node} />
      <h3>{node.label}</h3>
      {node.code && <div className="ix-code">코드 {node.code}</div>}
      {path.length > 1 && (
        <nav className="ix-path" aria-label="상위 경로">
          {path.map((id, i) => (
            <span key={id}>
              {i > 0 && <ChevronRight size={12} aria-hidden />}
              {id === node.id ? (
                <b>{short(g.byId.get(id)!.label, 16)}</b>
              ) : (
                <button type="button" onClick={() => onSelect(id)}>
                  {short(g.byId.get(id)!.label, 16)}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}
      {node.definition && <p>{node.definition}</p>}
      {node.owl_class && (
        <p className="ix-muted ix-small ix-owl-class">
          OWL 클래스 <code>{node.owl_class.id}</code>
          {node.owl_class.parent ? <> · 상위 <code>{node.owl_class.parent}</code></> : null}
        </p>
      )}
      {!!node.aliases?.length && (
        <p className="ix-muted">다른 표현: {node.aliases.join(", ")}</p>
      )}
      <div className="ix-detail-actions">
        <button
          type="button"
          className="button quiet"
          onClick={() => onOpen(node.id, "map")}
        >
          지식 지도에서 보기
        </button>
        <button
          type="button"
          className="button quiet"
          onClick={() => onOpen(node.id, "explore")}
        >
          관계 탐색
        </button>
      </div>
      {[...groups].map(([rel, list]) => (
        <div key={rel} className="ix-rel-group">
          <h4>
            {rel} <span className="ix-muted">{list.length}</span>
          </h4>
          <ul>
            {list.slice(0, 30).map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => onSelect(x.id)}>
                  <Dot color={colorOf(g, x.node)} />
                  {x.label}
                </button>
              </li>
            ))}
            {list.length > 30 && (
              <li className="ix-muted">외 {list.length - 30}개</li>
            )}
          </ul>
        </div>
      ))}
    </aside>
  );
}

/* ───────── ① 유형별 목록 ───────── */
export function ListView({ g, selected, onSelect }: ViewProps) {
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const results = useMemo(() => search(g, q, type || undefined), [g, q, type]);
  const counts = countByType(g);
  return (
    <div className="ix-list-view">
      <div className="ix-facets" role="group" aria-label="유형 필터">
        <button
          type="button"
          className={"ix-facet" + (type === "" ? " active" : "")}
          aria-pressed={type === ""}
          onClick={() => setType("")}
        >
          전체 <span>{g.data.nodes.length}</span>
        </button>
        {counts.map(({ type: t, count }) => (
          <button
            key={t.id}
            type="button"
            className={"ix-facet" + (type === t.id ? " active" : "")}
            aria-pressed={type === t.id}
            onClick={() => setType(t.id)}
          >
            <Dot color={t.color} />
            {t.label} <span>{count}</span>
          </button>
        ))}
      </div>
      <label className="search ix-search">
        <Search size={16} aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="개념 이름, 코드, 다른 표현으로 찾기"
          aria-label="개념 검색"
        />
      </label>
      <div className="ix-muted ix-small">
        {results.length >= 200
          ? "200개 이상 — 검색어를 더 입력해 주세요"
          : `${results.length}개`}
      </div>
      <ul className="ix-results">
        {results.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              className={selected === n.id ? "active" : ""}
              aria-current={selected === n.id || undefined}
              onClick={() => onSelect(n.id)}
            >
              <Dot color={colorOf(g, n)} />
              <span className="ix-label">{n.label}</span>
              <span className="ix-muted ix-small">
                {typeLabel(g, n)}
                {n.code ? ` · ${n.code}` : ""}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────── ② 계층 ───────── */
function TreeRow({
  g,
  id,
  depth,
  trail,
  open,
  toggle,
  selected,
  onSelect,
}: {
  g: Graph;
  id: string;
  depth: number;
  trail: string[];
  open: Set<string>;
  toggle: (key: string) => void;
  selected?: string;
  onSelect: (id: string) => void;
}) {
  const node = g.byId.get(id)!;
  const kids = (g.children.get(id) ?? []).filter((k) => !trail.includes(k));
  const key = [...trail, id].join("/");
  const isOpen = open.has(key);
  return (
    <li>
      <div
        className={"ix-tree-row" + (selected === id ? " active" : "")}
        style={{ paddingLeft: depth * 18 }}
      >
        {kids.length ? (
          <button
            type="button"
            className="ix-twist"
            aria-expanded={isOpen}
            aria-label={(isOpen ? "접기: " : "펼치기: ") + node.label}
            onClick={() => toggle(key)}
          >
            {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="ix-twist" aria-hidden />
        )}
        <button
          type="button"
          className="ix-tree-label"
          onClick={() => onSelect(id)}
        >
          <Dot color={colorOf(g, node)} />
          {node.label}
          {kids.length > 0 && (
            <span className="ix-muted ix-small"> {kids.length}</span>
          )}
        </button>
      </div>
      {isOpen && kids.length > 0 && (
        <ul>
          {kids.map((k) => (
            <TreeRow
              key={k}
              g={g}
              id={k}
              depth={depth + 1}
              trail={[...trail, id]}
              open={open}
              toggle={toggle}
              selected={selected}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function TreeView({ g, selected, onSelect }: ViewProps) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(g.roots));
  const toggle = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const loose = g.data.nodes.filter(
    (n) => !g.children.has(n.id) && !g.parents.has(n.id),
  ).length;
  if (!g.roots.length)
    return (
      <div className="empty">
        계층 관계(tree)가 지정된 관계 유형이 아직 없습니다.
      </div>
    );
  return (
    <div>
      <div className="toolbar ix-tree-tools">
        <button
          type="button"
          className="button quiet"
          onClick={() => setOpen(new Set())}
        >
          모두 접기
        </button>
        <span className="ix-muted ix-small">
          최상위 {g.roots.length}개
          {loose ? ` · 계층에 속하지 않은 개념 ${loose}개` : ""}
        </span>
      </div>
      <ul className="ix-tree" role="tree">
        {g.roots.map((r) => (
          <TreeRow
            key={r}
            g={g}
            id={r}
            depth={0}
            trail={[]}
            open={open}
            toggle={toggle}
            selected={selected}
            onSelect={onSelect}
          />
        ))}
      </ul>
    </div>
  );
}

/* ───────── ③ 지식 지도(방사형) ───────── */
export function MapView({
  g,
  center,
  onCenter,
  onSelect,
}: {
  g: Graph;
  center: string;
  onCenter: (id: string) => void;
  onSelect: (id: string) => void;
}) {
  const { placed, hidden } = useMemo(
    () => radialLayout(g, center),
    [g, center],
  );
  const pos = new Map(placed.map((p) => [p.id, p]));
  const crowded = placed.filter((p) => p.ring === 1).length > 10;
  const path = pathTo(g, center);
  const R = 340;
  return (
    <div className="ix-graph-wrap">
      <nav className="ix-path" aria-label="지도 위치">
        {path.map((id, i) => (
          <span key={id}>
            {i > 0 && <ChevronRight size={12} aria-hidden />}
            <button
              type="button"
              onClick={() => onCenter(id)}
              disabled={id === center}
            >
              {short(g.byId.get(id)!.label, 18)}
            </button>
          </span>
        ))}
      </nav>
      <svg
        className="ix-svg"
        viewBox={`${-R - 80} ${-R} ${2 * R + 160} ${2 * R}`}
        role="img"
        aria-label={`${g.byId.get(center)?.label} 중심 지식 지도`}
      >
        <circle r={150} className="ix-ring" />
        <circle r={290} className="ix-ring" />
        {placed
          .filter((p) => p.parent)
          .map((p) => {
            const q = pos.get(p.parent!)!;
            return (
              <line
                key={"l" + p.id}
                x1={q.x}
                y1={q.y}
                x2={p.x}
                y2={p.y}
                className="ix-edge"
              />
            );
          })}
        {placed.map((p) => {
          const n = g.byId.get(p.id)!;
          const r = p.ring === 0 ? 30 : p.ring === 1 ? 13 : 6;
          const hasKids = g.children.has(p.id);
          const right = p.x >= 0;
          return (
            <g
              key={p.id}
              transform={`translate(${p.x},${p.y})`}
              className="ix-node"
              tabIndex={0}
              role="button"
              aria-label={`${n.label} (${typeLabel(g, n)})`}
              onClick={() =>
                p.ring && hasKids ? onCenter(p.id) : onSelect(p.id)
              }
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  p.ring && hasKids ? onCenter(p.id) : onSelect(p.id);
                }
              }}
            >
              <title>{n.label}</title>
              <circle r={r} fill={colorOf(g, n)} />
              {p.ring === 0 ? (
                <text y={50} textAnchor="middle" className="ix-t-center">
                  {short(n.label, 16)}
                </text>
              ) : p.ring === 1 && !crowded ? (
                <text y={-19} textAnchor="middle" className="ix-t1">
                  {short(n.label, 11)}
                </text>
              ) : (
                <text
                  x={right ? r + 4 : -r - 4}
                  y={4}
                  textAnchor={right ? "start" : "end"}
                  className={p.ring === 1 ? "ix-t1" : "ix-t2"}
                >
                  {short(n.label, p.ring === 1 ? 10 : 9)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <p className="ix-muted ix-small">
        가운데 개념 → 안쪽 원(바로 아래 개념) → 바깥 원(그 아래 개념). 원을
        누르면 그 개념을 중심으로 다시 그립니다.
        {hidden > 0 && ` 바깥 원에서 ${hidden}개는 생략했습니다.`}
      </p>
    </div>
  );
}

/* ───────── ④ 관계 탐색기(이웃 그래프) ───────── */
export function ExploreView({
  g,
  focus,
  onFocus,
  history,
  onBack,
}: {
  g: Graph;
  focus: string;
  onFocus: (id: string) => void;
  history: string[];
  onBack: (index: number) => void;
}) {
  const { links, hidden } = useMemo(() => ego(g, focus), [g, focus]);
  const layout = useMemo(
    () => forceLayout([focus, ...links.map((l) => l.other.id)]),
    [focus, links],
  );
  const pos = new Map(layout.map((p) => [p.id, p]));
  const center = g.byId.get(focus)!;
  const R = 300;
  return (
    <div className="ix-graph-wrap">
      <nav className="ix-path" aria-label="탐색 기록">
        {history.map((id, i) => (
          <span key={i + id}>
            {i > 0 && <ChevronRight size={12} aria-hidden />}
            <button
              type="button"
              onClick={() => onBack(i)}
              disabled={i === history.length - 1}
            >
              {short(g.byId.get(id)?.label ?? id, 14)}
            </button>
          </span>
        ))}
      </nav>
      <svg
        className="ix-svg"
        viewBox={`${-R - 90} ${-R} ${2 * R + 180} ${2 * R}`}
        role="img"
        aria-label={`${center.label}과 연결된 개념`}
      >
        {links.map((l) => {
          const p = pos.get(l.other.id)!;
          return (
            <g key={"e" + l.other.id}>
              <line x1={0} y1={0} x2={p.x} y2={p.y} className="ix-edge" />
              <text
                x={p.x * 0.5}
                y={p.y * 0.5 - 4}
                textAnchor="middle"
                className="ix-t-rel"
              >
                {short(relationText(g, l), 10)}
              </text>
            </g>
          );
        })}
        {links.map((l) => {
          const p = pos.get(l.other.id)!;
          const right = p.x >= 0;
          return (
            <g
              key={l.other.id}
              transform={`translate(${p.x},${p.y})`}
              className="ix-node"
              tabIndex={0}
              role="button"
              aria-label={`${l.other.label}로 이동`}
              onClick={() => onFocus(l.other.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onFocus(l.other.id);
                }
              }}
            >
              <title>{l.other.label}</title>
              <circle r={10} fill={colorOf(g, l.other)} />
              <text
                x={right ? 15 : -15}
                y={4}
                textAnchor={right ? "start" : "end"}
                className="ix-t2"
              >
                {short(l.other.label, 11)}
              </text>
            </g>
          );
        })}
        <g className="ix-node">
          <circle r={28} fill={colorOf(g, center)} />
          <text y={48} textAnchor="middle" className="ix-t-center">
            {short(center.label, 16)}
          </text>
        </g>
      </svg>
      <p className="ix-muted ix-small">
        가운데 개념과 바로 연결된 개념입니다. 선 위의 글자는 관계 이름, ‘←’는
        반대 방향 관계입니다. 개념을 누르면 그 개념으로 이동합니다.
        {hidden > 0 &&
          ` 연결 ${hidden}개는 생략했습니다(오른쪽 상세에서 전체 확인).`}
      </p>
    </div>
  );
}

/* ───────── ⑤ 구성 통계 ───────── */
export function StatsView({ g }: { g: Graph }) {
  const types = countByType(g);
  const rels = countByRelation(g);
  const maxT = Math.max(1, ...types.map((t) => t.count));
  const maxR = Math.max(1, ...rels.map((r) => r.count));
  const big = [...g.roots]
    .sort((a, b) => descendantCount(g, b) - descendantCount(g, a))
    .slice(0, 5);
  return (
    <div className="ix-stats">
      <section>
        <h3>유형별 개념 수</h3>
        {types.map(({ type, count }) => (
          <div key={type.id} className="ix-bar-row">
            <span>{type.label}</span>
            <span className="ix-bar">
              <i
                style={{
                  width: `${(count / maxT) * 100}%`,
                  background: type.color,
                }}
              />
            </span>
            <b>{count}</b>
          </div>
        ))}
      </section>
      <section>
        <h3>관계 유형별 연결 수</h3>
        {rels.map(({ rel, count }) => (
          <div key={rel.id} className="ix-bar-row">
            <span>{rel.label}</span>
            <span className="ix-bar">
              <i style={{ width: `${(count / maxR) * 100}%` }} />
            </span>
            <b>{count}</b>
          </div>
        ))}
      </section>
      <section>
        <h3>가장 큰 최상위 개념</h3>
        <ol className="ix-plain">
          {big.map((id) => (
            <li key={id}>
              {g.byId.get(id)!.label}{" "}
              <span className="ix-muted">
                아래 개념 {descendantCount(g, id)}개
              </span>
            </li>
          ))}
        </ol>
      </section>
      <section>
        <h3>근거 연결 현황</h3>
        <p className="ix-muted">
          지원서 근거가 어떤 개념에 많이 연결됐는지는 분석 결과가 쌓이면 이곳에
          표시합니다. 이 화면은 공개 소개 화면이므로 지원자 정보는 표시하지
          않고, 공고 단위의 집계만 보여 줄 예정입니다.
        </p>
      </section>
    </div>
  );
}
