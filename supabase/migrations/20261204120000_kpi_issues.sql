-- ddl-brand: 브랜드 KPI 탭 '문제 해결' 기록 (문제 하나씩 등록·상태 관리)
-- 다시 실행해도 안전함. 기존 표·뷰·정책은 바꾸지 않음. 행을 넣거나 지우지 않음.
-- 되돌리기: DROP VIEW public.kpi_issues; DROP TABLE notion.kpi_issues;

CREATE TABLE IF NOT EXISTS notion.kpi_issues (
  notion_page_id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notion_url          text,
  created_time        timestamptz NOT NULL DEFAULT now(),
  last_edited_time    timestamptz NOT NULL DEFAULT now(),
  synced_at           timestamptz DEFAULT now(),
  deleted_at          timestamptz,
  files_storage       jsonb,
  properties          jsonb NOT NULL DEFAULT '{}'::jsonb,
  "문제"              text,
  "브랜드"            text,
  "월"                text,
  "상태"              text DEFAULT '미해결',
  "상세"              text,
  "원인"              text,
  "해결"              text,
  "담당"              text,
  "마감_start"        text,
  "마감_end"          text,
  "마감_is_datetime"  boolean DEFAULT false,
  "해결일_start"      text,
  "해결일_end"        text,
  "해결일_is_datetime" boolean DEFAULT false,
  "로컬id"            text
);

COMMENT ON TABLE notion.kpi_issues IS 'ddl-brand KPI 탭 문제 해결 기록. 상태: 미해결·진행 중·해결.';
COMMENT ON COLUMN notion.kpi_issues.deleted_at IS
  'Set by the brand API instead of DELETE. NULL means the row is still visible.';

CREATE INDEX IF NOT EXISTS kpi_issues_edited_idx
  ON notion.kpi_issues (last_edited_time) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS kpi_issues_brand_idx
  ON notion.kpi_issues ("브랜드") WHERE deleted_at IS NULL;
ALTER TABLE notion.kpi_issues REPLICA IDENTITY FULL;

-- API: notion 스키마는 노출하지 않고 public security_invoker 뷰를 service_role로
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE notion.kpi_issues TO service_role;
CREATE OR REPLACE VIEW public.kpi_issues WITH (security_invoker = true) AS SELECT * FROM notion.kpi_issues;
COMMENT ON VIEW public.kpi_issues IS
  'ddl-brand service_role view. security_invoker so RLS still applies. Do not grant to anon.';
REVOKE ALL ON TABLE public.kpi_issues FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.kpi_issues TO service_role;

-- Realtime: 관리자 토큰은 전부, 브랜드 공유 토큰은 그 브랜드만
ALTER TABLE notion.kpi_issues ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE notion.kpi_issues TO brand_realtime;
DROP POLICY IF EXISTS brand_realtime_select ON notion.kpi_issues;
CREATE POLICY brand_realtime_select ON notion.kpi_issues
  FOR SELECT TO brand_realtime
  USING (COALESCE(auth.jwt() ->> 'brand_scope', '') = 'all' OR "브랜드" = COALESCE(auth.jwt() ->> 'brand_name', ''));
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND schemaname = 'notion' AND tablename = 'kpi_issues') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE notion.kpi_issues;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
