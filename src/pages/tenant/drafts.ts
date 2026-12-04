// 화면 메모리에만 둔 작성 중 입력(판정 사유·담당자 평가 등)을 한곳에서 관리한다.
// 기관을 전환하거나 소속이 해제되면 이전 기관의 임시 입력을 지운다(기관 관리 기능명세서 TEN-06·1장 소속 해제).
const stores: Map<string, unknown>[] = [];

export function registerDrafts<K, V>(m: Map<K, V>) {
  stores.push(m as unknown as Map<string, unknown>);
  return m;
}
export const hasUnsavedDrafts = () => stores.some((m) => m.size > 0);
export function clearDrafts() {
  stores.forEach((m) => m.clear());
}
