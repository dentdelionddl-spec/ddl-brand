import test from 'node:test';
import assert from 'node:assert/strict';
import { orderLines, shopConfig, shopBrandOf, kstDate } from '../lib/shopify-sales.js';

const line = (o) => ({ id: 'L', title: 'T', variantTitle: 'Default Title', quantity: 1, currentQuantity: 1, product: { title: 'T' },
  originalUnitPriceSet: { shopMoney: { amount: '10000' } }, discountAllocations: [], ...o });

test('주문 품목: 할인 빼고 환불된 수량만큼 줄임, 날짜는 한국 시간', () => {
  const rows = orderLines({ name: '#1', createdAt: '2026-12-07T16:30:00Z', lineItems: { nodes: [
    line({ id: 'A', quantity: 2, currentQuantity: 1, originalUnitPriceSet: { shopMoney: { amount: '39000' } },
      discountAllocations: [{ allocatedAmountSet: { shopMoney: { amount: '8000' } } }], variantTitle: '13호' }),
    line({ id: 'B' }),
  ] } });
  assert.deepEqual(rows.map((r) => [r.ext, r.qty, r.amount, r.option, r.date]), [['A', 1, 35000, '13호', '2026-12-08'], ['B', 1, 10000, '', '2026-12-08']]);
});

test('테스트 주문은 뺌', () => {
  assert.equal(orderLines({ test: true, createdAt: '2026-12-01T00:00:00Z', lineItems: { nodes: [line({})] } }).length, 0);
});

test('연결 정보: 토큰 또는 client id+secret, 상점 주소 보정', () => {
  assert.equal(shopConfig('vivicate', { SHOPIFY_VIVICATE_SHOP: 'vivicate-2', SHOPIFY_VIVICATE_TOKEN: 't' }).shop, 'vivicate-2.myshopify.com');
  assert.ok(shopConfig('aube', { SHOPIFY_AUBE_SHOP: 'https://x.myshopify.com/admin', SHOPIFY_AUBE_CLIENT_ID: 'i', SHOPIFY_AUBE_CLIENT_SECRET: 's' }));
  assert.equal(shopConfig('aube', { SHOPIFY_AUBE_SHOP: 'x' }), null);
  assert.equal(shopBrandOf({ id: 'ruhel', name: 'RUHEL' }), null);
  assert.equal(shopBrandOf({ id: '', name: 'AUBE SEOUL' }).id, 'aube');
  assert.equal(kstDate('2026-12-07T14:59:59Z'), '2026-12-07');
});

test('baseProductName: 색 이름을 뺀 제품명', async () => {
  const { baseProductName } = await import('../lib/shopify-sales.js');
  assert.equal(baseProductName('NECK PLEAT JACQUARD BLOUSE [LIGHT KHAKI]'), 'NECK PLEAT JACQUARD BLOUSE');
  assert.equal(baseProductName('CHENILLE HIGH-NECK BLOUSE (MOCHA)'), 'CHENILLE HIGH-NECK BLOUSE');
  assert.equal(baseProductName('BARREL DENIM PANTS'), 'BARREL DENIM PANTS');
});
