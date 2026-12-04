import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { api, send, type Job } from "../api";
import { useApp } from "../App";
import Modal from "../components/Modal";

type Role = "admin" | "reviewer";

type Member = {
  id: string;
  name: string;
  email: string;
  role: Role;
  source_read: boolean | number;
  revision: string;
};

type Invitation = {
  id: string;
  email: string;
  role: Role;
  state: string;
  expires: number;
};

type Data = {
  members: Member[];
  invites: Invitation[];
};

type Editor =
  | { kind: "invite" }
  | { kind: "edit"; target: Member };

const roleName = (role: Role) =>
  role === "admin" ? "공고 관리자" : "서류 검토자";

const stateName: Record<string, string> = {
  pending: "수락 대기",
  expired: "만료",
  accepted: "수락 완료",
  cancelled: "취소",
};

export default function Members({ job }: { job: Job }) {
  const { user } = useApp();

  return (
    <MemberScreen
      key={job.id + ":" + user?.id}
      job={job}
    />
  );
}

function MemberScreen({ job }: { job: Job }) {
  const { user, notify } = useApp();

  const [data, setData] = useState<Data>({
    members: [],
    invites: [],
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);

  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("reviewer");
  const [sourceRead, setSourceRead] = useState(false);
  const [reason, setReason] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [allowed, setAllowed] = useState(true);

  const alive = useRef(true);
  const lock = useRef(false);
  const sequence = useRef(0);

  const base = "/jobs/" + encodeURIComponent(job.id);

  async function load() {
    const seq = ++sequence.current;
    if (alive.current) setLoading(true);

    try {
      const result = await api<Data>(base + "/members");

      if (alive.current && sequence.current === seq) {
        setData(result);
        setError("");
        setAllowed(true);
      }
    } catch (e) {
      if (alive.current && sequence.current === seq) {
        const failure = e as Error & { status?: number };
        setError(failure.message);

        if ([401, 403, 404].includes(failure.status || 0)) {
          setData({ members: [], invites: [] });
          setAllowed(false);
          setEditor(null);
        }
      }

      throw e;
    } finally {
      if (alive.current && sequence.current === seq) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    alive.current = true;

    const update = () => {
      if (!document.hidden && !lock.current) {
        void load().catch(() => {});
      }
    };

    update();

    const timer = window.setInterval(update, 30000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);

    return () => {
      alive.current = false;
      sequence.current += 1;
      clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [base]);

  const target =
    editor?.kind === "edit" ? editor.target : null;

  const currentTarget = target
    ? data.members.find((member) => member.id === target.id)
    : null;

  const changed =
    !!target &&
    (!currentTarget ||
      currentTarget.revision !== target.revision ||
      currentTarget.role !== target.role ||
      !!currentTarget.source_read !== !!target.source_read);

  const lastAdmin =
    !!target &&
    target.role === "admin" &&
    data.members.filter((member) => member.role === "admin")
      .length <= 1;

  const visibleMembers = data.members.filter((member) =>
    (member.name + " " + member.email)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );

  const visibleInvites = data.invites.filter(
    (invitation) =>
      invitation.email
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (filter === "all" || invitation.state === filter),
  );

  function openInvite() {
    setEmail("");
    setRole("reviewer");
    setSourceRead(false);
    setReason("");
    setModalError("");
    setEditor({ kind: "invite" });
  }

  function openEdit(member: Member) {
    setRole(member.role);
    setSourceRead(!!member.source_read);
    setReason("");
    setModalError("");
    setEditor({
      kind: "edit",
      target: { ...member },
    });
  }

  async function mutate(
    path: string,
    method: string,
    body: unknown,
    message: string,
    inModal: boolean,
  ) {
    if (lock.current) return;

    lock.current = true;
    sequence.current += 1;
    setBusy(true);
    setError("");
    setModalError("");

    try {
      await api(
        base + path,
        body === undefined ? { method } : send(method, body),
      );

      if (!alive.current) return;

      if (inModal) setEditor(null);
      notify(message);

      try {
        await load();
      } catch {
        if (alive.current) {
          setError(
            "처리는 완료됐습니다. 목록 갱신에 실패했으니 새로고침해 주세요.",
          );
        }
      }
    } catch (e) {
      if (!alive.current) return;

      const failure = e as Error & { status?: number };
      const message =
        !failure.status || failure.status >= 500
          ? "처리 결과를 확인하지 못했습니다. 새로고침으로 목록을 확인한 뒤 다시 시도해 주세요."
          : failure.message;

      if (inModal) {
        setModalError(message);
      } else {
        setError(message);
      }

      // 충돌 시 최신 목록만 조회. 입력 사유는 유지.
      if (failure.status === 409) {
        try {
          await load();
        } catch {
          // 기존 입력 유지.
        }
      }
    } finally {
      lock.current = false;

      if (alive.current) {
        setBusy(false);
        setLoading(false);
      }
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();

    if (!editor || busy) return;

    if (editor.kind === "invite") {
      void mutate(
        "/invites",
        "POST",
        { email: email.trim(), role },
        "초대했습니다. 상대방은 로그인 후 알림에서 수락할 수 있습니다.",
        true,
      );
      return;
    }

    if (!reason.trim()) {
      setModalError("변경 사유를 입력해 주세요.");
      return;
    }

    if (changed) {
      setModalError(
        "담당자 정보가 변경됐습니다. 최신 권한을 확인해 주세요.",
      );
      return;
    }

    void mutate(
      "/members/" + editor.target.id,
      "PUT",
      {
        role,
        source_read: sourceRead,
        reason: reason.trim(),
        expected_revision: editor.target.revision,
      },
      "권한을 저장했습니다.",
      true,
    );
  }

  function remove() {
    if (!target || changed || busy) return;

    if (!reason.trim()) {
      setModalError("제외 사유를 입력해 주세요.");
      return;
    }

    if (
      !window.confirm(
        target.email + " 담당자를 이 공고에서 제외할까요?",
      )
    ) {
      return;
    }

    void mutate(
      "/members/" + target.id + "/remove",
      "POST",
      {
        role: target.role,
        source_read: !!target.source_read,
        reason: reason.trim(),
        expected_revision: target.revision,
      },
      "담당자를 제외했습니다.",
      true,
    );
  }

  return (
    <>
      <div className="row between wrap">
        <h2>담당자</h2>

        <div className="row">
          <button
            disabled={busy || loading}
            onClick={() => void load().catch(() => {})}
          >
            {loading ? "불러오는 중…" : "새로고침"}
          </button>

          <button
            className="primary"
            disabled={busy || !allowed}
            onClick={openInvite}
          >
            담당자 초대
          </button>
        </div>
      </div>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="toolbar">
        <input
          aria-label="담당자 이름 또는 이메일 검색"
          placeholder="이름 또는 이메일 검색"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>이름</th>
              <th>이메일</th>
              <th>역할</th>
              <th>원문 열람 권한</th>
              <th>관리</th>
            </tr>
          </thead>

          <tbody>
            {visibleMembers.map((member) => (
              <tr key={member.id}>
                <td>
                  {member.name}
                  {member.id === user?.id ? " (나)" : ""}
                </td>
                <td style={{ overflowWrap: "anywhere" }}>
                  {member.email}
                </td>
                <td>{roleName(member.role)}</td>
                <td>{member.source_read ? "허용" : "차단"}</td>
                <td>
                  <button
                    disabled={
                      busy ||
                      member.id === user?.id ||
                      !allowed
                    }
                    onClick={() => openEdit(member)}
                  >
                    권한 관리
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {!visibleMembers.length && (
          <p className="empty muted">
            {loading
              ? "불러오는 중…"
              : error
                ? "목록을 확인하지 못했습니다."
                : "표시할 담당자가 없습니다."}
          </p>
        )}
      </div>

      <section className="section" style={{ marginTop: 32 }}>
        <div className="row between wrap">
          <h2>초대 내역</h2>

          <select
            aria-label="초대 상태 필터"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">전체 상태</option>
            <option value="pending">수락 대기</option>
            <option value="accepted">수락 완료</option>
            <option value="expired">만료</option>
            <option value="cancelled">취소</option>
          </select>
        </div>

        <p className="muted">
          초대받은 이메일로 로그인하면 상단 알림에서
          수락할 수 있습니다.
        </p>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>이메일</th>
                <th>역할</th>
                <th>상태</th>
                <th>만료 시각 · KST</th>
                <th>관리</th>
              </tr>
            </thead>

            <tbody>
              {visibleInvites.map((invitation) => (
                <tr key={invitation.id}>
                  <td style={{ overflowWrap: "anywhere" }}>
                    {invitation.email}
                  </td>
                  <td>{roleName(invitation.role)}</td>
                  <td>
                    {stateName[invitation.state] ||
                      invitation.state}
                  </td>
                  <td>
                    {new Date(
                      invitation.expires * 1000,
                    ).toLocaleString("ko-KR", {
                      timeZone: "Asia/Seoul",
                    })}
                  </td>
                  <td>
                    {["pending", "expired"].includes(
                      invitation.state,
                    ) && (
                      <div className="row">
                        <button
                          disabled={busy || !allowed}
                          onClick={() => {
                            if (
                              !window.confirm(
                                "기존 초대를 취소하고 새 초대를 발급할까요?",
                              )
                            ) {
                              return;
                            }

                            void mutate(
                              "/invites/" +
                                invitation.id +
                                "/resend",
                              "POST",
                              undefined,
                              "초대를 재발급했습니다. 새 초대는 사이트 알림에서 확인할 수 있습니다.",
                              false,
                            );
                          }}
                        >
                          재발급
                        </button>

                        <button
                          disabled={busy || !allowed}
                          onClick={() => {
                            if (
                              !window.confirm(
                                invitation.email +
                                  " 초대를 취소할까요?",
                              )
                            ) {
                              return;
                            }

                            void mutate(
                              "/invites/" +
                                invitation.id +
                                "/cancel",
                              "POST",
                              undefined,
                              "초대를 취소했습니다.",
                              false,
                            );
                          }}
                        >
                          취소
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {!visibleInvites.length && (
            <p className="empty muted">
              {loading
                ? "불러오는 중…"
                : error
                  ? "목록을 확인하지 못했습니다."
                  : "초대 내역 없음"}
            </p>
          )}
        </div>
      </section>

      {editor && (
        <Modal
          title={
            editor.kind === "invite"
              ? "담당자 초대"
              : "담당자 권한 관리"
          }
          onClose={() => {
            if (!busy) setEditor(null);
          }}
        >
          <form onSubmit={save}>
            {modalError && (
              <p className="error" role="alert">
                {modalError}
              </p>
            )}

            {editor.kind === "invite" ? (
              <>
                <label>
                  초대할 이메일
                  <input
                    type="email"
                    required
                    maxLength={254}
                    autoComplete="off"
                    disabled={busy}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>

                <p className="muted">
                  미가입자는 해당 이메일로 가입한 뒤
                  수락할 수 있습니다.
                </p>
              </>
            ) : (
              <>
                <p style={{ overflowWrap: "anywhere" }}>
                  {editor.target.name} · {editor.target.email}
                </p>

                {changed && (
                  <div className="notice">
                    <p>
                      {currentTarget
                        ? "다른 담당자가 권한을 변경했습니다. 작성한 사유는 유지됩니다."
                        : "이미 공고에서 제외된 담당자입니다."}
                    </p>

                    {currentTarget && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setRole(currentTarget.role);
                          setSourceRead(
                            !!currentTarget.source_read,
                          );
                          setEditor({
                            kind: "edit",
                            target: { ...currentTarget },
                          });
                          setModalError("");
                        }}
                      >
                        최신 권한으로 불러오기
                      </button>
                    )}
                  </div>
                )}
              </>
            )}

            <label>
              역할
              <select
                disabled={busy || changed}
                value={role}
                onChange={(e) =>
                  setRole(e.target.value as Role)
                }
              >
                <option value="reviewer" disabled={lastAdmin}>
                  서류 검토자
                </option>
                <option value="admin">공고 관리자</option>
              </select>
            </label>

            {editor.kind === "edit" && (
              <>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={sourceRead}
                    disabled={busy || changed}
                    onChange={(e) =>
                      setSourceRead(e.target.checked)
                    }
                  />
                  원문 열람 허용
                </label>

                <small>
                  원문 열람 기능 연결 시 적용할 권한입니다.
                  서류 검토자의 업로드는 차단됩니다.
                </small>

                <label>
                  변경·제외 사유
                  <textarea
                    required
                    maxLength={500}
                    disabled={busy}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </label>
              </>
            )}

            <footer>
              {editor.kind === "edit" && (
                <button
                  type="button"
                  className="danger"
                  disabled={
                    busy ||
                    changed ||
                    lastAdmin ||
                    !allowed
                  }
                  onClick={remove}
                >
                  담당자 제외
                </button>
              )}

              <button
                type="button"
                disabled={busy || loading}
                onClick={() =>
                  void load().catch(() =>
                    setModalError("목록 갱신에 실패했습니다."),
                  )
                }
              >
                목록 새로고침
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => setEditor(null)}
              >
                닫기
              </button>

              <button
                className="primary"
                disabled={busy || changed || !allowed}
              >
                {busy
                  ? "처리 중…"
                  : editor.kind === "invite"
                    ? "초대하기"
                    : "저장"}
              </button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}