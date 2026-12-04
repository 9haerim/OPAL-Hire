// 소개 화면(/about). 가로 탭: 서비스 소개 · 핵심 기능 · 서비스 흐름 · 온톨로지
// 탭은 주소의 ?tab= 값으로 유지된다(새로고침·링크 공유 시 같은 탭).
import { Link, useSearchParams } from "react-router-dom";
import {
  Calculator,
  ChartColumn,
  EyeOff,
  FilePen,
  Landmark,
  Link2,
  Network,
  Quote,
  RefreshCw,
  ScanText,
  ShieldCheck,
  Upload,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import OntologyTab from "./ontology/OntologyTab";
import Chunks from "./Chunks";
import "./intro.css";
import logo from "./assets/opal-hire-logo.png";

/** 서비스 흐름(파이프라인) 탭을 보일지. 팀에서 넣지 않기로 하면 false로 바꾼다. */
export const SHOW_FLOW = true;

const TABS = [
  { id: "service", label: "서비스 소개" },
  { id: "features", label: "핵심 기능" },
  ...(SHOW_FLOW ? [{ id: "flow", label: "서비스 흐름" }] : []),
  { id: "ontology", label: "온톨로지" },
];

export default function Intro() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.id === params.get("tab"))?.id ?? "service";
  return (
    <div className="ix-page">
      <nav className="tabs ix-tabs" role="tablist" aria-label="소개 메뉴">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={"tab" + (tab === t.id ? " active" : "")}
            onClick={() => setParams(t.id === "service" ? {} : { tab: t.id })}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "service" && <ServiceTab />}
      {tab === "features" && <FeaturesTab />}
      {tab === "flow" && <FlowTab />}
      {tab === "ontology" && <OntologyTab />}
    </div>
  );
}

function GoJobs() {
  return (
    <div className="ix-cta">
      <Link className="button primary" to="/jobs">
        공고로 이동
      </Link>
    </div>
  );
}

/* ───────── 서비스 소개 ───────── */
const ACRONYM = [
  ["O", "ntology-based"],
  ["P", "rivacy"],
  ["A", "nd"],
  ["L", "inking"],
];

// 기능 소개: 팀 소개글 정리본 수정본 1안 문장 그대로. strong은 문장 안 핵심 구절 강조만.
const PILLARS: {
  icon: LucideIcon;
  title: string;
  body: React.ReactNode;
}[] = [
  {
    icon: Link2,
    title: "Linking",
    body: (
      <>
        <span>
          OPAL Hire는 지원자의 경험이 공고의 어떤 요건에 부합하는지{" "}
          <strong>근거와 함께 보여 줍니다.</strong>
        </span>
        <span>
          <span className="ix-c">업무와 역량의 관계를 정리한</span>{" "}
          <span className="ix-c">직무 온톨로지를 활용해</span>{" "}
          <span className="ix-c">공고와 지원서를 연결하고,</span>{" "}
          <span className="ix-c"><strong>실제로 수행한 경험과 앞으로의 계획을 구분</strong>해</span>{" "}
          <span className="ix-c">평가에 참고할 수 있도록 도와줍니다.</span>
        </span>
      </>
    ),
  },
  {
    icon: ShieldCheck,
    title: "Privacy",
    body: (
      <>
        <span>
          지원자의 개인정보를 보호하면서도 직무 역량을 살펴볼 수 있도록
          지원합니다.
        </span>
        <span>
          <span className="ix-c">개인정보와 업무 경험이 섞인 문장은</span>{" "}
          <span className="ix-c">맥락과 직무 관련성을 고려해 처리하며,</span>{" "}
          <span className="ix-c"><strong>개인을 드러내는 정보의 노출을 줄이면서</strong></span>{" "}
          <span className="ix-c">평가에 필요한 <strong>경험과 업무 내용은 보존</strong>하는 데</span>{" "}
          <span className="ix-c">초점을 둡니다.</span>
        </span>
      </>
    ),
  },
  {
    icon: UserCheck,
    title: "Human in the Loop",
    body: (
      <>
        <span>
          추가 확인이 필요한 항목은{" "}
          <strong>담당자가 근거를 살펴보고 평가 반영 여부를 결정</strong>할 수
          있도록 합니다.
        </span>
        <span>
          <span className="ix-c">시스템의 분석에 사람의 검토를 더하는</span>{" "}
          <span className="ix-c">Human in the Loop 방식으로,</span>{" "}
          <span className="ix-c">반영·제외·보류한 <strong>사유와 변경 이력</strong>을 남겨</span>{" "}
          <span className="ix-c">평가 과정을 확인할 수 있습니다.</span>
        </span>
      </>
    ),
  },
  {
    icon: Landmark,
    title: "For Public Hiring",
    body: (
      <>
        <span>
          공공기관의 블라인드 채용에서 <strong>직무 경험을 중심으로</strong>{" "}
          지원서를 검토할 수 있도록 설계했습니다.
        </span>
        <span>
          <span className="ix-c">공고 등록부터 이력서 관리와 근거 검토까지</span>{" "}
          <span className="ix-c"><strong>하나의 작업 공간</strong>으로 연결해,</span>{" "}
          <span className="ix-c">여러 담당자가 공고별 기준을 확인하며</span>{" "}
          <span className="ix-c">검토를 이어갈 수 있도록 합니다.</span>
        </span>
      </>
    ),
  },
];

function IconTile({
  icon: Icon,
  human,
}: {
  icon: LucideIcon;
  human?: boolean;
}) {
  return (
    <span className={"ix-icon" + (human ? " ix-icon-human" : "")} aria-hidden>
      <Icon size={22} strokeWidth={1.8} />
    </span>
  );
}

function ServiceTab() {
  return (
    <div>
      {/* 팀 소개글 정리본(2026-11-29): 서비스 소개 문구 + OPAL 약자 + 기능 소개 수정본 1안 */}
      <section className="ix-section ix-lead">
        <div className="ix-lead-text">
          <div className="ix-opal">
            <span className="ix-opal-word">OPAL</span>
            <span
              className="ix-acronym"
              aria-label="Ontology-based Privacy And Linking"
            >
              {ACRONYM.map(([a, rest]) => (
                <span key={a}>
                  <b>{a}</b>
                  {rest}
                </span>
              ))}
            </span>
          </div>
          <h2>숨겨진 원석에서 빛나는 가능성을 발견합니다.</h2>
          <div className="ix-section-body ix-lines">
            <p>
              <span>
                지원서에는 수많은 경험이 담겨 있지만, 그 안의 역량은 쉽게
                드러나지 않습니다.
              </span>
              <span>
                같은 문장도 어떤 직무 앞에서는 결정적인 근거가 되고, 어떤 직무
                앞에서는 지나가는 배경이 됩니다.
              </span>
            </p>
            <p>
              <span>
                OPAL Hire는 지원자가 실제로 해낸 일을 직무의 언어로 읽어 내고,
                채용 담당자가 근거를 보며 판단할 수 있도록 돕습니다.
              </span>
              <span>
                출신이나 배경이 아니라 경험으로 평가받는 채용, 그것이 우리가
                만들고 싶은 기준입니다.
              </span>
            </p>
          </div>
        </div>
        <img
          className="ix-logo"
          src={logo}
          alt="OPAL Hire 로고"
          width={200}
          height={200}
        />
      </section>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-kicker">기능 소개</span>
        </div>
        <div className="ix-pillars">
          {PILLARS.map((p, i) => (
            <article key={p.title}>
              <div className="ix-pillar-head">
                <IconTile icon={p.icon} />
                <div>
                  <span className="ix-pillar-no">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3>{p.title}</h3>
                </div>
              </div>
              <p className="ix-lines">{p.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="ix-section">
        <div className="ix-section-head">
          <span className="ix-no">How</span>
          <span className="ix-kicker">— 사용 순서</span>
        </div>
        <div className="ix-steps">
          {[
            [
              "공고 만들기",
              "공고의 요건과 일정을 입력하고|함께 검토할 담당자를 초대합니다.",
            ],
            [
              "이력서 등록·분석",
              "PDF 이력서를 올리면|개인정보를 보호 처리한 뒤|요건별 근거를 찾습니다.",
            ],
            [
              "근거 확인·검토",
              "요건별 결과와 근거를 확인하고,|확인할 사항을 판단해|기록으로 남깁니다.",
            ],
          ].map(([t, d], i) => (
            <div key={t} className="ix-step">
              <span className="ix-step-no">STEP {i + 1}</span>
              <b>{t}</b>
              <p>
                <Chunks text={d} />
              </p>
            </div>
          ))}
        </div>
      </section>
      <GoJobs />
    </div>
  );
}

/* ───────── 핵심 기능 ───────── */
const FEATURES: { icon: LucideIcon; title: string; tags: string[] }[] = [
  {
    icon: ShieldCheck,
    title: "개인정보 보호",
    tags: [
      "문맥을 고려한 개인정보 탐지·보호 처리",
      "공고별 가명 번호로 지원자 표시",
      "표시 승인된 근거와 권한별 원문 열람",
    ],
  },
  {
    icon: ChartColumn,
    title: "스코어링",
    tags: [
      "직무 온톨로지 기반 요건·경험 연결",
      "평가 항목별 점수와 판단 근거 제공",
      "담당자 검토와 판정 결과 반영",
    ],
  },
];

function FeaturesTab() {
  return (
    <div>
      <header className="ix-hero ix-hero-sm">
        <span className="ix-eyebrow">Features</span>
        <h1 className="ix-lines">
          <span>이력서 평가에 AI를 쓰고 싶지만</span>
          <span>개인정보 처리가 고민이라면</span>
        </h1>
        <p className="ix-lines">
          <span>OPAL Hire는 개인정보 보호를 고려한 AI 서류 평가 시스템을 설계했습니다.</span>
          <span>지원자의 개인정보를 보호 처리하고 공고 요건별 점수와 근거를 정리해 담당자의 검토 시간을 줄입니다.</span>
        </p>
      </header>
      <div className="ix-tag-grid ix-tag-grid-two">
        {FEATURES.map((f) => (
          <article key={f.title} className="ix-tag-card">
            <h3>
              <f.icon size={20} strokeWidth={1.9} aria-hidden />
              {f.title}
            </h3>
            <ul>
              {f.tags.map((t) => (
                <li key={t}># {t}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
      <GoJobs />
    </div>
  );
}

/* ───────── 서비스 흐름(파이프라인) ───────── */
type Step = { icon: LucideIcon; t: string; d: string };
const PHASES: {
  name: string;
  who: string;
  human?: boolean;
  desc: string;
  steps: Step[];
}[] = [
  {
    name: "준비",
    who: "담당자",
    human: true,
    desc: "공고를 만들고 지원서를 모읍니다.",
    steps: [
      {
        icon: FilePen,
        t: "공고·요건 등록",
        d: "직무와 필수·우대 요건,|일정을 입력합니다.",
      },
      {
        icon: Upload,
        t: "이력서 업로드·검사",
        d: "PDF 형식과|파일 상태를 확인합니다.",
      },
    ],
  },
  {
    name: "분석",
    who: "시스템 · 내부 환경",
    desc: "지원서를 보호 처리한 뒤|요건별 근거를 찾습니다.",
    steps: [
      { icon: ScanText, t: "텍스트 추출", d: "문서에서 분석할 글을 꺼냅니다." },
      {
        icon: EyeOff,
        t: "개인정보 보호 처리",
        d: "이름·연락처 등|직무와 무관한 정보를|내부 환경에서 보호 처리합니다.",
      },
      {
        icon: Quote,
        t: "근거 추출",
        d: "경험 문장을 찾고|수행 주체와 행동 상태를|구분합니다.",
      },
      {
        icon: Network,
        t: "요건 연결",
        d: "근거를 직무 온톨로지|개념을 거쳐|공고 요건에 연결합니다.",
      },
      {
        icon: Calculator,
        t: "요건별 점수",
        d: "확정된 근거만 반영하고,|불확실한 근거는|검토로 보냅니다.",
      },
    ],
  },
  {
    name: "검토",
    who: "담당자",
    human: true,
    desc: "사람이 확인하고 결정한 내용만|결과에 반영합니다.",
    steps: [
      {
        icon: UserCheck,
        t: "담당자 검토",
        d: "반영·제외·보류를|사유와 함께 결정합니다.",
      },
      {
        icon: RefreshCw,
        t: "재계산·기록",
        d: "결정된 요건만 다시 계산하고|판단 이력을 남깁니다.",
      },
    ],
  },
];

// 처음 버전의 세로 흐름(단계별 처리 주체 표시). 아래 "단계별로 자세히 보기"는 PHASES 사용.
const FLOW = [
  {
    t: "공고·요건 등록",
    d: "직무와 필수·우대 요건,|일정을 입력합니다.",
    who: "담당자",
  },
  {
    t: "이력서 업로드·검사",
    d: "PDF 형식과|파일 상태를 확인합니다.",
    who: "시스템",
  },
  { t: "텍스트 추출", d: "문서에서 분석할 글을 꺼냅니다.", who: "시스템" },
  {
    t: "개인정보 보호 처리",
    d: "이름·연락처 등|직무와 무관한 정보를|내부 환경에서 보호 처리합니다.",
    who: "시스템 · 내부 처리",
  },
  {
    t: "근거 추출",
    d: "경험 문장을 찾고|수행 주체와 행동 상태를|구분합니다.",
    who: "시스템",
  },
  {
    t: "요건 연결",
    d: "근거를 직무 온톨로지|개념을 거쳐|공고 요건에 연결합니다.",
    who: "시스템 · 온톨로지",
  },
  {
    t: "요건별 점수",
    d: "확정된 근거만 반영하고,|불확실한 근거는|검토로 보냅니다.",
    who: "시스템",
  },
  {
    t: "담당자 검토",
    d: "반영·제외·보류를|사유와 함께 결정합니다.",
    who: "담당자",
  },
  {
    t: "재계산·기록",
    d: "결정된 요건만 다시 계산하고|판단 이력을 남깁니다.",
    who: "시스템",
  },
];

function FlowTab() {
  let n = 0;
  return (
    <div>
      <header className="ix-hero ix-hero-sm">
        <span className="ix-eyebrow">Pipeline</span>
        <h1>서류 평가는 어떻게 진행되나요?</h1>
        <p className="ix-lines">
          <span>공고와 지원서를 등록하면 요건별 평가 결과와 근거를 확인할 수 있습니다.</span>
          <span>추가 확인이 필요한 항목은 담당자의 검토를 거쳐 평가의 신뢰도를 높입니다.</span>
        </p>
      </header>
      <ol className="ix-flow">
        {FLOW.map((s, i) => (
          <li key={s.t} className={s.who === "담당자" ? "ix-flow-human" : ""}>
            <span className="ix-flow-no">{i + 1}</span>
            <div>
              <b>{s.t}</b>
              <p>
                <Chunks text={s.d} />
              </p>
              <span className="ix-flow-who">{s.who}</span>
            </div>
          </li>
        ))}
      </ol>
      <div className="notice">
        지원서 원문은 내부 환경에서 개인정보 보호 처리를 거친 뒤에만 분석에
        쓰이며, 외부 AI 서비스로 보내지 않습니다.
      </div>

      <div className="ix-phases-title">
        <span className="ix-eyebrow">Stages</span>
        <h2>단계별로 자세히 보기</h2>
        <p>아홉 과정을 준비 · 분석 · 검토 세 단계로 묶었습니다.</p>
      </div>
      <div className="ix-phases">
        {PHASES.map((ph) => (
          <section
            key={ph.name}
            className={"ix-phase" + (ph.human ? " ix-phase-human" : "")}
          >
            <div className="ix-phase-head">
              <h2>{ph.name}</h2>
              <span className="ix-flow-who">{ph.who}</span>
              <p>
                <Chunks text={ph.desc} />
              </p>
            </div>
            <ol className="ix-phase-steps">
              {ph.steps.map((s) => {
                n += 1;
                return (
                  <li key={s.t}>
                    <IconTile icon={s.icon} human={ph.human} />
                    <div>
                      <span className="ix-step-no">STEP {n}</span>
                      <b>{s.t}</b>
                      <p>
                        <Chunks text={s.d} />
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
      <GoJobs />
    </div>
  );
}
