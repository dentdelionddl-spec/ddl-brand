// 제품별 판매: 쇼피파이 주문 품목 불러오기
//
// POST /api/shopify-sync  { brandId, brandName, from? }   팀원 구글 로그인 필요. 매출·손익 탭 버튼·자동 새로고침
// GET  /api/shopify-sync                                   Vercel 크론 (Authorization: Bearer CRON_SECRET). 연결된 브랜드 전부, 최근 45일
//
// 연결 안 된 브랜드는 { configured:false } 만 돌려줍니다.

import { authorize } from './notion.js';
import { SHOP_BRANDS, defaultFrom, shopBrandOf, shopConfig, syncBrand } from '../lib/shopify-sales.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export default async function handler(req, res) {
  const allowed = (process.env.ALLOW_ORIGIN || 'https://ddl-brand.vercel.app').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : (allowed.includes(origin) ? origin : allowed[0]));
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  try {
    if (req.method === 'GET') {
      const secret = process.env.CRON_SECRET;
      const bearer = String(req.headers?.authorization || '').replace(/^Bearer\s+/i, '').trim();
      if (!secret || bearer !== secret) return res.status(401).json({ message: '크론 전용 주소입니다' });
      const out = {};
      for (const [id, name] of Object.entries(SHOP_BRANDS)) {
        const conf = shopConfig(id);
        if (!conf) { out[id] = { configured: false }; continue; }
        try { out[id] = { configured: true, ...(await syncBrand({ id, name }, conf, defaultFrom())) }; }
        catch (e) { out[id] = { configured: true, error: e.message || String(e) }; }
      }
      return res.status(200).json({ ok: true, brands: out });
    }
    if (req.method !== 'POST') return res.status(405).json({ message: 'GET·POST만 받습니다' });

    const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
    if (!body) return res.status(400).json({ message: '요청 본문이 JSON이 아닙니다' });
    const who = await authorize(req);
    if (who.error) return res.status(who.status).json({ message: who.error });

    const brand = shopBrandOf({ id: body.brandId, name: body.brandName });
    if (!brand) return res.status(200).json({ configured: false, reason: '쇼피파이를 쓰는 브랜드가 아닙니다' });
    const conf = shopConfig(brand.id);
    if (!conf) return res.status(200).json({ configured: false, brand: brand.name, reason: '쇼피파이 연결 정보가 아직 없습니다' });
    const from = DAY.test(String(body.from || '')) ? body.from : defaultFrom();
    const r = await syncBrand(brand, conf, from);
    return res.status(200).json({ configured: true, brand: brand.name, from, ...r });
  } catch (e) {
    return res.status(e.status || 500).json({ message: e.message || String(e) });
  }
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}
