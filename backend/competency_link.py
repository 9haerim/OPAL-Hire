"""파트 B: 역량 분석 결과(AI 미검토 제안)를 웹 지원자에 연결하고 인용을 검증한다.

- 역량 평가 기준·프롬프트·검토 저장은 해림(competency.py) 담당. 이 모듈은 '연결과 검증'만 한다.
- 결과 파일(내부팀 형식, R001.json …)의 job_id는 평가 서버 공고 ID(또는 'local-test-' + 공고 ID)이고,
  candidate_id·document_id·run_id는 내부 평가 API(bundle)와 같은 값이다. 웹 공고는 evaluation-link로 찾는다.
- 인용 문장은 결과 파일의 글자를 쓰지 않고, 지금 내부 API bundle에서 표시 승인된 구절(display_quote)을 가져온다.
  근거가 없어졌거나 승인이 풀렸거나 수행 주체가 바뀌면 그 항목의 인용·서술을 내리고 '오래된 결과'로 표시한다.
- 서류 총점·순위에 합산하지 않는다. null은 점수 없음(0점 아님).

결과 위치: OPAL_COMPETENCY_RESULTS_DIR(서버 전용 폴더). 개발 모드에서 설정이 없으면 합성 시연 12명
(internal_dev/competency_demo12)을 '저장된 시연 데이터'로 쓴다. 실제 지원자 결과는 Git·공유 zip에 넣지 않는다.
"""
import hashlib
import json
import os
import re
from pathlib import Path

AXES = (
    ('problem_solving', '문제해결'),
    ('collaboration', '협업'),
    ('communication', '의사소통'),
    ('responsibility', '책임 있는 업무 수행'),
    ('learning', '학습·적응'),
)
AXIS_IDS = tuple(a for a, _ in AXES)
STATUSES = ('EVALUABLE', 'INSUFFICIENT', 'INTERPRETATION_REQUIRED', 'PROCESSING_REQUIRED')
DEMO_DIR = Path(__file__).resolve().parent / 'internal_dev' / 'competency_demo12'
SAFE_ID = re.compile(r'[A-Za-z0-9_.:@-]{1,120}')

# 실제로 한 행동이 아니라 각오·지원 동기·가정·일반론으로 읽히는 문장(내부 표시가 performed여도 담당자 확인 필요).
PLAN_LIKE = re.compile(
    r'(겠습니다|싶습니다|싶어|싶은|지원했습니다|생각합니다|강점입니다|가깝습니다|해야\s?합니다|갖춰야|'
    r'수\s?있습니다$|수\s?있습니다\.$|면\s[^.]*(줄어듭니다|쉬워집니다|도움이 됩니다|수 있습니다))'
)

_cache = {}


def results_dir(demo: bool):
    d = os.getenv('OPAL_COMPETENCY_RESULTS_DIR')
    if d:
        return Path(d), 'file'
    if demo:
        return DEMO_DIR, 'stored_demo'
    return None, None


def _valid(d):
    """형식 검사. 맞지 않는 파일은 화면에 쓰지 않는다(조용히 건너뜀)."""
    try:
        if not all(SAFE_ID.fullmatch(str(d.get(k, ''))) for k in ('job_id', 'candidate_id', 'document_id', 'run_id')):
            return False
        items = d['items']
        if sorted(i['axis_id'] for i in items) != sorted(AXIS_IDS):
            return False
        for i in items:
            if i['status'] not in STATUSES:
                return False
            lv = i.get('level')
            if (i['status'] == 'EVALUABLE') != (lv in (1, 2, 3)):
                return False
            if not isinstance(i.get('citations', []), list):
                return False
        return True
    except (KeyError, TypeError, AttributeError):
        return False


def load_results(posting_id: str, demo: bool):
    """{candidate_id: result}. 공고 ID가 맞는 파일만. 폴더 변경 시각으로 캐시."""
    folder, source = results_dir(demo)
    if not folder or not posting_id or not folder.is_dir():
        return {}, source
    stamp = max((p.stat().st_mtime for p in folder.glob('*.json')), default=0)
    key = (str(folder), posting_id)
    hit = _cache.get(key)
    if hit and hit[0] == stamp:
        return hit[1], source
    out = {}
    for p in sorted(folder.glob('*.json')):
        try:
            d = json.loads(p.read_text(encoding='utf-8'))
        except (OSError, ValueError):
            continue
        if not isinstance(d, dict) or not _valid(d):
            continue
        if d['job_id'] not in (posting_id, 'local-test-' + posting_id):
            continue
        out[d['candidate_id']] = {**d, '_result_id': result_id(d)}
    _cache[key] = (stamp, out)
    return out, source


def result_id(d) -> str:
    """결과 버전 ID: 결과 파일 내용 전체(정렬한 JSON)의 SHA-256. 공백·줄바꿈만 달라지면 같고, 내용이 하나라도 바뀌면 달라진다.
    source_hash는 분석 '입력' 기준이라 인용만 뺀 수정본(output_revision)에서도 그대로일 수 있어, 교체 여부는 이 값으로 판단한다.
    역량 검토(해림)는 저장할 때 이 값을 함께 남기고, 지금 값과 다르면 이전 판정을 이력으로 두고 다시 확인하게 한다."""
    body = {k: v for k, v in d.items() if not k.startswith('_')}
    raw = json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(',', ':'))
    return 'cr-' + hashlib.sha256(raw.encode('utf-8')).hexdigest()


def plan_like(quote: str) -> bool:
    return bool(PLAN_LIKE.search((quote or '').strip()))


def usable(ev) -> bool:
    """역량 인용으로 쓸 수 있는 근거: 표시 승인 + 본인 + 실제 수행 + 추가 확인 불필요."""
    return bool(ev) and ev.get('display_status') == 'APPROVED' and ev.get('actor') == 'self' \
        and ev.get('action_status') == 'performed' and not ev.get('needs_review')


def verify(result, evidence, reg, show_levels=True):
    """결과 파일 + 지금 bundle 근거 → 화면용. 결과 파일의 인용 글자·근거 ID를 그대로 믿지 않는다."""
    evmap = {e['evidence_id']: e for e in evidence}
    run_changed = result.get('run_id') != reg.get('run_id') or result.get('document_id') != reg.get('document_id')
    names = dict(AXES)
    order = {a: n for n, a in enumerate(AXIS_IDS)}
    items = []
    for it in sorted(result['items'], key=lambda i: order[i['axis_id']]):
        cites, broken, flags = [], [], []
        for c in it.get('citations', []):
            ev = evmap.get(c.get('evidence_id'))
            if run_changed or not usable(ev) or c.get('quote') != ev.get('display_quote'):
                broken.append(c.get('evidence_id'))
                continue
            plan = plan_like(ev['display_quote'])
            cites.append({'evidence_id': ev['evidence_id'], 'quote': ev['display_quote'], 'unit': ev.get('unit'),
                          'plan_like': plan})
        if any(c['plan_like'] for c in cites):
            flags.append('PLAN_OR_MOTIVATION')
        ids = [c['evidence_id'] for c in cites]
        if len(ids) != len(set(ids)):
            flags.append('DUPLICATE_CITATION')
        stale = run_changed or bool(broken)
        level = it.get('level') if (show_levels and not stale) else None
        items.append({
            'axis_id': it['axis_id'], 'axis_name': names[it['axis_id']], 'status': it['status'],
            'level': level, 'stale': stale, 'broken_citations': len(broken),
            # 근거가 달라지면 인용과 그 인용에서 나온 서술(action·reason)을 내린다(해림 설계: 파생 문구 반환 중단)
            'citations': [] if stale else cites,
            'action': '' if stale else it.get('action', ''),
            'reason': '' if stale else it.get('reason', ''),
            'missing': '' if stale else it.get('missing', ''), 'question': '' if stale else it.get('question', ''),
            'review_flags': flags,
            'needs_review': it['status'] != 'EVALUABLE' or stale or bool(flags),
        })
    # 같은 인용 묶음을 여러 역량에 그대로 쓴 경우(각 역량의 행동을 따로 설명해야 함)
    seen = {}
    for i in items:
        key = tuple(sorted(c['evidence_id'] for c in i['citations']))
        if key and key in seen:
            for j in (i, seen[key]):
                if 'SAME_CITATIONS_AS_OTHER_AXIS' not in j['review_flags']:
                    j['review_flags'].append('SAME_CITATIONS_AS_OTHER_AXIS')
                    j['needs_review'] = True
        seen.setdefault(key, i)
    return {
        'result_id': result.get('_result_id') or result_id(result),
        'stale': run_changed or any(i['stale'] for i in items),
        'run_changed': run_changed,
        'items': items,
        'meta': {k: result.get(k) for k in ('criteria_version', 'prompt_version', 'output_revision', 'model', 'coverage', 'created', 'source_hash')},
    }


def runner_input(link, reg, evidence, criteria_version='competency-draft-1'):
    """해림 competency_runner 입력 형식(승인된 sources). 표시 승인된 구절만 넣는다.
    protected·display_approved는 내부 bundle의 display_status=APPROVED(보호 처리 후 표시 승인)에서 옮긴다."""
    posting = link.get('posting_id') or ''
    return {
        'job_id': posting, 'application_id': f"{posting}-{reg['candidate_id']}", 'candidate_id': reg['candidate_id'],
        'document_id': reg['document_id'], 'run_id': reg['run_id'], 'criteria_version': criteria_version,
        'sources': [{
            'evidence_id': e['evidence_id'], 'quote': e['display_quote'], 'protected': True, 'display_approved': True,
            'actor': e.get('actor'), 'action_status': e.get('action_status'), 'scope': e.get('scope'),
            'needs_review': bool(e.get('needs_review')), 'unit': e.get('unit'),
        } for e in evidence if e.get('display_status') == 'APPROVED' and e.get('display_quote')],
    }
