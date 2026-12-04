"""OWL(RDF/XML) → 소개 > 온톨로지 탭 데이터(JSON) 변환기.

사용: python -m backend.ontology_owl 입력.owl 출력.json [--status draft] [--source "설명"]

팀 시트 기반 OWL(NCS 사무행정)의 구조를 기준으로 작성:
- NamedIndividual의 rdf:type → 노드 유형, rdfs:label → 이름, ncsCode·definition·criterionNumber → 부가 정보
- 개체 사이 ObjectProperty(hasElement 등) → 관계
- owl:Class 범위 계층(Scope-*, v5부터): rdfs:seeAlso로 가리키는 개체에 클래스 id·이름·설명을 붙이고(node.owl_class),
  클래스 수·계층 구성은 data.owl에 요약한다. 클래스 계층(subClassOf)은 개체 관계와 같은 구조라 관계를 새로 만들지 않는다.
내부팀 OWL의 클래스·관계 이름이 바뀌면 아래 TYPES·RELATIONS 표만 고치면 된다.
"""
import argparse
import json
import xml.etree.ElementTree as ET
from datetime import date

NS = {'rdf': 'http://www.w3.org/1999/02/22-rdf-syntax-ns#', 'rdfs': 'http://www.w3.org/2000/01/rdf-schema#',
      'owl': 'http://www.w3.org/2002/07/owl#'}
RDF = '{%s}' % NS['rdf']

# OWL 클래스 → (화면 유형 id, 이름, 색, 설명, 예)
TYPES = {
    'Classification': ('classification', 'NCS 분류', '#8E9AA6', '대·중·소·세분류로 이어지는 직무 분류', '세분류 사무행정'),
    'Unit': ('unit', '능력단위', '#E0A458', '직무를 이루는 일의 큰 단위', '문서 작성, 회의 운영'),
    'UnitElement': ('element', '능력단위요소', '#5DADE2', '능력단위를 이루는 구체적인 일', '문서 작성 계획하기'),
    'PerformanceCriterion': ('criterion', '수행준거', '#9B8FE8', '그 일을 해냈다고 볼 수 있는 기준', '요청된 업무 사항을 파악할 수 있다'),
    'Knowledge': ('knowledge', '지식', '#4FC3A1', '그 일에 필요한 앎', '부서의 업무 분장 내용'),
    'Skill': ('skill', '기술', '#F28C8C', '그 일에 필요한 할 줄 앎', '요구사항 분석 능력'),
    'Attitude': ('attitude', '태도', '#C9A0DC', '그 일에 필요한 마음가짐', '일정 계획을 준수하려는 자세'),
    'BasicArea': ('area', '직업기초능력 영역', '#F2C14E', '직무와 상관없이 공통으로 필요한 능력 영역', '의사소통능력'),
    'BasicCompetency': ('basic', '직업기초능력 하위능력', '#7FB3D5', '기초능력 영역을 이루는 세부 능력', '경청 능력'),
}
# OWL 관계 → (화면 관계 id, 이름, 설명, 계층 방향)
RELATIONS = {
    'hasSubcategory': ('subcategory', '하위 분류', '분류 → 더 작은 분류', 'down'),
    'hasUnit': ('unit_of', '능력단위 포함', '세분류 → 능력단위', 'down'),
    'hasElement': ('element_of', '구성 요소', '능력단위 → 능력단위요소', 'down'),
    'hasCriterion': ('criterion_of', '수행준거', '능력단위요소 → 해냈다고 볼 기준', 'down'),
    'hasKnowledge': ('needs_knowledge', '필요 지식', '능력단위요소 → 필요한 지식', 'down'),
    'hasSkill': ('needs_skill', '필요 기술', '능력단위요소 → 필요한 기술', 'down'),
    'hasAttitude': ('needs_attitude', '필요 태도', '능력단위요소 → 필요한 태도', 'down'),
    'inArea': ('in_area', '소속 영역', '하위능력 → 직업기초능력 영역', 'up'),
}


def short(uri):
    return uri.split('#')[-1] if uri else uri


def owl_classes(root):
    """owl:Class 목록 → ({개체 id: 클래스 정보}, 요약)."""
    classes = root.findall('owl:Class', NS)
    by_ind, parents, record, scope, groups = {}, {}, 0, 0, 0
    for c in classes:
        cid = short(c.get(RDF + 'about'))
        sub = c.find('rdfs:subClassOf', NS)
        parent = short(sub.get(RDF + 'resource')) if sub is not None else None
        parents[cid] = parent
        see = c.find('rdfs:seeAlso', NS)
        if parent == 'RecordType' or cid == 'RecordType':
            record += 1
        elif see is not None:
            scope += 1
            info = {'id': cid, 'label': (c.findtext('rdfs:label', namespaces=NS) or cid).strip()}
            comment = (c.findtext('rdfs:comment', namespaces=NS) or '').strip()
            if comment:
                info['comment'] = comment
            if parent:
                info['parent'] = parent
            by_ind[short(see.get(RDF + 'resource'))] = info
        else:
            groups += 1
    depth = 0
    for cid in parents:
        d, cur, seen = 0, cid, set()
        while parents.get(cur) and cur not in seen:
            seen.add(cur)
            cur, d = parents[cur], d + 1
        depth = max(depth, d)
    summary = {'classes': len(classes), 'record_type_classes': record, 'scope_classes': scope,
               'relation_group_classes': groups, 'max_depth': depth}
    return by_ind, summary


def convert(path, status='draft', source=None):
    root = ET.parse(path).getroot()
    onto = root.find('owl:Ontology', NS)
    title = onto.findtext('rdfs:label', namespaces=NS) if onto is not None else None
    comment = onto.findtext('rdfs:comment', namespaces=NS) if onto is not None else None
    class_of, class_summary = owl_classes(root)
    nodes, edges, used_types, used_rels = [], [], set(), set()
    for ind in root.findall('owl:NamedIndividual', NS):
        nid = short(ind.get(RDF + 'about'))
        t = ind.find('rdf:type', NS)
        owl_type = short(t.get(RDF + 'resource')) if t is not None else None
        if owl_type not in TYPES:
            continue
        node = {'id': nid, 'label': (ind.findtext('rdfs:label', namespaces=NS) or nid).strip(), 'type': TYPES[owl_type][0]}
        for child in ind:
            tag = child.tag.split('}')[1]
            text = (child.text or '').strip()
            if tag == 'ncsCode' and text:
                node['code'] = text
            elif tag == 'criterionNumber' and text:
                node['code'] = text
            elif tag == 'definition' and text:
                node['definition'] = text
            elif tag in RELATIONS and child.get(RDF + 'resource'):
                edges.append({'source': nid, 'target': short(child.get(RDF + 'resource')), 'type': RELATIONS[tag][0]})
                used_rels.add(tag)
        if nid in class_of:
            node['owl_class'] = class_of[nid]
        nodes.append(node)
        used_types.add(owl_type)
    ids = {n['id'] for n in nodes}
    edges = [e for e in edges if e['source'] in ids and e['target'] in ids]
    return {
        'version': date.today().isoformat(),
        'source': source or (title or 'OWL'),
        'status': status,
        'updated': date.today().isoformat(),
        'node_types': [{'id': v[0], 'label': v[1], 'color': v[2], 'desc': v[3], 'example': v[4]} for k, v in TYPES.items() if k in used_types],
        'relation_types': [{'id': v[0], 'label': v[1], 'desc': v[2], 'tree': v[3]} for k, v in RELATIONS.items() if k in used_rels],
        'nodes': nodes,
        'edges': edges,
        'standards': [{'label': 'NCS(국가직무능력표준)', 'desc': '능력단위·능력단위요소·수행준거·지식·기술·태도 구조와 코드를 NCS 표준에 맞춤'}],
        'owl': {
            'title': title, 'comment': (comment or '').split(' https://')[0].strip() or None,
            'individuals': len(root.findall('owl:NamedIndividual', NS)),
            'object_properties': len(root.findall('owl:ObjectProperty', NS)),
            'datatype_properties': len(root.findall('owl:DatatypeProperty', NS)),
            **class_summary,
        },
    }


if __name__ == '__main__':
    p = argparse.ArgumentParser(description='OWL을 온톨로지 탭 JSON으로 변환')
    p.add_argument('owl')
    p.add_argument('out')
    p.add_argument('--status', default='draft', choices=['draft', 'approved'])
    p.add_argument('--source')
    a = p.parse_args()
    data = convert(a.owl, a.status, a.source)
    from backend.ontology import check
    problems = check(data)
    if problems:
        raise SystemExit('형식 오류: ' + '; '.join(problems))
    with open(a.out, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    print(f'노드 {len(data["nodes"])}개 · 관계 {len(data["edges"])}개 → {a.out}')
