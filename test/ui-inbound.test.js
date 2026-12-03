import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
import { startMockApp } from '../scripts/mock-app.js';
import { inboundBrandKey } from '../api/notion.js';

const CHROME = process.env.CHROME_PATH || [
  '/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find((p) => existsSync(p));
const skip = !CHROME && 'chrome not found';

test('inbound brand key follows the DDL brand_key rule', () => {
  assert.equal(inboundBrandKey('VIVICATE'), 'BBKT');
  assert.equal(inboundBrandKey('비비케이트'), 'BBKT');
  assert.equal(inboundBrandKey('RUHEL'), '루엘');
  assert.equal(inboundBrandKey('루엘'), '루엘');
  assert.equal(inboundBrandKey('AUBE SEOUL'), null);
});

test('products > 입고 일정 sub-tab lists EK order lines and filters by status', { timeout: 40000, skip }, async () => {
  const { server, port, state } = await startMockApp();
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 1000 });
    await page.goto(`http://127.0.0.1:${port}/#b=vivicate&t=products`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-pvsub="inbound"]', { timeout: 15000 });
    await page.click('[data-pvsub="inbound"]');
    await page.waitForSelector('.pv-t--inb tbody tr td.pv-code', { timeout: 10000 });
    const rows = () => page.$$eval('.pv-t--inb tbody tr', (trs) => trs.map((tr) => [...tr.children].map((td) => td.textContent.trim())));
    let r = await rows();
    assert.equal(r.length, 3); /* 입고 예정: 완료 1줄 제외 */
    assert.ok(r[0][0].startsWith('2026-11-20'), r[0][0]); /* 예정일 순 */
    assert.ok(r.some((x) => x[6].includes('제품 연결 안 됨')));
    assert.ok(state.log.includes('inbound'));
    await page.click('[data-inbf="done"]');
    await page.waitForFunction(() => document.querySelectorAll('.pv-t--inb tbody tr').length === 1);
    r = await rows();
    assert.ok(r[0][2].includes('완료'));
    await page.click('[data-pvsub="ls"]');
    await page.waitForSelector('#ls_body', { timeout: 5000 });
  } finally {
    await browser.close();
    server.close();
  }
});
