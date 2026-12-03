-- 제품 > 개발 · 시딩 하위 탭이 읽는 읽기 전용 뷰.
-- notion.product_dev / collaborations / influencers 는 다른 도구(bc:, notion:)가 채웁니다. 이 저장소는 쓰지 않음.
-- API(/api/notion action 'productdev' · 'collabs')는 서비스 롤로 public 뷰만 읽습니다. anon·authenticated 에는 주지 않습니다.
-- 인플루언서 실명·연락처·주소, 송장번호는 뷰에 넣지 않습니다.

GRANT USAGE ON SCHEMA notion TO service_role;
GRANT SELECT ON TABLE notion.product_dev TO service_role;
GRANT SELECT ON TABLE notion.collaborations TO service_role;
-- 인플루언서는 화면에 쓰는 칸만 (실명·연락처·주소 제외)
GRANT SELECT (notion_page_id, deleted_at, "핸들", "등급", "팔로워수", "플랫폼", "카테고리") ON TABLE notion.influencers TO service_role;

CREATE OR REPLACE VIEW public.product_dev_read WITH (security_invoker = true) AS
SELECT
  notion_page_id AS id,
  "브랜드" AS brand,
  "구분" AS kind,
  "단계" AS stage,
  "제목" AS title,
  "레퍼런스" AS ref_url,
  "메모" AS memo,
  "이미지" AS images,
  "소재" AS material,
  "종류" AS category,
  "목표가" AS target_price,
  sku,
  "제품_id" AS product_id,
  ek_sample_no,
  "업로드일" AS upload_date,
  "채널" AS channel,
  "순서" AS sort,
  body_markdown,
  created_time,
  last_edited_time
FROM notion.product_dev
WHERE deleted_at IS NULL;

COMMENT ON VIEW public.product_dev_read IS
  'ddl-brand 제품 > 개발 탭 읽기 전용 뷰. security_invoker. service_role 만. anon 금지.';
REVOKE ALL ON TABLE public.product_dev_read FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.product_dev_read TO service_role;

CREATE OR REPLACE VIEW public.collaborations_read WITH (security_invoker = true) AS
SELECT
  c.notion_page_id AS id,
  c."브랜드" AS brand,
  c."제목" AS title,
  c."유형" AS type,
  c."상태" AS state,
  coalesce(c."핸들", i."핸들") AS handle,
  i."등급" AS grade,
  i."팔로워수" AS followers,
  i."플랫폼" AS platform,
  i."카테고리" AS category,
  c."제품_id" AS product_id,
  c.sku,
  c."제품명" AS product_name,
  c."수량" AS qty,
  c."제공비용" AS cost,
  c."수수료율" AS fee_rate,
  c."판매액" AS sales,
  c."정산액" AS settled,
  c."발송일" AS ship_date,
  c."업로드마감일" AS due_date,
  c."업로드일" AS upload_date,
  c."시작일" AS start_date,
  c."종료일" AS end_date,
  c."업로드링크" AS link,
  c."성과메모" AS result_memo,
  c."메모" AS memo,
  c.created_time,
  c.last_edited_time
FROM notion.collaborations c
LEFT JOIN notion.influencers i ON i.notion_page_id = c."인플루언서_id" AND i.deleted_at IS NULL
WHERE c.deleted_at IS NULL;

COMMENT ON VIEW public.collaborations_read IS
  'ddl-brand 제품 > 시딩 탭 읽기 전용 뷰. 인플루언서 개인정보·송장번호 제외. service_role 만. anon 금지.';
REVOKE ALL ON TABLE public.collaborations_read FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.collaborations_read TO service_role;
