// 여러 문장 안내문: 문장 단위로 묶어 한 줄에 다 들어가면 한 줄로, 넘치면 문장 사이에서만 줄을 바꾼다.
// 긴 문장 하나는 그 안에서 줄 길이를 고르게 나눈다(.ln 스타일, styles/app.css).
import { Fragment, type ReactNode } from "react";

export const sentences = (s: string) => s.split(/(?<=[.!?])\s+(?=\S)/).filter(Boolean);

export default function Lines({ text, lead }: { text: string; lead?: ReactNode }) {
  const parts = sentences(text);
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i ? " " : ""}
          <span className="ln">
            {i === 0 && lead ? (
              <>
                {lead}
                {" · "}
              </>
            ) : null}
            {p}
          </span>
        </Fragment>
      ))}
    </>
  );
}

// "가 · 나 · 다" 목록: 항목 중간(예: "경험·경력기술서")에서 줄이 끊기지 않게 항목 단위로 묶는다.
export function Items({ items }: { items: string[] }) {
  return (
    <>
      {items.map((t, i) => (
        <Fragment key={i}>
          {i ? " · " : ""}
          <span className="lnw">{t}</span>
        </Fragment>
      ))}
    </>
  );
}
