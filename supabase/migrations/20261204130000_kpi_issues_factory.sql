-- ddl-brand: 문제 해결 기록에 '공장' 칸 추가 (어느 공장 문제인지)
-- 다시 실행해도 안전함. 행을 넣거나 지우지 않음.
-- 되돌리기: public.kpi_issues 뷰를 이전 칸 목록으로 다시 만들고 ALTER TABLE notion.kpi_issues DROP COLUMN "공장";

ALTER TABLE notion.kpi_issues ADD COLUMN IF NOT EXISTS "공장" text;

-- SELECT * 뷰는 만들 때 칸 목록이 고정되므로 새 칸이 보이게 다시 만듦
CREATE OR REPLACE VIEW public.kpi_issues WITH (security_invoker = true) AS SELECT * FROM notion.kpi_issues;
REVOKE ALL ON TABLE public.kpi_issues FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.kpi_issues TO service_role;

NOTIFY pgrst, 'reload schema';
