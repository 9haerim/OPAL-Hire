import { useEffect, type RefObject } from "react";
import { useBlocker } from "react-router-dom";
import Modal from "./Modal";

export default function UnsavedChanges({
  when,
  busy,
  allowNavigation,
}: {
  when: boolean;
  busy: boolean;
  allowNavigation: RefObject<boolean>;
}) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => {
    // 인증 만료에 따른 로그인 이동은 방해하지 않음.
    if (nextLocation.pathname === "/login") return false;
    return when && !allowNavigation.current &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search);
  });

  useEffect(() => {
    if (blocker.state === "blocked" && (!when || allowNavigation.current)) {
      blocker.reset();
    }
  }, [blocker, when, allowNavigation]);

  if (blocker.state !== "blocked") return null;

  return (
    <Modal
      title={busy ? "저장 처리 중" : "저장하지 않은 변경 사항"}
      onClose={() => blocker.reset()}
    >
      <p>
        {busy
          ? "저장이 끝난 뒤 이동해 주세요."
          : "이동하면 현재 입력한 변경 사항이 사라집니다."}
      </p>
      <footer>
        <button onClick={() => blocker.reset()}>계속 작성</button>
        {!busy && (
          <button className="danger" onClick={() => blocker.proceed()}>
            저장하지 않고 이동
          </button>
        )}
      </footer>
    </Modal>
  );
}
