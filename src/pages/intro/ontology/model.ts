// 소개 > 온톨로지 탭의 데이터 형식과 그래프 계산. 화면과 분리해 테스트한다.
// 데이터는 GET /api/ontology (backend/ontology.py). 내부팀 확정 전에는 비어 있다.

export interface NodeType {
  id: string;
  label: string;
  color: string;
  desc?: string;
  example?: string;
}
export interface RelationType {
  id: string;
  label: string;
  desc?: string;
  /** 계층 보기에 쓰는 관계. down = source가 부모, up = target이 부모 */
  tree: "down" | "up" | null;
}
export interface ONode {
  id: string;
  label: string;
  type: string;
  code?: string;
  definition?: string;
  aliases?: string[];
  /** OWL 범위 클래스(Scope-*, v5부터). 개체와 1:1 */
  owl_class?: { id: string; label: string; comment?: string; parent?: string };
}
export interface OEdge {
  source: string;
  target: string;
  type: string;
}
export interface Ontology {
  version?: string;
  source?: string;
  status: "awaiting" | "draft" | "approved";
  updated?: string | null;
  node_types: NodeType[];
  relation_types: RelationType[];
  nodes: ONode[];
  edges: OEdge[];
  standards?: { label: string; desc: string }[];
  /** OWL 파일 구성 요약(클래스·개체·속성 수) */
  owl?: {
    title?: string | null;
    comment?: string | null;
    individuals: number;
    classes: number;
    scope_classes: number;
    relation_group_classes: number;
    record_type_classes: number;
    object_properties: number;
    datatype_properties: number;
    max_depth: number;
  };
  is_example?: boolean;
  example_available?: boolean;
}

export interface Link {
  edge: OEdge;
  other: ONode;
  /** out = 이 노드가 source */
  dir: "out" | "in";
}

export interface Graph {
  data: Ontology;
  byId: Map<string, ONode>;
  types: Map<string, NodeType>;
  rels: Map<string, RelationType>;
  links: Map<string, Link[]>;
  children: Map<string, string[]>;
  parents: Map<string, string[]>;
  roots: string[];
}

const FALLBACK = "#8E9AA6";

export function buildGraph(data: Ontology): Graph {
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const types = new Map(data.node_types.map((t) => [t.id, t]));
  const rels = new Map(data.relation_types.map((r) => [r.id, r]));
  const links = new Map<string, Link[]>();
  const children = new Map<string, string[]>();
  const parents = new Map<string, string[]>();
  const push = <T>(m: Map<string, T[]>, k: string, v: T) => {
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  };
  for (const e of data.edges) {
    const s = byId.get(e.source);
    const t = byId.get(e.target);
    if (!s || !t) continue;
    push(links, s.id, { edge: e, other: t, dir: "out" });
    push(links, t.id, { edge: e, other: s, dir: "in" });
    const tree = rels.get(e.type)?.tree;
    if (!tree) continue;
    const [p, c] = tree === "down" ? [s.id, t.id] : [t.id, s.id];
    if (!(children.get(p) ?? []).includes(c)) {
      push(children, p, c);
      push(parents, c, p);
    }
  }
  const roots = data.nodes
    .filter((n) => children.has(n.id) && !parents.has(n.id))
    .map((n) => n.id);
  return { data, byId, types, rels, links, children, parents, roots };
}

export const colorOf = (g: Graph, n: ONode | undefined) =>
  (n && g.types.get(n.type)?.color) || FALLBACK;
export const typeLabel = (g: Graph, n: ONode | undefined) =>
  (n && g.types.get(n.type)?.label) || n?.type || "";

/** 관계 이름을 읽는 방향으로. 들어오는 관계는 '← 이름'. */
export function relationText(g: Graph, l: Link) {
  const name = g.rels.get(l.edge.type)?.label ?? l.edge.type;
  return l.dir === "out" ? name : `← ${name}`;
}

/** 이름·코드·별칭·정의에서 찾는다. 이름이 앞에서 맞을수록 위로. */
export function search(g: Graph, query: string, type?: string, limit = 200) {
  const q = query.trim().toLowerCase();
  const pool = g.data.nodes.filter((n) => !type || n.type === type);
  if (!q) return pool.slice(0, limit);
  const scored: [number, ONode][] = [];
  for (const n of pool) {
    const label = n.label.toLowerCase();
    let s = -1;
    if (label === q) s = 0;
    else if (label.startsWith(q)) s = 1;
    else if (label.includes(q)) s = 2;
    else if (n.code?.toLowerCase().includes(q)) s = 3;
    else if (n.aliases?.some((a) => a.toLowerCase().includes(q))) s = 4;
    else if (n.definition?.toLowerCase().includes(q)) s = 5;
    if (s >= 0) scored.push([s, n]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].label.localeCompare(b[1].label));
  return scored.slice(0, limit).map((x) => x[1]);
}

export function countByType(g: Graph) {
  return g.data.node_types.map((t) => ({
    type: t,
    count: g.data.nodes.filter((n) => n.type === t.id).length,
  }));
}
export function countByRelation(g: Graph) {
  return g.data.relation_types.map((r) => ({
    rel: r,
    count: g.data.edges.filter((e) => e.type === r.id).length,
  }));
}

/** 계층 아래 개념 수(자기 제외). 여러 부모를 가진 개념도 한 번만 센다. */
export function descendantCount(g: Graph, id: string) {
  const seen = new Set<string>();
  const stack = [...(g.children.get(id) ?? [])];
  while (stack.length) {
    const c = stack.pop()!;
    if (seen.has(c) || c === id) continue;
    seen.add(c);
    stack.push(...(g.children.get(c) ?? []));
  }
  return seen.size;
}

/** 지식 지도 첫 화면 중심: 바로 아래 개념이 3~16개인 개념 중 아래 개념이 가장 많은 것.
 *  (가지가 너무 많거나 적으면 지도가 읽히지 않는다) 없으면 가장 큰 최상위 개념. */
export function defaultCenter(g: Graph) {
  let best: string | undefined;
  let bestN = -1;
  for (const [id, kids] of g.children) {
    if (kids.length < 3 || kids.length > 16) continue;
    const n = descendantCount(g, id);
    if (n > bestN) [best, bestN] = [id, n];
  }
  if (best) return best;
  for (const r of g.roots) {
    const n = descendantCount(g, r);
    if (n > bestN) [best, bestN] = [r, n];
  }
  return best ?? g.data.nodes[0]?.id;
}

/** 지도에서 이 개념을 볼 때의 중심: 아래 개념이 있으면 자신, 없으면 부모. */
export const mapCenterFor = (g: Graph, id: string) =>
  g.children.has(id) ? id : (g.parents.get(id)?.[0] ?? id);

/** 루트에서 이 개념까지의 경로(첫 부모를 따라감). */
export function pathTo(g: Graph, id: string) {
  const path = [id];
  const seen = new Set(path);
  let cur = id;
  while (g.parents.get(cur)?.length) {
    const p = g.parents.get(cur)![0];
    if (seen.has(p)) break;
    seen.add(p);
    path.unshift(p);
    cur = p;
  }
  return path;
}

export interface Placed {
  id: string;
  x: number;
  y: number;
  ring: number;
  parent?: string;
}

/** 지식 지도: 중심 → 1단계(안쪽 원) → 2단계(바깥 원). 2단계는 부모 각도 근처에 모은다. */
export function radialLayout(
  g: Graph,
  center: string,
  r1 = 150,
  r2 = 290,
  maxOuter = 72,
): { placed: Placed[]; hidden: number } {
  const placed: Placed[] = [{ id: center, x: 0, y: 0, ring: 0 }];
  const first = g.children.get(center) ?? [];
  const outer: { id: string; parent: string }[] = [];
  for (const c of first)
    for (const gc of g.children.get(c) ?? [])
      if (
        gc !== center &&
        !first.includes(gc) &&
        !outer.some((o) => o.id === gc)
      )
        outer.push({ id: gc, parent: c }); // 여러 부모를 가진 개념은 처음 만난 부모 옆에 한 번만
  const shown = outer.slice(0, maxOuter);
  const hidden = outer.length - shown.length;
  // 각 1단계 노드가 차지하는 각도 = 자기 2단계 수(최소 1)에 비례
  const weight = first.map((c) =>
    Math.max(1, shown.filter((o) => o.parent === c).length),
  );
  const total = weight.reduce((a, b) => a + b, 0) || 1;
  let angle = -Math.PI / 2;
  first.forEach((c, i) => {
    const span = (weight[i] / total) * Math.PI * 2;
    const mid = angle + span / 2;
    placed.push({
      id: c,
      x: Math.cos(mid) * r1,
      y: Math.sin(mid) * r1,
      ring: 1,
      parent: center,
    });
    const kids = shown.filter((o) => o.parent === c);
    kids.forEach((k, j) => {
      const a = angle + (span * (j + 0.5)) / kids.length;
      placed.push({
        id: k.id,
        x: Math.cos(a) * r2,
        y: Math.sin(a) * r2,
        ring: 2,
        parent: c,
      });
    });
    angle += span;
  });
  return { placed, hidden };
}

/** 관계 탐색기: 선택 개념과 바로 연결된 개념(방향 무관). */
export function ego(g: Graph, id: string, max = 36) {
  const all = g.links.get(id) ?? [];
  const seen = new Set<string>();
  const list: Link[] = [];
  for (const l of all) {
    if (seen.has(l.other.id) || l.other.id === id) continue;
    seen.add(l.other.id);
    list.push(l);
  }
  return { links: list.slice(0, max), hidden: Math.max(0, list.length - max) };
}

/** 결정적(난수 없음) 힘 배치. 중심 고정, 이웃끼리 밀어내고 중심으로 당긴다. */
export function forceLayout(ids: string[], radius = 210, iterations = 160) {
  const n = ids.length;
  const pos = ids.map((_, i) => {
    if (i === 0) return { x: 0, y: 0 };
    const a = ((i - 1) / Math.max(1, n - 1)) * Math.PI * 2 - Math.PI / 2;
    const r = radius * (0.75 + 0.25 * ((i % 3) / 2));
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
  const minGap = Math.min(90, (2 * Math.PI * radius) / Math.max(1, n - 1));
  for (let it = 0; it < iterations; it++) {
    for (let i = 1; i < n; i++) {
      let fx = 0;
      let fy = 0;
      for (let j = 1; j < n; j++) {
        if (i === j) continue;
        const dx = pos[i].x - pos[j].x;
        const dy = pos[i].y - pos[j].y;
        const d = Math.hypot(dx, dy) || 0.01;
        if (d < minGap) {
          fx += (dx / d) * (minGap - d) * 0.5;
          fy += (dy / d) * (minGap - d) * 0.5;
        }
      }
      const d0 = Math.hypot(pos[i].x, pos[i].y) || 0.01;
      const pull = (radius - d0) * 0.1;
      fx += (pos[i].x / d0) * pull;
      fy += (pos[i].y / d0) * pull;
      pos[i].x += fx;
      pos[i].y += fy;
    }
  }
  return ids.map((id, i) => ({ id, x: pos[i].x, y: pos[i].y }));
}

export const short = (s: string, max = 12) =>
  s.length > max ? s.slice(0, max - 1) + "…" : s;
