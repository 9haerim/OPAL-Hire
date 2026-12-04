// 다른 담당자가 바꾼 내용이 보이도록, 이 탭으로 돌아오면 다시 불러온다.
// 짧은 시간에 여러 번 부르지 않게 간격을 둔다. 작성 중인 판정 사유는 ReviewItem 메모리에 남는다.
import { useEffect, useRef } from "react";

export default function useRefreshOnFocus(load: () => unknown, gapMs = 5000) {
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    let last = Date.now();
    const run = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < gapMs)
        return;
      last = Date.now();
      ref.current();
    };
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, [gapMs]);
}
