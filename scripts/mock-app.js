/* 로컬 확인용 가짜 서버: index.html + /api/notion 흉내 (운영 DB 안 씀).
   구글 로그인은 supabase-js 대신 작은 가짜를 HTML에 끼워 넣어 '로그인된 팀원'으로 띄움.
   refunds: 'missing' 이면 주문별 환불 표가 아직 없는 서버처럼 오류를 돌려줌 */
import http from 'node:http';
import fs from 'node:fs';

const BRANDS = [
  { id: 'aube', name: 'AUBE SEOUL', ko: '오브', hue: 20, channels: ['쇼피파이', '29CM'] },
  { id: 'vivicate', name: 'VIVICATE', ko: '비비케이트', hue: 262, channels: ['자사몰'] },
];
const ID_KEYS = {
  '22c3381ad8e44f239be74fdd3243eba3': 'contents', '1b390d2a35db48d796e26edaa0834a6a': 'tasks',
  '5ca27a6560214303bc77b2da9e48ce02': 'sales', 'ddd18f71b6c9475abc59f74881cff410': 'products',
  '30a5544647d84123b4ad5e106c48c64e': 'plans', 'e33ee267da7d43fd86f72c28fa888114': 'costs',
  '21f72c37590f48dba49455f0c705b4ab': 'actions', '46b8ab2d1ddc47f7b5f8c0bfa4748ab9': 'config',
  'ae4c78c3a8324090b2617774d9ae3f01': 'refs', '691bda8c1aec4253964f2adda0e18c05': 'stats',
  'c0a051c168524e599f630c949a78f985': 'daily', 'b400cf41ae804765b1b15e3a4b004ba1': 'inquiries',
  '22b96ecfb203408295a3f8755c6935b6': 'traffic', '2899b8488dd6a920e98084ececacfde2': 'issues', '5a1e5172e0b04c7f9d3b8c2a61f4e7d9': 'items', '185ddf6b74b93f6eb1abac1531a94407': 'refunds',
};
const KEY_IDS = Object.fromEntries(Object.entries(ID_KEYS).map(([k, v]) => [v, k]));

const T = (v) => ({ title: [{ plain_text: String(v), text: { content: String(v) } }] });
const R = (v) => ({ rich_text: v ? [{ plain_text: String(v), text: { content: String(v) } }] : [] });
const S = (v) => ({ select: v ? { name: v } : null });
const N = (v) => ({ number: v });
const D = (v) => ({ date: v ? { start: v } : null });

const STUB = `<script>
window.supabase={createClient:function(){var s={access_token:'test-token',user:{email:'team@ddl.kr'}};return{
  auth:{getSession:async()=>({data:{session:s}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
    refreshSession:async()=>({data:{session:s}}),signOut:async()=>({}),signInWithOAuth:async()=>({})},
  realtime:{setAuth(){}},channel(){return{on(){return this},subscribe(){return this}}},removeAllChannels(){}};}};
</script>`;

let seq = 0;
const pid = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++seq).padStart(12, '0')}`;

export function dailyPage(d) {
  return { id: pid(), properties: {
    '항목': T(`AUBE SEOUL ${d.date} ${d.channel}`), '브랜드': S('AUBE SEOUL'), '날짜': D(d.date), '채널': S(d.channel),
    '매출': N(d.amount || 0), '주문취소': N(d.cancel || 0), '반품': N(d.ret || 0), '교환': N(d.exch || 0),
    '취소환불': N((d.cancel || 0) + (d.ret || 0) + (d.exch || 0)), '환불완료': { checkbox: !!d.done },
    '취소사유': R(d.cancelWhy || ''), '환불사유': R(d.refundWhy || ''), '원가': N(d.cost || 0), '수수료': N(0), '배송비': N(0),
    '로컬ID': R(d.lid || 'd-' + d.date + '-' + d.channel),
  } };
}
export function refundPage(o) {
  return { id: pid(), properties: {
    '항목': T(`AUBE SEOUL ${o.order} ${o.type}`), '브랜드': S('AUBE SEOUL'), '채널': S(o.channel || '쇼피파이'),
    '주문번호': R(o.order), '반품번호': R(o.retName || ''), '주문일': D(o.date), '유형': S(o.type),
    '금액': N(o.amount), '상태': S(o.state || '예정'), '환불완료일': D(o.doneDate || ''), '사유': R(o.why || ''),
    '입력자': R(o.by || '세라'), '출처': R('테스트'), '로컬ID': R(o.lid || 'r-' + o.order + '-' + o.type + (o.retName || '')),
  } };
}

export const SAMPLE_DAILY = [
  { date: '2026-11-24', channel: '쇼피파이', amount: 3200000, cancel: 249090, ret: 615700, cost: 800000, refundWhy: '#1081 #1084 #1092' },
  { date: '2026-11-20', channel: '쇼피파이', amount: 1800000, ret: 120000, done: true, cost: 400000 },
  { date: '2026-11-21', channel: '29CM', amount: 900000, cancel: 45000, cost: 200000 },
];
export const SAMPLE_REFUNDS = [
  { date: '2026-11-24', order: '#1093', type: '주문취소', amount: 249090, state: '완료', doneDate: '2026-11-25', why: '고객 변심' },
  { date: '2026-11-24', order: '#1081', type: '반품', amount: 107500, state: '완료', doneDate: '2026-11-30', why: '사이즈' },
  { date: '2026-11-24', order: '#1084', type: '반품', amount: 254100, state: '예정', why: '불량' },
  { date: '2026-11-24', order: '#1092', retName: '#1092-R1', type: '반품', amount: 254100, state: '예정', why: '부분 반품' },
];

/* 제품 > 입고 일정 (EK INT가 보내는 ek_inbound 뷰 모양) */
export const SAMPLE_INBOUND = [
  { id: 'i1', brand: 'BBKT', order_no: 'VV1127', order_date: '2026-11-27', status: '제작중', expected_date: '2026-12-10', factory_ship_date: '2026-12-10', line_no: 1, item_code: 'VVBS010601S', item_name: 'CIRCLE TENNIS BRACELET [SILVER]', qty: 50, qty_text: '50', material: '신주·브라스', plating: '실버', ddl_page_id: 'p1', ddl_stock: 37, synced_at: '2026-12-03T05:00:00Z' },
  { id: 'i2', brand: 'BBKT', order_no: 'VV1127', order_date: '2026-11-27', status: '제작중', expected_date: '2026-12-10', line_no: 2, item_code: 'VVNEW0001G', item_name: 'NEW HOOP EARRING [GOLD]', qty: 30, qty_text: '30', ddl_page_id: null, ddl_stock: null, synced_at: '2026-12-03T05:00:00Z' },
  { id: 'i3', brand: 'BBKT', order_no: 'VV1101', order_date: '2026-11-01', status: '의뢰', expected_date: '2026-11-20', line_no: 1, item_code: 'VVBS010201S', item_name: 'LUNELLE TENNIS BRACELET [SILVER]', qty: 40, ddl_page_id: 'p2', ddl_stock: 48, synced_at: '2026-12-03T05:00:00Z' },
  { id: 'i4', brand: 'BBKT', order_no: 'VV1015', order_date: '2026-10-15', status: '확정', expected_date: '2026-11-05', completed_at: '2026-11-06T02:00:00Z', line_no: 1, item_code: 'VVBS010202G', item_name: 'LUNELLE TENNIS BRACELET [BEIGE GOLD]', qty: 20, ddl_page_id: 'p3', ddl_stock: 26, synced_at: '2026-12-03T05:00:00Z' },
];

export function startMockApp({ port = 0, refunds = SAMPLE_REFUNDS, daily = SAMPLE_DAILY, inbound = SAMPLE_INBOUND, pxt = 'sample' } = {}) {
  const state = { writes: [], log: [], refunds: refunds === 'missing' ? 'missing' : refunds.map(refundPage), daily: daily.map(dailyPage), pxt };
  const html = () => fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace('<head>', '<head>' + STUB);
  const server = http.createServer((req, res) => {
    if (req.method === 'GET') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(html());
    }
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      const send = (code, obj) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); };
      if (!req.url.startsWith('/api/notion')) return send(200, { rows: [], summary: {}, data: [] });
      if (req.headers.authorization !== 'Bearer test-token') return send(401, { message: '팀원 구글 계정으로 로그인해 주세요' });
      const key = ID_KEYS[String(body.database_id || '').replace(/-/g, '')];
      state.log.push(body.action + (key ? ':' + key : ''));
      const table = (k) => {
        if (k === 'config') return [{ id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', properties: { '항목': T('brands'), '값': R(JSON.stringify(BRANDS)) } }];
        if (k === 'daily') return state.daily;
        if (k === 'refunds') return state.refunds;
        return [];
      };
      if (body.action === 'inbound') {
        const key = /vivicate|비비케이트/i.test(body.brand || '') ? 'BBKT' : null;
        return send(200, { results: key ? inbound : [], brand: key });
      }
      if (body.action === 'productdev' || body.action === 'collabs') {
        if (state.pxt === 'missing') return send(200, { results: [], missing: true, error: '' });
        const aube = /aube/i.test(body.brand || '');
        if (!aube) return send(200, { results: [] });
        const img = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="40" height="30" fill="#d9dce4"/></svg>');
        return send(200, { results: body.action === 'productdev' ? [
          { id: 'd1', brand: 'AUBE', kind: '전략', stage: '준비중', title: '상품전략', memo: '귀걸이\n- 신주 두께도금 + 14k침 or 925침', sort: 1 },
          { id: 'd2', brand: 'AUBE', kind: '기획 라인', stage: '아이디어', title: '솔리드 에센셜 라인', memo: '데일리로 매일 차는 기본 라인.\n가격대 5~9만 원.', sort: 1 },
          { id: 'd3', brand: 'AUBE', kind: '아이디어', stage: '아이디어', title: '얇은 체인 팔찌 (14K)', memo: '목표 15만~18만 원 · 1g 안팎 체인 + 작은 포인트', images: [img, img], ref_url: 'https://example.com/ref', target_price: 160000, sort: 1 },
          { id: 'd4', brand: 'AUBE', kind: '아이디어', stage: '샘플 진행', title: '14K 스왈진주', images: [img], ek_sample_no: 'S-1203', sort: 2 },
          { id: 'd5', brand: 'AUBE', kind: '업로드', stage: '업로드 완료', title: '아크 귀걸이 - SV', sku: 'AB-001', category: 'EARRING', material: '925 실버', target_price: 99000, upload_date: '2026-11-06' },
          { id: 'd6', brand: 'AUBE', kind: '업로드', stage: '업로드 준비', title: '블리스 스톤 목걸이', sku: 'ZZ-404', category: 'NECKLACE', upload_date: '2026-11-23' },
        ] : [
          { id: 'c1', brand: 'AUBE', title: '시딩 1', type: '시딩', state: '업로드대기', handle: '@sample_a', grade: '신규', followers: 23400, platform: '인스타그램', sku: 'AB-001', product_name: 'CLASSIC TENNIS BRACELET', qty: 1, due_date: '2026-11-20', ship_date: '2026-11-11' },
          { id: 'c2', brand: 'AUBE', title: '시딩 2', type: '시딩', state: '업로드완료', handle: '@sample_b', sku: 'AB-002', product_name: 'OCTAGONAL STONE EARRINGS', qty: 1, upload_date: '2026-11-12', link: 'https://example.com/p', result_memo: '저장 많음' },
        ] });
      }
      if (body.action === 'whoami') return send(200, { via: 'google', email: 'team@ddl.kr', member: '승호' });
      if (body.action === 'clock' || body.action === 'ping') return send(200, { ok: true, now: new Date().toISOString() });
      if (body.action === 'realtime') return send(200, { realtime: false });
      if (body.action === 'changes') return send(200, { now: new Date().toISOString(), upserts: {}, deleted: {},
        ...(state.refunds === 'missing' ? { errors: { refunds: 'relation "public.order_refunds" does not exist' } } : {}) });
      if (body.action === 'bootstrap') {
        const results = {}; const errors = {};
        for (const id of body.database_ids || []) {
          const k = ID_KEYS[String(id).replace(/-/g, '')]; if (!k) continue;
          if (k === 'refunds' && state.refunds === 'missing') { errors.refunds = 'relation "public.order_refunds" does not exist'; continue; }
          results[k] = table(k);
        }
        return send(200, { now: new Date().toISOString(), results, errors });
      }
      if (body.action === 'query') {
        if (key === 'refunds' && state.refunds === 'missing') return send(404, { message: 'relation "public.order_refunds" does not exist' });
        return send(200, { results: table(key) });
      }
      if (body.action === 'create') {
        state.writes.push({ action: 'create', key, properties: body.properties });
        const page = { id: pid(), properties: body.properties };
        if (key === 'refunds' && Array.isArray(state.refunds)) state.refunds.push(page);
        return send(200, page);
      }
      if (body.action === 'update' || body.action === 'delete') {
        state.writes.push({ action: body.action, id: body.page_id, properties: body.properties });
        return send(200, { id: body.page_id, properties: body.properties || {} });
      }
      return send(200, { results: [] });
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, port: server.address().port, state, KEY_IDS })));
}

/* node scripts/mock-app.js [port] [missing] — 브라우저로 직접 보기 */
if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.argv[2] || 4318);
  startMockApp({ port, refunds: process.argv[3] === 'missing' ? 'missing' : SAMPLE_REFUNDS, pxt: process.argv[3] === 'missing' ? 'missing' : 'sample' })
    .then(({ port: p }) => console.log(`mock app: http://127.0.0.1:${p}/#b=aube&t=sales&m=2026-11`));
}
