"""파트 B: 지원자·평가 결과·판정·채점 API (내부 계약 0.4.0 · 내부 평가 API 0.4.1).

구조 (README_SERVICE.md 3번 '웹 연동 흐름'을 따른다)
- 화면 데이터(bundle)와 평가(evaluation)·순위(ranking)는 내부 평가 API에서 받는다. 웹 DB에 결과를 저장하지 않는다.
- 웹 DB에는 담당자가 남긴 판정 이벤트만 저장한다(5종: 근거 연결 review · 수행 주체 state_review ·
  필수요건/자격 evaluation_review · 정성 채점 score_entry · 가점 bonus_entry).
- 평가는 항상 'DB에 저장된 그 지원자의 판정 이벤트 전부'로 내부 API에 다시 계산을 요청한다.
- 저장 전 검증: 기존 이력 + 새 이벤트를 POST /evaluation에 보내(내부 validate_events 규칙 1~6) 통과할 때만 저장한다.
- 기관 ID(tenant)는 공고에 연결된 값만 쓴다. 브라우저가 보낸 기관 ID는 받지 않는다.
- 담당자 평가(다음 단계 후보·보류·제외 후보)는 시스템 결과와 별도로 웹 DB에 저장한다.

app.py의 공통 함수(db, user, member, fail, audit, throttle)를 build_router()로 넘겨받아 쓴다.
"""
import json
import os
import re
import time
from pathlib import Path
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from .internal_client import InternalError, get_client
from .tenants import active_tenant, eval_tenant_of_job, is_operator_user, job_in_active_tenant

CONTRACT_VERSION = '0.4.0'
DEMO_TENANT = 'tenant-demo-keis'
KST = timezone(timedelta(hours=9))
KINDS = ('review', 'state_review', 'gate', 'quant', 'score', 'bonus')
DECISIONS = {'review': ('INCLUDE', 'EXCLUDE', 'HOLD'), 'state_review': ('SELF', 'NOT_SELF', 'HOLD'),
             'gate': ('CONFIRM_ELIGIBLE', 'CONFIRM_INELIGIBLE', 'HOLD'), 'quant': ('RECOGNIZE', 'NOT_RECOGNIZE', 'HOLD'),
             'score': ('SCORED', 'LOWEST_APPLIED'), 'bonus': ('CONFIRM', 'HOLD')}
# 판정 유형별 저장 권한(공고 역할 기준). 내부 roles(근거 검토 담당·채용담당자·심사위원·가점 담당)와
# 기관 관리 명세의 역할 체계가 확정되면 이 표만 바꾼다. 현재: admin=공고 관리자, reviewer=서류 검토자.
CAN_DECIDE = {'review': ('admin', 'reviewer'), 'state_review': ('admin', 'reviewer'), 'gate': ('admin',), 'quant': ('admin',),
              'score': ('admin', 'reviewer'), 'bonus': ('admin',)}
SCORE_FIELDS = ('base_score', 'bonus', 'total', 'rank', 'selection', 'quantitative', 'coverage_percent')
ASSESSMENT_STATES =('candidate', 'hold', 'exclude')
SAFE_ID = re.compile(r'[A-Za-z0-9_.:@-]{1,120}')

TABLES = '''
CREATE TABLE IF NOT EXISTS b_aliases(job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,candidate_id TEXT NOT NULL,alias TEXT NOT NULL,PRIMARY KEY(job_id,candidate_id),UNIQUE(job_id,alias));
CREATE TABLE IF NOT EXISTS b_job_links(job_id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,posting_id TEXT,linked_by TEXT,created REAL);
CREATE TABLE IF NOT EXISTS b_events(review_id TEXT PRIMARY KEY,job_id TEXT NOT NULL,tenant_id TEXT NOT NULL,run_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,kind TEXT NOT NULL,target TEXT NOT NULL,revision INTEGER NOT NULL,data TEXT NOT NULL,
  request_id TEXT,user_id TEXT,created REAL,UNIQUE(job_id,candidate_id,target,revision),UNIQUE(job_id,candidate_id,request_id));
CREATE INDEX IF NOT EXISTS b_events_cand ON b_events(job_id,candidate_id);
CREATE TABLE IF NOT EXISTS b_assessments(id TEXT PRIMARY KEY,job_id TEXT,candidate_id TEXT,run_id TEXT,state TEXT,reason TEXT,user_id TEXT,user_name TEXT,revision INTEGER,created REAL,UNIQUE(job_id,candidate_id,revision));
'''


def init(c):
    c.executescript(TABLES)
    # 연결 출처: web(공고 관리자가 연결) / operator(서비스 운영자 화면에서 등록, 합의: 운영은 DB 기준으로 통일)
    if 'origin' not in {r[1] for r in c.execute('PRAGMA table_info(b_job_links)')}:
        c.execute('ALTER TABLE b_job_links ADD COLUMN origin TEXT')
    c.execute('UPDATE b_assessments SET user_name=NULL WHERE user_name IS NOT NULL')


def now_kst():
    return datetime.now(KST).isoformat(timespec='seconds')


def user_names(c, ids):
    """화면 표시용 담당자 이름. 탈퇴로 계정이 지워졌으면 없음."""
    ids = [i for i in set(ids) if i]
    if not ids:
        return {}
    rows = c.execute(f'SELECT id,name FROM users WHERE id IN ({",".join("?" * len(ids))})', ids)
    return {r['id']: r['name'] for r in rows}


def target_of(kind, evidence_id=None, requirement_id=None, item_id=None):
    if kind == 'review':
        return f'review:{evidence_id}:{requirement_id}'
    if kind == 'state_review':
        return f'state:{evidence_id}'
    if kind == 'gate':
        return 'gate'
    return f'{kind}:{item_id}' if kind in ('quant', 'score') else 'bonus'


def target_of_event(e):
    area = e.get('evaluation_area')
    if area == 'GATE':
        return 'gate'
    if area == 'QUANT':
        return f"quant:{e['review_item_id']}"
    if area == 'SCORE':
        return f"score:{e['review_item_id']}"
    if area == 'BONUS':
        return 'bonus'
    if e.get('review_stage') == 'L3':
        return f"state:{e['evidence_id']}"
    return f"review:{e['evidence_id']}:{e['requirement_id']}"


def initial_pending(bundle):
    """bundle에 들어 있는 시스템 판정 대기(revision 0) 이벤트. 대상 → 이벤트."""
    out = {}
    for k in ('review', 'state_review', 'evaluation_review'):
        for e in bundle.get(k, []):
            out[target_of_event(e)] = e
    return out


# ─────────────────────────── 입력 모델 ───────────────────────────
class Cite(BaseModel):
    evidence_id: str = Field(pattern=r'^ev-[0-9a-f]{32}$')


class Element(BaseModel):
    element_id: str = Field(min_length=1, max_length=60)
    points: int = Field(ge=0, le=100)
    cited: List[str] = Field(default_factory=list, max_length=40)
    no_content_reason: Optional[str] = Field(default=None, max_length=500)


class DecisionIn(BaseModel):
    kind: Literal['review', 'state_review', 'gate', 'quant', 'score', 'bonus']
    decision: str = Field(min_length=1, max_length=40)
    reason: str = Field(min_length=1, max_length=2000)
    expected_revision: int = Field(ge=0)
    request_id: str = Field(min_length=8, max_length=100)
    evidence_id: Optional[str] = Field(default=None, max_length=60)
    requirement_id: Optional[str] = Field(default=None, max_length=120)
    item_id: Optional[str] = Field(default=None, max_length=40)
    elements: List[Element] = Field(default_factory=list, max_length=20)
    items: List[str] = Field(default_factory=list, max_length=30)

    @field_validator('reason')
    @classmethod
    def not_blank(cls, v):
        if not v.strip():
            raise ValueError('사유를 입력해 주세요.')
        return v.strip()


class Assessment(BaseModel):
    state: Literal['candidate', 'hold', 'exclude']
    reason: str = Field(min_length=1, max_length=1000)
    expected_revision: int = Field(ge=0)

    @field_validator('reason')
    @classmethod
    def not_blank(cls, v):
        if not v.strip():
            raise ValueError('사유를 입력해 주세요.')
        return v.strip()


# 내부 API 오류 → 화면 문구
INTERNAL_MESSAGES = {
    'EVENT_CONFLICT': '다른 담당자가 같은 항목을 먼저 저장했습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요.',
    'EVENT_SCOPE_MISMATCH': '이 지원자의 분석 결과와 맞지 않는 판정입니다. 화면을 새로고침해 주세요.',
    'EVENT_TARGET_UNKNOWN': '현재 분석 결과에 없는 항목입니다. 화면을 새로고침해 주세요.',
    'INTERNAL_UNAVAILABLE': '내부 평가 서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.',
}


def build_router(*, db, user, member, fail, audit, throttle, demo):
    """app.py가 한 번 호출해 연결한다. demo: 개발 모드 여부를 돌려주는 함수."""
    router = APIRouter(prefix='/api')
    with db() as c:
        init(c)
    _cands = {}

    def client():
        return get_client(demo())

    def internal(call, *args):
        """내부 API 호출. 오류는 화면 문구로 바꿔 같은 상태 코드로 돌려준다."""
        try:
            return call(*args)
        except InternalError as e:
            if e.code == 'EVENT_INVALID':
                fail(400, '판정 형식이 맞지 않아 저장하지 않았습니다: ' + e.message[:300])
            if e.code in ('TENANT_NOT_FOUND', 'RUN_NOT_FOUND', 'CANDIDATE_NOT_FOUND'):
                fail(404, '지원자를 찾을 수 없습니다.')
            fail(e.status if e.status in (400, 409, 503) else 502, INTERNAL_MESSAGES.get(e.code, e.message[:300]))

    def key_ok(key):
        if not SAFE_ID.fullmatch(key or ''):
            fail(404, '지원자를 찾을 수 없습니다.')

    def a_binding(jid, uid):
        """A파트 internal_service의 운영자 등록 연결(OPAL_INTERNAL_BINDINGS_FILE)을 같이 쓴다.
        공고별 tenant·posting과 허용 계정(allowed_user_ids)은 그 파일이 기준이다."""
        try:
            from .internal_service import binding_for, ServiceError
        except ImportError:  # A 모듈이 없는 환경(B 단독 테스트)
            return None
        try:
            return binding_for(jid, uid)
        except ServiceError as e:
            fail(403 if '접근 승인' in str(e) else 503, str(e))

    def link_of(c, jid, uid=None):
        """웹 공고 ↔ 내부 (기관 ID, 공고 ID) 대응(합의 ②). 우선순위: ① A의 공고별 등록 파일 ② 웹에서 연결한 공고(b_job_links).
        기관 단위로만 연결하면 같은 기관의 다른 공고가 같은 지원자를 보게 되므로, 공고 ID까지 정해진 연결만 쓴다."""
        b = a_binding(jid, uid) if uid else None
        if b:
            return {'job_id': jid, 'tenant_id': b['tenant_id'], 'posting_id': b['posting_id'], 'source': 'binding', 'binding': b}
        row = c.execute('SELECT * FROM b_job_links WHERE job_id=?', (jid,)).fetchone()
        return {**dict(row), 'source': row['origin'] or 'web'} if row else None

    def need_link(c, jid, uid=None):
        row = link_of(c, jid, uid)
        if not row:
            fail(409, '이 공고는 아직 평가 데이터와 연결되지 않았습니다.')
        return row

    def registrations(link):
        """내부 지원자 목록. 응답의 공고 ID가 이 웹 공고에 연결한 공고 ID와 다르면 섞어 보여 주지 않고 막는다.
        (내부 API의 candidates·ranking은 기관 단위라, 한 기관에 공고가 여럿이면 공고 단위 조회가 생길 때까지 차단)"""
        tenant = link['tenant_id']
        hit = _cands.get(tenant)
        if hit and hit[0] > time.time():
            posting, regs = hit[1]
        else:
            data = internal(client().candidates, tenant)
            posting, regs = data.get('posting_id'), {r['candidate_id']: r for r in data.get('candidates', [])}
            _cands[tenant] = (time.time() + 30, (posting, regs))
        if link.get('posting_id') and posting != link['posting_id']:
            fail(409, f"평가 서버의 공고({posting})가 이 공고에 연결한 공고({link['posting_id']})와 다릅니다. 다른 공고의 지원자가 섞이지 않도록 표시하지 않습니다.")
        return regs

    def reg_of(link, cid):
        key_ok(cid)
        r = registrations(link).get(cid)
        if not r:
            fail(404, '지원자를 찾을 수 없습니다.')
        return r

    def data_source():
        """화면 배너용: live(실시간 평가 서버) / stored_demo(저장된 시연 데이터)."""
        return getattr(client(), 'last_source', 'live')

    def aliases(c, link):
        """공고별 O-001 가명. 등록 순서가 달라지거나 재분석해도 저장된 번호 유지."""
        regs = registrations(link)
        if not c.in_transaction:
            c.execute('BEGIN IMMEDIATE')
        b = link.get('binding') if link else None
        out = {r['candidate_id']: r['alias'] for r in c.execute('SELECT * FROM b_aliases WHERE job_id=?', (link['job_id'],))}
        reserved = set(out.values())
        preferred = {}
        for doc_id, v in (b or {}).get('documents', {}).items():
            r = c.execute('SELECT alias FROM documents WHERE id=? AND job_id=?', (doc_id, link['job_id'])).fetchone()
            if r and re.fullmatch(r'[A-Z]-\d+', r['alias'] or ''):
                preferred[v['candidate_id']] = f"O-{int(r['alias'].split('-')[1]):03d}"
        # 실제 문서 대응이 있으면 먼저 그 가명을 예약한다. 시연 후보가 선점하지 않도록 한다.
        for cid, alias in sorted(preferred.items()):
            if cid in regs and cid not in out and alias not in reserved:
                c.execute('INSERT INTO b_aliases VALUES(?,?,?)', (link['job_id'], cid, alias))
                out[cid] = alias
                reserved.add(alias)
        for cid in sorted(regs):
            if cid in out:
                continue
            alias = preferred.get(cid)
            if not alias or alias in reserved:
                n = max((int(x.split('-')[1]) for x in reserved), default=0) + 1
                alias = f'O-{n:03d}'
            c.execute('INSERT INTO b_aliases VALUES(?,?,?)', (link['job_id'], cid, alias))
            reserved.add(alias)
            out[cid] = alias
        return out

    def stored_events(c, jid, cid):
        rows = c.execute('SELECT data FROM b_events WHERE job_id=? AND candidate_id=? ORDER BY created, revision', (jid, cid)).fetchall()
        return [json.loads(r['data']) for r in rows]

    def latest_by_target(c, jid, cid):
        out = {}
        for r in c.execute('SELECT * FROM b_events WHERE job_id=? AND candidate_id=?', (jid, cid)):
            if r['target'] not in out or r['revision'] > out[r['target']]['revision']:
                out[r['target']] = r
        return out

    def decision_view(c, rows, pending):
        """대상별 현재 판정. DB 최신 이벤트, 없으면 시스템 대기(revision 0)."""
        names = user_names(c, [r['user_id'] for r in rows.values()])
        out = {}
        for t, e in pending.items():
            out[t] = {'decision': e['decision'], 'revision': e['revision'], 'reason': None, 'reviewer_name': None,
                      'decided_at': None, 'review_id': e['review_id']}
        for t, r in rows.items():
            e = json.loads(r['data'])
            out[t] = {'decision': e['decision'], 'revision': e['revision'], 'reason': e['reason'],
                      'reviewer_name': names.get(r['user_id']), 'withdrawn': r['user_id'] not in names,
                      'decided_at': e['decided_at'], 'review_id': e['review_id']}
            if e.get('evaluation_area') == 'SCORE':
                out[t]['elements'] = e['elements']
            if e.get('evaluation_area') == 'BONUS':
                out[t]['items'] = e['items']
        return out

    def assessment_rows(c, jid, cid):
        return c.execute('SELECT * FROM b_assessments WHERE job_id=? AND candidate_id=? ORDER BY revision DESC', (jid, cid)).fetchall()

    def assessment_view(c, row):
        if not row:
            return None
        return {'id': row['id'], 'state': row['state'], 'reason': row['reason'],
                'user_name': user_names(c, [row['user_id']]).get(row['user_id']),
                'created': row['created'], 'revision': row['revision'], 'run_id': row['run_id']}

    # ── 평가 데이터 연결(웹 공고 ↔ 내부 기관·공고) ──
    def link_target(c, jid):
        """이 공고가 연결할 수 있는 내부 기관 ID: 기관에 지정된 평가 서버 기관 ID(운영자 승인 시), 개발 모드는 데모 기관."""
        return eval_tenant_of_job(c, jid) or (DEMO_TENANT if demo() else None)

    def health_check():
        h = internal(client().health)
        if h.get('contract_version') != CONTRACT_VERSION or not str(h.get('service_version', '')).startswith('0.4.1'):
            fail(409, f"평가 서버 버전이 다릅니다(서비스 {h.get('service_version')} · 계약 {h.get('contract_version')}). 서비스 0.4.1 · 계약 0.4.0이 필요합니다.")
        return h

    @router.get('/jobs/{jid}/evaluation-link')
    def evaluation_link(jid: str, u=Depends(user)):
        with db() as c:
            m = member(c, jid, u['id'])
            row = link_of(c, jid, u['id'])
            target = link_target(c, jid)
        return {'linked': bool(row), 'tenant_id': row['tenant_id'] if row else None, 'posting_id': row['posting_id'] if row else None,
                'source': row['source'] if row else None, 'target_tenant': target,
                'can_link': m['role'] == 'admin' and bool(target) and (not row or row['source'] == 'web'),
                'suggested_posting': 'KEIS202603' if demo() else None, 'demo': bool(demo())}

    def save_link(c, jid, tenant, posting, uid, origin):
        """연결 저장 공통 규칙: 내부 공고 하나는 웹 공고 하나에만, 판정 이력이 있으면 다른 평가 공고로 못 바꿈."""
        other = c.execute('SELECT job_id FROM b_job_links WHERE tenant_id=? AND posting_id=? AND job_id<>?', (tenant, posting, jid)).fetchone()
        if other:
            fail(409, '평가 서버의 이 공고는 다른 웹 공고에 이미 연결되어 있습니다.')
        if c.execute('SELECT 1 FROM b_events WHERE job_id=?', (jid,)).fetchone():
            prev = c.execute('SELECT tenant_id,posting_id FROM b_job_links WHERE job_id=?', (jid,)).fetchone()
            if prev and (prev['tenant_id'], prev['posting_id']) != (tenant, posting):
                fail(409, '판정 이력이 있는 공고는 다른 평가 공고로 바꿀 수 없습니다.')
        c.execute('INSERT OR REPLACE INTO b_job_links(job_id,tenant_id,posting_id,linked_by,created,origin) VALUES(?,?,?,?,?,?)',
                  (jid, tenant, posting, uid, time.time(), origin))

    class LinkIn(BaseModel):
        posting_id: Optional[str] = Field(default=None, max_length=80, pattern=r'^[A-Za-z0-9_.-]+$')

    @router.post('/jobs/{jid}/evaluation-link')
    def link_posting(jid: str, data: Optional[LinkIn] = None, u=Depends(user)):
        """공고 관리자가 이 웹 공고를 평가 서버의 공고에 연결한다. 기관 ID는 서버가 기관 설정에서 정하고(브라우저 값 사용 안 함),
        공고 ID는 평가 서버 응답과 대조한다. 한 내부 공고는 한 웹 공고에만 연결된다."""
        with db() as c:
            member(c, jid, u['id'], True)
            if a_binding(jid, u['id']):
                fail(409, '이 공고는 운영자 등록 파일로 연결되어 있습니다.')
            tenant = link_target(c, jid)
        if not tenant:
            fail(409, '기관에 평가 서버 기관 ID가 지정되지 않았습니다. 서비스 운영자에게 요청해 주세요.')
        health_check()
        listing = internal(client().candidates, tenant)
        posting = (data.posting_id if data and data.posting_id else None) or listing.get('posting_id')
        if listing.get('posting_id') != posting:
            fail(409, f'평가 서버에 등록되지 않은 공고 ID입니다: {posting}')
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            member(c, jid, u['id'], True)
            prev = c.execute('SELECT origin FROM b_job_links WHERE job_id=?', (jid,)).fetchone()
            if prev and prev['origin'] == 'operator':
                fail(409, '이 공고는 서비스 운영자가 연결했습니다. 변경은 운영자에게 요청해 주세요.')
            save_link(c, jid, tenant, posting, u['id'], 'web')
            audit(c, u['id'], jid, 'evaluation.link', json.dumps({'tenant_id': tenant, 'posting_id': posting}, ensure_ascii=False))
        _cands.pop(tenant, None)
        return {'linked': True, 'tenant_id': tenant, 'posting_id': posting}

    # ── 지원자 목록(대시보드): GET /candidates → POST /ranking ──
    @router.get('/jobs/{jid}/applicants')
    def applicants(jid: str, u=Depends(user)):
        with db() as c:
            m = member(c, jid, u['id'])
            link = link_of(c, jid, u['id'])
            if not link:
                return {'linked': False, 'head': None, 'rows': [], 'my_role': m['role']}
            regs = registrations(link)
            body = []
            for cid, r in regs.items():
                ev = stored_events(c, jid, cid)
                if ev:
                    body.append({'run_id': r['run_id'], 'candidate_id': cid, 'events': ev})
            alias = aliases(c, link)
            assess = {}
            for cid in regs:
                a = assessment_rows(c, jid, cid)
                assess[cid] = assessment_view(c, a[0] if a else None)
        res = internal(client().ranking, link['tenant_id'], body)
        scores_visible = m['role'] == 'admin'
        for r in res['rows']:
            r['assessment'] = assess.get(r['candidate_id'])
            r['alias'] = alias.get(r['candidate_id'])
            if not scores_visible:  # 심사위원 화면에는 다른 지원자의 점수·순위를 보여 주지 않는다
                for k in SCORE_FIELDS:
                    r[k] = None
                r['sections'] = {k: {'status': v['status'], 'points': None} for k, v in r['sections'].items()}
        return {'linked': True, 'tenant_id': link['tenant_id'], 'head': res['head'] if scores_visible else None,
                'final': res['final'], 'rows': res['rows'], 'note': res.get('note'), 'my_role': m['role'],
                'scores_visible': scores_visible, 'posting_id': link.get('posting_id'), 'data_source': data_source()}

    # ── 지원자 상세: GET /bundle → POST /evaluation(DB 이력 전부) → 대상별 최신 revision ──
    @router.get('/jobs/{jid}/applicants/{cid}')
    def applicant(jid: str, cid: str, u=Depends(user)):
        with db() as c:
            m = member(c, jid, u['id'])
            link = need_link(c, jid, u['id'])
            reg = reg_of(link, cid)
            events = stored_events(c, jid, cid)
            rows = latest_by_target(c, jid, cid)
            a = assessment_rows(c, jid, cid)
            assessment = assessment_view(c, a[0] if a else None)
            alias = aliases(c, link).get(cid)
        b = internal(client().bundle, link['tenant_id'], reg['run_id'], cid)
        evaluation = internal(client().evaluation, link['tenant_id'], reg['run_id'], cid, events) if events else b['evaluation'][0]
        with db() as c:
            decisions = decision_view(c, rows, initial_pending(b))
        draft = None
        if (demo() and data_source() == 'stored_demo' and m['role'] == 'admin'
                and link['tenant_id'] == DEMO_TENANT and link.get('posting_id') == 'KEIS202603'):
            path = Path(__file__).parent / 'internal_dev' / 'demo_scoring_drafts.json'
            draft = json.loads(path.read_text(encoding='utf-8')).get(cid)
        return {'scoring_draft': draft, 'candidate_id': cid, 'alias': alias, 'data_source': data_source(), 'run_id': reg['run_id'], 'document_id': reg['document_id'],
                'section': b['section'], 'evidence': b['evidence'], 'link': b['link'], 'score': b['score'],
                'state_targets': [x['evidence_id'] for x in b['state_review']],
                'evaluation': evaluation, 'decisions': decisions, 'event_count': len(events),
                'assessment': assessment, 'my_role': m['role'],
                'can_decide': {k: m['role'] in v for k, v in CAN_DECIDE.items()}}

    @router.get('/jobs/{jid}/scoring-config')
    def scoring_config(jid: str, u=Depends(user)):
        with db() as c:
            member(c, jid, u['id'])
            link = need_link(c, jid, u['id'])
        return internal(client().scoring_config, link['tenant_id'])

    # ── 판정·채점·가점 저장 ──
    @router.post('/jobs/{jid}/applicants/{cid}/decisions')
    def save_decision(jid: str, cid: str, data: DecisionIn, u=Depends(user)):
        throttle('decision:' + u['id'], 300, 3600)
        if data.decision not in DECISIONS[data.kind]:
            fail(400, '이 항목에 쓸 수 없는 판정입니다.')
        with db() as c:
            m = member(c, jid, u['id'])
            if m['role'] not in CAN_DECIDE[data.kind]:
                fail(403, '이 판정을 저장할 권한이 없습니다.')
            link = need_link(c, jid, u['id'])
            reg = reg_of(link, cid)
            done = c.execute('SELECT revision FROM b_events WHERE job_id=? AND candidate_id=? AND request_id=?', (jid, cid, data.request_id)).fetchone()
        if done:  # 같은 요청의 재전송: 새로 저장하지 않고 현재 상태를 돌려준다
            return {**applicant(jid, cid, u), 'replayed': True}
        b = internal(client().bundle, link['tenant_id'], reg['run_id'], cid)
        base_ev = b['evaluation'][0]
        scope = {k: base_ev[k] for k in ('tenant_id', 'posting_id', 'candidate_id', 'document_id', 'run_id')}
        target = target_of(data.kind, data.evidence_id, data.requirement_id, data.item_id)
        pending = initial_pending(b)
        with db() as c:
            events = stored_events(c, jid, cid)
            rows = latest_by_target(c, jid, cid)
        cur = rows.get(target)
        current_rev = cur['revision'] if cur else 0
        if data.expected_revision != current_rev:
            fail(409, '다른 담당자가 같은 항목을 먼저 저장했습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요.')
        prev = json.loads(cur['data'])['review_id'] if cur else (pending.get(target) or {}).get('review_id')
        e = dict(contract_version=CONTRACT_VERSION, **scope, review_id=str(uuid.uuid4()))
        if data.kind == 'review':
            e.update(evidence_id=data.evidence_id, requirement_id=data.requirement_id)
        elif data.kind == 'state_review':
            e.update(evidence_id=data.evidence_id, review_stage='L3')
        elif data.kind in ('gate', 'quant'):
            e.update(evaluation_area=data.kind.upper(), review_item_id='gate' if data.kind == 'gate' else data.item_id)
        elif data.kind == 'score':
            conf = internal(client().scoring_config, link['tenant_id'])
            l3, l4 = {}, {}
            for x in events:  # 인용 구절의 '저장 시점 DB 최신 판정 revision'
                if x.get('review_stage') == 'L3' and 'evaluation_area' not in x:
                    l3[x['evidence_id']] = max(l3.get(x['evidence_id'], 0), x['revision'])
                elif 'requirement_id' in x and 'evaluation_area' not in x:
                    l4[x['evidence_id']] = max(l4.get(x['evidence_id'], 0), x['revision'])
            elements = [] if data.decision == 'LOWEST_APPLIED' else [
                dict(element_id=x.element_id, points=x.points,
                     cited=[dict(evidence_id=i, l3_revision=l3.get(i, 0), l4_revision=l4.get(i, 0)) for i in dict.fromkeys(x.cited)],
                     no_content_reason=(x.no_content_reason or '').strip() or None) for x in data.elements]
            e.update(evaluation_area='SCORE', review_item_id=data.item_id, rubric_version=conf['rubric']['rubric_version'], elements=elements)
        else:
            conf = internal(client().scoring_config, link['tenant_id'])
            e.update(evaluation_area='BONUS', review_item_id='bonus', bonus_policy_version=conf['bonus']['bonus_policy_version'],
                     items=list(dict.fromkeys(data.items)) if data.decision == 'CONFIRM' else [])
        e.update(decision=data.decision, reason=data.reason, reviewer_id=u['id'], decided_at=now_kst(),
                 previous_event_id=prev, revision=current_rev + 1)
        if data.kind in ('gate', 'quant'):
            e['policy_version'] = base_ev['policy_version']
        # 1차 관문: 기존 이력 + 새 이벤트를 내부 검증(규칙 1~6)에 통과시킨 뒤에만 저장
        evaluation = internal(client().evaluation, link['tenant_id'], reg['run_id'], cid, events + [e])
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            member(c, jid, u['id'])
            again = c.execute('SELECT MAX(revision) r FROM b_events WHERE job_id=? AND candidate_id=? AND target=?', (jid, cid, target)).fetchone()
            if (again['r'] or 0) != current_rev:
                fail(409, '다른 담당자가 같은 항목을 먼저 저장했습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요.')
            c.execute('INSERT INTO b_events VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
                      (e['review_id'], jid, link['tenant_id'], reg['run_id'], cid, data.kind, target, e['revision'],
                       json.dumps(e, ensure_ascii=False), data.request_id, u['id'], time.time()))
            audit(c, u['id'], jid, f'decision.{data.kind}.{data.decision.lower()}',
                  json.dumps({'candidate': cid, 'target': target, 'revision': e['revision']}, ensure_ascii=False))
        saved = {'target': target, 'revision': e['revision'], 'decision': e['decision']}
        try:
            out = applicant(jid, cid, u)
        except HTTPException:
            # 판정은 이미 DB에 저장됨. 화면 갱신만 실패 → 같은 요청 번호로 재시도하면 저장 없이 저장된 이력으로 다시 계산
            return {'saved': saved, 'evaluation_pending': True,
                    'message': '판정은 저장했습니다. 평가 갱신에 실패했습니다. 잠시 후 새로고침하면 저장된 이력으로 다시 계산합니다.'}
        out['saved'] = saved
        out['evaluation'] = evaluation
        return out

    @router.get('/jobs/{jid}/applicants/{cid}/decisions')
    def decision_history(jid: str, cid: str, target: str, u=Depends(user)):
        key_ok(cid)
        if len(target) > 200:
            fail(404, '찾을 수 없습니다.')
        with db() as c:
            member(c, jid, u['id'])
            rows = c.execute('SELECT * FROM b_events WHERE job_id=? AND candidate_id=? AND target=? ORDER BY revision DESC',
                             (jid, cid, target)).fetchall()
            names = user_names(c, [r['user_id'] for r in rows])
            return [{**{k: v for k, v in json.loads(r['data']).items() if k in ('decision', 'reason', 'decided_at', 'revision', 'elements', 'items')},
                     'reviewer_name': names.get(r['user_id'])} for r in rows]

    # ── 확인할 사항: 연결된 공고의 지원자별 대기열 ──
    @router.get('/reviews')
    def reviews(job_id: Optional[str] = None, u=Depends(user)):
        with db() as c:
            # 선택한 기관의 공고만(기관별 데이터 분리). 평가 데이터가 연결된 공고만 대상.
            c.execute('BEGIN IMMEDIATE')
            active_tenant(c, u['id'])
            if job_id:
                member(c, job_id, u['id'])
            rows = c.execute('SELECT j.id,j.title FROM jobs j JOIN members m ON m.job_id=j.id AND m.user_id=?' + (' WHERE j.id=?' if job_id else ''),
                             (u['id'], job_id) if job_id else (u['id'],)).fetchall()
            jobs = [dict(j) for j in rows if job_in_active_tenant(c, u['id'], j['id']) and link_of(c, j['id'], u['id'])]
        items = []
        for j in jobs:
            res = applicants(j['id'], u)
            for r in res['rows']:
                q = r['review_queue']
                if sum(q.values()) or any(b.startswith('RECONFIRM') for b in r['blockers']):
                    items.append({'job_id': j['id'], 'job_title': j['title'], 'candidate_id': r['candidate_id'], 'alias': r['alias'], 'status': r['status'],
                                  'review_queue': q, 'blockers': r['blockers'], 'evaluation_state': r['evaluation_state']})
        return {'items': items, 'jobs': [{'id': j['id'], 'title': j['title']} for j in jobs]}

    # ── 담당자 평가(시스템 결과와 별도) ──
    @router.get('/jobs/{jid}/applicants/{cid}/assessments')
    def assessments(jid: str, cid: str, u=Depends(user)):
        key_ok(cid)
        with db() as c:
            member(c, jid, u['id'])
            return [assessment_view(c, r) for r in assessment_rows(c, jid, cid)]

    @router.post('/jobs/{jid}/applicants/{cid}/assessments')
    def save_assessment(jid: str, cid: str, data: Assessment, u=Depends(user)):
        throttle('assessment:' + u['id'], 120, 3600)
        with db() as c:
            member(c, jid, u['id'])
            link = need_link(c, jid, u['id'])
        reg = reg_of(link, cid)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            member(c, jid, u['id'])
            rows = assessment_rows(c, jid, cid)
            current = rows[0]['revision'] if rows else 0
            if data.expected_revision != current:
                fail(409, '다른 담당자가 먼저 평가를 저장했습니다. 최신 내용을 확인해 주세요.')
            aid = str(uuid.uuid4())
            c.execute('INSERT INTO b_assessments VALUES(?,?,?,?,?,?,?,?,?,?)',
                      (aid, jid, cid, reg['run_id'], data.state, data.reason, u['id'], None, current + 1, time.time()))
            audit(c, u['id'], jid, 'assessment.save', json.dumps({'candidate': cid, 'state': data.state, 'revision': current + 1}, ensure_ascii=False))
            return assessment_view(c, c.execute('SELECT * FROM b_assessments WHERE id=?', (aid,)).fetchone())

    # ── 서비스 운영자: 웹 공고 ↔ 평가 서버 공고 연결 등록 (해림 합의 4: 운영자 화면에서 등록, DB 기준) ──
    # A의 서버 등록 파일(OPAL_INTERNAL_BINDINGS_FILE)이 있는 공고는 그 파일이 계속 우선한다(A 내부 서비스 화면과 같은 값 유지).
    # 파일이 없는 공고는 여기서 등록한 DB 연결을 쓴다. 운영자는 지원서 원문·평가 결과를 보지 않는다(공고 담당자 아님).
    def need_operator(u):
        if not is_operator_user(u, demo()):
            fail(404, '찾을 수 없습니다.')

    def file_binding(jid):
        """A 서버 등록 파일에 이 공고가 있는지(허용 계정과 무관하게 존재만). 파일 형식 검증은 A internal_service가 한다."""
        name = os.getenv('OPAL_INTERNAL_BINDINGS_FILE', '')
        if not name:
            return None
        try:
            b = json.loads(Path(name).read_text(encoding='utf-8-sig'))['jobs'].get(jid)
            return {'tenant_id': str(b.get('tenant_id')), 'posting_id': str(b.get('posting_id'))} if isinstance(b, dict) else None
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return None

    class OpsLinkIn(BaseModel):
        posting_id: str = Field(min_length=1, max_length=80, pattern=r'^[A-Za-z0-9_.-]+$')
        reason: str = Field(min_length=1, max_length=500)

        @field_validator('reason')
        @classmethod
        def not_blank(cls, v):
            if not v.strip():
                raise ValueError('사유를 입력해 주세요.')
            return v.strip()

    class OpsUnlinkIn(BaseModel):
        reason: str = Field(min_length=1, max_length=500)

    @router.get('/admin/job-links')
    def ops_job_links(u=Depends(user)):
        need_operator(u)
        with db() as c:
            rows = c.execute(
                'SELECT j.id,j.title,j.status,t.tenant_id,t.name AS tenant_name,t.eval_tenant_id,'
                'l.posting_id,l.tenant_id AS linked_tenant,l.origin,l.created AS linked_at,'
                '(SELECT COUNT(*) FROM b_events e WHERE e.job_id=j.id) AS events '
                'FROM jobs j JOIN tenant_jobs tj ON tj.job_id=j.id JOIN tenants t ON t.tenant_id=tj.tenant_id '
                'LEFT JOIN b_job_links l ON l.job_id=j.id ORDER BY t.name, j.created').fetchall()
        out = []
        for r in rows:
            b = file_binding(r['id'])
            out.append({'job_id': r['id'], 'title': r['title'], 'status': r['status'], 'tenant_name': r['tenant_name'],
                        'eval_tenant_id': r['eval_tenant_id'], 'posting_id': r['posting_id'],
                        'origin': r['origin'] or ('web' if r['posting_id'] else None), 'linked_at': r['linked_at'],
                        'events': r['events'], 'file_binding': {'posting_id': b['posting_id'], 'tenant_id': b['tenant_id']} if b else None})
        return out

    @router.post('/admin/job-links/{jid}')
    def ops_link(jid: str, data: OpsLinkIn, u=Depends(user)):
        need_operator(u)
        key_ok(jid)
        with db() as c:
            if not c.execute('SELECT 1 FROM jobs WHERE id=?', (jid,)).fetchone():
                fail(404, '공고를 찾을 수 없습니다.')
            tenant = eval_tenant_of_job(c, jid) or (DEMO_TENANT if demo() else None)
        if not tenant:
            fail(409, '이 공고의 기관에 평가 서버 기관 ID가 없습니다. 기관 목록에서 먼저 지정해 주세요.')
        if file_binding(jid):
            fail(409, '이 공고는 서버 등록 파일로 연결되어 있습니다. 파일에서 해당 공고를 뺀 뒤 등록해 주세요.')
        health_check()
        listing = internal(client().candidates, tenant)
        if listing.get('posting_id') != data.posting_id:
            fail(409, f'평가 서버 기관 {tenant}에 공고 {data.posting_id}가 없습니다.')
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            before = c.execute('SELECT tenant_id,posting_id,origin FROM b_job_links WHERE job_id=?', (jid,)).fetchone()
            save_link(c, jid, tenant, data.posting_id, u['id'], 'operator')
            audit(c, u['id'], jid, 'evaluation.link.operator', json.dumps(
                {'before': dict(before) if before else None, 'after': {'tenant_id': tenant, 'posting_id': data.posting_id},
                 'reason': data.reason}, ensure_ascii=False))
        _cands.pop(tenant, None)
        return {'linked': True, 'tenant_id': tenant, 'posting_id': data.posting_id, 'origin': 'operator'}

    @router.post('/admin/job-links/{jid}/unlink')
    def ops_unlink(jid: str, data: OpsUnlinkIn, u=Depends(user)):
        need_operator(u)
        if not data.reason.strip():
            fail(400, '사유를 입력해 주세요.')
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            row = c.execute('SELECT * FROM b_job_links WHERE job_id=?', (jid,)).fetchone()
            if not row:
                fail(404, '연결이 없습니다.')
            if c.execute('SELECT 1 FROM b_events WHERE job_id=?', (jid,)).fetchone():
                fail(409, '판정 이력이 있는 공고는 연결을 해제할 수 없습니다.')
            c.execute('DELETE FROM b_job_links WHERE job_id=?', (jid,))
            audit(c, u['id'], jid, 'evaluation.unlink.operator', json.dumps(
                {'before': {'tenant_id': row['tenant_id'], 'posting_id': row['posting_id']}, 'reason': data.reason.strip()}, ensure_ascii=False))
        _cands.pop(row['tenant_id'], None)
        return {'linked': False}

    # ── 역량 분석 결과(AI 미검토 제안) 연결·인용 검증 (backend/competency_link.py) ──
    # 평가 기준·검토 저장은 해림(competency.py). 여기서는 웹 공고·지원자에 맞는 결과를 찾고,
    # 인용을 지금 bundle의 승인 구절로 바꿔 보여 준다. 서류 총점·순위에 합산하지 않는다.
    from . import competency_link as comp

    @router.get('/jobs/{jid}/applicants/{cid}/competency-results')
    def competency_results(jid: str, cid: str, u=Depends(user)):
        with db() as c:
            m = member(c, jid, u['id'])
            link = need_link(c, jid, u['id'])
        reg = reg_of(link, cid)
        results, source = comp.load_results(link.get('posting_id'), demo())
        base = {'candidate_id': cid, 'posting_id': link.get('posting_id'), 'included_in_total': False,
                'label': 'AI 미검토 제안', 'levels_visible': m['role'] == 'admin', 'my_role': m['role']}
        res = results.get(cid)
        if not res:
            return {**base, 'available': False, 'data_source': source,
                    'message': '이 지원자의 역량 분석 결과가 아직 없습니다.' if source else '역량 분석 결과 연결이 설정되지 않았습니다.'}
        b = internal(client().bundle, link['tenant_id'], reg['run_id'], cid)
        view = comp.verify(res, b['evidence'], reg, show_levels=m['role'] == 'admin')
        return {**base, 'available': True, 'data_source': source, **view}

    @router.get('/jobs/{jid}/applicants/{cid}/competency-sources')
    def competency_sources(jid: str, cid: str, u=Depends(user)):
        """해림 역량 분석기 입력(승인 구절 sources). 공고 관리자만. 지원자 원문이 아니라 표시 승인된 구절만 나간다."""
        with db() as c:
            m = member(c, jid, u['id'])
            if m['role'] != 'admin':
                fail(403, '공고 관리자만 볼 수 있습니다.')
            link = need_link(c, jid, u['id'])
        reg = reg_of(link, cid)
        b = internal(client().bundle, link['tenant_id'], reg['run_id'], cid)
        return comp.runner_input(link, {**reg, 'candidate_id': cid}, b['evidence'])

    # 소개 > 온톨로지 탭 데이터 (backend/ontology.py). app.py를 더 고치지 않도록 B 라우터에 포함.
    from .ontology import build_ontology_router
    router.include_router(build_ontology_router(demo=demo, fail=fail))

    return router
