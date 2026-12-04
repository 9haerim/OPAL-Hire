"""기관 관리(멀티테넌트) — 기관 관리 기능명세서 0~5·12·13장.

역할(기관 역할과 공고 역할을 따로 저장)
- 기관 역할(tenant_members.role): admin 기관 관리자 / member 기관 구성원(+ can_create_jobs 공고 생성 권한, 기본 꺼짐)
- 공고 역할(A의 members.role): admin 공고 관리자 / reviewer 서류 검토자 — 기존 그대로
- 외부 담당자(job_guests): 기관 구성원이 아니고, 지정 공고·지정 기간만 접근
- 서비스 운영자: OPAL_OPERATORS 환경변수의 이메일(개발 모드는 미리보기 계정). 지원서 원문 열람 권한 없음

접근 조건(1장): 활성 계정 + 활성 기관 + (기관 소속 또는 유효한 외부 담당자) + 공고별 권한(A의 member()).
A 파일을 고치지 않기 위해 공고 API(/api/jobs/{id}/…) 검사는 install_tenants()가 등록하는 미들웨어 한 곳에서 한다.
운영 Postgres에서는 같은 규칙을 RLS로 한 번 더 막는다(backend/sql/tenant_rls.sql).
"""
import hashlib
import json
import os
import re
import secrets
import smtplib
import ssl
import time
import uuid
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, Field, field_validator

KST = timezone(timedelta(hours=9))
JOB_PATH = re.compile(r'^/api/jobs/([^/]+)(/.*)?$')
# A의 공고 초대 수락 경로(링크 수락 /api/invites/accept, 받은 초대함 수락 /api/account/invitations/{id}/accept)
JOB_INVITE_ACCEPT = re.compile(r'^/api/(invites/accept|account/invitations/[^/]+/accept)$')
INVITE_HOURS = 72
GUEST_DEFAULT_DAYS = 30
APP_STATES = ('pending', 'needs_info', 'approved', 'rejected', 'cancelled')

TABLES = '''
CREATE TABLE IF NOT EXISTS tenants(tenant_id TEXT PRIMARY KEY,name TEXT NOT NULL,org_type TEXT,homepage TEXT,contact TEXT,department TEXT,
  eval_tenant_id TEXT UNIQUE,status TEXT NOT NULL DEFAULT 'active',status_reason TEXT,pending_name TEXT,demo INTEGER DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,created REAL);
CREATE TABLE IF NOT EXISTS tenant_members(tenant_id TEXT NOT NULL,user_id TEXT NOT NULL,role TEXT NOT NULL,can_create_jobs INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,joined REAL,last_access REAL,PRIMARY KEY(tenant_id,user_id));
CREATE TABLE IF NOT EXISTS tenant_jobs(job_id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,created REAL);
CREATE INDEX IF NOT EXISTS tenant_jobs_t ON tenant_jobs(tenant_id);
CREATE TABLE IF NOT EXISTS tenant_active(user_id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,updated REAL);
CREATE TABLE IF NOT EXISTS job_guests(job_id TEXT NOT NULL,user_id TEXT NOT NULL,tenant_id TEXT NOT NULL,access_until REAL NOT NULL,
  invited_by TEXT,created REAL,PRIMARY KEY(job_id,user_id));
CREATE TABLE IF NOT EXISTS tenant_invites(id TEXT PRIMARY KEY,tenant_id TEXT NOT NULL,email TEXT NOT NULL,kind TEXT NOT NULL,role TEXT NOT NULL,
  can_create_jobs INTEGER DEFAULT 0,job_id TEXT,access_until REAL,token_hash TEXT UNIQUE,expires REAL,state TEXT,invited_by TEXT,created REAL);
CREATE TABLE IF NOT EXISTS tenant_applications(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,email TEXT,name TEXT NOT NULL,org_type TEXT,homepage TEXT,
  contact TEXT,department TEXT,reason TEXT,state TEXT NOT NULL,review_reason TEXT,reviewed_by TEXT,tenant_id TEXT,version INTEGER NOT NULL DEFAULT 1,
  created REAL,updated REAL);
'''


def norm_name(n):
    n = re.sub(r'\(주\)|㈜|주식회사|재단법인|사단법인|\s|[()·.,-]', '', n or '')
    return n.lower()


def email_domain(e):
    return e.rsplit('@', 1)[-1].lower() if e and '@' in e else ''


def iso_to_ts(v):
    d = datetime.fromisoformat(v)
    if d.tzinfo is None:
        d = d.replace(tzinfo=KST)
    return d.timestamp()


# ── 공통 조회(다른 B 모듈도 사용) ──
def is_operator_user(u, demo_flag):
    """서비스 운영자: OPAL_OPERATORS 이메일(개발 모드는 미리보기 계정). 다른 B 모듈(평가 연결 운영 화면)도 같이 쓴다."""
    ops = {e.strip().lower() for e in os.getenv('OPAL_OPERATORS', '').split(',') if e.strip()}
    return bool((demo_flag and u.get('id') == 'demo-user') or (u.get('email') or '').lower() in ops)


def tenant_of_job(c, jid):
    r = c.execute('SELECT tenant_id FROM tenant_jobs WHERE job_id=?', (jid,)).fetchone()
    return r['tenant_id'] if r else None


def tenant_active_status(c, tid):
    r = c.execute('SELECT status FROM tenants WHERE tenant_id=?', (tid,)).fetchone()
    return r['status'] if r else None


def member_row(c, tid, uid):
    return c.execute("SELECT m.* FROM tenant_members m JOIN tenants t ON t.tenant_id=m.tenant_id WHERE m.tenant_id=? AND m.user_id=? AND t.status='active'",
                     (tid, uid)).fetchone()


def guest_row(c, jid, uid):
    return c.execute("SELECT g.* FROM job_guests g JOIN tenants t ON t.tenant_id=g.tenant_id WHERE g.job_id=? AND g.user_id=? AND g.access_until>? AND t.status='active'",
                     (jid, uid, time.time())).fetchone()


def available_tenants(c, uid):
    """선택 가능한 기관: 활성 기관의 소속 + 유효 기간 안의 외부 담당 공고가 있는 기관."""
    rows = {r['tenant_id']: dict(r, relation='member') for r in c.execute(
        "SELECT t.*,m.role,m.can_create_jobs,m.last_access FROM tenant_members m JOIN tenants t ON t.tenant_id=m.tenant_id WHERE m.user_id=? AND t.status='active'", (uid,))}
    for r in c.execute("SELECT t.*,COUNT(*) AS guest_jobs,MIN(g.access_until) AS until FROM job_guests g JOIN tenants t ON t.tenant_id=g.tenant_id "
                       "WHERE g.user_id=? AND g.access_until>? AND t.status='active' GROUP BY t.tenant_id", (uid, time.time())):
        if r['tenant_id'] not in rows:
            rows[r['tenant_id']] = dict(r, relation='guest', role='guest', can_create_jobs=0, last_access=None)
    return rows


def active_tenant(c, uid):
    """현재 작업 기관. 저장된 선택이 무효(소속 해제·정지·외부 기간 만료)면 지우고, 선택 가능한 기관이 하나면 자동 선택."""
    avail = available_tenants(c, uid)
    r = c.execute('SELECT tenant_id FROM tenant_active WHERE user_id=?', (uid,)).fetchone()
    if r and r['tenant_id'] in avail:
        return r['tenant_id']
    if r:
        c.execute('DELETE FROM tenant_active WHERE user_id=?', (uid,))
    if len(avail) == 1:
        tid = next(iter(avail))
        c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', (uid, tid, time.time()))
        return tid
    return None


def job_access(c, uid, jid):
    """'member' / 'guest' / None. 공고 권한(A의 members)은 별도로 A가 확인."""
    tid = tenant_of_job(c, jid)
    if not tid:
        return None
    if member_row(c, tid, uid):
        return 'member'
    if guest_row(c, jid, uid):
        return 'guest'
    return None


def job_in_active_tenant(c, uid, jid):
    tid = tenant_of_job(c, jid)
    return bool(tid) and tid == active_tenant(c, uid) and job_access(c, uid, jid) is not None


def eval_tenant_of_job(c, jid):
    tid = tenant_of_job(c, jid)
    if not tid:
        return None
    r = c.execute('SELECT eval_tenant_id FROM tenants WHERE tenant_id=?', (tid,)).fetchone()
    return r['eval_tenant_id'] if r else None


# ── 입력 모델 ──
def _strip(v):
    if not v.strip():
        raise ValueError('내용을 입력해 주세요.')
    return v.strip()


class ApplicationIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    org_type: Literal['public', 'company', 'other']
    homepage: str = Field(min_length=4, max_length=200)
    contact: str = Field(min_length=4, max_length=120)
    department: str = Field(min_length=1, max_length=80)
    reason: str = Field(min_length=5, max_length=1000)
    version: Optional[int] = None

    @field_validator('name', 'contact', 'department', 'reason')
    @classmethod
    def strip_text(cls, v):
        return _strip(v)

    @field_validator('homepage')
    @classmethod
    def url(cls, v):
        v = v.strip()
        if not re.match(r'^https?://', v):
            v = 'https://' + v
        if not re.fullmatch(r'https?://[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/[^\s]*)?', v):
            raise ValueError('공식 홈페이지 주소를 확인해 주세요.')
        return v


class Review(BaseModel):
    decision: Literal['approve', 'needs_info', 'reject']
    reason: str = Field(min_length=1, max_length=500)
    eval_tenant_id: Optional[str] = Field(default=None, max_length=80, pattern=r'^[A-Za-z0-9_.-]+$')


class Choose(BaseModel):
    tenant_id: str = Field(min_length=1, max_length=60)


class TenantEdit(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    homepage: str = Field(min_length=4, max_length=200)
    contact: str = Field(min_length=4, max_length=120)
    department: str = Field(min_length=1, max_length=80)
    version: int


class Email(BaseModel):
    email: str = Field(max_length=254)

    @field_validator('email')
    @classmethod
    def email_valid(cls, v):
        v = v.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', v):
            raise ValueError('이메일 형식을 확인해 주세요.')
        return v


class MemberInvite(Email):
    role: Literal['admin', 'member'] = 'member'
    can_create_jobs: bool = False


class GuestInvite(Email):
    job_role: Literal['admin', 'reviewer'] = 'reviewer'
    access_until: str = Field(min_length=10, max_length=40)


class MemberEdit(BaseModel):
    role: Literal['admin', 'member']
    can_create_jobs: bool
    reason: str = Field(min_length=1, max_length=500)
    version: int


class Period(BaseModel):
    access_until: str = Field(min_length=10, max_length=40)
    reason: str = Field(min_length=1, max_length=500)


class Reason(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


class StatusIn(Reason):
    status: Literal['active', 'suspended']


class NameDecision(Reason):
    decision: Literal['approve', 'reject']


class Leave(BaseModel):
    confirm: str = Field(min_length=1, max_length=80)


class Token(BaseModel):
    token: str = Field(min_length=10, max_length=2048)


def deliver(recipient, link, subject, body, *, demo):
    """초대 메일(선택). 사이트 내 수락이 기본이고, 메일은 발송 설정이 있을 때만 추가 안내."""
    if demo:
        return 'copy_link'
    host, user, password, sender = (os.getenv(k, '') for k in ('OPAL_SMTP_HOST', 'OPAL_SMTP_USER', 'OPAL_SMTP_PASSWORD', 'OPAL_MAIL_FROM'))
    if not all((host, user, password, sender)):
        return 'not_configured'
    try:
        mode = os.getenv('OPAL_SMTP_SECURITY', 'starttls')
        port = int(os.getenv('OPAL_SMTP_PORT', '465' if mode == 'ssl' else '587'))
        m = EmailMessage()
        m['From'], m['To'], m['Subject'] = sender, recipient, subject
        m.set_content(body + '\n' + link + f'\n\n링크는 {INVITE_HOURS}시간 동안 유효합니다. 요청하지 않은 초대는 무시해 주세요.')
        ctx = ssl.create_default_context()
        conn = smtplib.SMTP_SSL(host, port, timeout=15, context=ctx) if mode == 'ssl' else smtplib.SMTP(host, port, timeout=15)
        with conn as s:
            if mode == 'starttls':
                s.ehlo()
                s.starttls(context=ctx)
            s.login(user, password)
            s.send_message(m)
        return 'sent'
    except Exception:
        return 'failed'


def install_tenants(app, *, db, user, fail, audit, throttle, demo, origin, cookie):
    """app.py에서 한 번 호출: 기관 API 라우터와 공고 API 기관 검사 미들웨어를 등록한다."""
    with db() as c:
        c.executescript(TABLES)

    def is_operator(u):
        return is_operator_user(u, demo())

    def taudit(c, uid, tid, action, before=None, after=None, reason=None):
        """감사 기록: 처리자·기관·대상·행위·시각·변경 전후(1장)."""
        audit(c, uid, 'tenant:' + tid if tid else None, action,
              json.dumps({k: v for k, v in (('before', before), ('after', after), ('reason', reason)) if v is not None}, ensure_ascii=False))

    def need_member(c, tid, uid, admin=False):
        m = member_row(c, tid, uid)
        if not m:
            fail(404, '기관을 찾을 수 없습니다.')
        if admin and m['role'] != 'admin':
            fail(403, '기관 관리자 권한이 필요합니다.')
        return m

    def admins(c, tid):
        return c.execute("SELECT COUNT(*) n FROM tenant_members WHERE tenant_id=? AND role='admin'", (tid,)).fetchone()['n']

    def create_tenant(c, uid, name, org_type=None, homepage=None, contact=None, department=None, eval_tid=None, is_demo=False):
        tid = 'tn-' + uuid.uuid4().hex[:16]
        c.execute('INSERT INTO tenants VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                  (tid, name, org_type, homepage, contact, department, eval_tid, 'active', None, None, int(is_demo), 1, time.time()))
        c.execute('INSERT INTO tenant_members VALUES(?,?,?,?,?,?,?)', (tid, uid, 'admin', 1, 1, time.time(), time.time()))
        c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', (uid, tid, time.time()))
        taudit(c, uid, tid, 'tenant.create', after={'name': name, 'eval_tenant_id': eval_tid})
        return tid

    def demo_tenant(c, uid, name):
        """개발 모드: 기관이 없는 계정이 공고를 만들면 데모 기관을 자동 생성(운영은 개설 신청·심사)."""
        return create_tenant(c, uid, '한국고용정보원' if uid == 'demo-user' else f'{name or "담당자"}의 데모 기관', 'other', is_demo=True)

    def session_user(c, request):
        token = request.cookies.get(cookie, '')
        if not token:
            return None
        r = c.execute('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.hash=? AND s.expires>?',
                      (hashlib.sha256(token.encode()).hexdigest(), time.time())).fetchone()
        return dict(r) if r else None

    async def read_body(resp):
        return b''.join([chunk async for chunk in resp.body_iterator])

    def passthrough(resp, body, **kw):
        headers = {k: v for k, v in resp.headers.items() if k.lower() != 'content-length'}
        return Response(body, status_code=resp.status_code, headers=headers, **kw)

    def adopt_guest(c, jid, tid, uid, by=None):
        """기관 밖 사람이 A의 공고 초대로 배정된 경우: 외부 담당자(기본 30일)로 등록."""
        if c.execute('SELECT 1 FROM job_guests WHERE job_id=? AND user_id=?', (jid, uid)).fetchone():
            return
        until = time.time() + GUEST_DEFAULT_DAYS * 86400
        c.execute('INSERT INTO job_guests VALUES(?,?,?,?,?,?)', (jid, uid, tid, until, by, time.time()))
        taudit(c, uid, tid, 'guest.join', after={'job': jid, 'access_until': until})

    # ── 공고 API 기관 검사(SEC-T01) ──
    @app.middleware('http')
    async def tenant_guard(request: Request, call_next):
        path, method = request.url.path, request.method
        watched = path.startswith('/api/jobs') or bool(JOB_INVITE_ACCEPT.match(path)) or path in ('/api/notifications', '/api/auth/withdraw')
        if not watched:
            return await call_next(request)
        if method not in ('GET', 'HEAD', 'OPTIONS') and request.headers.get('origin') != origin:
            return await call_next(request)  # A의 출처 검사가 거부
        with db() as c:
            u = session_user(c, request)
        if not u:
            return await call_next(request)  # A가 401
        uid = u['id']

        if path == '/api/notifications':  # TM-02: 받은 초대를 사이트 알림에 추가
            resp = await call_next(request)
            body = await read_body(resp)
            if resp.status_code != 200:
                return passthrough(resp, body)
            with db() as c:
                rows = c.execute("SELECT i.id,i.kind,t.name FROM tenant_invites i JOIN tenants t ON t.tenant_id=i.tenant_id "
                                 "WHERE i.email=? AND i.state='pending' AND i.expires>? AND t.status='active'", ((u.get('email') or '').lower(), time.time())).fetchall()
            items = json.loads(body) + [{'id': 'tenant-' + r['id'], 'text': f"{r['name']} {'외부 담당자' if r['kind'] == 'guest' else '기관 구성원'} 초대 대기",
                                         'hint': '기관 관리 > 기관 시작에서 수락할 수 있습니다.'} for r in rows]
            return JSONResponse(items, headers={k: v for k, v in resp.headers.items() if k.lower() not in ('content-length', 'content-type')})

        if path == '/api/auth/withdraw' and method == 'POST':  # 5장 계정 탈퇴: 마지막 기관 관리자는 이관 먼저
            with db() as c:
                # 다른 구성원이 있는데 내가 유일한 기관 관리자면 이관 먼저. 혼자인 기관은 관리자 없는 상태로 남고 운영자 목록에 표시
                last = c.execute("SELECT t.name FROM tenant_members m JOIN tenants t ON t.tenant_id=m.tenant_id WHERE m.user_id=? AND m.role='admin' "
                                 "AND (SELECT COUNT(*) FROM tenant_members x WHERE x.tenant_id=m.tenant_id AND x.role='admin')=1 "
                                 "AND (SELECT COUNT(*) FROM tenant_members x WHERE x.tenant_id=m.tenant_id)>1", (uid,)).fetchone()
            if last:
                return JSONResponse({'detail': f'{last["name"]}의 마지막 기관 관리자입니다. 다른 구성원에게 기관 관리자를 넘긴 뒤 탈퇴해 주세요.'}, status_code=409)
            resp = await call_next(request)
            body = await read_body(resp)
            if resp.status_code == 200:
                with db() as c:
                    for r in c.execute('SELECT tenant_id FROM tenant_members WHERE user_id=?', (uid,)).fetchall():
                        taudit(c, uid, r['tenant_id'], 'member.withdraw', before={'user': uid})
                    for t in ('tenant_members', 'job_guests', 'tenant_active'):
                        c.execute(f'DELETE FROM {t} WHERE user_id=?', (uid,))
            return passthrough(resp, body)

        if path == '/api/jobs' and method == 'GET':
            resp = await call_next(request)
            body = await read_body(resp)
            if resp.status_code != 200:
                return passthrough(resp, body)
            with db() as c:
                c.execute('BEGIN IMMEDIATE')
                tid = active_tenant(c, uid)
                rows = []
                for j in json.loads(body):
                    jt = tenant_of_job(c, j['id'])
                    if jt is None and not demo():
                        rows.append({**j, 'tenant_id': None})  # 기존 공고: 운영자 이전 전까지 기관 기능 없이 표시(5장)
                    elif jt and jt == tid and job_access(c, uid, j['id']):
                        rows.append({**j, 'tenant_id': jt})
            return JSONResponse(rows, headers={k: v for k, v in resp.headers.items() if k.lower() not in ('content-length', 'content-type')})

        if path == '/api/jobs' and method == 'POST':
            with db() as c:
                c.execute('BEGIN IMMEDIATE')
                tid = active_tenant(c, uid)
                if not tid and demo() and not available_tenants(c, uid):
                    tid = demo_tenant(c, uid, u.get('name'))
                if not tid:
                    return JSONResponse({'detail': '공고를 만들 기관을 먼저 선택해 주세요.', 'code': 'TENANT_REQUIRED'}, status_code=409)
                m = member_row(c, tid, uid)
                if not m or not (m['role'] == 'admin' or m['can_create_jobs']):
                    return JSONResponse({'detail': '이 기관에서 공고를 만들 권한이 없습니다. 기관 관리자에게 공고 생성 권한을 요청해 주세요.'}, status_code=403)
            resp = await call_next(request)
            body = await read_body(resp)
            if resp.status_code == 200:
                jid = json.loads(body).get('id')
                with db() as c:
                    c.execute('INSERT OR IGNORE INTO tenant_jobs VALUES(?,?,?)', (jid, tid, time.time()))
                    taudit(c, uid, tid, 'job.create', after={'job': jid})
            return passthrough(resp, body)

        if JOB_INVITE_ACCEPT.match(path) and method == 'POST':
            resp = await call_next(request)
            body = await read_body(resp)
            if resp.status_code == 200:
                jid = json.loads(body).get('job_id')
                with db() as c:
                    tid = tenant_of_job(c, jid)
                    if tid and not member_row(c, tid, uid):
                        adopt_guest(c, jid, tid, uid)
                    if tid:
                        c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', (uid, tid, time.time()))
            return passthrough(resp, body)

        m = JOB_PATH.match(path)
        if m and m.group(1) != 'new':
            jid = m.group(1)
            with db() as c:
                c.execute('BEGIN IMMEDIATE')
                tid = tenant_of_job(c, jid)
                if not tid and demo():
                    # 기관 기능 전 개발 DB의 공고 → 그 공고 관리자의 데모 기관으로
                    adm = c.execute("SELECT m.user_id,u.name FROM members m LEFT JOIN users u ON u.id=m.user_id WHERE m.job_id=? AND m.role='admin' ORDER BY m.rowid LIMIT 1", (jid,)).fetchone()
                    if adm:
                        own = c.execute("SELECT t.tenant_id FROM tenants t JOIN tenant_members m ON m.tenant_id=t.tenant_id WHERE m.user_id=? AND t.demo=1 AND m.role='admin' LIMIT 1",
                                        (adm['user_id'],)).fetchone()
                        tid = own['tenant_id'] if own else demo_tenant(c, adm['user_id'], adm['name'])
                        c.execute('INSERT OR IGNORE INTO tenant_jobs VALUES(?,?,?)', (jid, tid, time.time()))
                legacy = not tid  # 운영의 기존 공고: A의 공고 권한만으로 동작(이전 전)
            if legacy:
                return await call_next(request)
            with db() as c:
                c.execute('BEGIN IMMEDIATE')
                if tenant_active_status(c, tid) == 'suspended':
                    return JSONResponse({'detail': '이용 정지된 기관의 공고입니다. 서비스 운영자에게 문의해 주세요.'}, status_code=403)
                kind = job_access(c, uid, jid)
                if not kind and c.execute('SELECT 1 FROM members WHERE job_id=? AND user_id=?', (jid, uid)).fetchone() \
                        and not c.execute('SELECT 1 FROM tenant_members WHERE tenant_id=? AND user_id=?', (tid, uid)).fetchone():
                    adopt_guest(c, jid, tid, uid)  # 외부 기록이 한 번도 없을 때만(만료된 외부 담당자는 다시 만들지 않음)
                    kind = job_access(c, uid, jid)
                if not kind:
                    return JSONResponse({'detail': '공고를 찾을 수 없습니다.'}, status_code=404)
                current = active_tenant(c, uid)
                if current != tid:
                    if current is None:
                        c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', (uid, tid, time.time()))
                    else:
                        name = c.execute('SELECT name FROM tenants WHERE tenant_id=?', (tid,)).fetchone()['name']
                        return JSONResponse({'detail': f'다른 기관({name})의 공고입니다. 기관을 전환한 뒤 열어 주세요.',
                                             'code': 'TENANT_SWITCH_REQUIRED', 'tenant_id': tid}, status_code=409)
        return await call_next(request)

    router = APIRouter(prefix='/api')

    # ── TEN-05·06 기관 목록·선택 ──
    @router.get('/tenants')
    def tenants(u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            act = active_tenant(c, u['id'])
            avail = available_tenants(c, u['id'])
            invites = c.execute("SELECT COUNT(*) n FROM tenant_invites i JOIN tenants t ON t.tenant_id=i.tenant_id WHERE i.email=? AND i.state='pending' AND i.expires>? AND t.status='active'",
                                ((u.get('email') or '').lower(), time.time())).fetchone()['n']
            apps = c.execute("SELECT COUNT(*) n FROM tenant_applications WHERE user_id=? AND state IN ('pending','needs_info')", (u['id'],)).fetchone()['n']
        rows = sorted(avail.values(), key=lambda r: -(r.get('last_access') or 0))
        return {'tenants': [{'tenant_id': r['tenant_id'], 'name': r['name'], 'role': r['role'], 'can_create_jobs': bool(r['role'] == 'admin' or r['can_create_jobs']),
                             'relation': r['relation'], 'demo': bool(r['demo']), 'eval_connected': bool(r['eval_tenant_id']),
                             'last_access': r.get('last_access'), 'guest_until': r.get('until')} for r in rows],
                'active': act, 'is_operator': is_operator(u), 'pending_invites': invites, 'open_applications': apps,
                'demo_mode': bool(demo())}

    @router.post('/tenants/active')
    def choose(data: Choose, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            if data.tenant_id not in available_tenants(c, u['id']):
                fail(404, '기관을 찾을 수 없습니다.')
            c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', (u['id'], data.tenant_id, time.time()))
            c.execute('UPDATE tenant_members SET last_access=? WHERE tenant_id=? AND user_id=?', (time.time(), data.tenant_id, u['id']))
        return {'active': data.tenant_id}

    # ── 기관 정보(TEN-07) ──
    @router.get('/tenants/{tid}')
    def tenant_detail(tid: str, u=Depends(user)):
        with db() as c:
            m = member_row(c, tid, u['id'])
            if not m:
                if tid in available_tenants(c, u['id']):  # 외부 담당자: 기관명과 내 공고만
                    t = c.execute('SELECT name FROM tenants WHERE tenant_id=?', (tid,)).fetchone()
                    return {'tenant_id': tid, 'name': t['name'], 'my_role': 'guest'}
                fail(404, '기관을 찾을 수 없습니다.')
            t = c.execute('SELECT * FROM tenants WHERE tenant_id=?', (tid,)).fetchone()
            return {k: t[k] for k in ('tenant_id', 'name', 'org_type', 'homepage', 'contact', 'department', 'pending_name', 'version', 'status')} | {
                'my_role': m['role'], 'can_create_jobs': bool(m['role'] == 'admin' or m['can_create_jobs']), 'demo': bool(t['demo']),
                'eval_connected': bool(t['eval_tenant_id']),
                'job_count': c.execute('SELECT COUNT(*) n FROM tenant_jobs WHERE tenant_id=?', (tid,)).fetchone()['n']}

    @router.put('/tenants/{tid}')
    def edit_tenant(tid: str, data: TenantEdit, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            need_member(c, tid, u['id'], True)
            t = c.execute('SELECT * FROM tenants WHERE tenant_id=?', (tid,)).fetchone()
            if t['version'] != data.version:
                fail(409, '다른 관리자가 기관 정보를 먼저 수정했습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요.')
            homepage = ApplicationIn.url(data.homepage)
            name_change = data.name.strip() != t['name']
            c.execute('UPDATE tenants SET homepage=?,contact=?,department=?,pending_name=?,version=version+1 WHERE tenant_id=?',
                      (homepage, data.contact.strip(), data.department.strip(), data.name.strip() if name_change else t['pending_name'], tid))
            taudit(c, u['id'], tid, 'tenant.update', before={k: t[k] for k in ('homepage', 'contact', 'department')},
                   after={'homepage': homepage, 'contact': data.contact.strip(), 'department': data.department.strip(),
                          **({'pending_name': data.name.strip()} if name_change else {})})
        return {'ok': True, 'name_review': name_change}

    # ── TEN-09 관리 이력 ──
    @router.get('/tenants/{tid}/audit')
    def tenant_audit(tid: str, days: int = 30, action: str = '', u=Depends(user)):
        with db() as c:
            if not is_operator(u):
                need_member(c, tid, u['id'], True)
            rows = c.execute("SELECT a.action,a.target,a.created,u.name FROM audits a LEFT JOIN users u ON u.id=a.user_id "
                             "WHERE a.job_id=? AND a.created>=? AND a.action LIKE ? ORDER BY a.created DESC LIMIT 200",
                             ('tenant:' + tid, time.time() - max(1, min(days, 365)) * 86400, (action[:40] or '') + '%')).fetchall()
            return [{**dict(r), 'detail': json.loads(r['target'] or '{}')} for r in rows]

    # ── TM-05·06·07·08 구성원 ──
    @router.get('/tenants/{tid}/members')
    def members(tid: str, u=Depends(user)):
        with db() as c:
            need_member(c, tid, u['id'], True)
            ms = [dict(r) for r in c.execute(
                'SELECT u.id,u.name,u.email,m.role,m.can_create_jobs,m.version,m.joined,'
                '(SELECT COUNT(*) FROM members jm JOIN tenant_jobs tj ON tj.job_id=jm.job_id WHERE tj.tenant_id=m.tenant_id AND jm.user_id=m.user_id) AS jobs '
                'FROM tenant_members m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? ORDER BY m.joined', (tid,))]
            guests = [dict(r) | {'active': r['access_until'] > time.time()} for r in c.execute(
                'SELECT g.job_id,g.user_id,g.access_until,u.name,u.email,j.title,jm.role AS job_role FROM job_guests g JOIN users u ON u.id=g.user_id '
                'LEFT JOIN jobs j ON j.id=g.job_id LEFT JOIN members jm ON jm.job_id=g.job_id AND jm.user_id=g.user_id WHERE g.tenant_id=? ORDER BY g.access_until', (tid,))]
            invites = [{**dict(r), 'state': 'expired' if r['state'] == 'pending' and r['expires'] < time.time() else r['state']} for r in c.execute(
                'SELECT i.id,i.email,i.kind,i.role,i.can_create_jobs,i.job_id,i.access_until,i.expires,i.state,i.created,j.title FROM tenant_invites i '
                'LEFT JOIN jobs j ON j.id=i.job_id WHERE i.tenant_id=? ORDER BY i.created DESC LIMIT 100', (tid,))]
        return {'members': ms, 'guests': guests, 'invites': invites}

    @router.put('/tenants/{tid}/members/{uid}')
    def edit_member(tid: str, uid: str, data: MemberEdit, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            need_member(c, tid, u['id'], True)
            if uid == u['id']:
                fail(400, '본인 권한은 직접 변경할 수 없습니다. 다른 기관 관리자에게 요청해 주세요.')
            t = c.execute('SELECT * FROM tenant_members WHERE tenant_id=? AND user_id=?', (tid, uid)).fetchone()
            if not t:
                fail(404, '구성원을 찾을 수 없습니다.')
            if t['version'] != data.version:
                fail(409, '다른 관리자가 먼저 변경했습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요.')
            if t['role'] == 'admin' and data.role != 'admin' and admins(c, tid) <= 1:
                fail(400, '마지막 기관 관리자는 유지해야 합니다.')
            c.execute('UPDATE tenant_members SET role=?,can_create_jobs=?,version=version+1 WHERE tenant_id=? AND user_id=?',
                      (data.role, int(data.can_create_jobs or data.role == 'admin'), tid, uid))
            taudit(c, u['id'], tid, 'member.update', before={'user': uid, 'role': t['role'], 'can_create_jobs': bool(t['can_create_jobs'])},
                   after={'user': uid, 'role': data.role, 'can_create_jobs': bool(data.can_create_jobs or data.role == 'admin')}, reason=data.reason.strip())
        return {'ok': True}

    def release(c, tid, uid, actor, action, reason):
        t = c.execute('SELECT role FROM tenant_members WHERE tenant_id=? AND user_id=?', (tid, uid)).fetchone()
        if not t:
            fail(404, '구성원을 찾을 수 없습니다.')
        if t['role'] == 'admin' and admins(c, tid) <= 1:
            fail(400, '마지막 기관 관리자입니다. 다른 구성원에게 기관 관리자를 넘긴 뒤 진행해 주세요.')
        jobs = [r['job_id'] for r in c.execute('SELECT jm.job_id FROM members jm JOIN tenant_jobs tj ON tj.job_id=jm.job_id WHERE tj.tenant_id=? AND jm.user_id=?', (tid, uid))]
        for jid in jobs:
            r = c.execute('SELECT role FROM members WHERE job_id=? AND user_id=?', (jid, uid)).fetchone()
            if r['role'] == 'admin' and c.execute("SELECT COUNT(*) n FROM members WHERE job_id=? AND role='admin'", (jid,)).fetchone()['n'] <= 1:
                title = c.execute('SELECT title FROM jobs WHERE id=?', (jid,)).fetchone()
                fail(409, f'"{title["title"] if title else jid}" 공고의 마지막 공고 관리자입니다. 공고 관리자를 먼저 넘겨 주세요.')
        # 그 기관의 공고 권한도 해제(TM-07). 작성한 판정·감사 기록은 보존
        for jid in jobs:
            c.execute('DELETE FROM members WHERE job_id=? AND user_id=?', (jid, uid))
        c.execute('DELETE FROM tenant_members WHERE tenant_id=? AND user_id=?', (tid, uid))
        c.execute('DELETE FROM tenant_active WHERE user_id=? AND tenant_id=?', (uid, tid))
        taudit(c, actor, tid, action, before={'user': uid, 'role': t['role']}, after={'released_jobs': len(jobs)}, reason=reason)
        return len(jobs)

    @router.post('/tenants/{tid}/members/{uid}/remove')
    def remove_member(tid: str, uid: str, data: Reason, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            need_member(c, tid, u['id'], True)
            if uid == u['id']:
                fail(400, '본인은 기관 나가기로 처리해 주세요.')
            return {'ok': True, 'released_jobs': release(c, tid, uid, u['id'], 'member.remove', data.reason.strip())}

    @router.post('/tenants/{tid}/leave')
    def leave(tid: str, data: Leave, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            need_member(c, tid, u['id'])
            name = c.execute('SELECT name FROM tenants WHERE tenant_id=?', (tid,)).fetchone()['name']
            if data.confirm.strip() != name:
                fail(400, '확인을 위해 기관명을 정확히 입력해 주세요.')
            return {'ok': True, 'released_jobs': release(c, tid, u['id'], u['id'], 'member.leave', '본인 요청')}

    # ── TM-01·04 구성원 초대 / TM-09 외부 담당자 초대 ──
    def new_invite(c, tid, email, kind, role, by, can_create=0, job_id=None, until=None):
        iid, token = str(uuid.uuid4()), secrets.token_urlsafe(32)
        c.execute('INSERT INTO tenant_invites VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
                  (iid, tid, email, kind, role, int(can_create), job_id, until, hashlib.sha256(token.encode()).hexdigest(),
                   time.time() + INVITE_HOURS * 3600, 'pending', by, time.time()))
        return iid, origin + '/tenant-invite#token=' + token

    def send(email, link, kind, name):
        what = '외부 담당자' if kind == 'guest' else '기관 구성원'
        return deliver(email, link, f'[OPAL Hire] {name} {what} 초대', f'OPAL Hire {name}의 {what}로 초대되었습니다.\n초대받은 이메일로 로그인한 뒤 수락해 주세요.', demo=demo())

    @router.post('/tenants/{tid}/invites')
    def invite(tid: str, data: MemberInvite, u=Depends(user)):
        throttle('tenant-invite:' + u['id'], 30, 3600)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            need_member(c, tid, u['id'], True)
            if c.execute('SELECT 1 FROM tenant_members m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? AND u.email=?', (tid, data.email)).fetchone():
                fail(409, '이미 기관 구성원입니다.')
            if c.execute("SELECT 1 FROM tenant_invites WHERE tenant_id=? AND email=? AND kind='member' AND state='pending' AND expires>?", (tid, data.email, time.time())).fetchone():
                fail(409, '대기 중인 초대가 있습니다. 재발송을 이용해 주세요.')
            iid, link = new_invite(c, tid, data.email, 'member', data.role, u['id'], data.can_create_jobs or data.role == 'admin')
            taudit(c, u['id'], tid, 'invite.create', after={'invite': iid, 'kind': 'member', 'role': data.role, 'can_create_jobs': data.can_create_jobs})
            name = c.execute('SELECT name FROM tenants WHERE tenant_id=?', (tid,)).fetchone()['name']
        return {'id': iid, 'link': link, 'delivery': send(data.email, link, 'member', name)}

    @router.post('/tenants/{tid}/invites/{iid}/{action}')
    def invite_action(tid: str, iid: str, action: Literal['cancel', 'resend'], u=Depends(user)):
        throttle('tenant-invite:' + u['id'], 30, 3600)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            r = c.execute('SELECT * FROM tenant_invites WHERE id=? AND tenant_id=?', (iid, tid)).fetchone()
            if not r:
                fail(404, '초대를 찾을 수 없습니다.')
            m = member_row(c, tid, u['id'])
            job_admin = r['job_id'] and c.execute("SELECT 1 FROM members WHERE job_id=? AND user_id=? AND role='admin'", (r['job_id'], u['id'])).fetchone()
            if not m or (m['role'] != 'admin' and not job_admin):
                fail(403, '초대를 관리할 권한이 없습니다.')
            if r['state'] != 'pending':
                fail(409, '이미 처리된 초대입니다.')
            c.execute("UPDATE tenant_invites SET state='cancelled' WHERE id=?", (iid,))  # 재발송도 기존 수락 수단 무효화(TM-04)
            taudit(c, u['id'], tid, 'invite.' + action, before={'invite': iid})
            if action == 'cancel':
                return {'ok': True}
            nid, link = new_invite(c, tid, r['email'], r['kind'], r['role'], u['id'], r['can_create_jobs'], r['job_id'], r['access_until'])
            name = c.execute('SELECT name FROM tenants WHERE tenant_id=?', (tid,)).fetchone()['name']
        return {'id': nid, 'link': link, 'delivery': send(r['email'], link, r['kind'], name)}

    def can_manage_job(c, jid, uid):
        tid = tenant_of_job(c, jid)
        m = tid and member_row(c, tid, uid)
        if not m:
            fail(404, '공고를 찾을 수 없습니다.')
        if m['role'] != 'admin' and not c.execute("SELECT 1 FROM members WHERE job_id=? AND user_id=? AND role='admin'", (jid, uid)).fetchone():
            fail(403, '기관 관리자 또는 공고 관리자만 외부 담당자를 관리할 수 있습니다.')
        return tid

    def parse_until(v):
        try:
            until = iso_to_ts(v)
        except ValueError:
            fail(400, '접근 종료 시각 형식을 확인해 주세요.')
        if until <= time.time():
            fail(400, '접근 종료 시각은 지금보다 늦어야 합니다.')
        if until > time.time() + 366 * 86400:
            fail(400, '외부 담당자 접근 기간은 1년 이내로 정해 주세요.')
        return until

    @router.get('/jobs/{jid}/guests')
    def job_guests(jid: str, u=Depends(user)):
        with db() as c:
            can_manage_job(c, jid, u['id'])
            return [dict(r) | {'active': r['access_until'] > time.time()} for r in c.execute(
                'SELECT g.user_id,g.access_until,u.name,u.email,jm.role AS job_role FROM job_guests g JOIN users u ON u.id=g.user_id '
                'LEFT JOIN members jm ON jm.job_id=g.job_id AND jm.user_id=g.user_id WHERE g.job_id=?', (jid,))]

    @router.post('/jobs/{jid}/guests')
    def guest_invite(jid: str, data: GuestInvite, u=Depends(user)):
        throttle('tenant-invite:' + u['id'], 30, 3600)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            tid = can_manage_job(c, jid, u['id'])
            until = parse_until(data.access_until)
            if c.execute('SELECT 1 FROM tenant_members m JOIN users u ON u.id=m.user_id WHERE m.tenant_id=? AND u.email=?', (tid, data.email)).fetchone():
                fail(409, '기관 구성원입니다. 공고의 담당자 화면에서 배정해 주세요.')
            if c.execute('SELECT 1 FROM members m JOIN users u ON u.id=m.user_id WHERE m.job_id=? AND u.email=?', (jid, data.email)).fetchone():
                fail(409, '이미 이 공고의 담당자입니다. 접근 기간 변경을 이용해 주세요.')
            iid, link = new_invite(c, tid, data.email, 'guest', data.job_role, u['id'], 0, jid, until)
            taudit(c, u['id'], tid, 'guest.invite', after={'invite': iid, 'job': jid, 'job_role': data.job_role, 'access_until': until})
            name = c.execute('SELECT name FROM tenants WHERE tenant_id=?', (tid,)).fetchone()['name']
        return {'id': iid, 'link': link, 'delivery': send(data.email, link, 'guest', name)}

    @router.put('/jobs/{jid}/guests/{uid}')
    def guest_period(jid: str, uid: str, data: Period, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            tid = can_manage_job(c, jid, u['id'])
            g = c.execute('SELECT * FROM job_guests WHERE job_id=? AND user_id=?', (jid, uid)).fetchone()
            if not g:
                fail(404, '외부 담당자를 찾을 수 없습니다.')
            until = parse_until(data.access_until)
            c.execute('UPDATE job_guests SET access_until=? WHERE job_id=? AND user_id=?', (until, jid, uid))
            taudit(c, u['id'], tid, 'guest.period', before={'job': jid, 'user': uid, 'access_until': g['access_until']},
                   after={'access_until': until}, reason=data.reason.strip())
        return {'ok': True}

    @router.post('/jobs/{jid}/guests/{uid}/remove')
    def guest_remove(jid: str, uid: str, data: Reason, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            tid = can_manage_job(c, jid, u['id'])
            if not c.execute('SELECT 1 FROM job_guests WHERE job_id=? AND user_id=?', (jid, uid)).fetchone():
                fail(404, '외부 담당자를 찾을 수 없습니다.')
            # 접근 종료로 처리(기록은 남겨 같은 초대 경로로 자동 복구되지 않게 함)
            c.execute('UPDATE job_guests SET access_until=? WHERE job_id=? AND user_id=?', (time.time() - 1, jid, uid))
            c.execute("DELETE FROM members WHERE job_id=? AND user_id=? AND role<>'admin'", (jid, uid))
            taudit(c, u['id'], tid, 'guest.remove', before={'job': jid, 'user': uid}, reason=data.reason.strip())
        return {'ok': True}

    # ── TM-02·03 받은 초대·수락 ──
    @router.get('/tenant-invites/mine')
    def my_invites(u=Depends(user)):
        with db() as c:
            return [dict(r) for r in c.execute(
                "SELECT i.id,i.kind,i.role,i.expires,i.access_until,t.name,j.title FROM tenant_invites i JOIN tenants t ON t.tenant_id=i.tenant_id "
                "LEFT JOIN jobs j ON j.id=i.job_id WHERE i.email=? AND i.state='pending' AND i.expires>? AND t.status='active' ORDER BY i.created DESC",
                ((u.get('email') or '').lower(), time.time()))]

    def accept_row(c, r, u):
        if not r or r['state'] != 'pending' or r['expires'] < time.time():
            fail(400, '초대가 만료되었거나 취소되었습니다.')
        if r['email'] != (u.get('email') or '').lower():
            fail(403, '초대받은 이메일로 로그인해 주세요.')
        if tenant_active_status(c, r['tenant_id']) != 'active':
            fail(403, '이용 정지된 기관입니다.')
        uid = u['id']
        if r['kind'] == 'member':
            if not c.execute('SELECT 1 FROM tenant_members WHERE tenant_id=? AND user_id=?', (r['tenant_id'], uid)).fetchone():
                c.execute('INSERT INTO tenant_members VALUES(?,?,?,?,?,?,?)', (r['tenant_id'], uid, r['role'], r['can_create_jobs'], 1, time.time(), time.time()))
            c.execute('DELETE FROM job_guests WHERE tenant_id=? AND user_id=?', (r['tenant_id'], uid))  # 구성원이 되면 외부 담당 기록 정리
        else:
            if not c.execute('SELECT 1 FROM jobs WHERE id=?', (r['job_id'],)).fetchone():
                fail(400, '공고가 삭제되어 초대를 수락할 수 없습니다.')
            c.execute('INSERT OR IGNORE INTO members VALUES(?,?,?,?)', (r['job_id'], uid, r['role'], int(r['role'] == 'admin')))
            c.execute('INSERT OR REPLACE INTO job_guests VALUES(?,?,?,?,?,?)', (r['job_id'], uid, r['tenant_id'], r['access_until'], r['invited_by'], time.time()))
        c.execute("UPDATE tenant_invites SET state='accepted' WHERE id=?", (r['id'],))
        c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', (uid, r['tenant_id'], time.time()))
        taudit(c, uid, r['tenant_id'], 'invite.accept', after={'invite': r['id'], 'kind': r['kind'], 'role': r['role'], 'job': r['job_id']})
        name = c.execute('SELECT name FROM tenants WHERE tenant_id=?', (r['tenant_id'],)).fetchone()['name']
        return {'tenant_id': r['tenant_id'], 'name': name, 'kind': r['kind'], 'job_id': r['job_id']}

    @router.post('/tenant-invites/accept')
    def accept_token(data: Token, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            return accept_row(c, c.execute('SELECT * FROM tenant_invites WHERE token_hash=?', (hashlib.sha256(data.token.encode()).hexdigest(),)).fetchone(), u)

    @router.post('/tenant-invites/{iid}/accept')
    def accept_site(iid: str, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            return accept_row(c, c.execute('SELECT * FROM tenant_invites WHERE id=?', (iid,)).fetchone(), u)

    # ── TEN-01·02 개설 신청 ──
    def similar(c, name, exclude=None):
        n = norm_name(name)
        out = []
        for r in c.execute("SELECT name,'tenant' AS kind FROM tenants WHERE demo=0 UNION ALL SELECT name,'application' FROM tenant_applications WHERE state IN ('pending','needs_info') AND id<>?",
                           (exclude or '',)):
            m = norm_name(r['name'])
            if n and m and (n == m or (min(len(n), len(m)) >= 4 and (n in m or m in n))):
                out.append({'name': r['name'], 'kind': r['kind']})
        return out[:5]

    @router.get('/tenant-applications/similar')
    def similar_names(name: str, u=Depends(user)):
        with db() as c:
            return similar(c, name[:80])

    @router.post('/tenant-applications')
    def apply(data: ApplicationIn, u=Depends(user)):
        throttle('tenant-apply:' + u['id'], 5, 86400)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            if c.execute("SELECT 1 FROM tenant_applications WHERE user_id=? AND state IN ('pending','needs_info')", (u['id'],)).fetchone():
                fail(409, '진행 중인 신청이 있습니다. 신청 내용을 수정하거나 취소한 뒤 다시 신청해 주세요.')
            sim = similar(c, data.name)
            aid = str(uuid.uuid4())
            c.execute('INSERT INTO tenant_applications VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                      (aid, u['id'], (u.get('email') or '').lower(), data.name, data.org_type, data.homepage, data.contact, data.department,
                       data.reason, 'pending', None, None, None, 1, time.time(), time.time()))
            taudit(c, u['id'], None, 'application.create', after={'application': aid, 'name': data.name})
        return {'id': aid, 'state': 'pending', 'similar': sim}

    def app_view(r, c=None):
        out = {k: r[k] for k in ('id', 'name', 'org_type', 'homepage', 'contact', 'department', 'reason', 'state', 'review_reason', 'version', 'created', 'updated', 'tenant_id', 'email')}
        out['domain_match'] = email_domain(r['email']) and email_domain(r['email']) in (r['homepage'] or '')
        if c is not None:
            out['similar'] = similar(c, r['name'], r['id'])
        return out

    def own_app(c, aid, u):
        r = c.execute('SELECT * FROM tenant_applications WHERE id=?', (aid,)).fetchone()
        if not r or (r['user_id'] != u['id'] and not is_operator(u)):
            fail(404, '신청을 찾을 수 없습니다.')
        return r

    @router.get('/tenant-applications/mine')
    def mine(u=Depends(user)):
        with db() as c:
            return [app_view(r) for r in c.execute('SELECT * FROM tenant_applications WHERE user_id=? ORDER BY created DESC', (u['id'],))]

    @router.get('/tenant-applications/{aid}')
    def one(aid: str, u=Depends(user)):
        with db() as c:
            return app_view(own_app(c, aid, u), c)

    @router.put('/tenant-applications/{aid}')
    def resubmit(aid: str, data: ApplicationIn, u=Depends(user)):
        """보완 요청 받은 신청을 수정해 재제출(심사 대기로)."""
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            r = own_app(c, aid, u)
            if r['user_id'] != u['id']:
                fail(403, '신청자만 수정할 수 있습니다.')
            if r['state'] not in ('pending', 'needs_info'):
                fail(409, '심사가 끝난 신청은 수정할 수 없습니다.')
            if data.version != r['version']:
                fail(409, '신청 내용이 바뀌었습니다. 새로고침해 주세요.')
            c.execute("UPDATE tenant_applications SET name=?,org_type=?,homepage=?,contact=?,department=?,reason=?,state='pending',version=version+1,updated=? WHERE id=?",
                      (data.name, data.org_type, data.homepage, data.contact, data.department, data.reason, time.time(), aid))
            taudit(c, u['id'], None, 'application.resubmit', before={'state': r['state']}, after={'application': aid, 'state': 'pending'})
        return {'state': 'pending'}

    @router.post('/tenant-applications/{aid}/cancel')
    def cancel(aid: str, u=Depends(user)):
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            r = own_app(c, aid, u)
            if r['user_id'] != u['id'] or r['state'] not in ('pending', 'needs_info'):
                fail(409, '취소할 수 없는 신청입니다.')
            c.execute("UPDATE tenant_applications SET state='cancelled',version=version+1,updated=? WHERE id=?", (time.time(), aid))
            taudit(c, u['id'], None, 'application.cancel', after={'application': aid})
        return {'state': 'cancelled'}

    # ── 서비스 운영자: TEN-03·04 심사, TEN-08 이용 상태, 기관명 변경 확인, 기존 공고 이전 ──
    def need_operator(u):
        if not is_operator(u):
            fail(404, '찾을 수 없습니다.')

    @router.get('/admin/tenant-applications')
    def review_list(state: str = 'pending', u=Depends(user)):
        need_operator(u)
        with db() as c:
            q = 'SELECT * FROM tenant_applications' + ('' if state == 'all' else ' WHERE state=?') + ' ORDER BY created'
            return [app_view(r, c) for r in c.execute(q, () if state == 'all' else (state,))]

    @router.post('/admin/tenant-applications/{aid}')
    def review(aid: str, data: Review, u=Depends(user)):
        need_operator(u)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            r = c.execute('SELECT * FROM tenant_applications WHERE id=?', (aid,)).fetchone()
            if not r:
                fail(404, '신청을 찾을 수 없습니다.')
            if r['state'] != 'pending':
                fail(409, '심사 대기 상태의 신청만 처리할 수 있습니다.')  # 중복 승인 방지(TEN-04)
            if r['user_id'] == u['id'] and not demo():
                fail(403, '본인 신청은 직접 심사할 수 없습니다.')
            tid = None
            if data.decision == 'approve':
                if data.eval_tenant_id and c.execute('SELECT 1 FROM tenants WHERE eval_tenant_id=?', (data.eval_tenant_id,)).fetchone():
                    fail(409, '이미 다른 기관에 연결된 평가 서버 기관 ID입니다.')
                tid = create_tenant(c, r['user_id'], r['name'], r['org_type'], r['homepage'], r['contact'], r['department'], data.eval_tenant_id)
            state = {'approve': 'approved', 'needs_info': 'needs_info', 'reject': 'rejected'}[data.decision]
            c.execute('UPDATE tenant_applications SET state=?,review_reason=?,reviewed_by=?,tenant_id=?,version=version+1,updated=? WHERE id=?',
                      (state, data.reason.strip(), u['id'], tid, time.time(), aid))
            taudit(c, u['id'], tid, 'application.' + state, before={'state': 'pending'}, after={'application': aid, 'state': state}, reason=data.reason.strip())
        return {'state': state, 'tenant_id': tid}

    @router.get('/admin/tenants')
    def all_tenants(u=Depends(user)):
        need_operator(u)
        with db() as c:
            return [dict(r) for r in c.execute(
                'SELECT t.tenant_id,t.name,t.org_type,t.status,t.status_reason,t.pending_name,t.eval_tenant_id,t.demo,t.created,'
                '(SELECT COUNT(*) FROM tenant_members m WHERE m.tenant_id=t.tenant_id) AS members,'
                '(SELECT COUNT(*) FROM tenant_jobs j WHERE j.tenant_id=t.tenant_id) AS jobs FROM tenants t ORDER BY t.created')]

    @router.post('/admin/tenants/{tid}/status')
    def set_status(tid: str, data: StatusIn, u=Depends(user)):
        need_operator(u)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            t = c.execute('SELECT status FROM tenants WHERE tenant_id=?', (tid,)).fetchone()
            if not t:
                fail(404, '기관을 찾을 수 없습니다.')
            c.execute('UPDATE tenants SET status=?,status_reason=?,version=version+1 WHERE tenant_id=?', (data.status, data.reason.strip(), tid))
            taudit(c, u['id'], tid, 'tenant.status', before={'status': t['status']}, after={'status': data.status}, reason=data.reason.strip())
        return {'ok': True}

    @router.post('/admin/tenants/{tid}/name')
    def confirm_name(tid: str, data: NameDecision, u=Depends(user)):
        need_operator(u)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            t = c.execute('SELECT name,pending_name FROM tenants WHERE tenant_id=?', (tid,)).fetchone()
            if not t or not t['pending_name']:
                fail(409, '확인할 기관명 변경 요청이 없습니다.')
            if data.decision == 'approve':
                c.execute('UPDATE tenants SET name=pending_name,pending_name=NULL,version=version+1 WHERE tenant_id=?', (tid,))
            else:
                c.execute('UPDATE tenants SET pending_name=NULL,version=version+1 WHERE tenant_id=?', (tid,))
            taudit(c, u['id'], tid, 'tenant.name.' + data.decision, before={'name': t['name']}, after={'name': t['pending_name'] if data.decision == 'approve' else t['name']},
                   reason=data.reason.strip())
        return {'ok': True}

    @router.get('/admin/legacy-jobs')
    def legacy_jobs(u=Depends(user)):
        need_operator(u)
        with db() as c:
            return [dict(r) for r in c.execute(
                "SELECT j.id,j.title,j.created,(SELECT u.email FROM members m JOIN users u ON u.id=m.user_id WHERE m.job_id=j.id AND m.role='admin' LIMIT 1) AS admin_email "
                'FROM jobs j WHERE j.id NOT IN (SELECT job_id FROM tenant_jobs) ORDER BY j.created')]

    @router.post('/admin/legacy-jobs/{jid}')
    def move_legacy(jid: str, data: Choose, u=Depends(user)):
        """기존 공고 이전(5장): 운영자가 귀속 기관 확인 후 이전. 이전 뒤에는 기관 간 이동 차단."""
        need_operator(u)
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            if not c.execute('SELECT 1 FROM jobs WHERE id=?', (jid,)).fetchone():
                fail(404, '공고를 찾을 수 없습니다.')
            if tenant_of_job(c, jid):
                fail(409, '이미 기관에 귀속된 공고입니다. 기관 간 이동은 지원하지 않습니다.')
            if not tenant_active_status(c, data.tenant_id):
                fail(404, '기관을 찾을 수 없습니다.')
            c.execute('INSERT INTO tenant_jobs VALUES(?,?,?)', (jid, data.tenant_id, time.time()))
            # 그 공고 담당자 중 기관 구성원이 아닌 사람은 외부 담당자(기본 30일)로
            for r in c.execute('SELECT user_id FROM members WHERE job_id=?', (jid,)).fetchall():
                if not c.execute('SELECT 1 FROM tenant_members WHERE tenant_id=? AND user_id=?', (data.tenant_id, r['user_id'])).fetchone():
                    adopt_guest(c, jid, data.tenant_id, r['user_id'], u['id'])
            taudit(c, u['id'], data.tenant_id, 'job.transfer', after={'job': jid})
        return {'ok': True}

    # ── 시연 계정·R003·R004 시연 공고 (합의 ⑩, 개발 모드 전용) ──
    # 운영 로그인은 Supabase라 계정을 만들지 않는다. 개발 모드에서만 역할별 시연 계정으로 바꿔 로그인해
    # 공고 관리자·서류 검토자·외부 담당자·미배정 구성원 화면 차이를 보여 준다. 비밀번호는 쓰지 않는다.
    DEMO_ACCOUNTS = {
        # 시연 명칭(팀 합의): 영어 = 이메일 앞글자, 한글 = 표시 이름
        'admin': ('demo-user', '관리자', 'admin@example.invalid', '기관 관리자 · 공고 관리자 (판정·점수·순위 전체)'),
        'reviewer': ('demo-reviewer', '앨리스', 'alice@example.invalid', '기관 구성원 1 · 서류 검토자 (근거·수행 주체·채점, 점수·순위 비공개)'),
        'member': ('demo-member', '밥', 'bob@example.invalid', '기관 구성원 2 · 공고 미배정 (공고가 열리지 않음)'),
        'guest': ('demo-guest', '이브', 'eve@example.invalid', '외부 담당자 · 이 공고만 30일 (서류 검토자 권한)'),
    }
    DEMO_TENANT_NAME = '한국고용정보원'
    DEMO_JOB_TITLE = '2026년 3차 직원(기록물관리) 채용'
    DEMO_JOB_ROLE = '기록물관리'
    DEMO_POSTING = 'KEIS202603'

    def need_demo():
        if not demo():
            fail(404, '찾을 수 없습니다.')

    @router.get('/demo/accounts')
    def demo_accounts(u=Depends(user)):
        need_demo()
        return {'current': u['id'], 'accounts': [{'key': k, 'user_id': v[0], 'name': v[1], 'desc': v[3]} for k, v in DEMO_ACCOUNTS.items()]}

    @router.post('/demo/login/{key}')
    def demo_login(key: str, response: Response):
        need_demo()
        if key not in DEMO_ACCOUNTS:
            fail(404, '찾을 수 없습니다.')
        from .app import session  # 같은 세션 방식(쿠키·만료) 사용. app이 다 불러온 뒤 호출된다.
        uid, name, email, _ = DEMO_ACCOUNTS[key]
        return session(response, {'id': uid, 'name': name, 'email': email})

    @router.post('/demo/scenario')
    def demo_scenario(u=Depends(user)):
        """R003·R004 시연 준비: 기관·공고·담당자 배정·평가 서버 공고 연결을 한 번에. 여러 번 눌러도 같은 공고를 쓴다."""
        need_demo()
        if u['id'] != 'demo-user':
            fail(403, '공고 관리자 시연 계정에서 준비해 주세요.')
        now = time.time()
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            tid = active_tenant(c, u['id']) or demo_tenant(c, u['id'], u.get('name'))
            for k, (uid, name, email, _) in DEMO_ACCOUNTS.items():
                c.execute('INSERT INTO users VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name', (uid, email, name))
            # 평가 서버 공고는 웹 공고 하나에만 연결되므로, 이미 연결된 공고가 이 기관에 있으면 그 공고를 쓴다.
            linked = c.execute('SELECT l.job_id FROM b_job_links l JOIN tenant_jobs tj ON tj.job_id=l.job_id WHERE l.posting_id=? AND tj.tenant_id=?',
                               (DEMO_POSTING, tid)).fetchone()
            other = c.execute('SELECT l.job_id FROM b_job_links l LEFT JOIN tenant_jobs tj ON tj.job_id=l.job_id WHERE l.posting_id=? AND (tj.tenant_id IS NULL OR tj.tenant_id<>?)',
                              (DEMO_POSTING, tid)).fetchone()
            if other and not linked:
                fail(409, f'평가 서버 공고 {DEMO_POSTING}이 다른 기관의 공고에 연결되어 있습니다.')
            if linked:
                jid = linked['job_id']
            else:
                row = c.execute('SELECT j.id FROM jobs j JOIN tenant_jobs tj ON tj.job_id=j.id WHERE tj.tenant_id=? AND j.title=?', (tid, DEMO_JOB_TITLE)).fetchone()
                jid = row['id'] if row else str(uuid.uuid4())
                if not row:
                    c.execute('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?)', (jid, DEMO_JOB_TITLE, DEMO_JOB_ROLE,
                              '관련 자격 또는 경력 요건 충족', '기록관리 실무 경험', '자기소개서 3문항', '', '', 'draft', 1, now))
                    c.execute('INSERT INTO tenant_jobs VALUES(?,?,?)', (jid, tid, now))
                c.execute('INSERT OR REPLACE INTO b_job_links(job_id,tenant_id,posting_id,linked_by,created,origin) VALUES(?,?,?,?,?,?)',
                          (jid, 'tenant-demo-keis', DEMO_POSTING, u['id'], now, 'web'))
            # 시연 명칭으로 맞춘다(이미 연결된 공고·데모 기관도 이름만 바꿈)
            c.execute('UPDATE jobs SET title=?, role=? WHERE id=?', (DEMO_JOB_TITLE, DEMO_JOB_ROLE, jid))
            c.execute('UPDATE tenants SET name=? WHERE tenant_id=? AND demo=1', (DEMO_TENANT_NAME, tid))
            roles = {'demo-user': 'admin', 'demo-reviewer': 'reviewer', 'demo-guest': 'reviewer'}
            for uid, role in roles.items():
                c.execute('INSERT INTO members(job_id,user_id,role) VALUES(?,?,?) ON CONFLICT(job_id,user_id) DO UPDATE SET role=excluded.role', (jid, uid, role))
            for uid in ('demo-reviewer', 'demo-member'):
                if not member_row(c, tid, uid):
                    c.execute('INSERT INTO tenant_members VALUES(?,?,?,?,?,?,?)', (tid, uid, 'member', 0, 1, now, now))
                c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', (uid, tid, now))
            c.execute('DELETE FROM tenant_members WHERE tenant_id=? AND user_id=?', (tid, 'demo-guest'))
            c.execute('INSERT OR REPLACE INTO job_guests VALUES(?,?,?,?,?,?)', (jid, 'demo-guest', tid, now + GUEST_DEFAULT_DAYS * 86400, u['id'], now))
            c.execute('INSERT OR REPLACE INTO tenant_active VALUES(?,?,?)', ('demo-guest', tid, now))
            taudit(c, u['id'], tid, 'demo.scenario', after={'job': jid, 'posting_id': DEMO_POSTING})
        return {'job_id': jid, 'tenant_id': tid, 'posting_id': DEMO_POSTING, 'title': DEMO_JOB_TITLE,
                'accounts': [{'key': k, 'name': v[1], 'desc': v[3]} for k, v in DEMO_ACCOUNTS.items()]}

    app.include_router(router)
