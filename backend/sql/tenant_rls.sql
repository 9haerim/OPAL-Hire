-- OPAL Hire 기관별 데이터 분리(기관 관리 기능명세서 1장 DB 검사, SEC-T02): 운영 Postgres(Supabase) RLS 초안.
-- 데모 SQLite에는 RLS가 없어 backend/tenants.py 미들웨어가 같은 규칙을 강제한다.
-- 웹 백엔드는 요청마다 트랜잭션 시작 시 서버가 확인한 값을 설정한다(브라우저 값 아님):
--   SET LOCAL app.user_id   = '<로그인 계정 ID>';
--   SET LOCAL app.tenant_id = '<서버에 저장된 현재 작업 기관 ID>';
-- 우회 경로 점검: 웹 백엔드는 테이블 소유자·service_role이 아닌 일반 역할(opal_app)로 접속해야 RLS가 적용된다.
-- 운영자 기능(개설 심사·이용 상태)은 별도 역할(opal_ops)로 tenants·tenant_applications만 접근한다.

-- 1) 하위 데이터에 같은 기관 귀속(1장 하위 데이터)
ALTER TABLE jobs          ADD COLUMN IF NOT EXISTS tenant_id text;
ALTER TABLE members       ADD COLUMN IF NOT EXISTS tenant_id text;
ALTER TABLE documents     ADD COLUMN IF NOT EXISTS tenant_id text;
ALTER TABLE b_events      ADD COLUMN IF NOT EXISTS tenant_id text;   -- (기존 tenant_id는 평가 서버 기관 ID → eval_tenant_id로 이름 변경 필요)
ALTER TABLE b_assessments ADD COLUMN IF NOT EXISTS tenant_id text;
UPDATE jobs j SET tenant_id = tj.tenant_id FROM tenant_jobs tj WHERE tj.job_id = j.id;
UPDATE members m   SET tenant_id = j.tenant_id FROM jobs j WHERE j.id = m.job_id;
UPDATE documents d SET tenant_id = j.tenant_id FROM jobs j WHERE j.id = d.job_id;
UPDATE b_assessments s SET tenant_id = j.tenant_id FROM jobs j WHERE j.id = s.job_id;
-- 기존 공고 이전(5장)이 끝난 뒤:
-- ALTER TABLE jobs ALTER COLUMN tenant_id SET NOT NULL;

-- 2) 현재 요청이 그 기관 데이터에 접근할 수 있는지: 선택 기관 일치 + 활성 기관 + (소속 또는 유효 외부 담당)
CREATE OR REPLACE FUNCTION app_can_tenant(target text, job text DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT target = current_setting('app.tenant_id', true)
     AND EXISTS (SELECT 1 FROM tenants t WHERE t.tenant_id = target AND t.status = 'active')
     AND (EXISTS (SELECT 1 FROM tenant_members m WHERE m.tenant_id = target AND m.user_id = current_setting('app.user_id', true))
          OR (job IS NOT NULL AND EXISTS (SELECT 1 FROM job_guests g WHERE g.job_id = job AND g.tenant_id = target
                                          AND g.user_id = current_setting('app.user_id', true)
                                          AND g.access_until > extract(epoch FROM now()))));
$$;

-- 3) 정책
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;  ALTER TABLE jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON jobs USING (app_can_tenant(tenant_id, id)) WITH CHECK (app_can_tenant(tenant_id, id));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['members','documents','b_events','b_assessments'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (app_can_tenant(tenant_id, job_id)) WITH CHECK (app_can_tenant(tenant_id, job_id))', t);
  END LOOP;
END $$;

-- 4) 기관 구성원 표: 본인 행 또는 같은 기관(기관 관리자 화면)
ALTER TABLE tenant_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_members_read ON tenant_members FOR SELECT
  USING (user_id = current_setting('app.user_id', true) OR app_can_tenant(tenant_id));
