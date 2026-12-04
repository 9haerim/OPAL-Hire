"""OPAL Hire 웹 API. 분석 엔진은 adapters 계약 확정 후 연결.

로컬 UI 확인: OPAL_MODE=demo. 운영은 기본 fail-closed, Supabase 인증 필요.
SQLite는 단일 서버 개발용. 운영 다중 인스턴스 전환 전 DB/분산 제한기 교체 필요.
"""
import hashlib
import io
import json
import os
import re
import secrets
import sqlite3
import time
import uuid
import asyncio
import logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Literal

import httpx
from cryptography.fernet import Fernet
from fastapi import FastAPI, Depends, HTTPException, Request, Response, UploadFile, File
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, Field, field_validator, model_validator
from pypdf import PdfReader
from dotenv import load_dotenv
from .mail import deliver_invitation

load_dotenv(Path(__file__).resolve().parents[1] / '.env', override=False)

ROOT = Path(os.getenv('OPAL_DATA_DIR', Path(__file__).resolve().parents[1] / '.data'))
ROOT.mkdir(parents=True, exist_ok=True)
DEMO = os.getenv('OPAL_MODE') == 'demo'
ORIGIN = os.getenv('OPAL_ORIGIN', 'http://localhost:5173').rstrip('/')
SECURE = os.getenv('OPAL_SECURE_COOKIE', '1') == '1'
DB = ROOT / ('demo.sqlite3' if DEMO else 'app.sqlite3')
COOKIE = 'opal_session'
@asynccontextmanager
async def lifespan(app):
    async def loop():
        while True:
            try:
                await asyncio.to_thread(maintenance)
            except Exception:
                logging.getLogger(__name__).error('Scheduled maintenance failed; retrying on next cycle')
            await asyncio.sleep(60)
    task=asyncio.create_task(loop())
    yield
    task.cancel()
    try: await task
    except asyncio.CancelledError: pass

app = FastAPI(title='OPAL Hire web API', lifespan=lifespan, docs_url='/api/docs' if DEMO else None, redoc_url=None)

@app.exception_handler(RequestValidationError)
async def validation_error(request, exc):
    # FastAPI 기본 오류의 input에는 비밀번호·개인정보가 포함될 수 있으므로 제거.
    return JSONResponse({'detail':'입력 항목과 형식을 확인해 주세요.','fields':['.'.join(str(p) for p in e['loc'][1:]) for e in exc.errors()]},status_code=422)

def db():
    c = sqlite3.connect(DB, timeout=10)
    c.row_factory = sqlite3.Row
    c.execute('PRAGMA foreign_keys=ON')
    return c

with db() as c:
    c.executescript('''
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE,name TEXT);
    CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY,user_id TEXT,expires REAL);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,title TEXT,role TEXT,required TEXT,preferred TEXT,questions TEXT,start TEXT,end TEXT,status TEXT,version INTEGER,created REAL);
    CREATE TABLE IF NOT EXISTS members(job_id TEXT,user_id TEXT,role TEXT,source_read INTEGER DEFAULT 0,PRIMARY KEY(job_id,user_id));
    CREATE TABLE IF NOT EXISTS invites(id TEXT PRIMARY KEY,job_id TEXT,email TEXT,role TEXT,token_hash TEXT,expires REAL,state TEXT,created REAL);
    CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,job_id TEXT,application_id TEXT,candidate_id TEXT,alias TEXT,name TEXT,hash TEXT,pages INTEGER,size INTEGER,created REAL,UNIQUE(job_id,hash));
    CREATE TABLE IF NOT EXISTS audits(id TEXT PRIMARY KEY,user_id TEXT,job_id TEXT,action TEXT,target TEXT,created REAL);
    CREATE TABLE IF NOT EXISTS limits(key TEXT PRIMARY KEY,count INTEGER,reset REAL);
    CREATE TABLE IF NOT EXISTS consent(email TEXT PRIMARY KEY,version TEXT,created REAL);
    CREATE TABLE IF NOT EXISTS withdrawals(user_id TEXT PRIMARY KEY,state TEXT,created REAL);
    CREATE TABLE IF NOT EXISTS mail_delivery(invite_id TEXT PRIMARY KEY,status TEXT,updated REAL);
    ''')

def fail(status, message):
    raise HTTPException(status, message)

def audit(c, user, job, action, target):
    c.execute('INSERT INTO audits VALUES(?,?,?,?,?,?)', (str(uuid.uuid4()), user, job, action, target, time.time()))

def throttle(key, maximum, window):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        row = c.execute('SELECT * FROM limits WHERE key=?', (key,)).fetchone()
        if row and row['reset'] > time.time() and row['count'] >= maximum:
            fail(429, '요청이 많습니다. 잠시 후 다시 시도해 주세요.')
        if not row or row['reset'] <= time.time():
            c.execute('INSERT OR REPLACE INTO limits VALUES(?,?,?)', (key, 1, time.time()+window))
        else:
            c.execute('UPDATE limits SET count=count+1 WHERE key=?', (key,))

@app.middleware('http')
async def protections(request: Request, call_next):
    if request.method not in ('GET', 'HEAD', 'OPTIONS'):
        if request.headers.get('origin') != ORIGIN:
            return JSONResponse({'detail':'허용되지 않은 요청입니다.'}, status_code=403)
        length = request.headers.get('content-length')
        if length and (not length.isdigit() or int(length) > 21*1024*1024):
            return JSONResponse({'detail':'요청 크기를 초과했습니다.'}, status_code=413)
    response = await call_next(request)
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Frame-Options'] = 'DENY'
    return response

def user(request: Request):
    token = request.cookies.get(COOKIE, '')
    with db() as c:
        row = c.execute('SELECT u.* FROM users u JOIN sessions s ON s.user_id=u.id WHERE s.hash=? AND s.expires>?', (hashlib.sha256(token.encode()).hexdigest(), time.time())).fetchone()
    if not row:
        fail(401, '로그인이 필요합니다.')
    return dict(row)

def member(c, jid, uid, admin=False):
    if c.execute('SELECT 1 FROM withdrawals WHERE user_id=?',(uid,)).fetchone():
        fail(401,'탈퇴 처리된 계정입니다.')
    m = c.execute('SELECT * FROM members WHERE job_id=? AND user_id=?', (jid,uid)).fetchone()
    if not m:
        fail(404, '공고를 찾을 수 없습니다.')
    if admin and m['role'] != 'admin':
        fail(403, '공고 관리자 권한이 필요합니다.')
    return m

def session(response, u):
    token = secrets.token_urlsafe(32)
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        if c.execute('SELECT 1 FROM withdrawals WHERE user_id=?',(u['id'],)).fetchone():
            fail(403,'탈퇴 처리 중인 계정입니다.')
        c.execute('INSERT INTO users VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email,name=excluded.name', (u['id'],u['email'],u['name']))
        c.execute('DELETE FROM sessions WHERE expires<?', (time.time(),))
        c.execute('INSERT INTO sessions VALUES(?,?,?)', (hashlib.sha256(token.encode()).hexdigest(),u['id'],time.time()+3600))
    response.set_cookie(COOKIE, token, httponly=True, secure=SECURE, samesite='lax', max_age=3600, path='/')
    return u

def supabase(path, data):
    url, key = os.getenv('SUPABASE_URL'), os.getenv('SUPABASE_ANON_KEY')
    if not url or not key:
        fail(503, '인증 서비스 설정이 필요합니다.')
    try:
        r = httpx.post(url.rstrip('/')+'/auth/v1/'+path, json=data, headers={'apikey':key}, timeout=15)
    except httpx.HTTPError:
        fail(503, '인증 서비스에 연결할 수 없습니다.')
    if not r.is_success:
        if r.status_code==429: fail(429,'인증 요청이 많습니다. 잠시 후 다시 시도해 주세요.')
        if r.status_code>=500: fail(503,'인증 서비스가 응답하지 않습니다. 잠시 후 다시 시도해 주세요.')
        fail(400, '인증 정보를 확인해 주세요. 링크가 만료된 경우 다시 요청해 주세요.')
    return r.json()

class Email(BaseModel):
    email: str = Field(max_length=254)
    @field_validator('email')
    @classmethod
    def email_valid(cls, v):
        v=v.strip().lower()
        if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', v):
            raise ValueError('이메일 형식을 확인해 주세요.')
        return v

class Login(Email):
    password: str = Field(min_length=1,max_length=128)

class Signup(Login):
    name: str = Field(min_length=1,max_length=80)
    @field_validator('name')
    @classmethod
    def valid_name(cls,v):
        if not v.strip(): raise ValueError('이름을 입력해 주세요.')
        return v.strip()
    @field_validator('password')
    @classmethod
    def strength(cls,v):
        groups=sum(bool(re.search(p,v)) for p in (r'[A-Za-z]',r'[0-9]',r'[^A-Za-z0-9]'))
        if not ((len(v)>=10 and groups>=2) or (len(v)>=8 and groups>=3)):
            raise ValueError('비밀번호는 영문·숫자·특수문자 2종 10자 또는 3종 8자 이상 필요합니다.')
        return v

@app.get('/api/config')
def config():
    return {'demo':DEMO,'auth_configured':bool(os.getenv('SUPABASE_URL') and os.getenv('SUPABASE_ANON_KEY')),'withdrawal_configured':bool(os.getenv('SUPABASE_SERVICE_ROLE_KEY')),'pipeline_connected':False,'max_files':20,'max_mb':20,'max_pages':30}

@app.get('/api/auth/me')
def me(u=Depends(user)): return u

@app.post('/api/auth/demo')
def demo(response: Response):
    if not DEMO: fail(404,'찾을 수 없습니다.')
    with db() as c:
        c.execute("DELETE FROM withdrawals WHERE user_id='demo-user' AND state='complete'")
    return session(response, {'id':'demo-user','name':'관리자','email':'admin@example.invalid'})

@app.post('/api/auth/login')
def login(data: Login, request: Request, response: Response):
    throttle('login-ip:'+request.client.host,20,900)
    throttle('login:'+data.email,5,900)
    try: result=supabase('token?grant_type=password',data.model_dump())
    except HTTPException as e:
        if e.status_code==400: fail(401,'이메일 또는 비밀번호가 올바르지 않습니다.')
        raise
    u=result.get('user',{})
    if not u.get('email_confirmed_at'): fail(401,'이메일 또는 비밀번호가 올바르지 않습니다.')
    with db() as c:
        c.execute('DELETE FROM limits WHERE key=?',('login:'+data.email,))
    return session(response, {'id':u['id'],'email':u['email'],'name':u.get('user_metadata',{}).get('name','담당자')})

@app.post('/api/auth/signup')
def signup(data: Signup, request: Request):
    throttle('signup:'+request.client.host,5,3600)
    supabase('signup',{'email':data.email,'password':data.password,'data':{'name':data.name}})
    # 약관 확정 전: 존재하지 않는 약관 동의 기록을 생성하지 않음.
    return {'message':'입력한 이메일로 안내를 보냈습니다.'}

@app.post('/api/auth/resend')
def resend(data: Email,request: Request):
    throttle('resend-ip:'+request.client.host,10,3600)
    throttle('resend:'+data.email,1,60)
    try: supabase('resend',{'type':'signup','email':data.email})
    except HTTPException as e:
        if e.status_code!=400: raise
    return {'message':'입력한 이메일로 안내를 보냈습니다.'}

class Verify(BaseModel):
    token_hash: str = Field(min_length=10,max_length=2048)

@app.post('/api/auth/verify')
def verify(data: Verify, request: Request):
    throttle('verify:'+request.client.host,10,600)
    supabase('verify',{'token_hash':data.token_hash,'type':'email'})
    return {'message':'이메일 확인을 완료했습니다. 로그인해 주세요.'}

@app.post('/api/auth/logout')
def logout(request: Request,response: Response):
    with db() as c:
        c.execute('DELETE FROM sessions WHERE hash=?',(hashlib.sha256(request.cookies.get(COOKIE,'').encode()).hexdigest(),))
    response.delete_cookie(COOKIE,path='/')
    return {'ok':True}

def finish_withdrawal(uid):
    """외부 삭제 실패 시 pending 유지. 재시도 중에도 로컬 접근은 이미 차단됨."""
    with db() as c:
        pending=c.execute("SELECT 1 FROM withdrawals WHERE user_id=? AND state='pending'",(uid,)).fetchone()
    if not pending: return True
    if not (DEMO and uid=='demo-user'):
        url,key=os.getenv('SUPABASE_URL'),os.getenv('SUPABASE_SERVICE_ROLE_KEY')
        if not url or not key: return False
        try:
            r=httpx.delete(url.rstrip('/')+'/auth/v1/admin/users/'+uid,headers={'apikey':key,'Authorization':'Bearer '+key},timeout=15)
        except httpx.HTTPError: return False
        if not r.is_success and r.status_code!=404: return False
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        row=c.execute('SELECT email FROM users WHERE id=?',(uid,)).fetchone()
        if row:
            c.execute('DELETE FROM consent WHERE email=?',(row['email'],))
            c.execute('DELETE FROM mail_delivery WHERE invite_id IN (SELECT id FROM invites WHERE email=?)',(row['email'],))
            c.execute('DELETE FROM invites WHERE email=?',(row['email'],))
        c.execute('DELETE FROM sessions WHERE user_id=?',(uid,))
        c.execute('DELETE FROM members WHERE user_id=?',(uid,))
        c.execute('DELETE FROM users WHERE id=?',(uid,))
        c.execute("UPDATE withdrawals SET state='complete' WHERE user_id=?",(uid,))
    return True

class Withdrawal(BaseModel):
    password: str = Field(default='',max_length=128)
    confirmation: Literal['탈퇴']

@app.post('/api/auth/withdraw')
def withdraw(data: Withdrawal,response: Response,u=Depends(user)):
    throttle('withdraw:'+u['id'],5,900)
    if not (DEMO and u['id']=='demo-user'):
        if not os.getenv('SUPABASE_SERVICE_ROLE_KEY'): fail(503,'회원 탈퇴 서비스 설정이 필요합니다.')
        result=supabase('token?grant_type=password',{'email':u['email'],'password':data.password})
        if result.get('user',{}).get('id')!=u['id']: fail(403,'비밀번호를 확인해 주세요.')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        last=c.execute("SELECT 1 FROM members m WHERE m.user_id=? AND m.role='admin' AND NOT EXISTS(SELECT 1 FROM members n WHERE n.job_id=m.job_id AND n.role='admin' AND n.user_id<>m.user_id) LIMIT 1",(u['id'],)).fetchone()
        if last: fail(409,'관리 중인 공고에 다른 관리자를 지정한 뒤 탈퇴해 주세요.')
        c.execute("INSERT INTO withdrawals VALUES(?,'pending',?)",(u['id'],time.time()))
        c.execute('DELETE FROM sessions WHERE user_id=?',(u['id'],))
        c.execute('DELETE FROM members WHERE user_id=?',(u['id'],))
        audit(c,u['id'],None,'account.withdraw',u['id'])
    complete=finish_withdrawal(u['id'])
    response.delete_cookie(COOKIE,path='/')
    response.status_code=200 if complete else 202
    return {'status':'complete' if complete else 'pending','message':'회원 탈퇴가 완료되었습니다.' if complete else '접근 권한을 해제했습니다. 인증 계정 삭제를 재시도 중입니다.'}

def close_due_jobs():
    # 입력 datetime-local은 한국 시간. 서버 OS 시간대에 의존하지 않음.
    now=datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%dT%H:%M')
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        rows=c.execute("SELECT id FROM jobs WHERE status='open' AND end<>'' AND end<=?",(now,)).fetchall()
        for row in rows:
            c.execute("UPDATE jobs SET status='closed',version=version+1 WHERE id=?",(row['id'],))
            audit(c,'system',row['id'],'job.auto_close','접수 마감 일시 경과')

def maintenance():
    close_due_jobs()
    with db() as c:
        pending=c.execute("SELECT user_id FROM withdrawals WHERE state='pending'").fetchall()
    for row in pending: finish_withdrawal(row['user_id'])

class JobInput(BaseModel):
    title: str = Field(min_length=1,max_length=150)
    role: str = Field(min_length=1,max_length=150)
    required: str = Field(default='',max_length=10000)
    preferred: str = Field(default='',max_length=10000)
    questions: str = Field(default='',max_length=10000)
    start: str = ''
    end: str = ''
    version: int = 1
    @field_validator('title','role')
    @classmethod
    def not_blank(cls,v):
        if not v.strip(): raise ValueError('필수 항목을 입력해 주세요.')
        return v.strip()
    @model_validator(mode='after')
    def dates(self):
        for v in (self.start,self.end):
            if v:
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}',v): raise ValueError('일시 형식을 확인해 주세요.')
                datetime.fromisoformat(v)
        if self.start and self.end and self.start>=self.end: raise ValueError('마감 일시는 시작 일시보다 늦어야 합니다.')
        return self

@app.get('/api/jobs')
def jobs(u=Depends(user)):
    close_due_jobs()
    with db() as c:
        rows=c.execute('SELECT j.*,m.role AS my_role FROM jobs j JOIN members m ON j.id=m.job_id WHERE m.user_id=? ORDER BY created DESC',(u['id'],)).fetchall()
    return [dict(r) for r in rows]

@app.post('/api/jobs')
def create_job(data: JobInput,u=Depends(user)):
    jid=str(uuid.uuid4())
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        if c.execute('SELECT 1 FROM withdrawals WHERE user_id=?',(u['id'],)).fetchone(): fail(401,'탈퇴 처리된 계정입니다.')
        c.execute('INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?)',(jid,data.title,data.role,data.required,data.preferred,data.questions,data.start,data.end,'draft',1,time.time()))
        c.execute('INSERT INTO members VALUES(?,?,?,?)',(jid,u['id'],'admin',1))
        audit(c,u['id'],jid,'job.create',jid)
    return {'id':jid}

@app.get('/api/jobs/{jid}')
def job(jid: str,u=Depends(user)):
    close_due_jobs()
    with db() as c:
        m=member(c,jid,u['id'])
        result=dict(c.execute('SELECT * FROM jobs WHERE id=?',(jid,)).fetchone())
    return {**result,'my_role':m['role'],'source_read':bool(m['source_read']),'criteria':None,'criteria_status':'awaiting_contract'}

@app.put('/api/jobs/{jid}')
def update_job(jid: str,data: JobInput,u=Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        member(c,jid,u['id'],True)
        cur=c.execute('UPDATE jobs SET title=?,role=?,required=?,preferred=?,questions=?,start=?,end=?,version=version+1 WHERE id=? AND version=?',(data.title,data.role,data.required,data.preferred,data.questions,data.start,data.end,jid,data.version))
        if not cur.rowcount: fail(409,'다른 담당자가 수정했습니다. 최신 내용을 불러온 뒤 다시 저장해 주세요.')
        audit(c,u['id'],jid,'job.update',jid)
    return {'ok':True}

class State(BaseModel):
    status: Literal['draft','open','closed']
    reason: str = Field(min_length=1,max_length=500)
    version: int

@app.post('/api/jobs/{jid}/state')
def change_state(jid: str,data: State,u=Depends(user)):
    allowed={'draft':{'open'},'open':{'closed'},'closed':{'open'}}
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        member(c,jid,u['id'],True)
        j=c.execute('SELECT * FROM jobs WHERE id=?',(jid,)).fetchone()
        if j['version']!=data.version: fail(409,'공고가 변경되었습니다. 새로고침해 주세요.')
        if data.status not in allowed[j['status']]: fail(400,'허용되지 않은 상태 변경입니다.')
        if data.status=='open' and j['end'] and j['end']<=datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%dT%H:%M'):
            fail(409,'마감 일시를 연장한 뒤 공고를 시작해 주세요.')
        c.execute('UPDATE jobs SET status=?,version=version+1 WHERE id=?',(data.status,jid))
        audit(c,u['id'],jid,'job.state:'+data.status,data.reason.strip())
    return {'ok':True}

@app.get('/api/jobs/{jid}/members')
def members(jid: str,u=Depends(user)):
    with db() as c:
        member(c,jid,u['id'],True)
        rows=c.execute('SELECT u.id,u.name,u.email,m.role,m.source_read FROM members m JOIN users u ON m.user_id=u.id WHERE m.job_id=?',(jid,)).fetchall()
        invitations=c.execute('SELECT i.id,i.email,i.role,i.expires,i.state,COALESCE(d.status,\'copy_link\') AS delivery FROM invites i LEFT JOIN mail_delivery d ON d.invite_id=i.id WHERE i.job_id=? ORDER BY i.created DESC',(jid,)).fetchall()
    return {'members':[dict(x) for x in rows],'invites':[{**dict(x),'state':'expired' if x['state']=='pending' and x['expires']<time.time() else x['state']} for x in invitations]}

class Invite(Email):
    role: Literal['admin','reviewer']='reviewer'

def new_invite(c,jid,email,role):
    iid,token=str(uuid.uuid4()),secrets.token_urlsafe(32)
    c.execute('INSERT INTO invites VALUES(?,?,?,?,?,?,?,?)',(iid,jid,email,role,hashlib.sha256(token.encode()).hexdigest(),time.time()+72*3600,'pending',time.time()))
    return {'id':iid,'link':ORIGIN+'/invite#token='+token,'delivery':'copy_link'}

def send_invite(result,email):
    status=deliver_invitation(email,result['link'],demo=DEMO)
    with db() as c:
        c.execute('INSERT OR REPLACE INTO mail_delivery VALUES(?,?,?)',(result['id'],status,time.time()))
    result['delivery']=status
    return result

@app.post('/api/jobs/{jid}/invites')
def invite(jid: str,data: Invite,u=Depends(user)):
    throttle('invite:'+u['id'],20,3600)
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        member(c,jid,u['id'],True)
        if c.execute('SELECT 1 FROM members m JOIN users u ON m.user_id=u.id WHERE m.job_id=? AND u.email=?',(jid,data.email)).fetchone(): fail(409,'이미 배정된 담당자입니다.')
        if c.execute("SELECT 1 FROM invites WHERE job_id=? AND email=? AND state='pending' AND expires>?",(jid,data.email,time.time())).fetchone(): fail(409,'대기 중인 초대가 있습니다. 재발급해 주세요.')
        result=new_invite(c,jid,data.email,data.role)
        audit(c,u['id'],jid,'invite.create',result['id'])
    return send_invite(result,data.email)

@app.post('/api/jobs/{jid}/invites/{iid}/{action}')
def invite_action(jid: str,iid: str,action: Literal['cancel','resend'],u=Depends(user)):
    throttle('invite:'+u['id'],20,3600)
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        member(c,jid,u['id'],True)
        row=c.execute('SELECT * FROM invites WHERE id=? AND job_id=?',(iid,jid)).fetchone()
        if not row: fail(404,'초대를 찾을 수 없습니다.')
        if row['state']!='pending': fail(409,'이미 처리된 초대입니다.')
        c.execute("UPDATE invites SET state='cancelled' WHERE id=?",(iid,))
        audit(c,u['id'],jid,'invite.'+action,iid)
        result=new_invite(c,jid,row['email'],row['role']) if action=='resend' else {'ok':True}
    return send_invite(result,row['email']) if action=='resend' else result

class Token(BaseModel):
    token: str = Field(min_length=10,max_length=2048)

@app.post('/api/invites/accept')
def accept(data: Token,u=Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        if c.execute('SELECT 1 FROM withdrawals WHERE user_id=?',(u['id'],)).fetchone(): fail(401,'탈퇴 처리된 계정입니다.')
        row=c.execute("SELECT * FROM invites WHERE token_hash=? AND state='pending' AND expires>?",(hashlib.sha256(data.token.encode()).hexdigest(),time.time())).fetchone()
        if not row: fail(400,'초대가 만료되었거나 취소되었습니다.')
        if row['email']!=u['email']: fail(403,'초대받은 이메일로 로그인해 주세요.')
        c.execute('INSERT OR IGNORE INTO members VALUES(?,?,?,?)',(row['job_id'],u['id'],row['role'],int(row['role']=='admin')))
        c.execute("UPDATE invites SET state='accepted' WHERE id=?",(row['id'],))
        audit(c,u['id'],row['job_id'],'invite.accept',row['id'])
    return {'job_id':row['job_id']}

class MemberEdit(BaseModel):
    role: Literal['admin','reviewer']
    source_read: bool
    reason: str = Field(min_length=1,max_length=500)

@app.put('/api/jobs/{jid}/members/{uid}')
def edit_member(jid: str,uid: str,data: MemberEdit,u=Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        member(c,jid,u['id'],True)
        if uid==u['id']: fail(400,'본인 권한은 직접 변경할 수 없습니다.')
        target=member(c,jid,uid)
        if target['role']=='admin' and data.role!='admin' and c.execute("SELECT count(*) FROM members WHERE job_id=? AND role='admin'",(jid,)).fetchone()[0]<=1: fail(400,'마지막 관리자는 유지해야 합니다.')
        c.execute('UPDATE members SET role=?,source_read=? WHERE job_id=? AND user_id=?',(data.role,int(data.source_read),jid,uid))
        audit(c,u['id'],jid,'member.update',json.dumps({'target':uid,'before':dict(target),'after':data.model_dump()},ensure_ascii=False))
    return {'ok':True}

@app.post('/api/jobs/{jid}/members/{uid}/remove')
def remove_member(jid: str,uid: str,data: MemberEdit,u=Depends(user)):
    with db() as c:
        c.execute('BEGIN IMMEDIATE')
        member(c,jid,u['id'],True)
        if uid==u['id']: fail(400,'본인은 직접 제외할 수 없습니다.')
        target=member(c,jid,uid)
        if target['role']=='admin' and c.execute("SELECT count(*) FROM members WHERE job_id=? AND role='admin'",(jid,)).fetchone()[0]<=1: fail(400,'마지막 관리자는 유지해야 합니다.')
        c.execute('DELETE FROM members WHERE job_id=? AND user_id=?',(jid,uid))
        audit(c,u['id'],jid,'member.remove',uid+':'+data.reason)
    return {'ok':True}

def cipher():
    key=os.getenv('OPAL_FILE_KEY')
    if not key and DEMO:
        path=ROOT/'demo.key'
        if not path.exists(): path.write_bytes(Fernet.generate_key())
        key=path.read_bytes()
    if not key: fail(503,'문서 암호화 키 설정이 필요합니다.')
    return Fernet(key)

def inspect_pdf(content,filename):
    if not filename.lower().endswith('.pdf') or not content.startswith(b'%PDF-'): fail(400,'PDF 형식만 지원합니다.')
    try:
        reader=PdfReader(io.BytesIO(content),strict=True)
        if reader.is_encrypted: fail(400,'암호화된 PDF입니다. 암호를 해제한 파일을 올려 주세요.')
        pages=len(reader.pages)
        if not 1<=pages<=30: fail(400,'PDF는 1~30페이지까지 지원합니다.')
        root=reader.trailer['/Root']
        # 능동 콘텐츠 및 첨부를 보수적으로 거부. 악성코드 완전 탐지는 별도 샌드박스 필요.
        for marker in (b'/JavaScript',b'/JS',b'/Launch',b'/EmbeddedFile',b'/OpenAction',b'/AA',b'/XFA'):
            if marker in content: fail(400,'실행 동작 또는 첨부가 있는 PDF는 지원하지 않습니다.')
        if '/OpenAction' in root or '/AA' in root: fail(400,'자동 동작이 있는 PDF입니다.')
        text=''.join(page.extract_text() or '' for page in reader.pages)
        if len(text.strip())<10: fail(400,'OCR이 필요한 문서입니다. 텍스트 PDF를 올려 주세요.')
        return pages
    except HTTPException: raise
    except Exception: fail(400,'PDF 구조를 읽을 수 없습니다. 파일을 확인해 주세요.')

@app.get('/api/jobs/{jid}/documents')
def documents(jid: str,u=Depends(user)):
    with db() as c:
        member(c,jid,u['id'],True)
        rows=c.execute('SELECT * FROM documents WHERE job_id=? ORDER BY created DESC',(jid,)).fetchall()
    return [{**dict(r),'status':'ready'} for r in rows]

@app.post('/api/jobs/{jid}/documents')
def upload(jid: str,file: UploadFile=File(...),u=Depends(user)):
    close_due_jobs()
    with db() as c:
        member(c,jid,u['id'],True)
        if c.execute('SELECT status FROM jobs WHERE id=?',(jid,)).fetchone()[0]=='closed': fail(409,'종료된 공고에는 업로드할 수 없습니다.')
    throttle('upload:'+u['id'],60,3600)
    raw=file.file.read(20*1024*1024+1)
    if len(raw)>20*1024*1024: fail(413,'파일당 20MB까지 지원합니다.')
    name=(file.filename or 'document.pdf').replace('\\','/').split('/')[-1][:200]
    pages=inspect_pdf(raw,name)
    digest=hashlib.sha256(raw).hexdigest()
    doc_id,aid,cid=(str(uuid.uuid4()) for _ in range(3))
    encrypted=cipher().encrypt(raw)
    directory=ROOT/'documents'; directory.mkdir(exist_ok=True)
    path=directory/(doc_id+'.enc')
    try:
        with db() as c:
            c.execute('BEGIN IMMEDIATE')
            member(c,jid,u['id'],True)
            if c.execute('SELECT status FROM jobs WHERE id=?',(jid,)).fetchone()[0]=='closed': fail(409,'종료된 공고에는 업로드할 수 없습니다.')
            if c.execute('SELECT 1 FROM documents WHERE job_id=? AND hash=?',(jid,digest)).fetchone(): fail(409,'같은 공고에 이미 등록된 파일입니다.')
            count=c.execute("SELECT MAX(n) FROM (SELECT COALESCE(MAX(CAST(substr(alias,3) AS INTEGER)),0) n FROM documents WHERE job_id=? UNION ALL SELECT COALESCE(MAX(CAST(substr(alias,3) AS INTEGER)),0) n FROM b_aliases WHERE job_id=?)",(jid,jid)).fetchone()[0]+1
            alias=f'O-{count:03d}'
            path.write_bytes(encrypted)
            c.execute('INSERT INTO documents VALUES(?,?,?,?,?,?,?,?,?,?)',(doc_id,jid,aid,cid,alias,name,digest,pages,len(raw),time.time()))
            audit(c,u['id'],jid,'document.upload',doc_id)
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return {'id':doc_id,'application_id':aid,'candidate_id':cid,'alias':alias,'name':name,'pages':pages,'status':'ready'}

@app.get('/api/jobs/{jid}/runs')
def runs(jid: str,u=Depends(user)):
    with db() as c: member(c,jid,u['id'])
    return {'connected':False,'items':[],'reason':'분석 서버 연결 대기'}

class RunInput(BaseModel):
    application_ids: list[str] = Field(min_length=1,max_length=20)
    criteria_version: str

@app.post('/api/jobs/{jid}/runs')
def run(jid: str,data: RunInput,u=Depends(user)):
    with db() as c: member(c,jid,u['id'],True)
    fail(503,'분석 서버와 평가 기준 연결이 필요합니다.')

@app.get('/api/notifications')
def notifications(u=Depends(user)):
    with db() as c:
        rows=c.execute("SELECT i.id,j.title,i.expires FROM invites i JOIN jobs j ON i.job_id=j.id WHERE i.email=? AND i.state='pending' AND i.expires>?",(u['email'],time.time())).fetchall()
    return [{'id':r['id'],'text':r['title']+' 공고 초대 대기','hint':'전달받은 초대 링크에서 수락해 주세요.'} for r in rows]

# 파트 B(지원자·결과·검토) API 연결. 구현은 backend/results.py. 프런트 화면 라우트보다 먼저 등록.
from .results import build_router as build_results_router
app.include_router(build_results_router(db=db,user=user,member=member,fail=fail,audit=audit,throttle=throttle,demo=lambda: DEMO))
# 기관 관리: 기관 API + 공고 API 기관 검사 미들웨어. 구현은 backend/tenants.py.
from .tenants import install_tenants
install_tenants(app,db=db,user=user,fail=fail,audit=audit,throttle=throttle,demo=lambda: DEMO,origin=ORIGIN,cookie=COOKIE)

from .internal_service import build_router as build_internal_router
app.include_router(build_internal_router(db=db,user=user,member=member,fail=fail))
from .job_ontology import build_router as build_job_ontology_router
app.include_router(build_job_ontology_router(db=db,user=user,member=member,fail=fail,audit=audit,cipher=cipher,inspect_pdf=inspect_pdf,demo=lambda:DEMO))

# competency.py의 초기 P1 검토 API는 보관만 한다. 새 결과는 results.py의
# competency-results/sources로 제공하며, P1 테이블을 읽는 라우터는 등록하지 않는다.

# 빌드한 React 화면과 API를 같은 출처로 제공. 개발 Vite 프록시 없이도 미리보기 가능.
DIST = Path(__file__).resolve().parents[1] / 'dist'
if (DIST / 'assets').is_dir():
    app.mount('/assets',StaticFiles(directory=DIST/'assets'),name='assets')

@app.get('/{path:path}')
def frontend(path: str):
    if path == 'opal-profile.svg' and (DIST/path).is_file():
        return FileResponse(DIST/path,media_type='image/svg+xml')
    if path.startswith('api/') or not (DIST/'index.html').is_file():
        fail(404,'페이지를 찾을 수 없습니다.')
    response=FileResponse(DIST/'index.html')
    response.headers['Content-Security-Policy']="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    return response
