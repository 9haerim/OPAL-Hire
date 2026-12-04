"""Read-only demo preflight against the real HTTP API; never substitutes stored data."""
import argparse
from .internal_client import HttpClient


def check(client):
    health = client.health()
    if any(health.get(k) != v for k, v in {
        'status': 'ok', 'service_version': '0.4.1', 'contract_version': '0.4.0'
    }.items()):
        raise ValueError('서비스 0.4.1 / 계약 0.4.0이 필요합니다.')
    tenant, posting = 'tenant-demo-keis', 'KEIS202603'
    listing = client.candidates(tenant)
    if listing.get('tenant_id') != tenant or listing.get('posting_id') != posting:
        raise ValueError('시연 기관·공고가 일치하지 않습니다.')
    rows = listing['candidates']
    expected = {f'R{i:03}' for i in range(1, 13)}
    if len(rows) != 12 or {r['candidate_id'] for r in rows} != expected:
        raise ValueError('R001~R012가 각각 한 번씩 등록되어야 합니다.')
    config = client.scoring_config(tenant)
    if not config.get('rubric') or not config.get('scoring_model'):
        raise ValueError('채점 기준표 응답을 확인해 주세요.')
    requests = []
    for row in rows:
        cid, run = row['candidate_id'], row['run_id']
        bundle = client.bundle(tenant, run, cid)
        evaluations = bundle.get('evaluation', [])
        if len(evaluations) != 1:
            raise ValueError(f'{cid}: 평가 데이터가 없습니다.')
        scope = dict(tenant_id=tenant, posting_id=posting, candidate_id=cid,
                     run_id=run, document_id=row['document_id'])
        for result in (evaluations[0], client.evaluation(tenant, run, cid, [])):
            if any(result.get(k) != v for k, v in scope.items()):
                raise ValueError(f'{cid}: 상세·평가 ID가 목록과 다릅니다.')
        requests.append(dict(run_id=run, candidate_id=cid, events=[]))
    ranking = client.ranking(tenant, requests)
    ranked = ranking.get('rows', [])
    if len(ranked) != 12 or {r['candidate_id'] for r in ranked} != expected:
        raise ValueError('순위 응답의 지원자 목록이 다릅니다.')
    return {'candidates': 12, 'head': ranking.get('head'), 'versions': health}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', required=True)
    args = parser.parse_args()
    try:
        result = check(HttpClient(args.url, timeout=10))
    except Exception as exc:
        parser.exit(1, f'연결 점검 실패: {exc}\n')
    print(f"실제 HTTP 연결 점검 통과: {result['candidates']}명 / {result['head']}")
    print('빈 이력으로 계산한 연결 점검입니다. 웹 DB 판정 저장·복원 검증은 별도입니다.')


if __name__ == '__main__':
    main()
