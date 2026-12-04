export type ApiErrorCode =
  | "http"
  | "network"
  | "timeout"
  | "invalid-response";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: ApiErrorCode = "http",
    public retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type ApiOptions = RequestInit & {
  timeoutMs?: number;
  responseType?: "json" | "blob";
};

// 여러 요청이 동시에 만료되어도 로그인 이동은 한 번만 처리.
let expiryReported = false;

function reportExpiry(path: string) {
  if (!path.startsWith("/auth/") && !expiryReported) {
    expiryReported = true;
    window.dispatchEvent(new Event("session-expired"));
  }
}

function retryAfter(
  value: string | null,
): number | undefined {
  if (!value) return undefined;

  const seconds = Number(value);

  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.ceil(seconds);
  }

  const time = Date.parse(value);

  return Number.isFinite(time)
    ? Math.max(0, Math.ceil((time - Date.now()) / 1000))
    : undefined;
}

function fallbackMessage(status: number, wait?: number) {
  switch (status) {
    case 400:
      return "입력 내용을 확인해 주세요.";

    case 401:
      return "로그인이 만료됐거나 필요합니다. 다시 로그인해 주세요.";

    case 403:
      return "이 작업을 수행할 권한이 없습니다.";

    case 404:
      return "대상을 찾을 수 없거나 접근 권한이 없습니다.";

    case 409:
      return "다른 작업으로 내용이 변경됐습니다. 최신 내용을 확인해 주세요.";

    case 413:
      return "전송할 수 있는 크기를 초과했습니다.";

    case 422:
      return "입력 항목과 형식을 확인해 주세요.";

    case 429:
      return wait
        ? `요청이 많습니다. 약 ${wait}초 뒤에 다시 시도해 주세요.`
        : "요청이 많습니다. 잠시 후 다시 시도해 주세요.";

    default:
      return status >= 500
        ? "서버에서 요청을 처리하지 못했습니다. 잠시 후 다시 확인해 주세요."
        : "요청을 처리하지 못했습니다.";
  }
}

export async function api<T = any>(
  path: string,
  options: ApiOptions = {},
): Promise<T> {
  const { timeoutMs, responseType = "json", ...request } = options;

  const method = (request.method || "GET").toUpperCase();
  const readOnly = method === "GET" || method === "HEAD";

  // 조회 30초, 저장·파일 업로드 120초.
  const duration =
    timeoutMs ?? (readOnly ? 30000 : 120000);

  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error("요청 제한 시간 설정이 올바르지 않습니다.");
  }

  const controller = new AbortController();
  const externalSignal = request.signal;
  let timedOut = false;

  const abortFromCaller = () => controller.abort();

  if (externalSignal?.aborted) {
    controller.abort();
  } else {
    externalSignal?.addEventListener(
      "abort",
      abortFromCaller,
      { once: true },
    );
  }

  const timer = globalThis.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, duration);

  const headers = new Headers(request.headers);

  if (request.body instanceof FormData) {
    // 브라우저가 파일 전송 경계값을 포함한 헤더를 생성.
    headers.delete("Content-Type");
  } else if (
    request.body != null &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  try {
    const response = await fetch("/api" + path, {
      ...request,
      method,
      headers,
      credentials: "same-origin",
      signal: controller.signal,
    });

    if (response.status === 401) {
      reportExpiry(path);
    }

    if (response.ok && responseType === "blob") {
      return await response.blob() as T;
    }

    let data: any = null;
    const raw = await response.text();

    if (raw.trim()) {
      try {
        data = JSON.parse(raw);
      } catch {
        if (response.ok) {
          throw new ApiError(
            502,
            readOnly
              ? "서버 응답 형식을 확인할 수 없습니다. 새로고침해 주세요."
              : "서버 응답을 확인하지 못했습니다. 재시도 전에 저장 결과를 확인해 주세요.",
            "invalid-response",
          );
        }
      }
    } else if (
      response.ok &&
      response.status !== 204 &&
      method !== "HEAD"
    ) {
      throw new ApiError(
        502,
        readOnly
          ? "서버 응답이 비어 있습니다. 새로고침해 주세요."
          : "처리 결과 응답이 비어 있습니다. 재시도 전에 저장 결과를 확인해 주세요.",
        "invalid-response",
      );
    }

    if (!response.ok) {
      const wait = retryAfter(
        response.headers.get("Retry-After"),
      );

      // 검증 오류 배열에 포함될 수 있는 입력값은 표시하지 않음.
      const detail =
        data && typeof data.detail === "string"
          ? data.detail
          : undefined;

      throw new ApiError(
        response.status,
        detail || fallbackMessage(response.status, wait),
        "http",
        wait,
      );
    }

    // 로그인 성공 또는 현재 계정 확인 성공 시 만료 알림 초기화.
    if (
      ["/auth/login", "/auth/demo", "/auth/me"].includes(path) &&
      data &&
      typeof data.id === "string"
    ) {
      expiryReported = false;
    }

    return data as T;
  } catch (error) {
    // 화면 이동 등 호출자가 취소한 요청은 기존 방식 유지.
    if (externalSignal?.aborted) {
      throw new DOMException(
        "요청이 취소됐습니다.",
        "AbortError",
      );
    }

    if (error instanceof ApiError) {
      throw error;
    }

    if (timedOut) {
      throw new ApiError(
        0,
        readOnly
          ? "응답이 지연되고 있습니다. 잠시 후 새로고침해 주세요."
          : "응답 시간이 초과됐습니다. 서버에서는 처리됐을 수 있으니 목록을 확인한 뒤 재시도해 주세요.",
        "timeout",
      );
    }

    throw new ApiError(
      0,
      readOnly
        ? "서버에 연결하지 못했습니다. 서버 실행 상태와 인터넷 연결을 확인해 주세요."
        : "서버와의 연결이 끊겼습니다. 처리됐을 수 있으니 목록을 확인한 뒤 재시도해 주세요.",
      "network",
    );
  } finally {
    globalThis.clearTimeout(timer);

    externalSignal?.removeEventListener(
      "abort",
      abortFromCaller,
    );
  }
}

export const send = (
  method: string,
  data: unknown,
) => ({
  method,
  body: JSON.stringify(data),
});

export interface User {
  id: string;
  name: string;
  email: string;
}

export interface Job {
  id: string;
  title: string;
  role: string;
  required: string;
  preferred: string;
  questions: string;
  start: string;
  end: string;
  status: "draft" | "open" | "closed";
  version: number;
  created: number;
  my_role: "admin" | "reviewer";
  criteria?: null;
}

export const statusNames = {
  draft: "준비 중",
  open: "진행 중",
  closed: "종료",
};

export function date(value: string | number) {
  if (value === "" || value == null) {
    return "미정";
  }

  // 공고 일정의 시간대 없는 문자열은 한국시간으로 해석.
  const input =
    typeof value === "number"
      ? value * 1000
      : /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(value)
        ? value + "+09:00"
        : value;

  const parsed = new Date(input);

  if (Number.isNaN(parsed.getTime())) {
    return "날짜 확인 필요";
  }

  return parsed.toLocaleDateString("ko-KR", {
    timeZone: "Asia/Seoul",
  });
}
