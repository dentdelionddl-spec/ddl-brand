// 광고 탭 읽기 전용 API. /api/threads-performance 와 같은 로그인·공유 확인을 씁니다.
// 임베드(브랜드 이름만 아는 주소)에는 광고비를 보여 주지 않습니다.

import { authorize } from './notion.js';
import { adBrandOf, loadAdRows, rangeOf } from '../lib/meta-ads.js';

export default async function handler(req, res) {
  const allowed = (process.env.ALLOW_ORIGIN || 'https://ddl-brand.vercel.app').split(',').map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : (allowed.includes(origin) ? origin : allowed[0]));
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Share-Key, X-Embed-Brand');
  res.setHeader('Access-Control-Max-Age', '86400');
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ message: 'POST만 받습니다' });

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body || {};
  if (!body) return res.status(400).json({ message: '요청 본문이 JSON이 아닙니다' });

  try {
    const who = await authorize(req);
    if (who.error) return res.status(who.status).json({ message: who.error });
    if (who.scope === 'embed') return res.status(403).json({ message: '임베드 화면에서는 광고 데이터를 볼 수 없습니다' });
    const brand = who.scope === 'share'
      ? who.brand
      : { id: String(body.brandId || ''), name: String(body.brandName || '') };
    const adBrand = adBrandOf(brand);
    const { from, to } = rangeOf(body.ym);
    const { rows, fetchedAt, currency } = await loadAdRows(adBrand, from, to);
    return res.status(200).json({ brandId: brand.id || '', adBrand, from, to, fetchedAt, currency, rows });
  } catch (e) {
    return res.status(e.status || 500).json({ message: e.message || String(e) });
  }
}

function safeParse(s) {
  try { return JSON.parse(s); } catch { return null; }
}
