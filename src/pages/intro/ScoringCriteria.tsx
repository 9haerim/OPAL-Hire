// 하단 "스코어링 산정 방식"(/criteria). 소개 화면과 같은 구성(탭·큰 제목·번호 섹션).
// 탭 1 "산출 기준" = 팀 문구 VER 4(공통 원칙), 탭 2 "시연 평가 기준" = 팀 문구 VER 1(시연 공고 배점·채점표·사례·화면 읽는 법).
// 문구는 팀이 확정한 원문을 빠짐없이 그대로 쓴다.
import type { CSSProperties, ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowRight, Calculator, ClipboardCheck, FileSearch, ListChecks, Network } from "lucide-react";
import "./intro.css";
import "./criteria.css";

const TABS = [
  { id: "basis", label: "산출 기준" },
  { id: "demo", label: "시연 평가 기준" },
];

export default function ScoringCriteria() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "basis";
  return (
    <div className="ix-page sc-page">
      <nav className="tabs ix-tabs" role="tablist" aria-label="스코어링 산정 방식 메뉴">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={"tab" + (tab === t.id ? " active" : "")}
            onClick={() => setParams(t.id === "basis" ? {} : { tab: t.id })}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "basis" ? <Basis /> : <Demo />}
    </div>
  );
}

/* 표: 소개 화면 비교표(ix-vs)와 같은 모양 */
function Table({ cols, head, rows, label }: { cols: string; head: ReactNode[]; rows: ReactNode[][]; label: string }) {
  const style = { "--sc-cols": cols } as CSSProperties;
  return (
    <div className="sc-table" role="table" aria-label={label} style={style}>
      <div role="row" className="sc-table-head">
        {head.map((h, i) => (
          <span role="columnheader" key={i}>
            {h}
          </span>
        ))}
      </div>
      {rows.map((r, i) => (
        <div role="row" key={i}>
          {r.map((c, j) => (
            <span role={j === 0 ? "rowheader" : "cell"} key={j}>
              {c}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/* 점수 단계 칩: 높은 점수일수록 진한 민트, 0점은 회색 */
function Points({ values, prefix }: { values: number[]; prefix?: string }) {
  const max = values[0];
  return (
    <span className="sc-points">
      {prefix && <small>{prefix}</small>}
      {values.map((v, i) => (
        <span key={i} className={"sc-pt " + (v === 0 ? "z" : v === max ? "t1" : i === 1 ? "t2" : "t3")}>
          {v}
        </span>
      ))}
      <small>점</small>
    </span>
  );
}

/* ───────── 탭 1: 산출 기준 (VER 4) ───────── */
function Basis() {
  return (
    <>
      <header className="ix-hero ix-hero-sm">
        <span className="ix-eyebrow">SCORING</span>
        <h1>OPAL Hire는 어떤 기준으로 점수를 산출하나요?</h1>
        <p className="ix-lines">
          <span>
            OPAL Hire는 <b>공고별 평가 기준</b>과 <b>지원서에서 확인되는 근거</b>를 바탕으로 서류평가를 지원합니다.
          </span>
          <span>평가 항목과 배점은 공고에 따라 달라집니다.</span>
          <span>각 항목에서는 지원자가 어떤 요건을 충족했는지, 그 판단을 뒷받침하는 구절이 무엇인지 함께 확인할 수 있습니다.</span>
        </p>
      </header>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">01</span>
          <h2>직무 요구사항과 지원서 근거를 연결합니다</h2>
        </div>
        <div className="ix-section-body">
          <p className="ix-lines">
            <span>
              직무 온톨로지에 정의된 <b>업무와 역량 간 관계</b>를 활용해 지원서의 교육·경험을 공고의 요구사항과 연결합니다.
            </span>
            <span>
              예를 들어 공고가 ‘기록관리 경험’을 요구한다면, 관련 구절에서 지원자가 기록물을 직접 분류·관리했는지, 자료 취합 등 인접 업무를
              지원했는지 살펴봅니다.
            </span>
            <span>
              같은 직무와 연결된 경험이라도 <b>실제 수행한 업무와 본인의 역할</b>에 따라 인정 범위가 달라질 수 있습니다.
            </span>
          </p>
        </div>
        <div className="sc-flow" aria-label="연결 예시">
          <div className="sc-node">
            <small>공고 요구사항</small>
            <strong>기록관리 경험</strong>
          </div>
          <ArrowRight className="sc-arrow" aria-hidden="true" />
          <div className="sc-node sc-node-onto">
            <Network size={18} aria-hidden="true" />
            <small>직무 온톨로지</small>
            <strong>업무 ↔ 역량 관계</strong>
          </div>
          <ArrowRight className="sc-arrow" aria-hidden="true" />
          <div className="sc-split">
            <div className="sc-node sc-full">
              <small>지원서 구절</small>
              <strong>기록물을 직접 분류·관리함</strong>
              <span className="sc-tag ok">직접 수행</span>
            </div>
            <div className="sc-node sc-part">
              <small>지원서 구절</small>
              <strong>자료 취합 등 인접 업무를 지원함</strong>
              <span className="sc-tag wait">인접 업무</span>
            </div>
          </div>
        </div>
      </section>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">02</span>
          <h2>항목의 성격에 맞게 점수를 산출합니다</h2>
        </div>
        <div className="sc-cards">
          <article className="sc-card">
            <header>
              <Calculator size={20} aria-hidden="true" />
              <h3>정량평가</h3>
            </header>
            <p className="ix-lines">
              <span>자격처럼 인정 조건과 배점이 정해진 항목은 지원서에서 확인한 내용에 공고의 규칙을 적용해 계산합니다.</span>
            </p>
            <p className="sc-point">
              <ListChecks size={16} aria-hidden="true" />
              <span>어떤 자격에 몇 점이 부여됐는지 함께 표시합니다.</span>
            </p>
          </article>
          <article className="sc-card">
            <header>
              <FileSearch size={20} aria-hidden="true" />
              <h3>정성평가</h3>
            </header>
            <p className="ix-lines">
              <span>
                교육·경험·자기소개서는 항목별 채점 기준에 따라 <b>점수 검토안과 근거 구절</b>을 함께 제시합니다.
              </span>
            </p>
            <p className="sc-point">
              <ClipboardCheck size={16} aria-hidden="true" />
              <span>심사위원은 실제 수행과 향후 계획을 구분하고, 인용된 내용에서 확인되는 역할·행동·결과를 바탕으로 점수를 확정합니다.</span>
            </p>
          </article>
        </div>
      </section>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">03</span>
          <h2>검토와 확정을 구분합니다</h2>
        </div>
        <ol className="sc-steps">
          <li>
            <span className="sc-step-no">1</span>
            <div>
              <strong>근거 확인</strong>
              <p>
                심사위원은 점수 카드를 선택해 <b>개인정보 보호 처리를 거친 근거 구절</b>을 확인할 수 있습니다.
              </p>
            </div>
          </li>
          <li>
            <span className="sc-step-no">2</span>
            <div>
              <strong>검토 대기</strong>
              <p>
                근거가 모호하거나 판단이 남은 항목은 <b>검토 대기</b>로 표시하며, 미채점 상태를 0점으로 계산하지 않습니다.
              </p>
              <div className="sc-compare" aria-label="미채점과 0점은 다릅니다">
                <span className="sc-tag wait">미채점</span>
                <span className="sc-ne">≠</span>
                <span className="sc-tag off">0점</span>
              </div>
            </div>
          </li>
          <li>
            <span className="sc-step-no">3</span>
            <div>
              <strong>점수 확정</strong>
              <p>최종 점수에는 공고 기준에 따라 확정된 항목별 점수와 가점을 반영합니다.</p>
            </div>
          </li>
        </ol>
        <aside className="sc-reference">
          <h3>참고 지표</h3>
          <p className="ix-lines">
            <span>
              <b>직무 근거 연결률과 역량 차트</b>는 담당자가 관련 경험을 찾아보고 추가로 확인할 부분을 파악하는 참고 지표입니다.
            </span>
            <span>두 지표는 서류점수와 순위 합산에서 제외하며, 최종 채용 판단은 담당자가 내립니다.</span>
          </p>
        </aside>
      </section>
    </>
  );
}

/* ───────── 탭 2: 시연 평가 기준 (VER 1) ───────── */
const ITEMS: [string, number, string][] = [
  ["자격", 30, "지원서에 기재된 자격이 공고별 인정 기준에 해당하는지 확인합니다. 인정된 자격과 적용 배점을 함께 표시합니다."],
  ["교육", 20, "무엇을 배웠고, 그 내용이 직무와 어떻게 연결되며, 실제 업무나 과제에 적용한 경험이 있는지 살펴봅니다."],
  ["경험", 20, "수행한 업무가 채용 직무와 얼마나 관련되는지, 지원자가 직접 맡은 역할과 그 결과가 무엇인지 살펴봅니다."],
  ["자기소개서", 30, "세 문항을 각 10점으로 평가합니다. 문항에서 묻는 내용에 답했는지, 답변을 뒷받침하는 구체적인 근거가 있는지 확인합니다."],
];

const RUBRIC: { item: string; rows: [string, number[], string, boolean?][] }[] = [
  {
    item: "교육",
    rows: [
      ["직무 관련 범위", [8, 5, 2, 0], "직무 관련 교육이 두 개 이상 업무 영역에 연결되면 8점, 한 영역이면 5점, 관련 영역이 불명확하면 2점, 관련 내용이 없으면 0점입니다."],
      ["학습 내용의 구체성", [6, 3, 0], "학습 대상·방법·산출물이 구체적이면 6점, 주제만 제시하면 3점, 교육명만 나열하면 0점입니다."],
      ["실무 적용", [6, 3, 0], "배운 내용을 실제 업무·과제에 적용했으면 6점, 적용 계획을 제시하면 3점, 적용에 관한 내용이 없으면 0점입니다."],
    ],
  },
  {
    item: "경험",
    rows: [
      ["직무 연관성", [8, 4, 0], "지원자가 수행한 일이 공고의 핵심 업무에 해당하는지, 관련된 인접 업무인지 살펴봅니다."],
      ["본인 역할의 명확성", [6, 3, 0], "공동으로 수행한 일이라면 지원자가 직접 맡은 역할과 행동이 구절에서 어디까지 확인되는지 살펴봅니다."],
      ["문제 해결과 결과", [6, 3, 0], "어떤 문제에 어떻게 대응했는지, 제시한 결과를 해당 경험에서 확인할 수 있는지 살펴봅니다."],
    ],
  },
  {
    item: "자기소개서",
    rows: [
      ["문항 요구 충족", [4, 2, 0], "지원동기·관심 사업, 공공성·사회적 가치, 인재상 등 각 문항에서 요구한 내용에 답했는지 확인합니다.", true],
      ["구체적 근거", [4, 2, 0], "주장이나 포부를 뒷받침하는 사례와 행동이 답변에 제시됐는지 확인합니다.", true],
      ["기관 이해·인재상 부합", [2, 1, 0], "1·2번 문항은 기관과 사업에 대한 이해를, 3번 문항은 제시한 사례가 선택한 인재상의 정의에 맞는지 확인합니다.", true],
    ],
  },
];

const SCREEN: [ReactNode, string][] = [
  [<span className="sc-tag ok">점수 검토안</span>, "지원서 근거를 바탕으로 제안한 잠정 점수입니다. 점수 카드를 선택하면 해당 항목과 연결된 구절을 확인할 수 있습니다."],
  [<span className="sc-tag wait">검토 대기·미채점</span>, ""],
  [<span className="sc-tag bad">필수요건</span>, "공고에서 요구하는 지원 자격의 충족 여부를 표시합니다. 점수와 별도로 검토하며, 미충족으로 표시된 경우에도 담당자가 근거를 확인한 뒤 적격 여부를 판정합니다."],
  [<span className="sc-tag wait">가점 미확인</span>, "가점 적용 여부를 확인하고 있는 상태입니다. 담당자가 인정한 가점만 총점에 반영합니다."],
  [<span className="sc-tag off">직무 근거 연결률</span>, "지원서에서 확인한 근거가 공고의 직무 요구사항과 어느 정도 연결되는지 보여주는 참고 지표입니다. 서류점수와 순위 합산에서 제외합니다."],
  [<span className="sc-tag off">역량 차트</span>, "자기소개서의 행동 사례를 토대로 역량별 검토 수준과 인용 구절을 보여줍니다. 담당자는 각 구절에서 본인의 행동이 확인되는지 살펴볼 수 있습니다. 서류점수와 순위 합산에서 제외합니다."],
];

function Demo() {
  return (
    <>
      <header className="ix-hero ix-hero-sm">
        <span className="ix-eyebrow">DEMO RUBRIC</span>
        <h1>서류평가 기준 및 점수 산출 방식</h1>
        <p className="ix-lines">
          <span>
            OPAL Hire는 채용 담당자가 <b>지원자가 실제로 수행한 일과 그 판단을 뒷받침하는 지원서 구절</b>을 함께 검토할 수 있도록 돕습니다.
          </span>
          <span>자격 항목은 등록된 인정 기준에 따라 점수를 계산하고, 교육·경험·자기소개서는 항목별 점수와 근거를 검토안으로 제시합니다.</span>
          <span>
            <b>정성평가 점수는 심사위원이 근거를 확인한 뒤 확정합니다.</b>
          </span>
        </p>
        <p className="sc-scope">
          아래 배점은 한국고용정보원 채용 사례를 바탕으로 구성한 시연에 적용됩니다. 정성평가의 세부 요소와 단계별 점수는 프로젝트팀이 설계한 시연용
          채점표 <code>OPAL-RUBRIC-1.1-demo</code>를 따릅니다.
        </p>
      </header>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">01</span>
          <h2>무엇을 평가하나요?</h2>
        </div>
        <div className="sc-score-bar" aria-label="평가 항목별 배점">
          {ITEMS.map(([k, v]) => (
            <span key={k} style={{ flexGrow: v }} className="sc-seg">
              {k} <b>{v}</b>
            </span>
          ))}
        </div>
        <Table
          label="평가 항목과 배점"
          cols="140px 90px minmax(0, 1fr)"
          head={["평가 항목", "배점", "판단 기준"]}
          rows={ITEMS.map(([k, v, d]) => [k, <b className="sc-max">{v}점</b>, d])}
        />
        <p className="sc-callout">
          <b>기본점수는 자격·교육·경험·자기소개서 점수의 합계로 최대 100점입니다.</b> 총점에는 담당자가 적용을 확인한 가점을 더합니다. 가점 확인
          전에는 가점 제외 금액에 해당하는 점수만 표시하며, 미채점 항목이 있으면 기본점수 확정을 보류합니다.
        </p>
      </section>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">02</span>
          <h2>정성평가 70점은 어떻게 산출하나요?</h2>
        </div>
        <div className="ix-section-body">
          <p className="ix-lines">
            <span>심사위원은 각 평가 요소에 정해진 단계 중 지원서 근거에 맞는 점수를 선택합니다.</span>
            <span>예를 들어 교육의 ‘실무 적용’은 실제 적용 사례가 있으면 6점, 향후 적용 계획을 제시하면 3점입니다.</span>
            <span>
              같은 주제를 언급해도 <b>이미 수행한 일인지, 앞으로 하려는 일인지</b>에 따라 인정되는 점수가 달라집니다.
            </span>
          </p>
        </div>
        <p className="sc-legend">
          점수 단계 <span className="sc-pt t1">높음</span>
          <span className="sc-pt t2">중간</span>
          <span className="sc-pt t3">낮음</span>
          <span className="sc-pt z">0</span>
        </p>
        {RUBRIC.map((g) => (
          <div className="sc-rubric" key={g.item}>
            <h3>{g.item}</h3>
            <Table
              label={`${g.item} 세부 평가 요소`}
              cols="170px 200px minmax(0, 1fr)"
              head={["세부 평가 요소", "선택 가능한 점수", "근거에서 확인하는 내용"]}
              rows={g.rows.map(([name, pts, d, perQ]) => [name, <Points values={pts} prefix={perQ ? "문항당" : undefined} />, d])}
            />
          </div>
        ))}
        <p className="sc-callout">
          경험 평가에서 직무 연관성에 8점을 배정한 이유는 <b>공고에서 요구하는 업무를 실제로 수행했는지</b>를 우선해 살펴보기 위해서입니다. 본인
          역할과 결과를 별도로 평가하면, 팀이 거둔 성과와 그 과정에서 지원자가 직접 기여한 부분을 구분해 검토할 수 있습니다.
        </p>
      </section>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">03</span>
          <h2>실제로 어떤 근거가 점수를 바꾸나요?</h2>
        </div>
        <p className="sc-lead">
          <b>가상 지원자 R004의 경험 평가에서는 최초 제안 20점이 근거 대조 후 16점 검토안으로 조정됐습니다.</b>
        </p>
        <p className="sc-legend">검토 단계 → 판단 내용</p>
        <ol className="sc-timeline">
          <li>
            <span className="sc-tl-label">
              최초 제안 · <b>20/20점</b>
            </span>
            <p>모델은 계약 증빙과 회의 지원 경험을 기록관리의 핵심 업무로 해석했습니다.</p>
          </li>
          <li>
            <span className="sc-tl-label">지원서 구절 확인</span>
            <p>인용된 구절에서 확인된 활동은 계약 증빙과 회의 지원이었습니다. 검토 과정에서는 이를 기록관리와 관련된 인접 업무로 판단했습니다.</p>
          </li>
          <li className="now">
            <span className="sc-tl-label">
              조정 검토안 · <b>16/20점</b>
            </span>
            <p>
              직무 연관성에 제안된 <b>8점을 4점으로 조정</b>해 경험 점수가 4점 낮아졌습니다.
            </p>
            <span className="sc-change">
              직무 연관성 <s>8</s> → <b>4</b>
            </span>
          </li>
        </ol>
        <p className="sc-callout">
          최초 제안 사유에 포함된 ‘요청 시간 단축’이라는 성과도 인용 구절에서 확인되지 않아 추가 확인 사항으로 남겼습니다. 위 사례에서{" "}
          <b>4점이 달라진 직접적인 이유는 직무 연관성에 대한 판단</b>입니다. 16점은 근거를 다시 대조해 제시한 검토안이며, 최종 점수는 심사위원이
          확정합니다.
        </p>
      </section>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">04</span>
          <h2>결과 화면은 어떻게 읽나요?</h2>
        </div>
        <Table
          label="결과 화면 표시와 의미"
          cols="190px minmax(0, 1fr)"
          head={["화면 표시", "의미"]}
          rows={SCREEN.map(([k, d], i) => [
            k,
            i === 1 ? (
              <>
                심사위원의 판단이 남아 있는 상태입니다. <b>0점</b>은 검토 후 해당 기준에 따라 부여한 점수이며, <b>미채점</b>은 아직 점수가 정해지지
                않은 상태입니다.
              </>
            ) : (
              d
            ),
          ])}
        />
      </section>
    </>
  );
}
