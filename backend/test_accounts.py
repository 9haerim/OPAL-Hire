from backend.test_app import client, reset, create, other
from backend import app as a
from backend import mail
from fastapi.testclient import TestClient
import httpx
import pytest


def test_signup_verify_no_fake_consent(client,monkeypatch):
    calls=[]
    monkeypatch.setattr(a,'supabase',lambda path,data:calls.append((path,data)) or {})
    assert client.post('/api/auth/signup',json={'email':'new@example.invalid','name':' 새 이름 ','password':'abcdefgh12'}).status_code==200
    assert calls[0][0]=='signup'
    assert calls[0][1]['data']['name']=='새 이름'
    assert client.post('/api/auth/verify',json={'token_hash':'test-token-hash'}).status_code==200
    assert calls[-1]==('verify',{'token_hash':'test-token-hash','type':'email'})
    with a.db() as c: assert c.execute('SELECT count(*) FROM consent').fetchone()[0]==0
    assert client.post('/api/auth/signup',json={'email':'x@example.invalid','name':' ','password':'abcdefgh12'}).status_code==422


def test_invite_mail_failure_resend_cancel(client,monkeypatch):
    jid=create(client)
    calls=[]
    def deliver(email,link,**kw):
        calls.append((email,link)); return 'failed' if len(calls)==1 else 'sent'
    monkeypatch.setattr(a,'deliver_invitation',deliver)
    first=client.post(f'/api/jobs/{jid}/invites',json={'email':'other@example.invalid'}).json()
    assert first['delivery']=='failed'
    second=client.post(f'/api/jobs/{jid}/invites/{first["id"]}/resend').json()
    assert second['delivery']=='sent'
    assert first['link']!=second['link']
    o=other()
    assert o.post('/api/invites/accept',json={'token':first['link'].split('token=')[1]}).status_code==400
    rows=client.get(f'/api/jobs/{jid}/members').json()['invites']
    assert {x['delivery'] for x in rows}=={'failed','sent'}
    assert client.post(f'/api/jobs/{jid}/invites/{second["id"]}/cancel').status_code==200
    assert o.post('/api/invites/accept',json={'token':second['link'].split('token=')[1]}).status_code==400


def smtp_env(monkeypatch):
    for k,v in {'OPAL_SMTP_HOST':'smtp.example.invalid','OPAL_SMTP_PORT':'587','OPAL_SMTP_USER':'sender','OPAL_SMTP_PASSWORD':'secret','OPAL_MAIL_FROM':'sender@example.invalid','OPAL_SMTP_SECURITY':'starttls'}.items():
        monkeypatch.setenv(k,v)


def test_smtp_encryption_and_no_demo_delivery(monkeypatch):
    smtp_env(monkeypatch)
    events=[]
    class SMTP:
        def __init__(self,*args,**kwargs): events.append('connect')
        def __enter__(self): return self
        def __exit__(self,*args): pass
        def ehlo(self): pass
        def starttls(self,context): events.append('tls')
        def login(self,*args): events.append('login')
        def send_message(self,message):
            assert message['To']=='invitee@example.invalid'
            assert '#token=secret-token' in message.get_content()
            events.append('send'); return {}
    monkeypatch.setattr(mail.smtplib,'SMTP',SMTP)
    assert mail.deliver_invitation('invitee@example.invalid','https://example.invalid/invite#token=secret-token')=='sent'
    assert events==['connect','tls','login','send']
    events.clear()
    assert mail.deliver_invitation('invitee@example.invalid','x',demo=True)=='copy_link'
    assert events==[]
    monkeypatch.setenv('OPAL_SMTP_SECURITY','none')
    assert mail.deliver_invitation('invitee@example.invalid','x')=='failed'
    monkeypatch.delenv('OPAL_SMTP_PASSWORD')
    assert mail.deliver_invitation('invitee@example.invalid','x')=='not_configured'


def test_withdraw_last_admin_block_and_revoke(client):
    jid=create(client)
    o=other()
    assert client.post('/api/auth/withdraw',json={'confirmation':'탈퇴'}).status_code==409
    with a.db() as c: c.execute('INSERT INTO members VALUES(?,?,?,?)',(jid,'other','admin',1))
    token=client.cookies.get(a.COOKIE)
    assert client.post('/api/auth/withdraw',json={'confirmation':'탈퇴'}).json()['status']=='complete'
    client.cookies.set(a.COOKIE,token)
    assert client.get('/api/auth/me').status_code==401
    assert client.post('/api/jobs',json={'title':'x','role':'y'}).status_code==401
    assert o.get('/api/jobs/'+jid).status_code==200
    with a.db() as c:
        assert not c.execute("SELECT 1 FROM users WHERE id='demo-user'").fetchone()
        assert not c.execute("SELECT 1 FROM members WHERE user_id='demo-user'").fetchone()


def test_remote_withdraw_pending_retries(client,monkeypatch):
    o=other()
    monkeypatch.setattr(a,'DEMO',False)
    monkeypatch.setenv('SUPABASE_URL','https://example.invalid')
    monkeypatch.setenv('SUPABASE_SERVICE_ROLE_KEY','test-server-key')
    monkeypatch.setattr(a,'supabase',lambda *args:{'user':{'id':'wrong'}})
    assert o.post('/api/auth/withdraw',json={'confirmation':'탈퇴','password':'wrong'}).status_code==403
    assert o.get('/api/auth/me').status_code==200
    monkeypatch.setattr(a,'supabase',lambda *args:{'user':{'id':'other'}})
    def offline(*args,**kwargs): raise httpx.ConnectError('offline')
    monkeypatch.setattr(a.httpx,'delete',offline)
    r=o.post('/api/auth/withdraw',json={'confirmation':'탈퇴','password':'correct'})
    assert r.status_code==202 and r.json()['status']=='pending'
    assert o.get('/api/auth/me').status_code==401
    assert o.post('/api/auth/login',json={'email':'other@example.invalid','password':'correct'}).status_code!=200
    calls=[]
    def deleted(url,**kwargs):
        calls.append(url)
        assert kwargs['headers']['Authorization']=='Bearer test-server-key'
        return httpx.Response(404)
    monkeypatch.setattr(a.httpx,'delete',deleted)
    a.maintenance()
    with a.db() as c:
        assert c.execute("SELECT state FROM withdrawals WHERE user_id='other'").fetchone()[0]=='complete'
        assert not c.execute("SELECT 1 FROM users WHERE id='other'").fetchone()
    assert calls==['https://example.invalid/auth/v1/admin/users/other']


def test_deadline_closes_once_and_reopens_after_extension(client):
    jid=create(client)
    with a.db() as c:
        c.execute("UPDATE jobs SET end='2000-01-01T00:00',status='open' WHERE id=?",(jid,))
    first=client.get('/api/jobs/'+jid).json()
    assert first['status']=='closed' and first['version']==2
    assert client.get('/api/jobs/'+jid).json()['version']==2
    assert client.post(f'/api/jobs/{jid}/state',json={'status':'open','reason':'연장','version':2}).status_code==409
    assert client.put('/api/jobs/'+jid,json={'title':'연장','role':'사무','end':'2099-12-31T23:59','version':2}).status_code==200
    assert client.post(f'/api/jobs/{jid}/state',json={'status':'open','reason':'연장','version':3}).status_code==200
    assert client.get('/api/jobs/'+jid).json()['status']=='open'
    with a.db() as c:
        assert c.execute("SELECT count(*) FROM audits WHERE action='job.auto_close'").fetchone()[0]==1
