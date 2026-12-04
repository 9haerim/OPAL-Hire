import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  Link,
  NavLink,
  useParams,
  useNavigate,
  Navigate,
  Routes,
  Route,
} from "react-router-dom";
import { useApp, Pending } from "../App";
import {
  api,
  send,
  date,
  statusNames,
  type Job,
} from "../api";
import Modal from "../components/Modal";
import UnsavedChanges from "../components/UnsavedChanges";
import Members from "./Members";
import Documents from "./Documents";
import Applicants from "./b/Applicants";
import InfoTip from "../components/InfoTip";

type Draft = Pick<
  Job,
  | "title"
  | "role"
  | "required"
  | "preferred"
  | "questions"
  | "start"
  | "end"
  | "version"
>;

const empty: Draft = {
  title: "",
  role: "",
  required: "",
  preferred: "",
  questions: "",
  start: "",
  end: "",
  version: 1,
};

function draftOf(job?: Job): Draft {
  if (!job) return { ...empty };

  const {
    title,
    role,
    required,
    preferred,
    questions,
    start,
    end,
    version,
  } = job;

  return {
    title,
    role,
    required,
    preferred,
    questions,
    start,
    end,
    version,
  };
}

const labels: Record<keyof Draft, string> = {
  title: "공고명",
  role: "직무",
  required: "필수 사항",
  preferred: "우대 사항",
  questions: "자기소개서 질문",
  start: "접수 시작",
  end: "접수 마감",
  version: "버전",
};

/* 공고 목록 */
export function Jobs() {
  const { jobs, refresh } = useApp();

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("new");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const lock = useRef(false);

  async function reload() {
    if (lock.current) return;

    lock.current = true;
    setBusy(true);
    setError("");

    try {
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  useEffect(() => {
    void reload();

    const focus = () => {
      if (!document.hidden) void reload();
    };

    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);

    return () => {
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [refresh]);

  useEffect(() => {
    setPage(1);
  }, [query, status, sort]);

  const filtered = jobs
    .filter(
      (job) =>
        (job.title + " " + job.role)
          .toLowerCase()
          .includes(query.trim().toLowerCase()) &&
        (status === "all" || job.status === status),
    )
    .sort((a, b) => {
      if (sort === "name") {
        return a.title.localeCompare(b.title, "ko");
      }

      return sort === "old"
        ? a.created - b.created
        : b.created - a.created;
    });

  const last = Math.max(1, Math.ceil(filtered.length / 20));
  const current = Math.min(page, last);

  return (
    <>
      <div className="pagehead row between wrap">
        <h1>공고</h1>

        <div className="row">
          <button disabled={busy} onClick={() => void reload()}>
            {busy ? "불러오는 중…" : "새로고침"}
          </button>

          <Link className="button primary" to="/jobs/new">
            공고 만들기
          </Link>
        </div>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="toolbar">
        <input
          aria-label="공고명 또는 직무 검색"
          placeholder="공고명 또는 직무 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <select
          aria-label="공고 상태"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">전체 상태</option>
          <option value="draft">준비 중</option>
          <option value="open">진행 중</option>
          <option value="closed">종료</option>
        </select>

        <span className="spacer" />

        <select
          aria-label="공고 정렬"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
        >
          <option value="new">최근 등록순</option>
          <option value="old">오래된순</option>
          <option value="name">공고명순</option>
        </select>
      </div>

      {filtered.length ? (
        <div className="job-grid">
          {filtered
            .slice((current - 1) * 20, current * 20)
            .map((job) => (
              <Link
                className="job-card"
                to={"/jobs/" + job.id}
                key={job.id}
              >
                <div className="row between">
                  <span className={"badge " + job.status}>
                    {statusNames[job.status]}
                  </span>

                  <small>
                    {job.my_role === "admin"
                      ? "공고 관리자"
                      : "서류 검토자"}
                  </small>
                </div>

                <div>
                  <h2>{job.title}</h2>
                  <span className="muted">{job.role}</span>
                </div>

                <footer>
                  <span>접수 마감</span>
                  <span>{date(job.end)}</span>
                </footer>
              </Link>
            ))}
        </div>
      ) : (
        <div className="empty">
          <p>
            {busy
              ? "불러오는 중…"
              : error
                ? "목록을 불러오지 못했습니다."
                : jobs.length
                  ? "검색 결과가 없습니다."
                  : "등록된 공고가 없습니다."}
          </p>

          {jobs.length > 0 && (
            <button
              onClick={() => {
                setQuery("");
                setStatus("all");
              }}
            >
              검색 초기화
            </button>
          )}
        </div>
      )}

      {last > 1 && (
        <div className="pagination">
          <button
            disabled={current <= 1}
            onClick={() => setPage(current - 1)}
          >
            이전
          </button>

          <span>{current} 페이지</span>

          <button
            disabled={current >= last}
            onClick={() => setPage(current + 1)}
          >
            다음
          </button>
        </div>
      )}
    </>
  );
}

/* 공고 생성·수정 */
export function JobEditor({
  job,
  onSaved,
}: {
  job?: Job;
  onSaved?: () => Promise<void> | void;
}) {
  const [form, setForm] = useState<Draft>(() => draftOf(job));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [latest, setLatest] = useState<Job | null>(null);
  const [checking, setChecking] = useState(false);
  const [saved, setSaved] = useState(false);
  const [createdId, setCreatedId] = useState("");

  const { refresh, notify } = useApp();
  const nav = useNavigate();
  const lock = useRef(false);

  const allowNavigation = useRef(false);
  const admin = !job || job.my_role === "admin";

  // 최신 조회가 도착해도 작성 중인 입력은 유지.
  useEffect(() => {
    if (!dirty && !busy && !saved) {
      setForm(draftOf(job));
    }
  }, [job, dirty, busy, saved]);

  // 브라우저 새로고침·창 닫기 시 경고.
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => {
      if (dirty || busy) {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [dirty, busy]);

  function change(key: keyof Draft, value: string) {
    allowNavigation.current = false;
    setForm((current) => ({ ...current, [key]: value }));
    setDirty(true);
    setMessage("");
  }

  async function inspectLatest() {
    if (!job || checking) return;

    setChecking(true);
    setError("");

    try {
      setLatest(await api<Job>("/jobs/" + job.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (lock.current || saved) return;

    setError("");
    setMessage("");

    if (!form.title.trim() || !form.role.trim()) {
      setError("공고명과 직무를 입력해 주세요.");
      return;
    }

    if (form.start && form.end && form.start >= form.end) {
      setError("마감 일시는 시작 일시보다 늦어야 합니다.");
      return;
    }

    lock.current = true;
    setBusy(true);

    try {
      const result = await api<{ id?: string }>(
        job ? "/jobs/" + job.id : "/jobs",
        send(job ? "PUT" : "POST", form),
      );

      // 저장 성공 직후 프로그램 이동은 확인창 없이 허용.
      allowNavigation.current = true;
      // 여기부터는 저장 성공. 후속 조회 실패와 구분.
      setSaved(true);
      setDirty(false);

      if (!job && result.id) {
        setCreatedId(result.id);
        notify("공고를 만들었습니다.");

        nav("/jobs/" + result.id, { replace: true });

        void refresh().catch(() =>
          notify("공고는 생성됐습니다. 목록을 새로고침해 주세요."),
        );
      } else if (job) {
        setMessage("공고를 저장했습니다.");

        try {
          const fresh = await api<Job>("/jobs/" + job.id);
          setForm(draftOf(fresh));
          await onSaved?.();
          setSaved(false);
        } catch {
          setMessage(
            "저장 완료. 최신 내용 조회에 실패했습니다. 새로고침 후 편집해 주세요.",
          );
        }

        void refresh().catch(() =>
          notify(
            "저장은 완료됐습니다. 공고 목록 갱신에 실패했습니다.",
          ),
        );
      }
    } catch (e) {
      const failure = e as Error & { status?: number };
      setError(failure.message);

      if (failure.status === 409 && job) {
        try {
          setLatest(await api<Job>("/jobs/" + job.id));
        } catch {
          // 최신 조회 실패 시에도 현재 입력 유지.
        }
      } else if (!failure.status || failure.status >= 500) {
        setError(
          "저장 결과를 확인하지 못했습니다. 재저장 전에 공고 목록 또는 최신 내용을 확인해 주세요.",
        );
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <UnsavedChanges
        when={dirty || busy}
        busy={busy}
        allowNavigation={allowNavigation}
      />
      {!job && (
        <div className="page-intro">
          <Link className="crumb" to="/jobs">
            공고 목록
          </Link>
          <h1>공고 만들기</h1>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {message && (
        <p className="notice" role="status">
          {message}
        </p>
      )}

      {job && dirty && job.version !== form.version && (
        <p className="notice">
          서버의 공고가 변경됐습니다. 작성한 내용은 유지됩니다.
          최신 내용과 비교해 주세요.
        </p>
      )}

      {job && (
        <button
          className="job-latest-btn"
          disabled={busy || checking}
          onClick={() => void inspectLatest()}
        >
          {checking ? "불러오는 중…" : "최신 내용 확인"}
        </button>
      )}

      <form className="form" onSubmit={save}>
        <fieldset
          disabled={!admin || busy || saved}
          style={{
            border: 0,
            padding: 0,
            margin: 0,
            minWidth: 0,
          }}
        >
          <section className="section">
            <h2>기본 정보</h2>

            <label>
              공고명
              <input
                required
                maxLength={150}
                value={form.title}
                onChange={(e) => change("title", e.target.value)}
              />
            </label>

            <label>
              직무
              <input
                required
                maxLength={150}
                value={form.role}
                onChange={(e) => change("role", e.target.value)}
              />
            </label>

            <div className="field-grid">
              <label>
                접수 시작 · KST
                <input
                  type="datetime-local"
                  value={form.start}
                  onChange={(e) => change("start", e.target.value)}
                />
              </label>

              <label>
                <span>
                  접수 마감 · KST
                  <InfoTip text="진행 중인 공고는 마감 시각 이후 자동 종료되며, 마감 연장 후 공고 재개가 가능합니다." label="접수 마감 안내" />
                </span>
                <input
                  type="datetime-local"
                  value={form.end}
                  onChange={(e) => change("end", e.target.value)}
                />
              </label>
            </div>
          </section>

          <section className="section">
            <h2>공고 요건</h2>

            {(
              ["required", "preferred", "questions"] as const
            ).map((key) => (
              <label key={key}>
                {labels[key]}
                <textarea
                  maxLength={10000}
                  value={form[key]}
                  onChange={(e) => change(key, e.target.value)}
                />
              </label>
            ))}
          </section>

          {admin && (
            <div className="form-actions">
              <button
                className="primary"
                disabled={busy || saved || (!!job && !dirty)}
              >
                {busy
                  ? "저장 중…"
                  : job
                    ? "변경 사항 저장"
                    : "공고 만들기"}
              </button>
            </div>
          )}
        </fieldset>
      </form>

      {createdId && (
        <Link className="button" to={"/jobs/" + createdId}>
          생성한 공고로 이동
        </Link>
      )}

      {latest && (
        <Modal
          title="최신 내용 비교"
          onClose={() => setLatest(null)}
        >
          <p>현재 입력과 서버에 저장된 내용을 비교합니다.</p>

          <div
            className="table-scroll"
            style={{ maxHeight: "50vh", overflowY: "auto" }}
          >
            <table>
              <thead>
                <tr>
                  <th>항목</th>
                  <th>현재 입력</th>
                  <th>서버 저장 내용</th>
                </tr>
              </thead>

              <tbody>
                {(Object.keys(labels) as (keyof Draft)[]).map(
                  (key) => (
                    <tr key={key}>
                      <th>{labels[key]}</th>
                      <td
                        style={{
                          whiteSpace: "pre-wrap",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {String(form[key] || "미입력")}
                      </td>
                      <td
                        style={{
                          whiteSpace: "pre-wrap",
                          overflowWrap: "anywhere",
                        }}
                      >
                        {String(latest[key] || "미입력")}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>

          <footer>
            <button onClick={() => setLatest(null)}>
              현재 입력 유지
            </button>

            <button
              onClick={() => {
                if (
                  dirty &&
                  !window.confirm(
                    "작성 중인 입력을 버리고 서버 내용으로 바꿀까요?",
                  )
                ) {
                  return;
                }

                setForm(draftOf(latest));
                setDirty(false);
                setSaved(true);
                setLatest(null);
                setError("");
                setMessage("최신 내용을 불러왔습니다.");

                void Promise.resolve(onSaved?.())
                  .then(() => setSaved(false))
                  .catch(() =>
                    setMessage(
                      "입력 내용은 갱신됐습니다. 상단 상태는 새로고침해 주세요.",
                    ),
                  );
              }}
            >
              서버 내용으로 교체
            </button>
          </footer>
        </Modal>
      )}
    </>
  );
}

/* 공고가 바뀌면 상세 화면 상태를 새로 생성 */
export function JobWorkspace() {
  const { id } = useParams();

  return id ? (
    <Workspace key={id} id={id} />
  ) : (
    <Pending
      title="공고를 찾을 수 없습니다"
      text="공고 목록에서 다시 선택해 주세요."
    />
  );
}

function Workspace({ id }: { id: string }) {
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(false);

  const [stateRequest, setStateRequest] = useState<{
    target: "open" | "closed";
    version: number;
  } | null>(null);

  const [reason, setReason] = useState("");
  const [stateError, setStateError] = useState("");
  const [busy, setBusy] = useState(false);

  const alive = useRef(true);
  const requestNumber = useRef(0);
  const stateLock = useRef(false);

  const { refresh, notify } = useApp();

  async function load(): Promise<Job> {
    const number = ++requestNumber.current;

    if (alive.current) setLoading(true);

    try {
      const fresh = await api<Job>("/jobs/" + id);

      if (
        alive.current &&
        number === requestNumber.current
      ) {
        setJob(fresh);
        setError("");
        setDenied(false);
      }

      return fresh;
    } catch (e) {
      if (
        alive.current &&
        number === requestNumber.current
      ) {
        const failure = e as Error & { status?: number };
        setError(failure.message);

        if (
          [401, 403, 404].includes(failure.status || 0)
        ) {
          setJob(null);
          setDenied(true);
          setStateRequest(null);
        }
      }

      throw e;
    } finally {
      if (
        alive.current &&
        number === requestNumber.current
      ) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    alive.current = true;

    const update = () => {
      if (!document.hidden && !stateLock.current) {
        void load().catch(() => {});
      }
    };

    update();

    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);

    const timer = window.setInterval(update, 60000);

    return () => {
      alive.current = false;
      requestNumber.current += 1;

      clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [id]);

  async function changeState(e: FormEvent) {
    e.preventDefault();

    if (!stateRequest || stateLock.current) return;

    if (!reason.trim()) {
      setStateError("변경 사유를 입력해 주세요.");
      return;
    }

    stateLock.current = true;
    setBusy(true);
    setStateError("");

    try {
      await api(
        "/jobs/" + id + "/state",
        send("POST", {
          status: stateRequest.target,
          reason: reason.trim(),
          version: stateRequest.version,
        }),
      );

      if (!alive.current) return;

      setStateRequest(null);
      setReason("");
      notify("공고 상태를 변경했습니다.");

      try {
        await load();
      } catch {
        notify(
          "상태 변경 완료. 최신 내용 조회에 실패했습니다.",
        );
      }

      void refresh().catch(() =>
        notify(
          "상태 변경은 완료됐습니다. 공고 목록을 새로고침해 주세요.",
        ),
      );
    } catch (e) {
      if (alive.current) {
        setStateError((e as Error).message);
      }
    } finally {
      stateLock.current = false;

      if (alive.current) setBusy(false);
    }
  }

  if (!job) {
    return (
      <div>
        {error ? (
          <p className="error" role="alert">
            {error}
          </p>
        ) : (
          <p role="status">공고를 불러오는 중…</p>
        )}

        <button
          disabled={loading}
          onClick={() => void load().catch(() => {})}
        >
          다시 불러오기
        </button>

        {denied && (
          <Link className="button" to="/jobs">
            공고 목록
          </Link>
        )}
      </div>
    );
  }

  return (
    <>
      <Link className="crumb" to="/jobs">
        공고 목록
      </Link>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="row between pagehead wrap">
        <div>
          <div className="row wrap">
            <h1>{job.title}</h1>
            <span className={"badge " + job.status}>
              {statusNames[job.status]}
            </span>
          </div>
          <p className="muted">{job.role}</p>
        </div>

        <div className="row">
          <button
            disabled={loading || busy}
            onClick={() => void load().catch(() => {})}
          >
            새로고침
          </button>

          {job.my_role === "admin" && (
            <button
              disabled={loading || busy}
              onClick={() => {
                setReason("");
                setStateError("");
                setStateRequest({
                  target:
                    job.status === "open" ? "closed" : "open",
                  version: job.version,
                });
              }}
            >
              {job.status === "draft"
                ? "공고 시작"
                : job.status === "open"
                  ? "공고 종료"
                  : "공고 재개"}
            </button>
          )}
        </div>
      </div>

      <nav className="tabs" aria-label="공고 메뉴">
        <NavLink
          className="tab"
          end
          to={"/jobs/" + id}
        >
          공고 관리
        </NavLink>

        {job.my_role === "admin" && (
          <>
            <NavLink
              className="tab"
              to={"/jobs/" + id + "/members"}
            >
              담당자
            </NavLink>
            <NavLink
              className="tab"
              to={"/jobs/" + id + "/documents"}
            >
              이력서
            </NavLink>
          </>
        )}

        <NavLink
          className="tab"
          to={"/jobs/" + id + "/applicants"}
        >
          지원자
        </NavLink>

      </nav>

      <Routes>
        <Route
          index
          element={
            <JobEditor
              job={job}
              onSaved={async () => {
                await load();
              }}
            />
          }
        />

        <Route
          path="members"
          element={
            job.my_role === "admin" ? (
              <Members job={job} />
            ) : (
              <Pending
                title="접근 권한 확인"
                text="담당자 관리는 공고 관리자가 이용할 수 있습니다."
              />
            )
          }
        />

        <Route
          path="documents"
          element={
            job.my_role === "admin" ? (
              <Documents job={job} />
            ) : (
              <Pending
                title="접근 권한 확인"
                text="이력서 업로드는 공고 관리자가 이용할 수 있습니다."
              />
            )
          }
        />

        <Route
          path="applicants"
          element={<Applicants job={job} />}
        />

        <Route
          path="criteria"
          // 평가 기준은 공고 탭 대신 스코어링 산정 방식(/criteria) 페이지에서 보여 준다(팀 문구 수정 합의). 예전 주소는 그쪽으로 보낸다.
          element={<Navigate to="/criteria?tab=demo" replace />}
        />

        <Route
          path="*"
          element={
            <Pending
              title="페이지를 찾을 수 없습니다"
              text="공고 메뉴에서 다시 선택해 주세요."
            />
          }
        />
      </Routes>

      {stateRequest && (
        <Modal
          title={
            stateRequest.target === "closed"
              ? "공고 종료"
              : "공고 시작·재개"
          }
          onClose={() => {
            if (!busy) setStateRequest(null);
          }}
        >
          <form onSubmit={changeState}>
            <p>현재 상태: {statusNames[job.status]}</p>

            {stateRequest.target === "open" && (
              <p>
                마감 시각이 지났다면 공고 관리에서 일정을
                연장한 뒤 재개해 주세요.
              </p>
            )}

            <label>
              변경 사유
              <textarea
                required
                maxLength={500}
                value={reason}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>

            {stateError && (
              <p className="error" role="alert">
                {stateError}
              </p>
            )}

            <footer>
              <button
                type="button"
                disabled={busy}
                onClick={() => setStateRequest(null)}
              >
                닫기
              </button>

              <button
                type="button"
                disabled={busy || loading}
                onClick={async () => {
                  try {
                    const fresh = await load();

                    if (
                      fresh.status === stateRequest.target
                    ) {
                      setStateRequest(null);
                      notify(
                        "이미 요청한 상태로 변경되어 있습니다.",
                      );
                      return;
                    }

                    setStateRequest({
                      ...stateRequest,
                      version: fresh.version,
                    });

                    setStateError(
                      "최신 상태를 불러왔습니다. 변경 사유를 확인한 뒤 다시 처리해 주세요.",
                    );
                  } catch {
                    setStateError(
                      "최신 상태를 불러오지 못했습니다.",
                    );
                  }
                }}
              >
                최신 상태 확인
              </button>

              <button
                className="primary"
                disabled={
                  busy ||
                  loading ||
                  job.my_role !== "admin"
                }
              >
                {busy ? "처리 중…" : "변경"}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}
