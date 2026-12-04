"""내부팀 전달용 실행기. 승인·보호 처리된 구절만 받으며 웹 DB에는 자동 등록하지 않는다."""
import argparse
import json
import time
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator

from .competency import Strict, VERSION, CRITERIA, digest, local_proposal, ModelOutput


class Source(Strict):
    evidence_id: str = Field(min_length=1, max_length=200)
    quote: str = Field(min_length=1, max_length=4000)
    protected: Literal[True]
    display_approved: Literal[True]
    actor: Literal['self', 'other', 'joint', 'organization', 'none', 'unknown']
    action_status: str = Field(min_length=1, max_length=80)
    scope: str = Field(min_length=1, max_length=100)
    needs_review: bool
    unit: str | None = None


class Input(Strict):
    job_id: str = Field(min_length=1, max_length=200)
    application_id: str = Field(min_length=1, max_length=200)
    candidate_id: str = Field(min_length=1, max_length=200)
    document_id: str = Field(min_length=1, max_length=200)
    run_id: str = Field(min_length=1, max_length=200)
    criteria_version: Literal['competency-draft-1']
    sources: list[Source] = Field(min_length=1, max_length=200)

    @model_validator(mode='after')
    def check(self):
        if len({s.evidence_id for s in self.sources}) != len(self.sources):
            raise ValueError('근거 ID 중복')
        if sum(len(s.quote) for s in self.sources) > 40000:
            raise ValueError('입력 범위 초과')
        return self


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--schema', action='store_true', help='모델을 호출하지 않고 입출력 스키마 저장')
    args = parser.parse_args()
    if args.output.exists(): parser.error('기존 파일은 덮어쓰지 않습니다. 새 출력 경로를 지정해 주세요.')
    if args.schema:
        result = {'criteria': CRITERIA, 'input': Input.model_json_schema(), 'model_output': ModelOutput.model_json_schema()}
    else:
        if not args.input: parser.error('--input이 필요합니다.')
        if args.input.stat().st_size > 512000: parser.error('입력 파일 크기 초과')
        data = Input.model_validate_json(args.input.read_text(encoding='utf-8-sig'))
        sources = [{'evidence_id': s.evidence_id, 'quote': s.quote, 'actor': s.actor,
                    'action_status': s.action_status, 'scope': s.scope,
                    'eligible': s.actor == 'self' and s.action_status == 'performed' and not s.needs_review}
                   for s in data.sources]
        items, model = local_proposal(sources)
        result = {**data.model_dump(exclude={'sources'}), 'criteria_version': VERSION,
                  'source_hash': digest(data.model_dump()), 'model': model, 'prompt_version': 'competency-prompt-1',
                  'coverage': 'APPROVED_EXCERPTS_ONLY', 'created': time.time(), 'items': items}
    with args.output.open('x', encoding='utf-8') as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
    print('파일 작성 완료. 참고용 AI 제안이며 담당자 검토와 실제 채용 활용 전 검증이 필요합니다.')


if __name__ == '__main__':
    main()
