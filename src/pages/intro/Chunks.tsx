// 문장을 의미 단위(|로 구분)로 묶어, 줄이 바뀔 때 단위 사이에서만 끊기게 한다.
import { Fragment } from "react";

export default function Chunks({ text }: { text: string }) {
  const parts = text.split("|").map((p) => p.trim());
  return (
    <>
      {parts.map((p, i) => (
        <Fragment key={i}>
          <span className="ix-c">{p}</span>
          {i < parts.length - 1 ? " " : ""}
        </Fragment>
      ))}
    </>
  );
}
