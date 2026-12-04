import { describe, it, expect, vi, afterEach } from "vitest";
import { api, send, ApiError } from "./api";
afterEach(() => vi.unstubAllGlobals());
describe("API 연결", () => {
  it("OWL 다운로드 응답은 JSON 변환 없이 파일로 반환", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response('<rdf:RDF />', {headers:{'Content-Type':'application/rdf+xml'}})));
    const result=await api<Blob>('/jobs/a/ontology/b/download',{responseType:'blob'});
    expect(await result.text()).toBe('<rdf:RDF />');
    expect(result.type).toBe('application/rdf+xml');
  });
  it("다운로드 거절은 오류 문구로 전달", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({detail:'승인된 버전만 다운로드할 수 있습니다.'}),{status:409})));
    await expect(api('/jobs/a/ontology/b/download',{responseType:'blob'})).rejects.toMatchObject({status:409,message:'승인된 버전만 다운로드할 수 있습니다.'});
  });
  it("쿠키를 같은 출처에만 전달하고 JSON 응답을 반환", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "job-1" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetch);
    expect(await api("/jobs", send("POST", { title: "공고" }))).toEqual({
      id: "job-1",
    });
    expect(fetch.mock.calls[0][1].credentials).toBe("same-origin");
  });
  it("서버 오류를 성공 결과로 반환하지 않음", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify({ detail: "다른 담당자가 수정했습니다." }),
            { status: 409 },
          ),
        ),
    );
    await expect(api("/jobs/a")).rejects.toMatchObject({
      status: 409,
      message: "다른 담당자가 수정했습니다.",
    });
  });
  it("파일 업로드는 브라우저가 multipart 경계를 설정", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    await api("/jobs/a/documents", { method: "POST", body: new FormData() });
    expect(new Headers(fetch.mock.calls[0][1].headers).has("Content-Type")).toBe(false);
  });
  it("세션 만료 이벤트로 화면 사용자 데이터를 정리할 수 있음", async () => {
    const dispatchEvent = vi.fn();
    vi.stubGlobal("window", { dispatchEvent });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response('{"detail":"로그인 필요"}', { status: 401 }),
        ),
    );
    await expect(api("/jobs")).rejects.toBeInstanceOf(ApiError);
    expect(dispatchEvent).toHaveBeenCalledOnce();
  });
});
