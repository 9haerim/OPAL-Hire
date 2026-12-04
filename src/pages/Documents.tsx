import { useEffect, useRef, useState } from "react";
import { FileText, Upload } from "lucide-react";
import { api, date, type Job } from "../api";
import { useApp } from "../App";
import InternalServiceStatus from "../components/InternalServiceStatus";
import LinkedRuns from "../components/LinkedRuns";
import DemoCandidates from "../components/DemoCandidates";
import InfoTip from "../components/InfoTip";

type DocumentItem = {
  id: string;
  application_id: string;
  candidate_id: string;
  alias: string;
  name: string;
  pages: number;
  created: number;
  status: string;
};

type QueueState =
  | "waiting"
  | "uploading"
  | "complete"
  | "failed"
  | "stopped";

type QueueItem = {
  id: string;
  file: File;
  state: QueueState;
  message: string;
};

const MAX_FILES = 20;
const MAX_BYTES = 20 * 1024 * 1024;

const queueLabels: Record<QueueState, string> = {
  waiting: "대기",
  uploading: "처리 중",
  complete: "등록 완료",
  failed: "실패",
  stopped: "중단",
};

// 공고 또는 로그인 계정이 바뀌면 이전 화면 상태를 제거.
export default function Documents({ job }: { job: Job }) {
  const { user } = useApp();

  return (
    <DocumentWorkspace
      key={`${user?.id || "guest"}:${job.id}`}
      job={job}
    />
  );
}

function DocumentWorkspace({ job }: { job: Job }) {
  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [over, setOver] = useState(false);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("new");
  const [page, setPage] = useState(1);

  const mounted = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const stopRequested = useRef(false);
  const loadVersion = useRef(0);

  const endpoint =
    "/jobs/" + encodeURIComponent(job.id) + "/documents";

  async function reload() {
    const version = ++loadVersion.current;

    if (mounted.current) setLoading(true);

    try {
      const items = await api<DocumentItem[]>(endpoint);

      if (!mounted.current || version !== loadVersion.current) {
        return;
      }

      setDocs(items);
      setSelected((current) =>
        current.filter((id) =>
          items.some((item) => item.application_id === id),
        ),
      );
      setError("");
    } catch (err) {
      if (mounted.current && version === loadVersion.current) {
        setError((err as Error).message);
      }
    } finally {
      if (mounted.current && version === loadVersion.current) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    mounted.current = true;
    void reload();

    function onFocus() {
      if (!document.hidden && !busyRef.current) {
        void reload();
      }
    }

    function beforeUnload(event: BeforeUnloadEvent) {
      if (busyRef.current) {
        event.preventDefault();
        event.returnValue = "";
      }
    }

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("beforeunload", beforeUnload);

    return () => {
      mounted.current = false;
      stopRequested.current = true;
      loadVersion.current += 1;

      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("beforeunload", beforeUnload);
    };
  }, [endpoint]);

  useEffect(() => {
    setPage(1);
  }, [query, sort]);

  function updateItem(
    id: string,
    state: QueueState,
    message: string,
  ) {
    if (!mounted.current) return;

    setQueue((current) =>
      current.map((item) =>
        item.id === id ? { ...item, state, message } : item,
      ),
    );
  }

  async function processQueue(items: QueueItem[]) {
    if (busyRef.current || items.length === 0) return;

    if (job.status === "closed") {
      setError("종료된 공고에는 이력서를 등록할 수 없습니다.");
      return;
    }

    busyRef.current = true;
    stopRequested.current = false;
    setBusy(true);
    setError("");
    setNotice("");

    // 이전 목록 요청이 업로드 후 목록을 덮어쓰지 않도록 무효화.
    loadVersion.current += 1;

    try {
      for (const item of items) {
        if (!mounted.current) break;

        if (stopRequested.current) {
          updateItem(item.id, "stopped", "업로드하지 않음");
          continue;
        }

        updateItem(item.id, "uploading", "파일 검사 및 저장 중");

        try {
          if (!item.file.name.toLowerCase().endsWith(".pdf")) {
            throw new Error("PDF 파일을 선택해 주세요.");
          }

          if (item.file.size === 0) {
            throw new Error("내용이 없는 파일입니다.");
          }

          if (item.file.size > MAX_BYTES) {
            throw new Error("파일당 20MB까지 지원합니다.");
          }

          const body = new FormData();
          body.append("file", item.file);

          await api(endpoint, {
            method: "POST",
            body,
          });

          updateItem(item.id, "complete", "등록 완료");
        } catch (err) {
          const failure = err as Error & { status?: number };
          updateItem(item.id, "failed", failure.message);

          // 인증·권한·요청 제한 문제면 남은 파일 전송 중단.
          if (
            failure.status === 401 ||
            failure.status === 403 ||
            failure.status === 429
          ) {
            stopRequested.current = true;
          }
        }
      }
    } finally {
      busyRef.current = false;

      if (mounted.current) {
        setBusy(false);
        setNotice(
          stopRequested.current
            ? "남은 업로드를 중단했습니다. 파일별 결과를 확인해 주세요."
            : "파일 처리가 끝났습니다.",
        );
        await reload();
      }
    }
  }

  function chooseFiles(files: FileList | null) {
    if (!files || files.length === 0 || busyRef.current) return;

    if (files.length > MAX_FILES) {
      setError("한 번에 20개까지 선택해 주세요.");
      return;
    }

    if (job.status === "closed") {
      setError("공고를 재개한 뒤 등록해 주세요.");
      return;
    }

    const items: QueueItem[] = Array.from(files).map((file) => ({
      id: crypto.randomUUID(),
      file,
      state: "waiting",
      message: "대기",
    }));

    setQueue(items);
    void processQueue(items);
  }

  function retryFailed() {
    const retry = queue
      .filter(
        (item) =>
          item.state === "failed" || item.state === "stopped",
      )
      .map(
        (item): QueueItem => ({
          ...item,
          state: "waiting",
          message: "재시도 대기",
        }),
      );

    const retryIds = new Set(retry.map((item) => item.id));

    setQueue((current) =>
      current.map((item) =>
        retryIds.has(item.id)
          ? { ...item, state: "waiting", message: "재시도 대기" }
          : item,
      ),
    );

    void processQueue(retry);
  }

  function toggleOne(id: string) {
    setNotice("");

    if (selected.includes(id)) {
      setSelected((current) => current.filter((value) => value !== id));
      return;
    }

    if (selected.length >= MAX_FILES) {
      setNotice("분석 대상은 한 번에 20명까지 선택할 수 있습니다.");
      return;
    }

    setSelected((current) => [...current, id]);
  }

  const filtered = docs
    .filter((item) =>
      `${item.name} ${item.alias}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => {
      if (sort === "alias") {
        return a.alias.localeCompare(b.alias, "ko", {
          numeric: true,
        });
      }

      return sort === "old"
        ? a.created - b.created
        : b.created - a.created;
    });

  const lastPage = Math.max(1, Math.ceil(filtered.length / 20));
  const currentPage = Math.min(page, lastPage);
  const visible = filtered.slice(
    (currentPage - 1) * 20,
    currentPage * 20,
  );

  const allVisibleSelected =
    visible.length > 0 &&
    visible.every((item) =>
      selected.includes(item.application_id),
    );

  function togglePage() {
    const ids = visible.map((item) => item.application_id);

    if (allVisibleSelected) {
      setSelected((current) =>
        current.filter((id) => !ids.includes(id)),
      );
      return;
    }

    const combined = Array.from(new Set([...selected, ...ids]));

    if (combined.length > MAX_FILES) {
      setNotice(
        "선택 가능한 20명을 초과합니다. 기존 선택을 해제한 뒤 선택해 주세요.",
      );
      return;
    }

    setNotice("");
    setSelected(combined);
  }

  const canRetry = queue.some(
    (item) => item.state === "failed" || item.state === "stopped",
  );

  return (
    <>
      <div className="row between wrap">
        <h2>
          이력서
          <InfoTip text="PDF · 파일당 20MB · 최대 30페이지 · 한 번에 20개 · 파일 하나에 지원자 한 명" label="이력서 파일 규격" />
        </h2>
        <button
          disabled={busy || loading}
          onClick={() => void reload()}
        >
          {loading ? "불러오는 중…" : "새로고침"}
        </button>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      {job.status === "closed" ? (
        <p className="notice">
          공고를 재개하면 이력서를 추가할 수 있습니다.
        </p>
      ) : (
        <div
          className={"dropzone " + (over ? "over" : "")}
          onDragOver={(event) => {
            event.preventDefault();
            if (!busyRef.current) setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setOver(false);
            chooseFiles(event.dataTransfer.files);
          }}
        >
          <button
            type="button"
            className="dropzone-pick"
            aria-label="이력서 PDF 선택"
            title="이력서 PDF 선택"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
            <Upload size={28} />
          </button>
          <p>이력서 PDF를 끌어다 놓거나 아이콘을 눌러 선택해 주세요.</p>
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            hidden
            tabIndex={-1}
            disabled={busy}
            onChange={(event) => {
              chooseFiles(event.currentTarget.files);
              event.currentTarget.value = "";
            }}
          />
        </div>
      )}

      {queue.length > 0 && (
        <section className="section">
          <div className="row between wrap">
            <h3>이번 업로드</h3>
            {busy ? (
              <button
                onClick={() => {
                  stopRequested.current = true;
                  setNotice(
                    "현재 파일 처리가 끝나면 나머지 업로드를 중단합니다.",
                  );
                }}
              >
                현재 파일 처리 후 중단
              </button>
            ) : (
              <div className="row wrap">
                <button
                  disabled={!canRetry || job.status === "closed"}
                  onClick={retryFailed}
                >
                  실패·중단 파일 재시도
                </button>
                <button onClick={() => setQueue([])}>
                  결과 닫기
                </button>
              </div>
            )}
          </div>

          {busy && (
            <p role="status">
              파일을 검사하고 저장하고 있습니다.
            </p>
          )}

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>파일명</th>
                  <th>상태</th>
                  <th>처리 결과</th>
                </tr>
              </thead>
              <tbody>
                {queue.map((item) => (
                  <tr key={item.id}>
                    <td style={{ overflowWrap: "anywhere" }}>
                      {item.file.name}
                    </td>
                    <td>{queueLabels[item.state]}</td>
                    <td
                      className={
                        item.state === "failed" ? "error" : ""
                      }
                    >
                      {item.message}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="muted">
            연결 오류가 났다면 등록 목록을 먼저 확인해 주세요.
            이미 저장된 파일은 재시도 시 중복으로 안내됩니다.
          </p>
        </section>
      )}

      <div className="toolbar">
        <input
          aria-label="파일명 또는 지원자 번호 검색"
          placeholder="파일명 또는 지원자 번호"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <select
          aria-label="이력서 정렬"
          value={sort}
          onChange={(event) => setSort(event.target.value)}
        >
          <option value="new">최근 등록순</option>
          <option value="old">오래된순</option>
          <option value="alias">지원자 번호순</option>
        </select>
        <span className="spacer" />
        <span>{selected.length}명 선택</span>
        <button
          disabled={selected.length === 0}
          onClick={() => setSelected([])}
        >
          선택 해제
        </button>
        <button
          className="primary"
          disabled
          title="분석 서버와 평가 기준 연결 후 사용할 수 있습니다."
        >
          분석 실행
        </button>
      </div>

      <InternalServiceStatus jobId={job.id} selected={selected} />
      {job.my_role === "admin" && <DemoCandidates jobId={job.id} />}
      <LinkedRuns jobId={job.id} />

      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label="현재 페이지 전체 선택"
                  checked={allVisibleSelected}
                  disabled={visible.length === 0}
                  onChange={togglePage}
                />
              </th>
              <th>지원자</th>
              <th>파일명</th>
              <th>페이지</th>
              <th>등록일</th>
              <th>상태</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((item) => (
              <tr
                key={item.id}
                className={
                  selected.includes(item.application_id)
                    ? "selected"
                    : ""
                }
              >
                <td>
                  <input
                    type="checkbox"
                    aria-label={`${item.alias} 선택`}
                    checked={selected.includes(item.application_id)}
                    onChange={() =>
                      toggleOne(item.application_id)
                    }
                  />
                </td>
                <td>{item.alias}</td>
                <td style={{ overflowWrap: "anywhere" }}>
                  {item.name}
                </td>
                <td>{item.pages}</td>
                <td>{date(item.created)}</td>
                <td>등록 완료 · 분석 전</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!visible.length && (
        <div className="empty">
          <FileText size={28} />
          <p>
            {loading
              ? "불러오는 중…"
              : docs.length
                  ? "검색 결과가 없습니다."
                  : "등록된 이력서가 없습니다."}
          </p>
        </div>
      )}

      {lastPage > 1 && (
        <div className="pagination">
          <button
            disabled={currentPage === 1}
            onClick={() => setPage(currentPage - 1)}
          >
            이전
          </button>
          <span>{currentPage} 페이지</span>
          <button
            disabled={currentPage === lastPage}
            onClick={() => setPage(currentPage + 1)}
          >
            다음
          </button>
        </div>
      )}
    </>
  );
}
