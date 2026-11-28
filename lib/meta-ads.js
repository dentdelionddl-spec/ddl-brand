// 광고 탭: 메타 광고 일별 x 캠페인 행을 public.meta_ads_daily_read 에서 읽습니다.
// 데이터는 n8n 이 ads.meta_ads_daily 에 매일 넣습니다. 이 모듈은 읽기만 합니다.

import { rest, httpError } from './supabase.js';

// 화면 브랜드 id -> ads.meta_ads_daily.brand 값 (notion.daily_sales."브랜드" 와 같음)
export const AD_BRANDS = {
  aube: 'AUBE SEOUL',
  vivicate: 'VIVICATE',
};

const YM = /^\d{4}-\d{2}$/;

export function adBrandOf(brand) {
  if (!brand) return '';
  const id = String(brand.id || '').toLowerCase();
  if (AD_BRANDS[id]) return AD_BRANDS[id];
  const name = String(brand.name || '').trim().toUpperCase();
  return Object.values(AD_BRANDS).find((v) => v === name) || '';
}

// ym 이 속한 달과 그 앞 5개월 (최근 6개월 추이용)
export function rangeOf(ym) {
  if (!YM.test(String(ym || ''))) throw httpError(400, 'ym 형식은 YYYY-MM 입니다');
  const [y, m] = ym.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1 - 5, 1));
  const end = new Date(Date.UTC(y, m, 0));
  const iso = (d) => d.toISOString().slice(0, 10);
  return { from: iso(start), to: iso(end) };
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function toClientRow(r) {
  return {
    date: String(r.date || '').slice(0, 10),
    campaignId: r.campaign_id || '',
    campaign: r.campaign_name || '',
    spend: num(r.spend),
    impressions: num(r.impressions),
    reach: num(r.reach),
    clicks: num(r.clicks),
    purchases: num(r.purchases),
    purchaseValue: num(r.purchase_value),
  };
}

export async function loadAdRows(adBrand, from, to) {
  if (!adBrand) return { rows: [], fetchedAt: '', currency: '' };
  const data = await rest('meta_ads_daily_read', {
    query: {
      select: 'date,campaign_id,campaign_name,spend,impressions,reach,clicks,purchases,purchase_value,currency,fetched_at',
      brand: 'eq.' + adBrand,
      and: `(date.gte.${from},date.lte.${to})`,
      order: 'date.asc,campaign_name.asc',
      limit: 20000,
    },
  });
  const list = Array.isArray(data) ? data : [];
  const fetchedAt = list.reduce((a, r) => (r.fetched_at && r.fetched_at > a ? r.fetched_at : a), '');
  const currency = list.find((r) => r.currency)?.currency || '';
  return { rows: list.map(toClientRow), fetchedAt, currency };
}
