// 소개 > 온톨로지 탭. 내부팀 온톨로지 데이터가 오면 backend/ontology_data/ontology.json만 바꾸면 채워진다.
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../../api";
import Chunks from "../Chunks";
import {
  buildGraph,
  defaultCenter,
  mapCenterFor,
  type Ontology,
} from "./model";
import {
  ListView,
  TreeView,
  MapView,
  ExploreView,
  StatsView,
  NodeDetail,
} from "./Views";

const VIEWS = [
  { id: "list", label: "유형별 목록" },
  { id: "tree", label: "계층" },
  { id: "map", label: "지식 지도" },
  { id: "explore", label: "관계 탐색기" },
  { id: "stats", label: "구성 통계" },
] as const;
type ViewId = (typeof VIEWS)[number]["id"];

const STATUS = {
  awaiting: "내부팀 데이터 대기",
  draft: "초안",
  approved: "확정",
} as const;

export default function OntologyTab() {
  const [params, setParams] = useSearchParams();
  const example = params.get("example") === "true";
  const view = (VIEWS.find((v) => v.id === params.get("view"))?.id ??
    "list") as ViewId;
  const [data, setData] = useState<Ontology | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string>();
  const [center, setCenter] = useState<string>();
  const [history, setHistory] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    setData(null);
    setError("");
    setSelected(undefined);
    setCenter(undefined);
    setHistory([]);
    api<Ontology>("/ontology" + (example ? "?example=true" : ""))
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [example]);

  const g = useMemo(() => (data ? buildGraph(data) : null), [data]);
  const set = (patch: Record<string, string | null>) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        for (const [k, v] of Object.entries(patch))
          v === null ? n.delete(k) : n.set(k, v);
        return n;
      },
      { replace: true },
    );

  const focus = (id: string) => {
    setSelected(id);
    setHistory((h) => (h[h.length - 1] === id ? h : [...h, id].slice(-12)));
  };
  const open = (id: string, v: "map" | "explore") => {
    setSelected(id);
    if (v === "map")
      if (g) setCenter(mapCenterFor(g, id));
      else focus(id);
    set({ view: v });
  };

  const hasData = !!g && g.data.nodes.length > 0;
  const mapCenter = g
    ? (center ?? (selected ? mapCenterFor(g, selected) : defaultCenter(g)))
    : undefined;
  const exploreFocus = history[history.length - 1] ?? selected ?? mapCenter;

  return (
    <div className="ix-onto">
      <header className="ix-hero ix-hero-sm">
        <span className="ix-eyebrow">Ontology</span>
        <h1>직무를 개념과 관계로 정리한 지도</h1>
        <p className="ix-lines">
          <span>OPAL Hire는 공고의 요건과 지원서의 경험을 같은 직무 개념 위에서 연결합니다.</span>
          <span>그 바탕이 되는 직무 온톨로지를 이곳에서 살펴볼 수 있습니다.</span>
        </p>
      </header>

      <Explainer />
      <VsRag />

      <section className="ix-block">
        <div className="ix-block-head">
          <h2>온톨로지 둘러보기</h2>
          {/* 확정본은 배지 없이 보여 준다. 초안·대기·예시일 때만 상태를 알린다. */}
          {data && (data.is_example || data.status !== "approved") && (
            <span className={"badge ix-status ix-status-" + data.status}>
              {data.is_example ? "예시 · 확정 아님" : STATUS[data.status]}
            </span>
          )}
        </div>

        {error && <div className="error">{error}</div>}
        {!data && !error && <div className="ix-muted">불러오는 중…</div>}

        {data && (data.is_example || data.source) && (
          <div className="notice">
            {data.is_example && (
              <b>개발 모드 예시입니다. 내부팀이 확정한 온톨로지가 아닙니다. </b>
            )}
            {data.source && <>출처: {data.source}</>}
            {data.is_example && data.updated && <> · {data.updated}</>}
            {example && (
              <>
                {" "}
                <button
                  type="button"
                  className="ix-link"
                  onClick={() => set({ example: null })}
                >
                  공식 데이터로 돌아가기
                </button>
              </>
            )}
          </div>
        )}

        {data && !hasData && (
          <div className="empty ix-empty">
            <b>내부팀 온톨로지 데이터를 기다리고 있습니다.</b>
            <p className="ix-lines">
              <span>데이터가 확정되면 개념 유형, 관계, 계층, 지식 지도가 이 자리에 표시됩니다.</span>
              <span>형식은 docs/ONTOLOGY.md를 참고해 주세요.</span>
            </p>
            {data.example_available && (
              <button
                type="button"
                className="button"
                onClick={() => set({ example: "true" })}
              >
                초안 예시로 화면 미리 보기
              </button>
            )}
          </div>
        )}

        {g && hasData && (
          <>
            <div className="ix-summary">
              <div>
                <b>{g.data.nodes.length.toLocaleString()}</b>
                <span>개념</span>
              </div>
              <div>
                <b>{g.data.edges.length.toLocaleString()}</b>
                <span>관계</span>
              </div>
              <div>
                <b>{g.data.node_types.length}</b>
                <span>개념 유형</span>
              </div>
              <div>
                <b>{g.data.relation_types.length}</b>
                <span>관계 유형</span>
              </div>
              {g.data.owl && (
                <div>
                  <b>{g.data.owl.classes.toLocaleString()}</b>
                  <span>OWL 클래스</span>
                </div>
              )}
            </div>
            {g.data.owl && (
              <p className="ix-muted ix-small ix-owl-note">
                OWL 구성: 개체 {g.data.owl.individuals.toLocaleString()}개 · 클래스 {g.data.owl.classes.toLocaleString()}개(기록 유형{" "}
                {g.data.owl.record_type_classes} · 업무 범위 {g.data.owl.scope_classes} · 관계 묶음 {g.data.owl.relation_group_classes}, 최대{" "}
                {g.data.owl.max_depth}단계) · 객체 속성 {g.data.owl.object_properties}개 · 값 속성 {g.data.owl.datatype_properties}개
              </p>
            )}

            <h3 className="ix-sub">① 개념 유형</h3>
            <div className="ix-type-grid">
              {g.data.node_types.map((t) => (
                <div
                  key={t.id}
                  className="ix-type-card"
                  style={{ borderTopColor: t.color }}
                >
                  <b>{t.label}</b>
                  {t.desc && <p>{t.desc}</p>}
                  {t.example && (
                    <span className="ix-muted ix-small">예: {t.example}</span>
                  )}
                </div>
              ))}
            </div>

            <h3 className="ix-sub">② 관계 유형</h3>
            <div className="ix-rel-table" role="table" aria-label="관계 유형">
              {g.data.relation_types.map((r) => (
                <div key={r.id} role="row">
                  <b role="cell">{r.label}</b>
                  <span role="cell" className="ix-muted">
                    {r.desc}
                  </span>
                  <span role="cell" className="ix-small ix-muted">
                    {r.tree ? "계층" : "연결"}
                  </span>
                </div>
              ))}
            </div>

            <h3 className="ix-sub">③ 직접 살펴보기</h3>
            <div className="ix-views" role="tablist" aria-label="보기 방식">
              {VIEWS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={view === v.id}
                  className={"ix-view-btn" + (view === v.id ? " active" : "")}
                  onClick={() => set({ view: v.id })}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <div
              className={
                "ix-explore" + (view === "stats" ? " ix-explore-full" : "")
              }
            >
              <div className="ix-explore-main">
                {view === "list" && (
                  <ListView
                    g={g}
                    selected={selected}
                    onSelect={setSelected}
                    onOpen={open}
                  />
                )}
                {view === "tree" && (
                  <TreeView
                    g={g}
                    selected={selected}
                    onSelect={setSelected}
                    onOpen={open}
                  />
                )}
                {view === "map" && mapCenter && (
                  <MapView
                    g={g}
                    center={mapCenter}
                    onCenter={(id) => {
                      setCenter(id);
                      setSelected(id);
                    }}
                    onSelect={setSelected}
                  />
                )}
                {view === "explore" && exploreFocus && (
                  <ExploreView
                    g={g}
                    focus={exploreFocus}
                    onFocus={focus}
                    history={history.length ? history : [exploreFocus]}
                    onBack={(i) => {
                      const h = history.slice(0, i + 1);
                      setHistory(h);
                      setSelected(h[h.length - 1]);
                    }}
                  />
                )}
                {view === "stats" && <StatsView g={g} />}
              </div>
              {view !== "stats" && (
                <NodeDetail
                  g={g}
                  selected={selected}
                  onSelect={view === "explore" ? focus : setSelected}
                  onOpen={open}
                />
              )}
            </div>
          </>
        )}

        {data?.standards && data.standards.length > 0 && (
          <div className="ix-standards">
            <h3 className="ix-sub">기준 표준</h3>
            <ul className="ix-plain">
              {data.standards.map((s) => (
                <li key={s.label}>
                  <b>{s.label}</b> <span className="ix-muted">{s.desc}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}

function Explainer() {
  return (
    <section className="ix-block">
      <details className="ix-explainer" open>
        <summary>
          <h2>온톨로지가 뭔가요?</h2>
        </summary>
        <div className="ix-explainer-body">
          <p className="ix-lines">
            <span>
              온톨로지는 한 분야의 <b>개념</b>과 개념 사이의 <b>관계</b>를
              누구나 같은 뜻으로 읽을 수 있게 정리한 지식 체계입니다.
            </span>
            <span>
              <Chunks text="회사 조직도를 떠올려 보세요.|부서 이름만 나열하면 목록이지만,|어느 팀이 어느 본부에 속하고 누구와 협업하는지까지 적으면|조직이 어떻게 움직이는지 보입니다." />
            </span>
          </p>
          <p className="ix-lines">
            <span>
              <Chunks text="직무도 마찬가지입니다.|‘문서 작성’이라는 일은|‘작성 계획하기’, ‘초안 작성하기’ 같은 세부 일로 나뉘고,|각 일에는 해냈다고 볼 수 있는 기준과|필요한 지식·기술·태도가 이어져 있습니다." />
            </span>
            <span>
              직무 온톨로지는 이 연결을 국가직무능력표준(NCS) 같은 공인된 기준에
              맞춰 정리한 것입니다.
            </span>
          </p>
          <div className="ix-mini-flow" aria-label="직무 온톨로지 예시 구조">
            <span>직무 분류</span>
            <i>→</i>
            <span>능력단위</span>
            <i>→</i>
            <span>세부 일(요소)</span>
            <i>→</i>
            <span>수행 기준 · 지식 · 기술 · 태도</span>
          </div>
          <h3 className="ix-sub">OPAL Hire에서는 이렇게 씁니다</h3>
          <div className="ix-benefits">
            <div>
              <b>표현이 달라도 같은 역량으로</b>
              <p>
                <Chunks text="‘보고서를 정리했다’와|‘문서를 작성했다’처럼|다르게 쓴 경험도|같은 직무 개념으로 묶어|요건과 연결합니다." />
              </p>
            </div>
            <div>
              <b>왜 연결됐는지 설명할 수 있게</b>
              <p>
                <Chunks text="근거 문장이|어떤 요건의 어떤 개념에 닿았는지|경로로 남기므로,|담당자가 판단 이유를|확인하고 설명할 수 있습니다." />
              </p>
            </div>
            <div>
              <b>직무와 관계있는 정보만</b>
              <p className="ix-lines">
                <span>
                  <Chunks text="직무 개념에 닿지 않는 정보는|판단에 쓰지 않고 보호 처리합니다." />
                </span>
                <span>
                  <Chunks text="직무 관련성이|개인정보 보호 범위를|정하는 기준이 됩니다." />
                </span>
              </p>
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}

// RAG(유사도 검색)와 비교한 온톨로지의 장점. 지난 발표 피드백(LLM 통제·예측 가능성·UI 표시) 반영.
const VS_ROWS: [string, string, string][] = [
  ["무엇으로 연결하나", "문장끼리 의미가 비슷한 정도(유사도 점수)", "승인된 직무 개념과 관계"],
  ["같은 지원서를 다시 보면", "검색 범위·문장 묶음·모델에 따라 결과가 달라질 수 있음", "같은 근거와 같은 온톨로지 버전이면 같은 요건에 연결"],
  ["왜 연결됐는지", "“비슷해서” 이상으로 설명하기 어려움", "근거 → 업무 → 요건 경로와 연결 유형·검토 사유로 설명"],
  ["LLM의 역할", "검색 결과를 보고 판단·요약까지 맡는 경우가 많음", "문장 정리 등 제한된 역할만. 연결은 온톨로지, 결정은 담당자"],
  ["기준에 없는 내용", "그럴듯한 요건·관계를 만들어 낼 수 있음", "온톨로지에 없는 개념은 연결하지 않고 ‘검토 필요’로 표시"],
  ["기준이 바뀌었을 때", "어떤 기준으로 판단했는지 추적하기 어려움", "온톨로지 버전을 결과에 함께 남겨 당시 기준을 확인"],
];

function VsRag() {
  return (
    <section className="ix-block">
      <details className="ix-explainer" open>
        <summary>
          <h2>RAG와 무엇이 다른가요?</h2>
        </summary>
        <div className="ix-explainer-body">
          <p className="ix-lines">
            <span>
              <b>RAG(검색 증강 생성)</b>는 질문과 의미가 비슷한 문장을 찾아 LLM에 함께 넣고 답을 만들게 하는
              방식입니다.
            </span>
            <span>
              <span className="ix-c">자유로운 질의응답이나 요약에는 편리하지만,</span>{" "}
              <span className="ix-c">채용처럼 모든 지원자를 <b>같은 기준</b>으로 비교하고</span>{" "}
              <span className="ix-c"><b>판단 이유를 설명</b>해야 하는 일에는</span>{" "}
              <span className="ix-c">‘비슷하다’는 점수만으로는 부족합니다.</span>
            </span>
          </p>
          <div className="ix-vs-flows">
            <div>
              <span className="ix-vs-label">RAG</span>
              <div className="ix-mini-flow" aria-label="RAG 방식 흐름">
                <span>공고 문장</span>
                <i>→</i>
                <span>비슷한 지원서 문장 검색</span>
                <i>→</i>
                <span>LLM이 판단·요약</span>
              </div>
            </div>
            <div>
              <span className="ix-vs-label on">OPAL Hire</span>
              <div className="ix-mini-flow" aria-label="OPAL Hire 방식 흐름">
                <span>지원서 근거 문장</span>
                <i>→</i>
                <span>직무 개념(업무)</span>
                <i>→</i>
                <span>공고 요건</span>
                <i>→</i>
                <span>담당자 확인</span>
              </div>
            </div>
          </div>
          <div className="ix-vs" role="table" aria-label="RAG와 온톨로지 비교">
            <div role="row" className="ix-vs-head">
              <span role="columnheader" />
              <span role="columnheader">RAG(유사도 검색)</span>
              <span role="columnheader">OPAL Hire(직무 온톨로지)</span>
            </div>
            {VS_ROWS.map(([k, rag, onto]) => (
              <div role="row" key={k}>
                <span role="rowheader">{k}</span>
                <span role="cell" className="ix-muted">{rag}</span>
                <span role="cell">{onto}</span>
              </div>
            ))}
          </div>
          <h3 className="ix-sub">온톨로지를 쓰면</h3>
          <div className="ix-benefits">
            <div>
              <b>예측할 수 있는 결과</b>
              <p><Chunks text="연결 기준이 미리 정해져 있어,|같은 근거는 언제 보아도|같은 요건에 닿습니다." /></p>
            </div>
            <div>
              <b>LLM을 직무 지도 안에서만</b>
              <p><Chunks text="LLM이 자유롭게 판단하지 않고,|승인된 직무 개념과 관계 안에서만|결과가 만들어집니다." /></p>
            </div>
            <div>
              <b>화면에서 확인하는 근거</b>
              <p><Chunks text="지원자 상세에 연결 경로와|온톨로지 버전을 함께 보여 줘,|통제된 기준에서 나온 결과임을|확인할 수 있습니다." /></p>
            </div>
          </div>
        </div>
      </details>
    </section>
  );
}
