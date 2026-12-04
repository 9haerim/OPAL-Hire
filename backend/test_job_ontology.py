import uuid
import json
import xml.etree.ElementTree as ET
from backend.test_app import client, reset, create, other
from backend import app as a
from backend import job_ontology as ont

def draft(client,jid):
    response=client.post(f'/api/jobs/{jid}/ontology',json={'text':'문서 관리 경험 필수. 회계 자격 우대.','request_id':str(uuid.uuid4())})
    assert response.status_code==200,response.text
    return response.json()

def test_review_approval_history_and_access(client):
    jid=create(client);d=draft(client,jid);base=f'/api/jobs/{jid}/ontology/{d["id"]}'
    payload={'revision':1,'reason':'원문 대조','kind':'REQUIRED','text':'문서 관리 경험','quote':'문서 관리 경험 필수.',
             'concept_id':d['catalog']['nodes'][0]['id'],'decision':'INCLUDE'}
    assert other().get(base).status_code==404
    assert client.post(base+'/approve',json={'revision':1,'reason':'확인'}).status_code==409
    assert client.post(base+'/items',json={**payload,'quote':'없는 문장'}).status_code==400
    assert client.post(base+'/items',json={**payload,'concept_id':'NO_SUCH_CONCEPT'}).status_code==400
    r=client.post(base+'/items',json=payload);assert r.status_code==200,r.text
    assert client.post(base+'/items',json=payload).status_code==409
    r=client.post(base+'/approve',json={'revision':2,'reason':'모두 검토'});assert r.status_code==200,r.text
    approved=r.json(); assert approved['status']=='APPROVED'
    xml=client.get(base+'/download');assert xml.status_code==200
    ET.fromstring(xml.content)
    assert ont.digest(xml.text)==approved['owl_hash']
    assert client.get(base).json()['status']=='APPROVED'
    assert client.post(base+'/items',json={**payload,'revision':3}).status_code==409
    history=client.get(base+'/history').json();assert len(history)==2
    assert history[0]['after']['revision']==2 and history[1]['before']['status']=='DRAFT'
    with a.db() as c:
        stored=c.execute('SELECT payload FROM ontology_drafts WHERE id=?',(d['id'],)).fetchone()[0]
        assert '문서 관리'.encode() not in stored

def test_idempotency_hold_and_reviewer(client):
    jid=create(client);body={'text':'공고 문서 관리','request_id':str(uuid.uuid4())};base=f'/api/jobs/{jid}/ontology'
    d=client.post(base,json=body).json()
    assert client.post(base,json=body).json()['id']==d['id']
    assert client.post(base,json={**body,'text':'다른 내용'}).status_code==409
    o=other()
    with a.db() as c:c.execute('INSERT INTO members VALUES(?,?,?,?)',(jid,'other','reviewer',0))
    assert o.post(base,json={**body,'request_id':str(uuid.uuid4())}).status_code==403
    assert o.post(base+'/'+d['id']+'/approve',json={'revision':1,'reason':'시도'}).status_code==403
    item={'revision':1,'reason':'검토 대기','kind':'UNKNOWN','text':'문서 관리','quote':'문서 관리','decision':'HOLD'}
    assert o.post(base+'/'+d['id']+'/items',json=item).status_code==200
    assert client.post(base+'/'+d['id']+'/approve',json={'revision':2,'reason':'시도'}).status_code==409

def test_unconfigured_model_keeps_draft(client,monkeypatch):
    jid=create(client);d=draft(client,jid);base=f'/api/jobs/{jid}/ontology/{d["id"]}'
    monkeypatch.delenv('OPAL_ONTOLOGY_LLM_URL',raising=False)
    assert client.post(base+'/extract',json={'revision':1,'reason':'추출'}).status_code==503
    assert client.get(base).json()['revision']==1

def test_model_quote_validation_and_pending(client,monkeypatch):
    jid=create(client);d=draft(client,jid);base=f'/api/jobs/{jid}/ontology/{d["id"]}'
    monkeypatch.setenv('OPAL_ONTOLOGY_LLM_URL','http://127.0.0.1:8001/v1/chat/completions')
    monkeypatch.setenv('OPAL_ONTOLOGY_LLM_MODEL','test-model')
    output={'items':[{'kind':'REQUIRED','text':'문서 관리','quote':'없는 문장'}]}
    class Response:
        def raise_for_status(self):pass
        def json(self):return {'choices':[{'message':{'content':json.dumps(output)}}]}
    class Client:
        def __init__(self,**kwargs):pass
        def __enter__(self):return self
        def __exit__(self,*args):pass
        def post(self,url,json):
            assert json['temperature']==0 and 'tools' not in json
            return Response()
    monkeypatch.setattr(ont.httpx,'Client',Client)
    assert client.post(base+'/extract',json={'revision':1,'reason':'추출'}).status_code==502
    assert client.get(base).json()['revision']==1
    output['items'][0]['quote']='문서 관리 경험 필수.'
    r=client.post(base+'/extract',json={'revision':1,'reason':'재시도'})
    assert r.status_code==200,r.text
    assert r.json()['items'][0]['decision']=='PENDING'
    assert r.json()['extraction']['model']=='test-model'
