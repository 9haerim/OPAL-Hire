"""소개 > 온톨로지 탭 데이터 API 테스트."""
import json

from backend.test_app import client, reset
from backend import app as a
from backend import ontology as o
from backend import ontology_owl


def test_official_file_is_latest_team_owl(client):
    """소개 > 온톨로지: 팀 최신본(NCS_Office_Team 5) 변환 데이터. 개체 596·관계 587, OWL 클래스 710개 요약."""
    d = client.get('/api/ontology').json()
    assert d['is_example'] is False and d['status'] == 'approved' and o.check(d) == []
    assert len(d['nodes']) == 596 and len(d['edges']) == 587
    assert d['owl']['classes'] == 710 and d['owl']['scope_classes'] == 560 and d['owl']['individuals'] == 596
    pc = next(n for n in d['nodes'] if n['id'] == 'PC-001')
    assert pc['code'] == '1.1' and pc['owl_class']['id'] == 'Scope-PC-001'
    unit = next(n for n in d['nodes'] if n['id'] == 'CU-001')
    assert unit['owl_class']['comment'].startswith('문서 작성 범위')


def test_example_only_in_demo(client, monkeypatch):
    d = client.get('/api/ontology', params={'example': 'true'}).json()
    assert d['is_example'] is True and d['status'] == 'draft'
    assert len(d['nodes']) == 596 and o.check(d) == []
    assert all(n.get('code') for n in d['nodes'] if n['type'] == 'unit')
    monkeypatch.setattr(a, 'DEMO', False)
    assert client.get('/api/ontology', params={'example': 'true'}).status_code == 404
    assert client.get('/api/ontology').json()['example_available'] is False


def test_public_without_login():
    from fastapi.testclient import TestClient
    assert TestClient(a.app).get('/api/ontology').status_code == 200


def test_check_rejects_broken_data():
    bad = {'status': 'draft', 'node_types': [{'id': 'unit'}], 'relation_types': [{'id': 'r', 'tree': 'side'}],
           'nodes': [{'id': 'a', 'label': 'A', 'type': 'unit'}, {'id': 'a', 'label': 'B', 'type': 'x'}],
           'edges': [{'source': 'a', 'target': 'zz', 'type': 'q'}]}
    errors = ' '.join(o.check(bad))
    for word in ('중복', '정의되지 않은 유형', '끊긴 관계', '정의되지 않은 관계', 'tree'):
        assert word in errors


def test_owl_converter(tmp_path):
    owl = tmp_path / 'mini.owl'
    owl.write_text('''<?xml version="1.0"?>
<rdf:RDF xmlns:n="https://example.org/ncs-office#" xmlns:owl="http://www.w3.org/2002/07/owl#"
 xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#">
 <owl:NamedIndividual rdf:about="https://example.org/ncs-office#CU-1"><rdf:type rdf:resource="https://example.org/ncs-office#Unit"/>
  <rdfs:label>문서 작성</rdfs:label><n:ncsCode>0202030201</n:ncsCode><n:hasElement rdf:resource="https://example.org/ncs-office#CE-1"/></owl:NamedIndividual>
 <owl:NamedIndividual rdf:about="https://example.org/ncs-office#CE-1"><rdf:type rdf:resource="https://example.org/ncs-office#UnitElement"/>
  <rdfs:label>문서 작성 계획하기</rdfs:label><n:hasElement rdf:resource="https://example.org/ncs-office#NOPE"/></owl:NamedIndividual>
</rdf:RDF>''', encoding='utf-8')
    d = ontology_owl.convert(owl)
    assert [n['id'] for n in d['nodes']] == ['CU-1', 'CE-1']
    assert d['edges'] == [{'source': 'CU-1', 'target': 'CE-1', 'type': 'element_of'}]
    assert o.check(d) == []


def test_owl_converter_reads_scope_classes(tmp_path):
    owl = tmp_path / 'cls.owl'
    owl.write_text('''<?xml version="1.0"?>
<rdf:RDF xmlns:n="https://example.org/ncs-office#" xmlns:owl="http://www.w3.org/2002/07/owl#"
 xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#">
 <owl:Class rdf:about="https://example.org/ncs-office#Unit"><rdfs:label>능력단위</rdfs:label><rdfs:subClassOf rdf:resource="https://example.org/ncs-office#RecordType"/></owl:Class>
 <owl:Class rdf:about="https://example.org/ncs-office#Scope-NCS"><rdfs:label>NCS 직무분류 트리</rdfs:label></owl:Class>
 <owl:Class rdf:about="https://example.org/ncs-office#Scope-CU-1"><rdfs:label>문서 작성</rdfs:label><rdfs:comment>문서 작성 범위</rdfs:comment>
  <rdfs:seeAlso rdf:resource="https://example.org/ncs-office#CU-1"/><rdfs:subClassOf rdf:resource="https://example.org/ncs-office#Scope-NCS"/></owl:Class>
 <owl:NamedIndividual rdf:about="https://example.org/ncs-office#CU-1"><rdf:type rdf:resource="https://example.org/ncs-office#Unit"/><rdfs:label>문서 작성</rdfs:label></owl:NamedIndividual>
</rdf:RDF>''', encoding='utf-8')
    d = ontology_owl.convert(owl)
    assert d['nodes'][0]['owl_class'] == {'id': 'Scope-CU-1', 'label': '문서 작성', 'comment': '문서 작성 범위', 'parent': 'Scope-NCS'}
    assert d['owl']['classes'] == 3 and d['owl']['scope_classes'] == 1 and d['owl']['record_type_classes'] == 1
