// 채점 기준: 내부 평가 API의 scoring-config(채점표·가점·담당 역할·잠정 기준)를 그대로 보여 준다.
import { useEffect, useState } from "react";
import type { Job } from "../../api";
import { getScoringConfig } from "./resultsApi";
import type { Item, ScoringConfig } from "./types";
import "./results.css";

const ITEMS: Item[] = ["EDU", "EXP", "SI"];

export default function Criteria({ job }: { job: Job }) {
  const [data, setData] = useState<ScoringConfig | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    getScoringConfig(job.id)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [job.id]);
  return (
    <section className="prose b-scope">
      <h2>채점 기준</h2>
      {error && <p className="notice">{error}</p>}
      {!data && !error && <p role="status">불러오는 중…</p>}
      {data && (
        <>
          <p className="b-note">
            채점표 {data.rubric.rubric_version} · 가점 {data.bonus.bonus_policy_version} · {data.rubric.source}
          </p>
          {!!data.open_issues.length && (
            <div className="section">
              <h3>잠정 기준</h3>
              <p className="b-note">아래 값은 원문 확인 전이라 바뀔 수 있습니다. 바뀌면 기준 버전이 올라갑니다.</p>
              <table className="b-table">
                <thead>
                  <tr>
                    <th>규칙</th>
                    <th>현재 적용</th>
                    <th>상태</th>
                  </tr>
                </thead>
                <tbody>
                  {data.open_issues.map((o) => (
                    <tr key={o.id}>
                      <td>{o.rule}</td>
                      <td>{o.current}</td>
                      <td>
                        <span className="b-chip wait">{o.status}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="section">
            <h3>점수 구성</h3>
            <ul>
              <li>자격(정량) 30점: 지원서 기재사항 기준, 증빙은 서류 제출 뒤 확인.</li>
              <li>정성 70점: 심사위원이 요소별 등급을 고르고 근거 구절을 인용해 채점합니다. 시스템은 점수를 만들지 않습니다.</li>
              <li>{data.scoring_model.rule}</li>
              <li>{data.scoring_model.reconfirm}</li>
              <li>{data.rubric.lowest_points_note}</li>
              <li>직무 근거 커버리지(%)는 참고값으로 공식 점수가 아니며 순위에 쓰지 않습니다.</li>
            </ul>
          </div>
          {ITEMS.map((item) => {
            const s = data.rubric.sections[item];
            return (
              <div className="section" key={item}>
                <h3>
                  {s.label} <small className="muted">만점 {s.max}</small>
                </h3>
                <table className="b-table">
                  <thead>
                    <tr>
                      <th>요소</th>
                      <th>등급</th>
                      <th>판단 기준</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.elements.map((el) => (
                      <tr key={el.id}>
                        <td>{el.label}</td>
                        <td>{el.levels.join(" / ")}</td>
                        <td>{el.criteria}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
          <div className="section">
            <h3>가점</h3>
            <p className="b-note">
              {data.bonus.rule} {data.bonus.full_marks_note}
            </p>
            <ul>
              {data.bonus.items.map((i) => (
                <li key={i.code}>
                  {i.label} · {i.percent}% · {i.group === "SOCIAL" ? "사회형평" : "선택"}
                </li>
              ))}
            </ul>
          </div>
          <div className="section">
            <h3>판정 담당</h3>
            <ul>
              {data.roles.map((r) => (
                <li key={r.event}>
                  {r.event}: {r.role}
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
