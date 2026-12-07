-- ddl-brand: 제품별 판매 기록 (매출·손익 탭 '제품별 판매')
-- 한 행 = 주문의 제품 한 줄. 쇼피파이 주문은 서버가 자동으로 넣고(출처 '쇼피파이'), 다른 채널은 직접 입력(출처 '직접').
-- 고객 이름·연락처·주소는 저장하지 않음. 다시 실행해도 안전함. 기존 표는 바꾸지 않음.
-- 되돌리기: DROP VIEW IF EXISTS ek_edit.sales_items; DROP VIEW public.sales_items; DROP TABLE notion.sales_items;

CREATE TABLE IF NOT EXISTS notion.sales_items (
  notion_page_id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notion_url          text,
  created_time        timestamptz NOT NULL DEFAULT now(),
  last_edited_time    timestamptz NOT NULL DEFAULT now(),
  synced_at           timestamptz DEFAULT now(),
  deleted_at          timestamptz,
  files_storage       jsonb,
  properties          jsonb NOT NULL DEFAULT '{}'::jsonb,
  "제품"              text,
  "옵션"              text,
  "브랜드"            text,
  "채널"              text,
  "날짜_start"        text,
  "날짜_end"          text,
  "날짜_is_datetime"  boolean DEFAULT false,
  "수량"              numeric DEFAULT 0,
  "금액"              numeric DEFAULT 0,
  "출처"              text DEFAULT '직접',
  "주문번호"          text,
  "외부id"            text,
  "로컬id"            text
);

COMMENT ON TABLE notion.sales_items IS 'ddl-brand 제품별 판매. 출처 쇼피파이 = 서버 자동(외부id = 쇼피파이 주문 품목 id), 직접 = 앱에서 입력. 금액은 할인 뺀 결제 금액(부가세 포함), 환불·취소 수량은 뺀 값.';

CREATE UNIQUE INDEX IF NOT EXISTS sales_items_ext_uidx ON notion.sales_items ("외부id") WHERE "외부id" IS NOT NULL;
CREATE INDEX IF NOT EXISTS sales_items_edited_idx ON notion.sales_items (last_edited_time) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS sales_items_brand_date_idx ON notion.sales_items ("브랜드", "날짜_start") WHERE deleted_at IS NULL;
ALTER TABLE notion.sales_items REPLICA IDENTITY FULL;

-- API: public security_invoker 뷰를 service_role로
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE notion.sales_items TO service_role;
CREATE OR REPLACE VIEW public.sales_items WITH (security_invoker = true) AS SELECT * FROM notion.sales_items;
COMMENT ON VIEW public.sales_items IS 'ddl-brand service_role view. security_invoker so RLS still applies. Do not grant to anon.';
REVOKE ALL ON TABLE public.sales_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.sales_items TO service_role;

-- Realtime: 관리자 토큰은 전부, 브랜드 공유 토큰은 그 브랜드만
ALTER TABLE notion.sales_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE notion.sales_items TO brand_realtime;
DROP POLICY IF EXISTS brand_realtime_select ON notion.sales_items;
CREATE POLICY brand_realtime_select ON notion.sales_items
  FOR SELECT TO brand_realtime
  USING (COALESCE(auth.jwt() ->> 'brand_scope', '') = 'all' OR "브랜드" = COALESCE(auth.jwt() ->> 'brand_name', ''));
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND schemaname = 'notion' AND tablename = 'sales_items') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE notion.sales_items;
  END IF;
END $$;

-- EK INT 연결 (ek_edit 스키마·ek_link 로그인이 있을 때만): 비비케이트·루엘 행만, 읽기·추가·수정
DO $$ BEGIN
  IF to_regnamespace('ek_edit') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ek_link') THEN
    EXECUTE 'CREATE OR REPLACE VIEW ek_edit.sales_items AS SELECT * FROM notion.sales_items WHERE ek_read.is_ek_brand("브랜드") WITH CASCADED CHECK OPTION';
    EXECUTE 'REVOKE ALL ON ek_edit.sales_items FROM PUBLIC, anon, authenticated';
    EXECUTE 'GRANT SELECT, INSERT, UPDATE ON ek_edit.sales_items TO ek_link';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
