import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs, { existsSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const CHROME = process.env.CHROME_PATH || ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => existsSync(p));
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const ym = `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
const day = `${ym}-${pad(now.getDate())}`;

const FLAGGED = [
  '<img src=x onerror=alert(1)> / [추가 콘텐츠 필요] 착용컷 부족 <b>x</b> / 기존 이미지',
  '[추가 콘텐츠 촬영 필요] 매장 입구',
].join('\n');
const PLAIN = '공장 클로즈업 3컷 · 착용컷 1';
const UNDATED = '[추가 콘텐츠 촬영 필요] 전신 컷 / 얼굴은 있음';

function loadHl() {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const m = html.match(/\/\* hl-asset-note \*\/([\s\S]*?)\/\* \/hl-asset-note \*\//);
  assert.ok(m, 'hl-asset-note block missing');
  const esc = `const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));`;
  return new Function(`${esc}\n${m[1]}\nreturn { hlAssetNote, assetBoxHtml };`)();
}

const { hlAssetNote, assetBoxHtml } = loadHl();

test('asset note highlights only the marker and its reason', () => {
  assert.equal(hlAssetNote(''), '');
  assert.equal(hlAssetNote(PLAIN), PLAIN);
  assert.equal(
    hlAssetNote('기존 컷 / [추가 콘텐츠 필요] 디테일 부족 / 모델컷'),
    '기존 컷 / <span class="assetbox__need">[추가 콘텐츠 필요] 디테일 부족</span> / 모델컷',
  );
  assert.equal(
    hlAssetNote('[추가 콘텐츠 촬영 필요] 매장 전경'),
    '<span class="assetbox__need">[추가 콘텐츠 촬영 필요] 매장 전경</span>',
  );
  assert.equal(
    hlAssetNote('앞줄\n[추가 콘텐츠 필요] 이 줄\n뒷줄'),
    '앞줄\n<span class="assetbox__need">[추가 콘텐츠 필요] 이 줄</span>\n뒷줄',
  );
  assert.equal(
    hlAssetNote('[추가 콘텐츠 필요] 이유A / [추가 콘텐츠 촬영 필요] 이유B'),
    '<span class="assetbox__need">[추가 콘텐츠 필요] 이유A</span> / <span class="assetbox__need">[추가 콘텐츠 촬영 필요] 이유B</span>',
  );
  assert.equal(
    hlAssetNote('[추가 콘텐츠 필요] A/B 컷'),
    '<span class="assetbox__need">[추가 콘텐츠 필요] A/B 컷</span>',
  );
  assert.equal(
    hlAssetNote('[추가 콘텐츠 필요] 이유 /'),
    '<span class="assetbox__need">[추가 콘텐츠 필요] 이유 /</span>',
  );
  assert.equal(
    hlAssetNote('일반\r\n[추가 콘텐츠 필요] 촬영'),
    '일반\n<span class="assetbox__need">[추가 콘텐츠 필요] 촬영</span>',
  );
  assert.equal(
    hlAssetNote('<img src=x onerror="alert(1)"> / [추가 콘텐츠 필요] <b>강조</b>'),
    '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; / <span class="assetbox__need">[추가 콘텐츠 필요] &lt;b&gt;강조&lt;/b&gt;</span>',
  );
  const box = assetBoxHtml({ asset: '이미지', assetNote: FLAGGED });
  assert.match(box, /class="assetbox__v">이미지</);
  assert.match(box, /class="assetbox__need">\[추가 콘텐츠 필요\] 착용컷 부족 &lt;b&gt;x&lt;\/b&gt;</);
  assert.match(box, /class="assetbox__need">\[추가 콘텐츠 촬영 필요\] 매장 입구</);
  assert.equal(box.includes('<img'), false);
  assert.equal(box.includes('<b>'), false);
  assert.equal(assetBoxHtml({ asset: '', assetNote: '' }), '');
});

function planRec(id, title, note, date) {
  return {
    id, brandId: 'vivicate', ym, kind: '텍스트', week: '1주차', date, title, body: '본문',
    asset: '이미지', assetNote: note, done: false, axis: '', purpose: '', hook: '',
    refs: '', att: [], refAtt: [], fb: '',
  };
}

function startServer() {
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(fs.readFileSync(new URL('../index.html', import.meta.url)));
      return;
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, now: new Date().toISOString(), realtime: false, results: [], upserts: {}, deleted: {} }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port })));
}

test('thread upload cards render the marker in red and leave the rest gray', { timeout: 60000, skip: !CHROME && 'chrome not found' }, async () => {
  const { server, port } = await startServer();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 2 });
    page.on('dialog', (d) => { throw new Error('unexpected dialog: ' + d.message()); });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof render === 'function' && typeof hlAssetNote === 'function');
    const painted = await page.evaluate(async (data) => {
      const inflight = (typeof __booting !== 'undefined') ? __booting : null;
      bootSync = () => Promise.resolve();
      if (inflight) await inflight.catch(() => {});
      GAUTH.token = 'test';
      LOAD.state = 'ready';
      DB.plans = data.plans;
      UI.brand = 'vivicate';
      UI.tab = 'plans';
      UI.planTab = 'upload';
      UI.upTab = 'thread';
      UI.ym = data.ym;
      try { render(); }
      catch (e) { return String(e && e.stack || e); }
      return document.querySelector('[data-edit-plan="plan-flag"] .assetbox__need') ? 'ok' : (document.body.innerText || '').slice(0, 400);
    }, {
      ym,
      plans: [
        planRec('plan-flag', '강조 글', FLAGGED, day),
        planRec('plan-plain', '일반 글', PLAIN, day),
        planRec('plan-undated', '날짜 없는 글', UNDATED, ''),
      ],
    });
    assert.equal(painted, 'ok');

    const read = (id) => page.$eval(`[data-edit-plan="${id}"] .assetbox__n`, (el) => {
      const note = getComputedStyle(el);
      const needs = [...el.querySelectorAll('.assetbox__need')].map((n) => {
        const cs = getComputedStyle(n);
        return { text: n.textContent, color: cs.color, weight: cs.fontWeight };
      });
      return {
        html: el.innerHTML,
        text: el.textContent,
        color: note.color,
        whiteSpace: note.whiteSpace,
        needs,
        imgs: el.querySelectorAll('img').length,
        bold: el.querySelectorAll('b').length,
      };
    });

    const flagged = await read('plan-flag');
    assert.equal(flagged.imgs, 0);
    assert.equal(flagged.bold, 0);
    assert.match(flagged.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(flagged.html, /&lt;b&gt;x&lt;\/b&gt;/);
    assert.equal(flagged.color, 'rgb(95, 103, 121)');
    assert.equal(flagged.whiteSpace, 'pre-wrap');
    assert.deepEqual(flagged.needs.map((n) => n.text), [
      '[추가 콘텐츠 필요] 착용컷 부족 <b>x</b>',
      '[추가 콘텐츠 촬영 필요] 매장 입구',
    ]);
    for (const n of flagged.needs) {
      assert.equal(n.color, 'rgb(196, 35, 24)');
      assert.equal(n.weight, '700');
    }
    assert.match(flagged.text, /^<img src=x onerror=alert\(1\)> \/ \[추가 콘텐츠 필요\] 착용컷 부족 <b>x<\/b> \/ 기존 이미지\n\[추가 콘텐츠 촬영 필요\] 매장 입구$/);

    const plain = await read('plan-plain');
    assert.equal(plain.needs.length, 0);
    assert.equal(plain.text, PLAIN);
    assert.equal(plain.color, 'rgb(95, 103, 121)');

    const undated = await read('plan-undated');
    assert.deepEqual(undated.needs.map((n) => n.text), ['[추가 콘텐츠 촬영 필요] 전신 컷']);
    assert.equal(undated.needs[0].color, 'rgb(196, 35, 24)');
    assert.match(undated.text, / \/ 얼굴은 있음$/);

    const shot = '/opt/cursor/artifacts/asset-note-highlight.png';
    fs.mkdirSync('/opt/cursor/artifacts', { recursive: true });
    await page.evaluate(() => {
      document.querySelector('[data-edit-plan="plan-flag"]').scrollIntoView({ block: 'center' });
    });
    await page.screenshot({ path: shot });
    assert.ok(fs.statSync(shot).size > 2000);
  } finally {
    await browser.close();
    await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  }
});
