"""내부 평가 API(계약 0.4.0 · 서비스 0.4.1) 호출.

운영: 내부팀 API(OPAL_INTERNAL_URL, 기본 http://127.0.0.1:8765)를 HTTP로 호출한다. 로그인 기능이 없는 API라
웹 백엔드만 호출하고, 기관 ID는 로그인 계정에서 정해 경로에 넣는다(브라우저 값 사용 금지).
개발: 별도로 설치한 backend/internal_dev 대역이 있으면 사용할 수 있다.
공개 배포본에는 시연 데이터가 없으므로, API 연결이 없을 때 연결 안내를 반환한다.

내부 API는 상태를 저장하지 않는다. 평가는 항상 'DB에 저장된 판정 이벤트 전부'로 다시 계산한다.
"""
import json
import os
import urllib.error
import urllib.request
from urllib.parse import quote


class InternalError(Exception):
    """내부 API 오류. status·code는 내부 API 응답 그대로(400 EVENT_INVALID, 409 EVENT_CONFLICT 등)."""

    def __init__(self, status, code, message):
        super().__init__(message)
        self.status, self.code, self.message = status, code, message


class HttpClient:
    def __init__(self, base, timeout=30):
        self.base, self.timeout = base.rstrip('/'), timeout

    def _call(self, method, path, body=None):
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode('utf-8')
        req = urllib.request.Request(self.base + path, data=data, method=method,
                                     headers={'Content-Type': 'application/json'} if data else {})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                return json.loads(r.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            try:
                d = json.loads(e.read().decode('utf-8'))
            except Exception:
                d = {}
            raise InternalError(e.code, d.get('error', 'INTERNAL_ERROR'), d.get('message') or '내부 평가 API 오류')
        except (urllib.error.URLError, TimeoutError, OSError):
            raise InternalError(503, 'INTERNAL_UNAVAILABLE', '내부 평가 서버에 연결할 수 없습니다.')

    def health(self):
        return self._call('GET', '/health')

    def candidates(self, tenant):
        return self._call('GET', f'/v1/tenants/{quote(tenant)}/candidates')

    def scoring_config(self, tenant):
        return self._call('GET', f'/v1/tenants/{quote(tenant)}/scoring-config')

    def bundle(self, tenant, run_id, cid):
        return self._call('GET', f'/v1/tenants/{quote(tenant)}/runs/{quote(run_id)}/candidates/{quote(cid)}/bundle')

    def evaluation(self, tenant, run_id, cid, events):
        return self._call('POST', f'/v1/tenants/{quote(tenant)}/runs/{quote(run_id)}/candidates/{quote(cid)}/evaluation', {'events': events})

    def ranking(self, tenant, candidates):
        return self._call('POST', f'/v1/tenants/{quote(tenant)}/ranking', {'candidates': candidates})


class FallbackClient:
    """합의 ⑭: 평가 서버에 연결할 수 없을 때(503) 저장된 시연 데이터로 전환한다. OPAL_INTERNAL_FALLBACK=stored_demo 일 때만.
    전환된 응답은 last_source='stored_demo'로 표시하고 화면에 '저장된 시연 데이터'를 띄운다."""

    def __init__(self, live, stored):
        self.live, self.stored, self.last_source = live, stored, 'live'

    def __getattr__(self, name):
        live_fn, stored_fn = getattr(self.live, name), getattr(self.stored, name)

        def call(*a, **kw):
            try:
                out = live_fn(*a, **kw)
                self.last_source = 'live'
                return out
            except InternalError as e:
                if e.status != 503:
                    raise
                self.last_source = 'stored_demo'
                return stored_fn(*a, **kw)
        return call


_client = None


def get_client(demo):
    """OPAL_INTERNAL_SERVICE_URL(A와 공용)·OPAL_INTERNAL_URL이 있으면 HTTP, 없고 개발 모드면 저장된 시연 데이터(대역).
    운영에서 URL이 없으면 127.0.0.1:8765로 시도한다."""
    global _client
    if _client is None:
        url = os.getenv('OPAL_INTERNAL_SERVICE_URL') or os.getenv('OPAL_INTERNAL_URL')
        if url or not demo:
            _client = HttpClient(url or 'http://127.0.0.1:8765')
            if os.getenv('OPAL_INTERNAL_FALLBACK') == 'stored_demo' and _has_demo_bundle():
                from .internal_dev.stub import StubClient
                _client = FallbackClient(_client, StubClient())
        elif _has_demo_bundle():
            from .internal_dev.stub import StubClient
            _client = StubClient()
        else:
            _client = UnconfiguredClient()
    return _client


def set_client(client):
    """테스트용."""
    global _client
    _client = client


def _has_demo_bundle():
    from pathlib import Path
    return (Path(__file__).parent / 'internal_dev' / 'stub.py').is_file()


class UnconfiguredClient:
    """Public source distribution does not include private evaluation fixtures."""
    last_source = 'unconfigured'

    def __getattr__(self, name):
        def unavailable(*args, **kwargs):
            raise InternalError(503, 'INTERNAL_UNCONFIGURED',
                                '평가 서버 연결이 필요합니다. 공개 소스에는 지원자 시연 데이터가 포함되지 않습니다.')
        return unavailable
