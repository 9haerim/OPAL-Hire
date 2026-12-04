import {
  useState,
  useEffect,
  createContext,
  useContext,
  useCallback,
  type ReactNode,
} from "react";
import {
  Routes,
  Route,
  NavLink,
  Link,
  useNavigate,
  useLocation,
  Navigate,
} from "react-router-dom";
import {
  PanelLeft,
  Plus,
  Bell,
  Sun,
  Moon,
  Folder,
  Network,
  Info,
  ClipboardCheck,
  LogOut,
} from "lucide-react";
import { api, type User, type Job } from "./api";
import { Jobs, JobEditor, JobWorkspace } from "./pages/Jobs";
import { Auth, Verify, InviteAccept } from "./pages/Auth";
import Account from "./pages/Account";
import ReviewInbox from "./pages/b/ReviewInbox";
import OntologyManager from "./pages/OntologyManager";
import Intro from "./pages/intro/Intro";
import ScoringCriteria from "./pages/intro/ScoringCriteria";
import Tenants from "./pages/tenant/Tenants";
import TenantSwitcher from "./pages/tenant/TenantSwitcher";
import TenantInviteAccept from "./pages/tenant/TenantInviteAccept";
import brandLogo from "./pages/intro/assets/opal-hire-logo.png";

type Context = {
  user: User | null;
  jobs: Job[];
  config: any;
  refresh: () => Promise<void>;
  setUser: (u: User | null) => void;
  notify: (s: string) => void;
};

type Invitation = {
  id: string;
  job_id: string;
  job_title: string;
  role: "admin" | "reviewer";
  expires: number;
  created: number;
};

const Ctx = createContext<Context>(null!);

export const useApp = () => useContext(Ctx);

function InvitationBell() {
  const { user, refresh, notify } = useApp();
  const nav = useNavigate();
  const location = useLocation();

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Invitation[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [reload, setReload] = useState(0);

  // 처음 접속·알림 열기·새로고침 시 갱신.
  // 화면이 보이는 동안 30초마다, 다른 탭에서 돌아왔을 때도 갱신.
  useEffect(() => {
    if (!user) return;

    let active = true;
    let inFlight = false;
    const controller = new AbortController();

    async function load() {
      if (inFlight || !active) return;
      inFlight = true;

      try {
        const result = await api<{ items: Invitation[] }>(
          "/account/invitations",
          { signal: controller.signal },
        );

        if (active) {
          setItems(result.items);
          setError("");
        }
      } catch (err) {
        if (active && !controller.signal.aborted) {
          setError((err as Error).message);
        }
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    }

    function onFocus() {
      if (!document.hidden) void load();
    }

    void load();

    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 30000);

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);

    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [user?.id, reload]);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  async function accept(invitation: Invitation) {
    if (busyId) return;

    setBusyId(invitation.id);
    setError("");

    try {
      const result = await api<{ job_id: string }>(
        "/account/invitations/" +
          encodeURIComponent(invitation.id) +
          "/accept",
        { method: "POST" },
      );

      setItems((current) =>
        current.filter((item) => item.id !== invitation.id),
      );
      setOpen(false);

      try {
        await refresh();
        notify("초대를 수락했습니다.");
      } catch {
        notify("초대를 수락했습니다. 공고 목록을 새로고침해 주세요.");
      }

      nav("/jobs/" + encodeURIComponent(result.job_id));
    } catch (err) {
      const message = (err as Error).message;
      setError(message);
      notify(message);
    } finally {
      setBusyId("");
    }
  }

  function toggle() {
    const next = !open;
    setOpen(next);

    if (next) {
      setReload((value) => value + 1);
    }
  }

  return (
    <>
      <button
        className="icon quiet"
        aria-label={
          items.length
            ? `알림, 받은 초대 ${items.length}건`
            : "알림"
        }
        aria-expanded={open}
        aria-controls="invitation-notifications"
        onClick={toggle}
      >
        <Bell size={19} />
        {items.length > 0 && (
          <span style={{ fontSize: 12 }}>{items.length}</span>
        )}
      </button>

      {open && (
        <section
          id="invitation-notifications"
          className="notification-panel"
          aria-label="받은 공고 초대"
          style={{ maxHeight: "70vh", overflowY: "auto" }}
        >
          <div className="row between">
            <h3>받은 초대</h3>
            <div className="row">
              <button
                className="quiet"
                disabled={!!busyId}
                onClick={() => setReload((value) => value + 1)}
              >
                새로고침
              </button>
              <button className="quiet" onClick={() => setOpen(false)}>
                닫기
              </button>
            </div>
          </div>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          {loading ? (
            <p role="status">불러오는 중…</p>
          ) : items.length === 0 ? (
            <p className="muted">
              {error ? "초대 목록을 확인하지 못했습니다." : "받은 초대가 없습니다."}
            </p>
          ) : (
            items.map((invitation) => (
              <article key={invitation.id}>
                <p>{invitation.job_title}</p>
                <small className="muted">
                  {invitation.role === "admin"
                    ? "공고 관리자"
                    : "서류 검토자"}
                  {" · "}
                  {new Date(invitation.expires * 1000).toLocaleString(
                    "ko-KR",
                    { timeZone: "Asia/Seoul" },
                  )}
                  {"까지"}
                </small>
                <div className="row" style={{ marginTop: 12 }}>
                  <button
                    className="primary"
                    disabled={!!busyId}
                    onClick={() => accept(invitation)}
                  >
                    {busyId === invitation.id ? "수락 중…" : "초대 수락"}
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      )}
    </>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [config, setConfig] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [collapsed, setCollapsed] = useState(false);
  const [light, setLight] = useState(
    () => localStorage.getItem("opal-theme") === "light",
  );
  const [toast, notify] = useState("");

  const nav = useNavigate();
  const loc = useLocation();

  // 다른 화면으로 이동하면 맨 위에서 시작한다(예: 지원자 목록 아래에서 '스코어링 산정 방식'을 눌러도 제목부터 보이게).
  // 같은 화면 안에서 주소의 ?뒤(선택한 지원자·탭)만 바뀔 때는 스크롤을 그대로 둔다.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, [loc.pathname]);

  const refresh = useCallback(async () => {
    setJobs(await api<Job[]>("/jobs"));
  }, []);

  useEffect(() => {
    Promise.all([
      api("/config").then(setConfig),
      api<User>("/auth/me")
        .then(setUser)
        .catch((err) => {
          if (err.status !== 401) setError(err.message);
        }),
    ])
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    let active = true;

    setJobs([]);
    setError("");

    if (user) {
      api<Job[]>("/jobs")
        .then((items) => {
          if (active) setJobs(items);
        })
        .catch((err) => {
          if (active) setError(err.message);
        });
    }

    return () => {
      active = false;
    };
  }, [user]);

  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    localStorage.setItem("opal-theme", light ? "light" : "dark");
  }, [light]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => notify(""), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (window.innerWidth < 760) setCollapsed(true);
  }, [loc.pathname]);

  useEffect(() => {
    const expired = () => {
      setUser(null);
      notify("세션이 만료되었습니다. 다시 로그인해 주세요.");

      if (loc.pathname !== "/login") {
        nav("/login", {
          replace: true,
          state: { returnTo: loc.pathname + loc.search },
        });
      }
    };

    window.addEventListener("session-expired", expired);
    return () => window.removeEventListener("session-expired", expired);
  }, [nav, loc.pathname, loc.search]);

  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
      setUser(null);
      setJobs([]);
      nav("/login", { replace: true });
    } catch (err) {
      notify((err as Error).message);
    }
  }

  function guarded(element: ReactNode) {
    if (loading) return <p role="status">불러오는 중…</p>;
    if (user) return element;

    return (
      <Navigate
        to="/login"
        replace
        state={{ returnTo: loc.pathname + loc.search }}
      />
    );
  }

  return (
    <Ctx.Provider
      value={{ user, setUser, jobs, config, refresh, notify }}
    >
      <div className={collapsed ? "shell collapsed" : "shell"}>
        <a className="skip" href="#main">
          본문으로 이동
        </a>

        <header className="topbar">
          <button
            className="icon quiet"
            aria-label={collapsed ? "메뉴 펼치기" : "메뉴 접기"}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            <PanelLeft size={20} />
          </button>

          <Link className="brand" to={user ? "/jobs" : "/about"}>
            <img className="brand-logo" src={brandLogo} alt="" />
            OPAL Hire
          </Link>

          {config.demo && (
            <span className="preview-label">로컬 개발 모드</span>
          )}

          <span className="spacer" />

          <button
            className="icon quiet"
            aria-label={light ? "다크 모드" : "라이트 모드"}
            onClick={() => setLight(!light)}
          >
            {light ? <Moon size={19} /> : <Sun size={19} />}
          </button>

          {user ? (
            <>
              <InvitationBell key={user.id} />
              <button className="quiet auth-top" onClick={logout}>
                <LogOut size={16} />
                로그아웃
              </button>
            </>
          ) : (
            <>
              <Link className="button quiet auth-top" to="/signup">
                회원가입
              </Link>
              <Link className="button auth-top" to="/login">
                로그인
              </Link>
            </>
          )}
        </header>

        <button
          className="mobile-shade"
          aria-label="메뉴 닫기"
          onClick={() => setCollapsed(true)}
        />

        <aside className="sidebar">
          <nav aria-label="주 메뉴">
            <NavLink className="navitem" to="/about">
              <Info size={18} />
              소개
            </NavLink>
            <NavLink className="navitem" to="/jobs">
              <Folder size={18} />
              공고
              <span className="spacer" />
              {user && <Plus size={16} />}
            </NavLink>
            <NavLink className="navitem" to="/ontology"><Network size={20} aria-hidden="true" />온톨로지</NavLink>
            <NavLink className="navitem" to="/review">
              <ClipboardCheck size={18} />
              확인할 사항
            </NavLink>
          </nav>

          {user && (
            <>
              <TenantSwitcher />
              <details open>
                <summary>진행 중인 공고</summary>
                {jobs
                  .filter((job) => job.status !== "closed")
                  .map((job) => (
                    <NavLink
                      className="job-link"
                      title={job.title}
                      key={job.id}
                      to={"/jobs/" + job.id}
                    >
                      {job.title}
                    </NavLink>
                  ))}
                {!jobs.some((job) => job.status !== "closed") && (
                  <small className="job-link">등록된 공고 없음</small>
                )}
                <Link className="job-link muted" to="/jobs/new">
                  + 공고 만들기
                </Link>
              </details>

              <details>
                <summary>종료된 공고</summary>
                {jobs
                  .filter((job) => job.status === "closed")
                  .map((job) => (
                    <NavLink
                      className="job-link"
                      key={job.id}
                      to={"/jobs/" + job.id}
                    >
                      {job.title}
                    </NavLink>
                  ))}
              </details>
            </>
          )}

          <div className="sidebar-bottom">
            {user && (
              <Link className="profile" to="/account">
                <span
                  className="avatar opal-avatar"
                  role="img"
                  aria-label="오팔 프로필 이미지"
                />
                <span className="profile-details">
                  {user.name}
                  <small title={user.email}>{user.email}</small>
                  <span className="profile-account">마이페이지</span>
                </span>
              </Link>
            )}
          </div>
        </aside>

        <main id="main" className="main">
          <div className="content">
            {error && (
              <div role="alert" className="error">
                {error}
              </div>
            )}

            <Routes>
              <Route path="/" element={<Navigate to="/jobs" replace />} />
              <Route path="/about" element={<Intro />} />
              <Route path="/login" element={<Auth key="login" />} />
              <Route path="/signup" element={<Auth key="signup" signup />} />
              <Route path="/verify" element={<Verify />} />
              <Route path="/invite" element={<InviteAccept />} />
              <Route path="/jobs" element={guarded(<Jobs />)} />
              <Route path="/jobs/new" element={guarded(<JobEditor />)} />
              <Route path="/jobs/:id/*" element={guarded(<JobWorkspace />)} />
              <Route path="/account" element={guarded(<Account />)} />
              <Route path="/review" element={guarded(<ReviewInbox />)} />
              <Route path="/ontology" element={guarded(<OntologyManager />)} />
              <Route path="/tenants" element={guarded(<Tenants />)} />
              <Route path="/tenant-invite" element={<TenantInviteAccept />} />
              <Route
                path="/privacy"
                element={
                  <Pending
                    title="개인정보 처리 안내"
                    text="운영 주체·보관 기간·처리방침 확정 후 게시 예정입니다. 현재 로컬 개발용 화면입니다."
                  />
                }
              />
              <Route
                path="/criteria"
                element={<ScoringCriteria />}
              />
              <Route
                path="*"
                element={
                  <Pending
                    title="페이지를 찾을 수 없습니다"
                    text="주소를 확인하거나 공고 목록으로 이동해 주세요."
                  />
                }
              />
            </Routes>
          </div>

          <footer className="site-footer">
            <span>OPAL Hire</span>
            <Link to="/privacy">개인정보처리방침</Link>
            <Link to="/criteria">스코어링 산정 방식</Link>
          </footer>
        </main>

        {toast && (
          <div className="toast" role="status">
            {toast.split(/(?<=[.!?])\s+/).map((line, i) => <span key={i} className="toast-line">{line}</span>)}
            <button className="quiet" onClick={() => notify("")}>
              닫기
            </button>
          </div>
        )}
      </div>
    </Ctx.Provider>
  );
}

export function Pending({
  title,
  text,
}: {
  title: string;
  text: string;
}) {
  return (
    <section className="prose">
      <h1>{title}</h1>
      <p>{text}</p>
      <div>
        <Link className="button" to="/jobs">
          공고 목록
        </Link>
      </div>
    </section>
  );
}

function About() {
  return (
    <section className="prose">
      <span className="muted">OPAL Hire</span>
      <h1>채용 검토를 한곳에서.</h1>
      <p>
        공고별로 이력서를 등록하고, 지원자의 평가 근거와 확인할 사항을
        관리합니다.
      </p>
      <div className="section">
        <h2>사용 순서</h2>
        <ol>
          <li>공고를 만들고 요구사항과 일정을 입력합니다.</li>
          <li>담당자를 초대하고 PDF 이력서를 등록합니다.</li>
          <li>분석 결과와 근거를 확인하고 검토 내용을 기록합니다.</li>
        </ol>
      </div>
      <div>
        <Link className="button primary" to="/jobs">
          공고로 이동
        </Link>
      </div>
    </section>
  );
}
