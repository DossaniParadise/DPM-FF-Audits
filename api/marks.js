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
      // Who has the page open: each open page checks in about once a minute.
      if (req.query.here === '1' && !admin) {
        const nm = String(req.query.name).trim().slice(0, 40).replace(/[^A-Za-z0-9 .'-]/g, '');
        await put(`presence/${me}.json`, JSON.stringify({ name: nm }), { access: 'public', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true, cacheControlMaxAge: 60 });
      }
      let here;
      if (admin) {
        const ps = await allBlobs('presence/');
        here = await Promise.all(ps.map(async b => {
          let name = b.pathname.slice(9, -5);
          try { name = (await (await fetch(b.url + '?t=' + new Date(b.uploadedAt).getTime(), { cache: 'no-store' })).json()).name || name; } catch {}
          return { name, t: new Date(b.uploadedAt).getTime() };
        }));
      }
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
        all[id] = { who: (admin || k === me) ? d.name : null, m: d.m || {}, ...(admin ? { log: d.log || [] } : {}) };
      }
      return res.status(200).json({ admin, all, ...(admin ? { here, now: Date.now() } : {}) });
    }
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
      const k = key(body.name);
      if (!k) return res.status(400).json({ error: 'Enter a name.' });
      const m = body.m && typeof body.m === 'object' && !Array.isArray(body.m) ? body.m : {};
      const ts = Date.now();
      const mine = await allBlobs(`marks/${k}/`);
      const tsOf = b => parseInt(b.pathname.split('/')[2], 10);
      const last = mine.sort((a, b) => tsOf(b) - tsOf(a))[0];
      let prev = { m: {}, log: [] };
      if (last) { try { prev = await (await fetch(last.url, { cache: 'no-store' })).json(); } catch {} }
      // Every change to a question is kept, so the admin can see each flip.
      const log = Array.isArray(prev.log) ? prev.log : [];
      const pm = prev.m || {};
      const same = (x, y) => (x?.a || '') === (y?.a || '') && (x?.to || '') === (y?.to || '') && (x?.n || '') === (y?.n || '');
      for (const id of new Set([...Object.keys(pm), ...Object.keys(m)])) {
        if (!same(pm[id], m[id])) log.push({ t: ts, id, a: m[id]?.a || '', to: m[id]?.to || '', n: m[id]?.n || '' });
      }
      const text = JSON.stringify({ name: String(body.name).trim().slice(0, 40), m, log: log.slice(-5000) });
      if (text.length > 2000000) return res.status(413).json({ error: 'Too large.' });
      await put(`marks/${k}/${ts}.json`, text, { access: 'public', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 });
      const old = mine.filter(b => tsOf(b) < ts).map(b => b.url);
      if (old.length) await del(old);
      return res.status(200).json({ ok: true });
    }
    return res.status(405).json({ error: 'Method not allowed.' });
  } catch (e) {
    return res.status(500).json({ error: String(e && e.message || e) });
  }
}
