"""A파트: 내부 서비스 0.4.1 연결 점검·기준 공급. 새 PDF 분석 API와 구분한다.

공고/기관/실행/문서 대응은 운영자가 서버 파일에 등록한다.
브라우저의 tenant_id, 파일명, 가명 번호로 대응을 추측하지 않는다.
"""
import json
import os
import re
import math
from uuid import UUID
from pathlib import Path
from urllib.parse import urlsplit, quote

import httpx
from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, ValidationError

SERVICE_VERSION = '0.4.1'
CONTRACT_VERSION = '0.4.0'
ID = re.compile(r'^[A-Za-z0-9_.-]+$')


class ServiceError(Exception):
    def __init__(self, message):
        super().__init__(message)


def request_json(path):
    # URL은 서버 환경변수에서만 수신. 리다이렉트와 환경 프록시 사용 금지.
    base = os.getenv('OPAL_INTERNAL_SERVICE_URL', '').rstrip('/')
    url = urlsplit(base)
    if (url.scheme not in ('http', 'https') or not url.hostname or url.username
            or url.password or url.query or url.fragment or url.path not in ('', '/')):
        raise ServiceError('내부 서비스 주소 설정이 필요합니다.')
    try:
        timeout = float(os.getenv('OPAL_INTERNAL_TIMEOUT_SECONDS', '10'))
        if not math.isfinite(timeout) or not 1 <= timeout <= 30:
            raise ValueError()
    except ValueError:
        raise ServiceError('내부 서비스 대기 시간은 1~30초로 설정해 주세요.') from None
    try:
        with httpx.Client(timeout=timeout, follow_redirects=False, trust_env=False) as client:
            with client.stream('GET', base + path) as response:
                if response.status_code != 200:
                    raise ServiceError('내부 서비스 요청이 실패했습니다. 등록 정보와 서버 상태를 확인해 주세요.')
                chunks, size = [], 0
                for chunk in response.iter_bytes():
                    size += len(chunk)
                    if size > 2 * 1024 * 1024:
                        raise ServiceError('내부 서비스 응답 크기를 초과했습니다.')
                    chunks.append(chunk)
                value = json.loads(b''.join(chunks))
                if not isinstance(value, dict):
                    raise ValueError()
                return value
    except (httpx.HTTPError, ValueError):
        raise ServiceError('내부 서비스에 연결하지 못했습니다. 잠시 후 다시 확인해 주세요.') from None


def check_health():
    data = request_json('/health')
    if (data.get('status') != 'ok' or data.get('service_version') != SERVICE_VERSION
            or data.get('contract_version') != CONTRACT_VERSION):
        raise ServiceError('내부 서비스 버전이 다릅니다. 서비스 0.4.1 · 계약 0.4.0이 필요합니다.')


def binding_for(jid, uid):
    filename = os.getenv('OPAL_INTERNAL_BINDINGS_FILE', '')
    if not filename:
        return None
    try:
        config = json.loads(Path(filename).read_text(encoding='utf-8-sig'))
        binding = config['jobs'].get(jid)
        if binding is None:
            return None
        if not isinstance(binding['allowed_user_ids'], list) or not all(isinstance(x, str) for x in binding['allowed_user_ids']):
            raise ValueError()
        if uid not in binding['allowed_user_ids']:
            raise ServiceError('기관 연결에 대한 접근 승인이 필요합니다.')
        for key in ('tenant_id', 'posting_id'):
            if not isinstance(binding[key], str) or not ID.fullmatch(binding[key]):
                raise ValueError()
        if not isinstance(binding['documents'], dict):
            raise ValueError()
        if 'demo_candidates' in binding:
            validate_demo_binding(binding)
        for value in binding['documents'].values():
            # 0.3.4 파일의 공고 공통 run_id는 호환용으로만 사용.
            value = value.copy()
            for key in ('candidate_id', 'document_id'):
                if not isinstance(value[key], str) or not ID.fullmatch(value[key]):
                    raise ValueError()
            run = value.get('run_id', binding.get('run_id'))
            if run is not None and (not isinstance(run, str) or not ID.fullmatch(run)):
                raise ValueError()
        return binding
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        raise ServiceError('내부 서비스 연결 설정을 확인해 주세요.') from None


def validate_demo_binding(binding):
    """12/1 회신의 단일 공고 시연만 허용. 실제 운영/복수 공고 등록과 구분."""
    if binding.get('tenant_id') != 'tenant-demo-keis' or binding.get('posting_id') != 'KEIS202603':
        raise ValueError('시연 기관·공고 불일치')
    items = binding['demo_candidates']
    if not isinstance(items, list) or len(items) != 12:
        raise ValueError('시연 지원자 12건 필요')
    for key in ('application_id', 'alias', 'candidate_id', 'document_id'):
        values = [item[key] for item in items]
        if not all(isinstance(v, str) and ID.fullmatch(v) for v in values) or len(set(values)) != 12:
            raise ValueError('중복 또는 잘못된 시연 식별자')
    if {item['candidate_id'] for item in items} != {f'R{i:03d}' for i in range(1, 13)}:
        raise ValueError('시연 지원자 범위 불일치')
    for item in items:
        UUID(item['application_id'])
        if not isinstance(item['run_id'], str) or not ID.fullmatch(item['run_id']):
            raise ValueError('실행 ID 필요')


def demo_roster(binding, rows):
    """서버에 고정한 대응과 실서비스 목록이 완전히 같을 때만 반환."""
    validate_demo_binding(binding)
    keys = ('candidate_id', 'document_id', 'run_id')
    expected = {tuple(item[k] for k in keys) for item in binding['demo_candidates']}
    actual = {tuple(item[k] for k in keys) for item in rows}
    if len(rows) != 12 or expected != actual:
        raise ServiceError('시연 지원자·문서·실행 목록이 변경되었습니다. 내부팀과 연결 정보를 확인해 주세요.')
    return [{k: item[k] for k in ('application_id', 'alias', *keys)}
            for item in sorted(binding['demo_candidates'], key=lambda item: item['candidate_id'])]


class Preflight(BaseModel):
    model_config = ConfigDict(extra='forbid')
    application_ids: list[str] = Field(min_length=1, max_length=20)


class StrictResponse(BaseModel):
    model_config = ConfigDict(strict=True, extra='allow')


class CriterionElement(StrictResponse):
    id: str
    label: str
    levels: list[float]
    criteria: str


class CriterionSection(StrictResponse):
    label: str
    max: float
    elements: list[CriterionElement]


class Rubric(StrictResponse):
    rubric_version: str
    source: str
    sections: dict[str, CriterionSection]


class OpenIssue(StrictResponse):
    id: str
    rule: str
    current: str
    status: str


class ScoringModel(StrictResponse):
    rule: str
    reconfirm: str


class ScoringConfig(StrictResponse):
    rubric: Rubric
    scoring_model: ScoringModel
    open_issues: list[OpenIssue]
    bonus: dict
    roles: list[dict[str, str]]


def registrations(binding):
    listing = request_json('/v1/tenants/' + quote(binding['tenant_id'], safe='') + '/candidates')
    rows = listing.get('candidates')
    if (listing.get('tenant_id') != binding['tenant_id'] or listing.get('posting_id') != binding['posting_id']
            or not isinstance(rows, list)):
        raise ServiceError('내부 서비스의 기관·공고 응답이 일치하지 않습니다.')
    seen = set()
    for row in rows:
        if not isinstance(row, dict) or any(not isinstance(row.get(k), str) or not ID.fullmatch(row[k])
                                           for k in ('run_id', 'candidate_id', 'document_id')):
            raise ServiceError('내부 실행 목록 형식이 올바르지 않습니다.')
        key = (row['run_id'], row['candidate_id'])
        if key in seen:
            raise ServiceError('중복된 내부 실행 정보가 있습니다.')
        seen.add(key)
    return rows


def resolve_document(binding, document_id, rows):
    mapped = binding['documents'].get(document_id)
    if mapped is None:
        return {'state': 'UNMAPPED'}
    run = mapped.get('run_id', binding.get('run_id'))
    matches = [r for r in rows if r['candidate_id'] == mapped['candidate_id']
               and r['document_id'] == mapped['document_id'] and (run is None or r['run_id'] == run)]
    if len(matches) > 1:
        return {'state': 'AMBIGUOUS'}
    if not matches:
        return {'state': 'NOT_REGISTERED'}
    return {'state': 'REGISTERED', **matches[0]}


def build_router(*, db, user, member, fail):
    router = APIRouter()

    @router.get('/api/jobs/{jid}/internal-service')
    def status(jid: str, u=Depends(user)):
        with db() as c:
            member(c, jid, u['id'], True)
        result = dict(connected=False, binding_ready=False, scope_verified=False, can_analyze=False,
                      service_version=SERVICE_VERSION, contract_version=CONTRACT_VERSION)
        try:
            binding = binding_for(jid, u['id'])
            result['binding_ready'] = binding is not None
            check_health()
            result['connected'] = True
            if binding:
                rows = registrations(binding)
                if 'demo_candidates' in binding:
                    demo_roster(binding, rows)
                result['scope_verified'] = True
            result['message'] = ('기존 결과 서비스 연결 확인. 새 PDF 분석은 별도 연결이 필요합니다.'
                                 if binding else '서비스 연결 확인. 공고·기관·실행 정보 등록이 필요합니다.')
        except ServiceError as e:
            result['scope_verified'] = False
            result['message'] = str(e)
        return result

    @router.get('/api/jobs/{jid}/internal-service/demo-candidates')
    def demo_candidates(jid: str, u=Depends(user)):
        # 전체 12명 비교는 관리자 전용. 심사위원 배정 권한은 B에서 별도 연결.
        with db() as c:
            member(c, jid, u['id'], True)
        try:
            binding = binding_for(jid, u['id'])
            if binding is None or 'demo_candidates' not in binding:
                fail(409, '시연용 지원자 연결 정보를 먼저 등록해 주세요.')
            check_health()
            items = demo_roster(binding, registrations(binding))
            return dict(job_id=jid, tenant_id=binding['tenant_id'], posting_id=binding['posting_id'],
                        service_version=SERVICE_VERSION, contract_version=CONTRACT_VERSION,
                        source='INTERNAL_API', can_analyze=False, items=items)
        except ServiceError as e:
            fail(503, str(e))

    @router.post('/api/jobs/{jid}/internal-service/preflight')
    def preflight(jid: str, data: Preflight, u=Depends(user)):
        # 접근 검사와 모든 선택 문서의 소유 공고 확인 후 내부 서버 호출.
        with db() as c:
            member(c, jid, u['id'], True)
            ids = list(dict.fromkeys(data.application_ids))
            docs = c.execute('SELECT id,application_id,alias FROM documents WHERE job_id=? AND application_id IN ('
                             + ','.join('?' for _ in ids) + ')', (jid, *ids)).fetchall()
            if len(docs) != len(ids):
                fail(404, '선택한 이력서를 찾을 수 없습니다.')
        try:
            binding = binding_for(jid, u['id'])
            if binding is None:
                fail(409, '공고·기관·실행 연결 정보 등록이 필요합니다.')
            check_health()
            rows = registrations(binding)
            items = []
            for doc in docs:
                resolved = resolve_document(binding, doc['id'], rows)
                items.append(dict(application_id=doc['application_id'], alias=doc['alias'], state=resolved['state']))
            return dict(items=items, can_analyze=False,
                        message='기존 실행의 지원자 등록 여부입니다. 결과 수신 시 문서·공고 일치 검증이 추가로 필요합니다.')
        except ServiceError as e:
            fail(503, str(e))

    @router.get('/api/jobs/{jid}/internal-service/runs')
    def linked_runs(jid: str, u=Depends(user)):
        with db() as c:
            member(c, jid, u['id'])
            docs = c.execute('SELECT id,application_id,candidate_id,alias FROM documents WHERE job_id=? ORDER BY created', (jid,)).fetchall()
        try:
            binding = binding_for(jid, u['id'])
            if binding is None:
                fail(409, '공고·기관 연결 정보 등록이 필요합니다.')
            check_health()
            rows = registrations(binding)
            items = []
            for doc in docs:
                resolved = resolve_document(binding, doc['id'], rows)
                items.append(dict(application_id=doc['application_id'], candidate_id=doc['candidate_id'],
                                  alias=doc['alias'], link_status=resolved['state'],
                                  run_id=resolved.get('run_id'), analysis_status='UNKNOWN',
                                  result_status='NOT_IMPORTED'))
            return dict(contract_version=CONTRACT_VERSION, can_analyze=False, items=items)
        except ServiceError as e:
            fail(503, str(e))

    @router.get('/api/jobs/{jid}/criteria')
    def criteria(jid: str, u=Depends(user)):
        with db() as c:
            member(c, jid, u['id'])
        try:
            binding = binding_for(jid, u['id'])
            if binding is None:
                fail(409, '공고·기관 연결 정보 등록이 필요합니다.')
            check_health()
            registrations(binding)  # scoring-config에는 posting_id가 없어 목록에서 별도 확인
            data = request_json('/v1/tenants/' + quote(binding['tenant_id'], safe='') + '/scoring-config')
            if data.get('tenant_id') != binding['tenant_id'] or data.get('contract_version') != CONTRACT_VERSION:
                raise ServiceError('평가 기준의 기관·계약 버전이 일치하지 않습니다.')
            try:
                ScoringConfig.model_validate(data)
            except ValidationError:
                raise ServiceError('평가 기준 응답 형식이 올바르지 않습니다.') from None
            rubric = data['rubric']
            return dict(contract_version=CONTRACT_VERSION, criteria_version=rubric['rubric_version'],
                        status='PROVISIONAL' if data['open_issues'] else 'SUPPLIED',
                        **{k: data.get(k) for k in ('rubric', 'bonus', 'scoring_model', 'roles', 'open_issues')})
        except ServiceError as e:
            fail(503, str(e))

    return router
