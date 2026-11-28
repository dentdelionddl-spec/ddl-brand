-- 광고 탭이 읽는 메타 광고 일별 데이터.
-- ads.meta_ads_daily 는 n8n 워크플로가 매일 upsert 합니다(이 저장소는 쓰지 않음).
-- API(/api/meta-ads)는 서비스 롤로 public 뷰만 읽습니다. anon·authenticated 에는 주지 않습니다.

GRANT USAGE ON SCHEMA ads TO service_role;
GRANT SELECT ON TABLE ads.meta_ads_daily TO service_role;

CREATE OR REPLACE VIEW public.meta_ads_daily_read WITH (security_invoker = true) AS
SELECT
  date,
  brand,
  ad_account_id,
  campaign_id,
  campaign_name,
  spend,
  impressions,
  reach,
  clicks,
  purchases,
  purchase_value,
  currency,
  fetched_at
FROM ads.meta_ads_daily;

COMMENT ON VIEW public.meta_ads_daily_read IS
  'ddl-brand 광고 탭 읽기 전용 뷰. security_invoker. service_role 만. anon 금지.';
REVOKE ALL ON TABLE public.meta_ads_daily_read FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.meta_ads_daily_read TO service_role;
