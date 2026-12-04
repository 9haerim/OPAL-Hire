import io
import os
import tempfile
import hashlib
import time
import pytest

os.environ['OPAL_DATA_DIR']=tempfile.mkdtemp(prefix='opal-tests-')
os.environ['OPAL_MODE']='demo'
os.environ['OPAL_SECURE_COOKIE']='0'
os.environ['OPAL_ORIGIN']='http://testserver'
from fastapi.testclient import TestClient
from backend import app as a
# Exercise the same routes and PDF inspector as start-demo and the live server.
from backend import member_app  # noqa: F401
from pypdf import PdfWriter
from pypdf.generic import DictionaryObject,NameObject,DecodedStreamObject

@pytest.fixture(autouse=True)
def reset():
    with a.db() as c:
        for table in ('users','jobs','members','invites','documents','sessions','limits','audits','consent','withdrawals','mail_delivery'): c.execute('DELETE FROM '+table)

@pytest.fixture
def client():
    c=TestClient(a.app,headers={'origin':'http://testserver'})
    assert c.post('/api/auth/demo').status_code==200
    return c

def create(c):
    r=c.post('/api/jobs',json={'title':'사무직 채용','role':'사무행정'})
    assert r.status_code==200,r.text
    return r.json()['id']

def other():
    c=TestClient(a.app,headers={'origin':'http://testserver'})
    token='other-token'
    with a.db() as d:
        d.execute('INSERT INTO users VALUES(?,?,?)',('other','other@example.invalid','다른 담당자'))
        d.execute('INSERT INTO sessions VALUES(?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),'other',time.time()+1000))
    c.cookies.set(a.COOKIE,token)
    return c

def pdf(text='Applicant document sample text'):
    w=PdfWriter();p=w.add_blank_page(595,842)
    font=DictionaryObject({NameObject('/Type'):NameObject('/Font'),NameObject('/Subtype'):NameObject('/Type1'),NameObject('/BaseFont'):NameObject('/Helvetica')})
    p[NameObject('/Resources')]=DictionaryObject({NameObject('/Font'):DictionaryObject({NameObject('/F1'):w._add_object(font)})})
    stream=DecodedStreamObject();stream.set_data(f'BT /F1 12 Tf 50 750 Td ({text}) Tj ET'.encode())
    p[NameObject('/Contents')]=w._add_object(stream)
    out=io.BytesIO();w.write(out);return out.getvalue()

def test_session_csrf_logout(client):
    assert client.get('/api/auth/me').status_code==200
    assert client.post('/api/jobs',json={'title':'x','role':'y'},headers={'origin':'https://evil.invalid'}).status_code==403
    cookie=client.cookies.get(a.COOKIE)
    assert client.post('/api/auth/logout').status_code==200
    client.cookies.set(a.COOKIE,cookie)
    assert client.get('/api/auth/me').status_code==401

def test_job_dates_conflict_access(client):
    assert client.post('/api/jobs',json={'title':'x','role':'y','start':'2026-12-20','end':'2026-12-10'}).status_code==422
    jid=create(client)
    assert client.get('/api/jobs/'+jid).json()['my_role']=='admin'
    body={'title':'변경','role':'행정','version':1}
    assert client.put('/api/jobs/'+jid,json=body).status_code==200
    assert client.put('/api/jobs/'+jid,json=body).status_code==409
    o=other()
    assert o.get('/api/jobs/'+jid).status_code==404
    assert o.get('/api/jobs/'+jid+'/documents').status_code==404
    assert o.get('/api/jobs').json()==[]

def test_invite_hash_email_once_and_permissions(client):
    jid=create(client);o=other()
    r=client.post('/api/jobs/'+jid+'/invites',json={'email':'other@example.invalid','role':'reviewer'})
    assert r.status_code==200,r.text
    token=r.json()['link'].split('token=')[1]
    with a.db() as c:
        assert c.execute('SELECT token_hash FROM invites').fetchone()[0]!=token
    assert client.post('/api/invites/accept',json={'token':token}).status_code==403
    assert o.post('/api/invites/accept',json={'token':token}).status_code==200
    assert o.post('/api/invites/accept',json={'token':token}).status_code==400
    assert o.get('/api/jobs/'+jid).json()['my_role']=='reviewer'
    assert o.get('/api/jobs/'+jid+'/members').status_code==403
    assert o.post('/api/jobs/'+jid+'/documents',files={'file':('resume.pdf',pdf(),'application/pdf')}).status_code==403
    payload={'role':'reviewer','source_read':False,'reason':'권한 변경'}
    versions={m['id']:m['revision'] for m in client.get('/api/jobs/'+jid+'/members').json()['members']}
    assert client.put('/api/jobs/'+jid+'/members/demo-user',json={**payload,'expected_revision':versions['demo-user']}).status_code==400
    assert client.post('/api/jobs/'+jid+'/members/other/remove',json={**payload,'expected_revision':versions['other']}).status_code==200
    assert o.get('/api/jobs/'+jid).status_code==404

def test_invite_resend_cancel_expiry(client):
    jid=create(client);o=other()
    r=client.post('/api/jobs/'+jid+'/invites',json={'email':'other@example.invalid'}).json()
    old=r['link'].split('token=')[1]
    r=client.post('/api/jobs/'+jid+'/invites/'+r['id']+'/resend').json()
    assert o.post('/api/invites/accept',json={'token':old}).status_code==400
    with a.db() as c: c.execute('UPDATE invites SET expires=0 WHERE id=?',(r['id'],))
    assert o.post('/api/invites/accept',json={'token':r['link'].split('token=')[1]}).status_code==400
    assert client.post('/api/jobs/'+jid+'/invites/'+r['id']+'/cancel').status_code==200

def test_pdf_storage_duplicate_closed(client):
    jid=create(client);raw=pdf()
    r=client.post('/api/jobs/'+jid+'/documents',files={'file':('resume.pdf',raw,'application/pdf')})
    assert r.status_code==200,r.text
    doc=r.json();saved=(a.ROOT/'documents'/(doc['id']+'.enc')).read_bytes()
    assert not saved.startswith(b'%PDF')
    assert a.cipher().decrypt(saved)==raw
    assert client.post('/api/jobs/'+jid+'/documents',files={'file':('copy.pdf',raw)}).status_code==409
    assert len(client.get('/api/jobs/'+jid+'/documents').json())==1
    assert client.post('/api/jobs/'+jid+'/state',json={'status':'closed','reason':'종료','version':1}).status_code==400
    assert client.post('/api/jobs/'+jid+'/state',json={'status':'open','reason':'시작','version':1}).status_code==200
    assert client.post('/api/jobs/'+jid+'/state',json={'status':'closed','reason':'종료','version':2}).status_code==200
    assert client.post('/api/jobs/'+jid+'/documents',files={'file':('new.pdf',pdf('Another applicant document'))}).status_code==409

def active_pdf():
    from pypdf import PdfReader
    writer=PdfWriter()
    writer.append(PdfReader(io.BytesIO(pdf())))
    writer.add_js('app.alert("test");')
    output=io.BytesIO();writer.write(output)
    return output.getvalue()


def test_pdf_text_token_is_not_executable(client):
    jid=create(client)
    assert client.post('/api/jobs/'+jid+'/documents',files={'file':('safe.pdf',pdf('JavaScript training note'))}).status_code==200


@pytest.mark.parametrize('name,content',[('x.exe',b'MZexec'),('x.pdf',b'not a pdf'),('x.pdf',active_pdf()),('x.pdf',b'%PDF-1.7 damaged')])
def test_bad_files(client,name,content):
    jid=create(client)
    assert client.post('/api/jobs/'+jid+'/documents',files={'file':(name,content)}).status_code==400
    assert client.get('/api/jobs/'+jid+'/documents').json()==[]

def test_encrypted_scanned_page_limit(client):
    jid=create(client)
    for count,encrypted in [(1,False),(31,False),(1,True)]:
        w=PdfWriter()
        for _ in range(count):w.add_blank_page(100,100)
        if encrypted:w.encrypt('secret')
        out=io.BytesIO();w.write(out)
        assert client.post('/api/jobs/'+jid+'/documents',files={'file':('x.pdf',out.getvalue())}).status_code==400

def test_pipeline_fails_closed(client):
    jid=create(client)
    assert client.get('/api/jobs/'+jid+'/runs').json()['connected'] is False
    assert client.post('/api/jobs/'+jid+'/runs',json={'application_ids':['a'],'criteria_version':'x'}).status_code==503

def test_production_demo_disabled(client,monkeypatch):
    monkeypatch.setattr(a,'DEMO',False)
    assert client.post('/api/auth/demo').status_code==404

def test_auth_confirmed_and_rate_limit(client,monkeypatch):
    monkeypatch.setattr(a,'supabase',lambda *args:{'user':{'id':'supa','email':'real@example.invalid','email_confirmed_at':'yes','user_metadata':{'name':'검수'}}})
    assert client.post('/api/auth/login',json={'email':'real@example.invalid','password':'x'}).status_code==200
    assert client.get('/api/auth/me').json()['id']=='supa'
    monkeypatch.setattr(a,'supabase',lambda *args:{'user':{'id':'supa','email':'real@example.invalid'}})
    for _ in range(5):assert client.post('/api/auth/login',json={'email':'real@example.invalid','password':'x'}).status_code==401
    assert client.post('/api/auth/login',json={'email':'real@example.invalid','password':'x'}).status_code==429
