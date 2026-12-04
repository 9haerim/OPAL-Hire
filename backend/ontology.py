"""소개 > 온톨로지 탭 데이터 API.

backend/ontology_data/ontology.json  : 소개 화면에 보이는 온톨로지. 팀 확정본 NCS_Office_Team(5).owl 변환(2026-12-03 확정).
backend/ontology_data/example_ncs_draft.json : 팀 시트 2026-11-15 OWL 초안을 변환한 예시. 개발 모드에서만 제공.

데이터 형식(화면이 기대하는 형식)
{
  "version": "문자열", "source": "출처 설명", "status": "awaiting" | "draft" | "approved",
  "updated": "YYYY-MM-DD" | null,
  "node_types":     [{"id", "label", "color", "desc", "example"}],
  "relation_types": [{"id", "label", "desc", "tree": "down" | "up" | null}],
      # tree: 계층 보기·지식 지도에 쓰는 관계. down = source가 부모, up = target이 부모
  "nodes": [{"id", "label", "type", "code"?, "definition"?, "aliases"?: []}],
  "edges": [{"source", "target", "type"}],
  "standards": [{"label", "desc"}]
}
지원자 정보는 들어가지 않는다(직무 표준 개념만). 그래서 로그인 없이 볼 수 있다.

OWL → 이 형식 변환: python -m backend.ontology_owl 입력.owl 출력.json
"""
import json
from pathlib import Path

from fastapi import APIRouter

DATA_DIR = Path(__file__).resolve().parent / 'ontology_data'
OFFICIAL = DATA_DIR / 'ontology.json'
EXAMPLE = DATA_DIR / 'example_ncs_draft.json'
REQUIRED = ('node_types', 'relation_types', 'nodes', 'edges')


def check(data):
    """형식 오류 목록. 빈 목록이면 통과."""
    errors = [f'{k} 없음' for k in REQUIRED if not isinstance(data.get(k), list)]
    if errors:
        return errors
    if data.get('status') not in ('awaiting', 'draft', 'approved'):
        errors.append('status 값 오류')
    types = {t.get('id') for t in data['node_types']}
    rels = {t.get('id') for t in data['relation_types']}
    ids = set()
    for n in data['nodes']:
        if not n.get('id') or not n.get('label'):
            errors.append('id·label 없는 노드')
        elif n['id'] in ids:
            errors.append(f'중복 노드 {n["id"]}')
        ids.add(n.get('id'))
        if n.get('type') not in types:
            errors.append(f'{n.get("id")}: 정의되지 않은 유형 {n.get("type")}')
    for e in data['edges']:
        if e.get('source') not in ids or e.get('target') not in ids:
            errors.append(f'끊긴 관계 {e.get("source")}→{e.get("target")}')
        if e.get('type') not in rels:
            errors.append(f'정의되지 않은 관계 {e.get("type")}')
    for r in data['relation_types']:
        if r.get('tree') not in (None, 'down', 'up'):
            errors.append(f'{r.get("id")}: tree 값 오류')
    return errors[:20]


def load(path):
    data = json.loads(path.read_text(encoding='utf-8'))
    errors = check(data)
    if errors:
        raise ValueError('; '.join(errors))
    return data


def build_ontology_router(*, demo, fail):
    # results.build_router()의 '/api' 라우터 안에 포함된다 → GET /api/ontology
    router = APIRouter()

    @router.get('/ontology')
    def ontology(example: bool = False):
        if example:
            if not demo():
                fail(404, '찾을 수 없습니다.')
            path = EXAMPLE
        else:
            path = OFFICIAL
        try:
            data = load(path)
        except (OSError, ValueError) as e:
            fail(500, '온톨로지 데이터 형식 오류: ' + str(e)[:300])
        return {**data, 'is_example': example, 'example_available': bool(demo()) and EXAMPLE.is_file()}

    return router
