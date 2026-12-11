// DDL 브랜드 관리 — Supabase 저장 API (Vercel 서버리스 함수)
//
// 브라우저의 요청 모양(query / create / update / delete / upload)은 그대로입니다.
// 데이터는 notion 스키마의 테이블에 있고, 이 함수만 서비스 롤로 읽습니다.
//
// 필요한 환경변수
//   SUPABASE_URL
//   SUPABASE_SERVICE_ROLE_KEY
// 선택
//   ALLOW_ORIGIN
//   SUPABASE_JWT_SECRET   실시간 구독용 짧은 JWT. 없으면 8초 폴링
//   SUPABASE_ANON_KEY     브라우저 Realtime 연결용 공개 키. 서비스 롤이 아님

import { gzipSync } from 'node:zlib';
import { realtimeToken, requireConfig, authHeaders, restAll, rest } from '../lib/supabase.js';
import {
  TABLES, archiveRow, createRow, findRow, listRows, tableKey, updateRow, uploadFile,
} from '../lib/pages.js';

const DEFAULT_ORIGIN = 'https://ddl-brand.vercel.app';
const SHARE_DBS = ['contents', 'tasks', 'sales', 'products', 'plans', 'costs', 'actions', 'refs', 'stats', 'daily', 'issues', 'items'];
const EMBED_DBS = ['contents', 'tasks', 'plans'];
const TRAFFIC_BRAND = 'factory';
const INQ_PROPS = ['접수일시', '유입 경로', '진행 상태'];

export const config = { api: { bodyParser: { sizeLimit: '10mb' } } };

let brandCache = { at: 0, list: [] };
export function resetAuthCache() { brandCache = { at: 0, list: [] }; memberCache = { at: 0, list: [] }; tokenCache.clear(); }

const CHANGES_OVERLAP_MS = 4000;

/* 큰 응답(수백 KB의 JSON)은 gzip으로 보냄. 헤더가 없거나 작으면 그대로 */
function reply(req, res, status, obj) {
  const accept = String(req.headers?.['accept-encoding'] || '');
  if (typeof res.end === 'function' && typeof res.setHeader === 'function' && /\bgzip\b/.test(accept)) {
    const raw = Buffer.from(JSON.stringify(obj));
    if (raw.length > 2048) {
      const zipped = gzipSync(raw, { level: 5 });
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Origin, Accept-Encoding');
      res.setHeader('Cache-Control', 'private, no-store');
      res.end(zipped);
      return res;
    }
  }
  return res.status(status).json(obj);
}

export default async function handler(req, res) {
  const allowed = (process.env.ALLOW_ORIGIN || DEFAULT_ORIGIN).split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : (allowed.includes(origin) ? origin : allowed[0]));
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Share-Key, X-Embed-Brand');
  res.setHeader('Access-Control-Max-Age', '86400');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ message: 'POST만 받습니다' });

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
  if (!body) return res.status(400).json({ message: '요청 본문이 JSON이 아닙니다' });

  try {
    const { action } = body;
    if (action === 'authcfg') {
      /* 구글 로그인 준비용 공개 정보. 공개(publishable) 키만, 비밀 키는 절대 아님 */
      return res.status(200).json({ url: String(process.env.SUPABASE_URL || '').replace(/\/+$/, ''), anonKey: process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '' });
    }
    const who = await authorize(req);
    if (who.error) return res.status(who.status).json({ message: who.error });

    if (action === 'ping' || action === 'clock') {
      return res.status(200).json({ ok: true, now: new Date(Date.now() - CHANGES_OVERLAP_MS).toISOString() });
    }

    if (action === 'whoami') {
      return res.status(200).json({ via: who.via || (who.admin ? 'admin' : who.scope), email: who.email || '', member: who.member || '' });
    }

    if (action === 'realtime') {
      const token = realtimeToken({
        scope: who.scope ? 'one' : 'all',
        brandName: who.brand?.name || '',
        allowFactory: !who.scope || who.brand?.id === TRAFFIC_BRAND,
      });
      return res.status(200).json(token);
    }

    if (who.scope && action !== 'query' && action !== 'changes' && action !== 'bootstrap') {
      return res.status(401).json({ message: '보기 전용 링크에서는 조회만 할 수 있습니다' });
    }

    if (action === 'query') {
      const key = tableKey(body.database_id);
      if (!key || (who.scope && !scopeAllows(who, key))) return res.status(403).json({ message: '이 링크로는 볼 수 없는 DB입니다' });
      const pages = await listRows(key, {});
      const results = who.scope ? scopeRows(who, key, pages) : pages;
      return reply(req, res, 200, { results });
    }

    if (action === 'bootstrap') {
      /* 화면 처음 열 때 필요한 표를 한 번에, 서버 안에서 동시에 읽어서 돌려줌 (요청 한 번 = 함수 시작 한 번) */
      const startedAt = Date.now();
      const nextSince = new Date(startedAt - CHANGES_OVERLAP_MS).toISOString();
      const wanted = Array.isArray(body.database_ids) && body.database_ids.length
        ? [...new Set(body.database_ids.map((id) => tableKey(id)).filter(Boolean))]
        : Object.keys(TABLES);
      const keys = wanted.filter((key) => !who.scope || scopeAllows(who, key));
      const results = {};
      const errors = {};
      await Promise.all(keys.map(async (key) => {
        try {
          const pages = await listRows(key, {});
          results[key] = who.scope ? scopeRows(who, key, pages) : pages;
        } catch (e) {
          errors[key] = e.message || String(e);
        }
      }));
      res.setHeader?.('Server-Timing', `db;dur=${Date.now() - startedAt}`);
      return reply(req, res, 200, { now: nextSince, results, errors });
    }

    if (action === 'changes') {
      /* 기준 시각은 읽기 시작 전에 정하고 몇 초 겹치게 둠: 읽는 도중 들어온 수정이 영영 빠지지 않도록 */
      const nextSince = new Date(Date.now() - CHANGES_OVERLAP_MS).toISOString();
      const since = body.since ? String(body.since) : '';
      const keys = Object.keys(TABLES).filter((key) => !who.scope || scopeAllows(who, key));
      const upserts = {};
      const deleted = {};
      const errors = {};
      await Promise.all(keys.map(async (key) => {
        let pages;
        try {
          pages = await listRows(key, since ? { since } : {});
        } catch (e) {
          /* 아직 만들지 않은 선택 표(주문별 환불 등)가 없다고 변경분 전체를 실패시키지 않음 */
          if (!TABLES[key].optional) throw e;
          errors[key] = e.message || String(e);
          return;
        }
        const live = pages.filter((p) => !p.archived);
        const gone = pages.filter((p) => p.archived);
        upserts[key] = who.scope ? scopeRows(who, key, live) : live;
        deleted[key] = (who.scope ? scopeRows(who, key, gone) : gone).map((p) => p.id);
      }));
      return reply(req, res, 200, { now: nextSince, upserts, deleted, ...(Object.keys(errors).length ? { errors } : {}) });
    }

    if (action === 'inbound') {
      /* 제품 > 입고 일정: EK INT가 보낸 발주 품목 (팀원만, 읽기 전용). brand = 화면의 브랜드 이름 */
      const key = inboundBrandKey(body.brand);
      if (!key) return reply(req, res, 200, { results: [], brand: null });
      let rows;
      try {
        rows = await restAll('ek_inbound', { brand: 'eq.' + key, order: 'expected_date.asc.nullslast,order_no.asc,line_no.asc' });
      } catch (e) {
        return res.status(200).json({ results: [], brand: key, error: '입고 일정 표를 읽지 못했습니다: ' + (e.message || e) });
      }
      return reply(req, res, 200, { results: rows, brand: key });
    }

    if (action === 'productdev' || action === 'collabs') {
      /* 제품 > 개발 · 시딩: 다른 도구가 채우는 notion.product_dev / collaborations (팀원만, 읽기 전용). brand = 화면의 브랜드 이름 */
      const view = action === 'productdev' ? 'product_dev_read' : 'collaborations_read';
      const want = normName(body.brand);
      let rows;
      try {
        rows = await restAll(view, {});
      } catch (e) {
        const msg = String(e.message || e);
        const missing = /PGRST205|42P01|Could not find the table|does not exist/i.test(msg);
        return res.status(200).json({ results: [], missing, error: missing ? '' : '표를 읽지 못했습니다: ' + msg });
      }
      return reply(req, res, 200, { results: rows.filter((r) => want && normName(r.brand) === want) });
    }

    if (action === 'thrboard' || action === 'thrapprove' || action === 'thrrewrite' || action === 'threxclude') {
      /* 콘텐츠 > 업로드 계획 > 스레드: 주간 검토(승인·다시 쓰기)와 다음 주 레퍼런스 빼기. 팀원만. threads_ops는 public 함수로만 엶 */
      const reviewer = String(who.member || who.email || (who.admin ? '관리자' : '') || '').slice(0, 80) || null;
      const reasons = Array.isArray(body.reasons) ? body.reasons.map((r) => String(r)).filter(Boolean).slice(0, 7) : null;
      const note = body.note ? String(body.note).slice(0, 500) : null;
      try {
        if (action === 'thrboard') {
          const week = String(body.week || '');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return res.status(400).json({ message: 'week는 YYYY-MM-DD(월요일)입니다' });
          const data = await rest('rpc/threads_week_board', { method: 'POST', body: { p_week: week } });
          return reply(req, res, 200, data || {});
        }
        if (action === 'thrapprove') {
          const id = Number(body.revision_id);
          if (!id || typeof body.final_text !== 'string') return res.status(400).json({ message: 'revision_id와 final_text가 필요합니다' });
          const row = await rest('rpc/threads_approve_draft', { method: 'POST', body: { p_revision_id: id, p_final_text: body.final_text, p_reasons: reasons, p_note: note, p_reviewer: reviewer } });
          return res.status(200).json({ ok: true, revision: row });
        }
        if (action === 'thrrewrite') {
          const id = Number(body.revision_id);
          if (!id || !reasons || !reasons.length) return res.status(400).json({ message: 'revision_id와 이유가 필요합니다' });
          const row = await rest('rpc/threads_request_rewrite', { method: 'POST', body: { p_revision_id: id, p_reasons: reasons, p_note: note, p_reviewer: reviewer } });
          return res.status(200).json({ ok: true, revision: row });
        }
        const id = Number(body.pick_id);
        if (!id || !body.reason) return res.status(400).json({ message: 'pick_id와 이유가 필요합니다' });
        const row = await rest('rpc/threads_exclude_pick', { method: 'POST', body: { p_pick_id: id, p_reason: String(body.reason), p_note: note, p_by: reviewer } });
        return res.status(200).json({ ok: true, pick: row });
      } catch (e) {
        const msg = String(e.message || e);
        const missing = /PGRST202|Could not find the function|does not exist/i.test(msg);
        return res.status(missing ? 200 : 400).json({ missing, message: missing ? '' : msg });
      }
    }

    if (action === 'upload') {
      const { filename, content_type, data } = body;
      if (!data) return res.status(400).json({ message: '파일 데이터가 없습니다' });
      const bytes = Buffer.from(data, 'base64');
      if (bytes.length > 9 * 1024 * 1024) return res.status(413).json({ message: '파일이 너무 큽니다 (9MB 이하)' });
      const saved = await uploadFile({ filename, contentType: content_type, bytes });
      return res.status(200).json(saved);
    }

    if (action === 'create') {
      const key = tableKey(body.database_id);
      if (!key) return res.status(403).json({ message: '허용되지 않은 DB입니다' });
      const page = await createRow(key, body.properties || {});
      return res.status(200).json(page);
    }

    if (action === 'update' || action === 'delete') {
      if (!body.page_id) return res.status(400).json({ message: 'page_id가 없습니다' });
      const found = await findRow(body.page_id, Object.keys(TABLES));
      if (!found) return res.status(404).json({ message: '페이지를 찾지 못했습니다' });
      if (action === 'delete') {
        await archiveRow(found.key, found.id);
        return res.status(200).json({ ok: true, id: found.id });
      }
      const page = await updateRow(found.key, found.id, body.properties || {});
      return res.status(200).json(page);
    }

    if (action === 'schema') {
      const key = tableKey(body.database_id);
      if (!key) return res.status(403).json({ message: '허용되지 않은 DB입니다' });
      return res.status(200).json({ object: 'database', id: TABLES[key].id });
    }

    return res.status(400).json({ message: '모르는 action: ' + action });
  } catch (e) {
    const status = e.status || 500;
    return res.status(status).json({ message: e.message || String(e) });
  }
}

let memberCache = { at: 0, list: [] };
const tokenCache = new Map();
export function resetMemberCache() { memberCache = { at: 0, list: [] }; tokenCache.clear(); }

/* 구글 로그인 허용 계정: config 표의 'members' 행 [{email, name}] */
async function loadMembers() {
  if (Date.now() - memberCache.at < 60_000) return memberCache.list;
  const pages = await listRows('config', {});
  const row = pages.find((p) => titleOf(p.properties?.['항목']) === 'members');
  const raw = (row?.properties?.['값']?.rich_text || []).map((t) => t.plain_text).join('');
  let list = [];
  try { list = JSON.parse(raw); } catch { list = []; }
  memberCache = { at: Date.now(), list: Array.isArray(list) ? list : [] };
  return memberCache.list;
}

/* Supabase Auth에 토큰을 보여 주고 로그인한 사람의 이메일을 받음 */
async function googleUser(token) {
  const hit = tokenCache.get(token);
  if (hit && Date.now() - hit.at < 60_000) return hit.user;
  const { url, key } = requireConfig();
  const r = await fetch(url + '/auth/v1/user', { headers: { ...authHeaders(key), apikey: key, Authorization: 'Bearer ' + token } });
  const user = r.ok ? await r.json().catch(() => null) : null;
  if (tokenCache.size > 200) tokenCache.clear();
  tokenCache.set(token, { at: Date.now(), user });
  return user;
}

export async function authorize(req) {
  const bearer = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
  /* 관리자 비밀번호 접속은 없앰. 팀원 구글 계정(Bearer)만 */
  if (header(req, 'x-admin-key')) return { status: 401, error: '관리자 비밀번호 접속은 종료됐습니다. 팀원 구글 계정으로 로그인해 주세요' };
  if (bearer) {
    const user = await googleUser(bearer);
    const email = String(user?.email || '').toLowerCase();
    if (!email) return { status: 401, error: '로그인이 만료됐습니다. 다시 로그인해 주세요' };
    const m = (await loadMembers()).find((x) => String(x.email || '').toLowerCase().trim() === email);
    if (!m) return { status: 403, error: `등록되지 않은 구글 계정입니다 (${email}). 설정에서 계정을 추가해 달라고 요청하세요` };
    return { admin: true, via: 'google', email, member: m.name || '' };
  }
  /* 공유 링크·임베드 기능은 없앰(2026-12-04): 팀원 구글 계정만 읽고 씀 */
  if (header(req, 'x-share-key')) return { status: 401, error: '공유 링크 기능이 종료됐습니다. 팀원 구글 계정으로 로그인해 주세요' };
  if (header(req, 'x-embed-brand')) return { status: 401, error: '임베드 기능이 종료됐습니다. 팀원 구글 계정으로 로그인해 주세요' };
  return { status: 401, error: '팀원 구글 계정으로 로그인해 주세요' };
}

async function loadBrands() {
  if (Date.now() - brandCache.at < 60_000) return brandCache.list;
  const pages = await listRows('config', {});
  const row = pages.find((p) => titleOf(p.properties?.['항목']) === 'brands');
  const raw = (row?.properties?.['값']?.rich_text || []).map((t) => t.plain_text).join('');
  let list = [];
  try { list = JSON.parse(raw); } catch { list = []; }
  brandCache = { at: Date.now(), list: Array.isArray(list) ? list : [] };
  return brandCache.list;
}

function scopeAllows(who, name) {
  if (name === 'config') return true;
  if (name === 'inquiries' || name === 'traffic') return who.scope === 'share' && who.brand.id === TRAFFIC_BRAND;
  return (who.scope === 'share' ? SHARE_DBS : EMBED_DBS).includes(name);
}

function scopeRows(who, name, rows) {
  if (name === 'traffic') return rows;
  if (name === 'inquiries') return rows.map((p) => ({ id: p.id, properties: pick(p.properties, INQ_PROPS) }));
  if (name === 'config') {
    const { shareKey, ...rest } = who.brand;
    const one = JSON.stringify([who.scope === 'share' ? who.brand : rest]);
    return rows.filter((p) => titleOf(p.properties?.['항목']) === 'brands').map((p) => ({
      id: p.id,
      properties: {
        '항목': p.properties['항목'],
        '값': { rich_text: [{ type: 'text', text: { content: one }, plain_text: one }] },
      },
    }));
  }
  const keys = [who.brand.name, who.brand.ko, ...(who.brand.aliases || [])].map(normName).filter(Boolean);
  return rows.filter((p) => {
    const P = p.properties || {};
    const v = normName((P['브랜드'] || P['Brand'])?.select?.name);
    return v && keys.includes(v);
  });
}

function header(req, name) {
  const v = String(Array.isArray(req.headers[name]) ? req.headers[name][0] : req.headers[name] || '').trim();
  try { return decodeURIComponent(v); } catch { return v; }
}
const normName = (s) => String(s || '').toLowerCase().replace(/\(.*?\)/g, '').replace(/[\s\-_.()（）]/g, '');
/* 화면 브랜드 이름 → EK가 보내는 브랜드 키 (DDL ek_read.brand_key 와 같은 규칙) */
export function inboundBrandKey(name) {
  const n = normName(name);
  if (['vivicate', 'bbkt', '비비케이트'].includes(n)) return 'BBKT';
  if (['ruhel', '루엘'].includes(n)) return '루엘';
  return null;
}
const titleOf = (p) => (p?.title || []).map((t) => t.plain_text).join('');
function pick(obj, keys) {
  const o = {};
  for (const k of keys) if (obj && k in obj) o[k] = obj[k];
  return o;
}
function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}
