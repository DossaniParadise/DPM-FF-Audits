// Shared suggestions for the DPM FF Audits review.
// Each reviewer's suggestions are one JSON file: marks/<name>/<time>.json (older copies are removed on save).
import { put, list, del } from '@vercel/blob';

const ADMIN = 'usmank';
const key = n => String(n || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

async function allBlobs(prefix) {
  const out = []; let cursor;
  do { const r = await list({ prefix, cursor, limit: 1000 }); out.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; } while (cursor);
  return out;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();
  try {
    if (req.method === 'GET') {
      const me = key(req.query.name);
      if (!me) return res.status(400).json({ error: 'Enter a name.' });
      const admin = me === ADMIN;
      const latest = {};
      for (const b of await allBlobs('marks/')) {
        const [, k, f] = b.pathname.split('/'); const ts = parseInt(f, 10);
        if (!latest[k] || ts > latest[k].ts) latest[k] = { ts, url: b.url };
      }
      const rows = await Promise.all(Object.entries(latest).map(async ([k, v]) => {
        try { const r = await fetch(v.url, { cache: 'no-store' }); return { k, d: await r.json() }; } catch { return null; }
      }));
      const all = {}; let i = 0;
      for (const row of rows.filter(Boolean)) {
        const { k, d } = row;
        const id = k === me ? 'me' : admin ? k : 'r' + (++i);
        all[id] = { who: (admin || k === me) ? d.name : null, m: d.m || {} };
      }
      return res.status(200).json({ admin, all });
    }
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const k = key(body.name);
      if (!k) return res.status(400).json({ error: 'Enter a name.' });
      const m = body.m && typeof body.m === 'object' && !Array.isArray(body.m) ? body.m : {};
      const text = JSON.stringify({ name: String(body.name).trim().slice(0, 40), m });
      if (text.length > 300000) return res.status(413).json({ error: 'Too large.' });
      const ts = Date.now();
      await put(`marks/${k}/${ts}.json`, text, { access: 'public', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 });
      const old = (await allBlobs(`marks/${k}/`)).filter(b => parseInt(b.pathname.split('/')[2], 10) < ts).map(b => b.url);
      if (old.length) await del(old);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message || e) });
  }
}
