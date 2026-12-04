// ⓘ 안내: 마우스를 올리거나 키보드로 초점을 주면 설명이 뜬다(화면 문구를 줄이고 필요할 때만 보여 줌).
import { Info } from "lucide-react";

export default function InfoTip({ text, label = "안내" }: { text: string; label?: string }) {
  return (
    <span className="info-tip">
      <button type="button" className="info-tip-btn" aria-label={`${label}: ${text}`}>
        <Info size={15} aria-hidden="true" />
      </button>
      <span className="info-tip-box" role="tooltip">
        {text}
      </span>
    </span>
  );
}
