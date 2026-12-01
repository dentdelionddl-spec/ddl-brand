-- 20261202120000_order_refunds.sql 되돌리기. 자동 실행 대상 아님: 필요할 때 SQL 편집기에서 직접 실행.
--
-- A) 아직 데이터가 없을 때 (완전히 지우기)
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables
             WHERE pubname = 'supabase_realtime' AND schemaname = 'notion' AND tablename = 'order_refunds') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE notion.order_refunds;
  END IF;
END $$;
DROP VIEW IF EXISTS public.order_refunds;
DROP VIEW IF EXISTS notion.order_refunds_recon;
DROP VIEW IF EXISTS notion.order_refunds_daily;
DROP TABLE IF EXISTS notion.order_refunds;  -- 정책·인덱스도 같이 지워짐
NOTIFY pgrst, 'reload schema';

-- B) 데이터가 들어간 뒤 (지우지 않고 사용 중지) — A 대신 아래만 실행
-- REVOKE ALL ON TABLE public.order_refunds FROM service_role;   -- 앱이 더 이상 읽고 쓰지 못함 (화면은 주문 기록 없이 예전처럼 동작)
-- DROP POLICY IF EXISTS brand_realtime_select ON notion.order_refunds;
-- ALTER PUBLICATION supabase_realtime DROP TABLE notion.order_refunds;
-- NOTIFY pgrst, 'reload schema';
