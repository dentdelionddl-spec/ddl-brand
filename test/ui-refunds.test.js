import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { startMockApp } from '../scripts/mock-app.js';

const CHROME = process.env.CHROME_PATH || [
  '/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => existsSync(p));
const skip = !CHROME && 'chrome not found';

async function openSales(port) {
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 1000 });
  await page.goto(`http://127.0.0.1:${port}/#b=aube&t=sales&m=2026-11`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.sv-cr', { timeout: 15000 });
  return { browser, page };
}
const crSummary = (page) => page.evaluate(() => [...document.querySelectorAll('.sv-crrate tbody tr')].map((tr) => [...tr.children].map((td) => td.textContent.trim())));
const won = (n) => Number(n).toLocaleString('ko-KR');

test('order refunds: summary uses orders, badge replaces checkbox, view toggles', { timeout: 40000, skip }, async () => {
  const { server, port, state } = await startMockApp();
  const { browser, page } = await openSales(port);
  try {
    const rows = await crSummary(page);
    const shop = rows.find((r) => r[0].startsWith('쇼피파이'));
    /* 11/24: 주문 기준 완료 356,590 · 예정 508,200 / 11/20: 체크된 반품 120,000 완료 */
    assert.equal(shop[7], won(356590 + 120000));
    assert.equal(shop[8], won(508200));
    const cm = rows.find((r) => r[0].startsWith('29CM'));
    assert.deepEqual([cm[7], cm[8]], ['0', '45,000']); /* 주문 기록 없음: 예전처럼 체크 기준 */
    const badge = await page.$eval('.sv-obadge', (e) => e.textContent.trim());
    assert.equal(badge, '완료 2 / 예정 2');
    assert.equal(await page.$('.sv-owarn'), null);
    assert.equal((await page.$$('[data-rdone]')).length, 2); /* 11/20 · 11/21은 체크박스 그대로 */

    await page.click('[data-crview="order"]');
    await page.waitForSelector('.sv-ord');
    const orders = await page.$$eval('.sv-ord tbody tr', (trs) => trs.map((tr) => tr.children[2].textContent.trim()));
    assert.equal(orders.length, 4);
    assert.ok(orders.join(' ').includes('#1092-R1'));

    /* 상태 토글: #1084를 완료로 → 완료일 오늘(KST), 요약 갱신 */
    const id = await page.evaluate(() => DB.refunds.find((o) => o.order === '#1084').id);
    await page.click(`[data-ostate="${id}|완료"]`);
    const after = await page.evaluate((i) => { const o = DB.refunds.find((x) => x.id === i); return { state: o.state, doneDate: o.doneDate }; }, id);
    assert.equal(after.state, '완료');
    assert.equal(after.doneDate, new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10));
    const shop2 = (await crSummary(page)).find((r) => r[0].startsWith('쇼피파이'));
    assert.equal(shop2[8], won(254100));
    await page.waitForFunction(() => !DB.refunds.some((o) => o.dirty || o._writing), { timeout: 5000 });
    const w = state.writes.find((x) => x.action === 'update');
    assert.equal(w.properties['상태'].select.name, '완료');
    assert.ok(w.properties['환불완료일'].date.start);
  } finally { await browser.close(); await new Promise((r) => server.close(r)); }
});

test('order refunds: add an order, and a missing order shows the difference warning', { timeout: 40000, skip }, async () => {
  const { server, port, state } = await startMockApp();
  const { browser, page } = await openSales(port);
  try {
    /* #1084를 철회하면 반품 254,100이 일별 칸보다 모자람 → 경고 */
    const id = await page.evaluate(() => DB.refunds.find((o) => o.order === '#1084').id);
    await page.click('[data-crview="order"]');
    await page.waitForSelector('.sv-ord');
    await page.click(`[data-ostate="${id}|철회"]`);
    await page.click('[data-crview="day"]');
    const warn = await page.$eval('.sv-owarn', (e) => e.textContent);
    assert.ok(warn.includes('반품 +254,100'), warn);

    await page.click('[data-oadd]');
    await page.waitForSelector('#o_order');
    await page.$eval('#o_date', (e) => { e.value = '2026-11-21'; });
    await page.$eval('#o_ch', (e) => { e.value = '29CM'; });
    await page.type('#o_order', '#2001');
    await page.$eval('#o_type', (e) => { e.value = '주문취소'; });
    await page.$eval('#o_amt', (e) => { e.value = '45000'; });
    await page.click('[data-save]');
    await page.waitForFunction(() => DB.refunds.some((o) => o.order === '#2001' && o.notionId), { timeout: 5000 });
    const made = state.writes.find((x) => x.action === 'create');
    assert.equal(made.properties['주문번호'].rich_text[0].text.content, '#2001');
    assert.equal(made.properties['금액'].number, 45000);
    assert.equal(made.properties['입력자'].rich_text[0].text.content, '승호');
    assert.equal(made.properties['상태'].select.name, '예정');
    const cm = (await crSummary(page)).find((r) => r[0].startsWith('29CM'));
    assert.deepEqual([cm[7], cm[8]], ['0', '45,000']);
  } finally { await browser.close(); await new Promise((r) => server.close(r)); }
});

test('without the order_refunds table the sales screen loads as before', { timeout: 40000, skip }, async () => {
  const { server, port, state } = await startMockApp({ refunds: 'missing' });
  const { browser, page } = await openSales(port);
  try {
    const loaded = await page.evaluate(() => ({ state: LOAD.state, err: REFUNDS_ERR }));
    assert.equal(loaded.state, 'ready');
    assert.ok(loaded.err);
    const rows = await crSummary(page);
    const shop = rows.find((r) => r[0].startsWith('쇼피파이'));
    assert.deepEqual([shop[7], shop[8]], ['120,000', won(864790)]); /* 예전 체크 기준 그대로 */
    assert.equal((await page.$$('[data-rdone]')).length, 3);
    assert.equal(await page.$('.sv-obadge'), null);
    assert.equal(await page.$eval('[data-oadd]', (e) => e.disabled), true);
    await page.click('[data-crview="order"]');
    await page.waitForSelector('.sv-onote');
    /* 순매출(손익 첫 칸)은 일별 칸 기준 그대로 */
    const net = await page.$eval('.pl__c b', (e) => e.textContent.trim());
    assert.equal(net, won(3200000 - 864790 + 1800000 - 120000 + 900000 - 45000));
    assert.deepEqual(state.writes, []);
  } finally { await browser.close(); await new Promise((r) => server.close(r)); }
});
