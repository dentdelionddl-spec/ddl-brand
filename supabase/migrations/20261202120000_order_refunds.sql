-- ddl-brand: 주문 단위 취소·반품·교환 기록 (1단계: 기록·조회 전용)
-- Supabase SQL 편집기(프로젝트 ddl)에서 한 번 실행. 다시 실행해도 안전함.
-- notion.daily_sales와 기존 뷰·정책은 바꾸지 않음. 행을 넣거나 지우지 않음.
-- 되돌리기: supabase/rollbacks/20261202120000_order_refunds.rollback.sql (migrations 폴더에 두면 CLI가 마이그레이션으로 실행하므로 따로 둠)
--
-- 금액 = 순매출에서 빼는 금액(완료 = 쇼피파이 실제 환불액). 날짜 키는 주문일(KST).
-- 고객 이름·연락처·주소는 저장하지 않음.

CREATE TABLE IF NOT EXISTS notion.order_refunds (
  notion_page_id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notion_url          text,
  created_time        timestamptz NOT NULL DEFAULT now(),
  last_edited_time    timestamptz NOT NULL DEFAULT now(),
  synced_at           timestamptz DEFAULT now(),
  deleted_at          timestamptz,
  files_storage       jsonb,
  properties          jsonb NOT NULL DEFAULT '{}'::jsonb,
  "항목"              text,
  "브랜드"            text NOT NULL,
  "채널"              text NOT NULL DEFAULT '쇼피파이',
  "주문번호"          text NOT NULL,
  "반품번호"          text,
  "주문일_start"      text NOT NULL,
  "주문일_end"        text,
  "주문일_is_datetime" boolean DEFAULT false,
  "유형"              text NOT NULL,
  "상품금액"          numeric,
  "차감"              numeric DEFAULT 0,
  "금액"              numeric NOT NULL DEFAULT 0,
  "상태"              text NOT NULL DEFAULT '예정',
  "환불완료일_start"  text,
  "환불완료일_end"    text,
  "환불완료일_is_datetime" boolean DEFAULT false,
  "사유"              text,
  "품목"              text,
  "입력자"            text,
  "출처"              text,
  "로컬id"            text,
  CONSTRAINT order_refunds_type_chk   CHECK ("유형" IN ('주문취소','반품','교환')),
  CONSTRAINT order_refunds_state_chk  CHECK ("상태" IN ('예정','완료','철회')),
  CONSTRAINT order_refunds_amount_chk CHECK ("금액" >= 0),
  CONSTRAINT order_refunds_date_chk   CHECK ("주문일_start" ~ '^\d{4}-\d{2}-\d{2}$'),
  CONSTRAINT order_refunds_done_chk   CHECK ("상태" <> '완료' OR "환불완료일_start" IS NOT NULL)
);

COMMENT ON TABLE notion.order_refunds IS
  '주문 단위 취소·반품·교환. 금액=순매출에서 빼는 금액(완료=쇼피파이 실제 환불액). 날짜 키는 주문일(KST). 고객 이름·연락처·주소 저장 금지.';
COMMENT ON COLUMN notion.order_refunds.deleted_at IS
  'Set by the brand API instead of DELETE. NULL means the row is still visible.';

CREATE UNIQUE INDEX IF NOT EXISTS order_refunds_key_uidx
  ON notion.order_refunds ("브랜드", "채널", "주문번호", "유형", COALESCE("반품번호", ''))
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS order_refunds_brand_day_idx
  ON notion.order_refunds ("브랜드", "주문일_start") WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS order_refunds_edited_idx
  ON notion.order_refunds (last_edited_time) WHERE deleted_at IS NULL;
ALTER TABLE notion.order_refunds REPLICA IDENTITY FULL;

-- 일별 합계 (철회·삭제 제외)
CREATE OR REPLACE VIEW notion.order_refunds_daily WITH (security_invoker = true) AS
SELECT "브랜드", "채널", "주문일_start" AS "날짜_start",
       COALESCE(sum("금액") FILTER (WHERE "유형" = '주문취소'), 0) AS "주문취소",
       COALESCE(sum("금액") FILTER (WHERE "유형" = '반품'), 0)     AS "반품",
       COALESCE(sum("금액") FILTER (WHERE "유형" = '교환'), 0)     AS "교환",
       sum("금액")                                                 AS "취소환불",
       COALESCE(sum("금액") FILTER (WHERE "상태" = '완료'), 0)     AS "환불완료액",
       COALESCE(sum("금액") FILTER (WHERE "상태" = '예정'), 0)     AS "환불예정액",
       count(*)                                                    AS "건수",
       count(*) FILTER (WHERE "상태" = '예정' AND "금액" > 0)      AS "예정건수",
       COALESCE(bool_and("상태" = '완료') FILTER (WHERE "금액" > 0), true) AS "모두완료",
       string_agg("주문번호", ', ' ORDER BY "주문번호")            AS "주문목록"
FROM notion.order_refunds
WHERE deleted_at IS NULL AND "상태" <> '철회'
GROUP BY 1, 2, 3;

-- 일별 행 칸과 주문 합계 대조
CREATE OR REPLACE VIEW notion.order_refunds_recon WITH (security_invoker = true) AS
WITH d AS (
  SELECT notion_page_id, "브랜드", "채널", "날짜_start",
         COALESCE((properties->'주문취소'->>'number')::numeric, 0) AS c,
         COALESCE((properties->'반품'->>'number')::numeric, 0)     AS r,
         COALESCE((properties->'교환'->>'number')::numeric, 0)     AS x
  FROM notion.daily_sales WHERE deleted_at IS NULL
)
SELECT COALESCE(d."브랜드", o."브랜드") AS "브랜드",
       COALESCE(d."채널", o."채널")     AS "채널",
       COALESCE(d."날짜_start", o."날짜_start") AS "날짜_start",
       d.notion_page_id AS daily_id,
       d.c AS daily_주문취소, o."주문취소" AS order_주문취소,
       d.r AS daily_반품,     o."반품"     AS order_반품,
       d.x AS daily_교환,     o."교환"     AS order_교환,
       COALESCE(d.c,0) - COALESCE(o."주문취소",0) AS diff_주문취소,
       COALESCE(d.r,0) - COALESCE(o."반품",0)     AS diff_반품,
       COALESCE(d.x,0) - COALESCE(o."교환",0)     AS diff_교환
FROM d FULL JOIN notion.order_refunds_daily o
  ON o."브랜드" = d."브랜드" AND o."채널" = d."채널" AND o."날짜_start" = d."날짜_start"
WHERE o."브랜드" IS NOT NULL OR d.c <> 0 OR d.r <> 0 OR d.x <> 0;

-- API (cutover SQL과 같은 방식: notion 스키마는 노출하지 않고 public security_invoker 뷰를 service_role로)
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE notion.order_refunds TO service_role;
GRANT SELECT ON notion.order_refunds_daily, notion.order_refunds_recon TO service_role;
CREATE OR REPLACE VIEW public.order_refunds WITH (security_invoker = true) AS SELECT * FROM notion.order_refunds;
COMMENT ON VIEW public.order_refunds IS
  'ddl-brand service_role view. security_invoker so RLS still applies. Do not grant to anon.';
REVOKE ALL ON TABLE public.order_refunds FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.order_refunds TO service_role;

-- Realtime: 관리자 토큰만 (공유 링크에는 안 보임)
ALTER TABLE notion.order_refunds ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON TABLE notion.order_refunds TO brand_realtime;
DROP POLICY IF EXISTS brand_realtime_select ON notion.order_refunds;
CREATE POLICY brand_realtime_select ON notion.order_refunds
  FOR SELECT TO brand_realtime
  USING (COALESCE(auth.jwt() ->> 'brand_scope', '') = 'all');

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                 WHERE pubname = 'supabase_realtime' AND schemaname = 'notion' AND tablename = 'order_refunds') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE notion.order_refunds;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
