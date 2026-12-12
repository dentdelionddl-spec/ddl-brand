// 제품별 판매: 쇼피파이 주문 품목을 notion.sales_items 에 맞춰 넣습니다.
// 한 행 = 주문의 제품 한 줄 (외부id = 쇼피파이 LineItem gid). 고객 정보는 읽지도 저장하지도 않습니다.
//
// 브랜드마다 Vercel 환경변수 (ID = 화면 브랜드 id 대문자, 예: VIVICATE, AUBE)
//   SHOPIFY_<ID>_SHOP           예: vivicate-2.myshopify.com
//   SHOPIFY_<ID>_TOKEN          관리자 API 액세스 토큰 (shpat_…)  또는
//   SHOPIFY_<ID>_CLIENT_ID + SHOPIFY_<ID>_CLIENT_SECRET  (Dev Dashboard 앱, client credentials 로 토큰 발급)
// 권한: read_orders (60일보다 오래된 주문까지 가져오려면 read_all_orders 도), read_products (상품 설명을 스레드 초안 재료로 저장)

import { httpError, newId, rest, restAll } from './supabase.js';

export const SHOP_BRANDS = {
  vivicate: 'VIVICATE',
  aube: 'AUBE SEOUL',
};
export const SHOP_CHANNEL = '쇼피파이';
const API_VERSION = () => process.env.SHOPIFY_API_VERSION || '2026-07';

export function shopBrandOf(brand) {
  if (!brand) return null;
  const id = String(brand.id || '').toLowerCase();
  if (SHOP_BRANDS[id]) return { id, name: SHOP_BRANDS[id] };
  const name = String(brand.name || '').trim().toUpperCase();
  const hit = Object.entries(SHOP_BRANDS).find(([, v]) => v === name);
  return hit ? { id: hit[0], name: hit[1] } : null;
}

export function shopConfig(id, env = process.env) {
  const p = 'SHOPIFY_' + String(id).toUpperCase() + '_';
  let shop = String(env[p + 'SHOP'] || '').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (shop && !shop.includes('.')) shop += '.myshopify.com';
  const token = String(env[p + 'TOKEN'] || '').trim();
  const clientId = String(env[p + 'CLIENT_ID'] || '').trim();
  const clientSecret = String(env[p + 'CLIENT_SECRET'] || '').trim();
  if (!shop || !(token || (clientId && clientSecret))) return null;
  return { shop, token, clientId, clientSecret };
}

const tokenCache = new Map();
async function accessToken(conf) {
  if (conf.token) return conf.token;
  const hit = tokenCache.get(conf.shop);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const r = await fetch(`https://${conf.shop}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: conf.clientId, client_secret: conf.clientSecret }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.access_token) throw httpError(502, '쇼피파이 토큰을 받지 못했습니다 (' + (data.error_description || data.error || r.status) + ')');
  tokenCache.set(conf.shop, { token: data.access_token, exp: Date.now() + Number(data.expires_in || 3600) * 1000 });
  return data.access_token;
}

const ORDERS_QUERY = `query($cursor:String,$q:String){
  orders(first:50, after:$cursor, query:$q, sortKey:CREATED_AT){
    pageInfo{ hasNextPage endCursor }
    nodes{ id name createdAt test
      lineItems(first:100){ nodes{
        id title variantTitle quantity currentQuantity
        product{ title }
        originalUnitPriceSet{ shopMoney{ amount } }
        discountAllocations{ allocatedAmountSet{ shopMoney{ amount } } }
      } }
    }
  }
}`;

async function gql(conf, token, query, variables) {
  const r = await fetch(`https://${conf.shop}/admin/api/${API_VERSION()}/graphql.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
    body: JSON.stringify({ query, variables }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw httpError(502, '쇼피파이 응답 오류 ' + r.status + (data.errors ? ': ' + JSON.stringify(data.errors).slice(0, 200) : ''));
  if (data.errors?.length) throw httpError(502, '쇼피파이: ' + data.errors.map((e) => e.message).join(', ').slice(0, 300));
  return data.data;
}

export const kstDate = (iso) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 10);

// 주문 한 건 → 품목 행들. 금액 = (단가 × 수량 − 할인) 을 남은 수량 비율만큼 (환불·취소 뺀 값)
export function orderLines(order) {
  if (!order || order.test) return [];
  const date = kstDate(order.createdAt);
  return (order.lineItems?.nodes || []).map((li) => {
    const qty = Number(li.quantity || 0);
    const cur = li.currentQuantity == null ? qty : Number(li.currentQuantity);
    const unit = Number(li.originalUnitPriceSet?.shopMoney?.amount || 0);
    const disc = (li.discountAllocations || []).reduce((a, d) => a + Number(d.allocatedAmountSet?.shopMoney?.amount || 0), 0);
    const full = unit * qty - disc;
    const amount = qty > 0 ? Math.round(full * (cur / qty)) : 0;
    return {
      ext: li.id,
      product: String(li.product?.title || li.title || '').trim(),
      option: li.variantTitle && li.variantTitle !== 'Default Title' ? String(li.variantTitle) : '',
      qty: cur,
      amount,
      order: order.name || '',
      date,
    };
  });
}

export async function fetchShopLines(conf, fromDate) {
  const token = await accessToken(conf);
  const q = `created_at:>=${fromDate}T00:00:00+09:00`;
  const out = [];
  let cursor = null;
  for (let page = 0; page < 200; page++) {
    const data = await gql(conf, token, ORDERS_QUERY, { cursor, q });
    const conn = data?.orders;
    for (const o of conn?.nodes || []) out.push(...orderLines(o));
    if (!conn?.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
  }
  return out;
}

// 쇼피파이 품목을 표에 맞춤: 새 품목은 넣고, 수량·금액·이름이 바뀐 품목만 고침 (안 바뀐 행은 건드리지 않음)
export async function syncBrand(brand, conf, fromDate) {
  const lines = await fetchShopLines(conf, fromDate);
  const existing = await restAll('sales_items', { '외부id': 'not.is.null', '브랜드': 'eq.' + brand.name, '날짜_start': 'gte.' + fromDate });
  const byExt = new Map(existing.map((r) => [r['외부id'], r]));
  const now = new Date().toISOString();
  const inserts = [];
  let updated = 0;
  for (const l of lines) {
    const cols = {
      '제품': l.product, '옵션': l.option || null, '브랜드': brand.name, '채널': SHOP_CHANNEL,
      '날짜_start': l.date, '수량': l.qty, '금액': l.amount, '출처': SHOP_CHANNEL, '주문번호': l.order,
    };
    const cur = byExt.get(l.ext);
    if (!cur) {
      if (!l.qty) continue;
      inserts.push({ notion_page_id: newId(), created_time: now, last_edited_time: now, properties: {}, '외부id': l.ext, ...cols });
      continue;
    }
    const same = Number(cur['수량']) === l.qty && Number(cur['금액']) === l.amount && cur['제품'] === l.product
      && (cur['옵션'] || '') === (l.option || '') && cur['날짜_start'] === l.date && !cur.deleted_at;
    if (same) continue;
    await rest('sales_items', {
      method: 'PATCH', query: { notion_page_id: 'eq.' + cur.notion_page_id },
      body: { ...cols, deleted_at: null, last_edited_time: now }, prefer: 'return=minimal',
    });
    updated++;
  }
  for (let i = 0; i < inserts.length; i += 200) {
    await rest('sales_items', { method: 'POST', body: inserts.slice(i, i + 200), prefer: 'return=minimal' });
  }
  let descriptions;
  try { descriptions = await syncDescriptions(brand, conf); } catch (e) { descriptions = { error: e.message || String(e) }; }
  return { orders: new Set(lines.map((l) => l.order)).size, lines: lines.length, added: inserts.length, updated, descriptions };
}

// 상품 설명: 스레드 초안의 기획 의도·디자인·소재 재료(threads_ops.product_descriptions). 색 이름([BLACK] 등)을 뺀 제품명 하나에 설명 하나.
const PRODUCTS_QUERY = `query($cursor:String){
  products(first:100, after:$cursor, query:"status:active"){
    nodes{ title description }
    pageInfo{ hasNextPage endCursor }
  }
}`;

export const baseProductName = (title) => String(title || '').replace(/\s*[\[(][^\])]*[\])]\s*$/, '').trim();

export async function syncDescriptions(brand, conf) {
  const token = await accessToken(conf);
  const seen = new Map();
  let cursor = null;
  for (let page = 0; page < 50; page++) {
    const data = await gql(conf, token, PRODUCTS_QUERY, { cursor });
    const conn = data?.products;
    for (const n of conn?.nodes || []) {
      const name = baseProductName(n.title);
      const desc = String(n.description || '').trim();
      if (name && desc && !seen.has(name)) seen.set(name, desc);
    }
    if (!conn?.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
  }
  const source = `쇼피파이 상품 설명 ${conf.shop} (${kstDate(new Date().toISOString())} 자동 갱신)`;
  for (const [product, description] of seen) {
    await rest('rpc/threads_upsert_product_description', {
      method: 'POST', body: { p_brand: brand.name, p_product: product, p_description: description, p_source: source }, prefer: 'return=minimal',
    });
  }
  return seen.size;
}

export function defaultFrom(days = 45) {
  return kstDate(new Date(Date.now() - days * 86400e3).toISOString());
}
