# OPAL Hire

개인정보 보호 처리와 직무 온톨로지 기반 근거 연결을 활용하는 채용 지원 웹 프로젝트입니다. 공고 관리, 지원서 업로드, 평가 결과·근거 조회, 담당자 검토, 공고 요건 OWL 생성 화면을 제공합니다.

## 공개 범위

이 저장소는 React·TypeScript 프런트엔드와 FastAPI 웹 백엔드의 공개용 소스입니다. 문서 추출·평가를 수행하는 내부 서비스, LLM 모델, 지원서 원본, 지원자별 분석·시연 결과, 운영 DB, 계정 및 접속 설정은 포함하지 않습니다. 원본 개발 저장소의 이력도 가져오지 않았습니다.

평가·역량 결과는 별도로 연결한 내부 서비스에서 받아야 합니다. 화면이 있다고 해서 신규 PDF의 분석이나 점수 산출이 자동으로 수행되지는 않습니다. 로컬 미리보기에서는 계정·공고·요건 입력 흐름을 확인할 수 있고, 평가 데이터가 필요한 화면은 연결 안내를 표시합니다.

## 로컬 실행

Node.js 22 이상과 Python 3.12 환경을 권장합니다. 저장소 폴더에서 실행하세요.

```powershell
npm.cmd ci
python -m venv .venv
.\.venv\Scripts\python -m pip install -r backend/requirements.txt
.\start-demo.cmd
```

http://localhost:8000 에서 로그인 → **개발 화면 미리보기**를 선택합니다. 개발 모드는 로컬 기능 확인용이며 외부에 노출하면 안 됩니다. 원본 지원서 대신 직접 만든 합성 문서를 사용하세요.

macOS/Linux에서는 의존성을 설치한 뒤 다음과 같이 실행할 수 있습니다.

```sh
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.txt
npm run build
OPAL_MODE=demo OPAL_SECURE_COOKIE=0 OPAL_ORIGIN=http://localhost:8000 .venv/bin/python -m uvicorn backend.member_app:app --host 127.0.0.1 --port 8000
```

## 연결 설정

`.env.example`을 `.env`로 복사하고 필요한 값을 설정한 뒤 웹 서버를 재시작합니다. 실제 키나 기관 연결 정보는 커밋하지 마세요.

| 기능 | 설정 |
| --- | --- |
| 운영 로그인 | Supabase URL·키 및 메일 설정 |
| 내부 평가 API | `OPAL_INTERNAL_SERVICE_URL` — 서비스 0.4.1 / 계약 0.4.0에 맞는 별도 서버 |
| 온톨로지 자동 추출 | `OPAL_ONTOLOGY_LLM_URL` — 로컬 OpenAI 호환 `/v1/chat/completions` 전체 주소, `OPAL_ONTOLOGY_LLM_MODEL` |
| 역량 자동 추출 | `OPAL_COMPETENCY_LLM_URL` — 로컬 OpenAI 호환 base URL, `OPAL_COMPETENCY_LLM_MODEL` |

웹 서버 관점의 loopback HTTP 모델 주소만 허용합니다. 원격 GPU 서버를 사용할 때는 별도로 안전한 로컬 포트 연결을 구성해야 합니다. 평가 API 서버와 모델 서버는 서로 다른 서비스입니다.

온톨로지는 모델 없이도 공고 원문 → 요건 직접 추가 → 개념 연결·검토 → 공고 관리자 승인 → OWL 다운로드가 가능합니다. 예시 기준과 운영 승인 기준은 구분됩니다.

## 구성 및 확인

- `src/`: 화면·공통 UI·프런트 테스트
- `backend/`: 인증·공고·기관·파일·검토·온톨로지·내부 API 연결
- `backend/ontology_data/`: 직무 개념 지도 데이터(지원자 데이터 없음)
- `backend/sql/`: 기관별 행 보안 설계 초안
- `.env.example`: 값이 비어 있는 설정 예시

```powershell
npm.cmd test
npm.cmd run build
.\.venv\Scripts\python -m pytest backend/test_job_ontology.py backend/test_ontology.py -q
```

## 현재 한계

SQLite와 개발용 인증 흐름을 포함한 연구·시연 단계의 프로젝트입니다. 운영 배포 전에는 인증·권한·기관 격리, 보관·삭제, 개인정보 처리 문서, 모델 검증 및 평가 정책을 별도로 검토해야 합니다. 결과는 담당자의 판단을 지원하며 자동 채용 결정을 의미하지 않습니다.

공개 소스 기준: 2026-12-04 개발 통합본 `614abce`. 공개 배포본에서는 비공개 시연 자료가 없을 때 연결 안내를 반환하도록 조정했습니다. 이용 허락 범위는 별도 라이선스 합의 전까지 임의로 부여하지 않습니다.
