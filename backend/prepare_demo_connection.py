"""실제 내부 API 목록에서 시연 대응 파일 생성. PDF·점수·판정 이력 생성 없음.

python -m backend.prepare_demo_connection --job-id WEB_JOB_ID --user-id WEB_ADMIN_ID --out PRIVATE_PATH
OPAL_INTERNAL_SERVICE_URL은 실행 환경에 설정. 앱/.env는 이 도구에서 읽지 않음.
"""
import argparse
import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

from .internal_service import ID, ServiceError, check_health, registrations, validate_demo_binding


def make_binding(job_id, user_ids, rows):
    if not ID.fullmatch(job_id) or not user_ids or any(not ID.fullmatch(uid) for uid in user_ids):
        raise ValueError('웹 공고·관리자 ID 형식을 확인해 주세요.')
    binding = {'tenant_id': 'tenant-demo-keis', 'posting_id': 'KEIS202603',
               'allowed_user_ids': sorted(set(user_ids)), 'documents': {}, 'demo_candidates': []}
    for index, row in enumerate(sorted(rows, key=lambda item: item['candidate_id']), 1):
        # 실행이 바뀌어도 웹 지원 ID는 유지. 실제 실행 변경은 대응 검증에서 차단.
        identity = json.dumps([job_id, binding['tenant_id'], binding['posting_id'],
                               row['candidate_id'], row['document_id']], ensure_ascii=True)
        binding['demo_candidates'].append({
            'application_id': str(uuid5(NAMESPACE_URL, 'opal-demo:' + identity)),
            'alias': f'D-{index:04d}',
            **{k: row[k] for k in ('candidate_id', 'document_id', 'run_id')},
        })
    validate_demo_binding(binding)
    return binding


def main():
    parser = argparse.ArgumentParser(description='실제 API의 합성 지원자 12건 연결 파일 생성')
    parser.add_argument('--job-id', required=True)
    parser.add_argument('--user-id', required=True, action='append')
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--merge-from', type=Path, help='다른 공고 설정을 보존할 기존 연결 파일')
    args = parser.parse_args()
    try:
        if args.out.exists():
            raise ValueError('출력 파일이 이미 있습니다. 새 파일명을 사용해 주세요.')
        config = {'jobs': {}}
        if args.merge_from:
            config = json.loads(args.merge_from.read_text(encoding='utf-8-sig'))
            if not isinstance(config.get('jobs'), dict):
                raise ValueError('기존 연결 파일 형식 오류')
        if args.job_id in config['jobs']:
            raise ValueError('이 공고는 이미 연결되어 있습니다. 기존 대응을 확인한 후 별도로 수정해 주세요.')
        check_health()
        scope = {'tenant_id': 'tenant-demo-keis', 'posting_id': 'KEIS202603'}
        config['jobs'][args.job_id] = make_binding(args.job_id, args.user_id, registrations(scope))
        # 배타적 생성으로 기존 서버 설정 덮어쓰기 방지.
        with args.out.open('x', encoding='utf-8') as handle:
            json.dump(config, handle, ensure_ascii=False, indent=2)
        print('시연 연결 12건 생성 완료. 웹 서버의 OPAL_INTERNAL_BINDINGS_FILE에 출력 경로를 설정해 주세요.')
    except (ServiceError, ValueError, OSError, KeyError, TypeError) as exc:
        parser.exit(1, f'연결 파일을 생성하지 못했습니다: {exc}\n')


if __name__ == '__main__':
    main()
