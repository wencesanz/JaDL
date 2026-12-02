#!/usr/bin/env node
/**
 * og-static.mjs — renders every share card (the og:image of studio and
 * collection pages) to a static file, og/<key>.png, using the same design as
 * api/og.tsx. Needed on hosts without a free image function (Cloudflare
 * Pages); functions/api/og.js serves these files for the /api/og URLs the
 * pages already use.
 *
 * Incremental: og/manifest.json remembers what each card showed, so a run
 * only renders cards whose studio or collection changed, and deletes cards
 * that no longer exist. The first run renders everything (a few minutes).
 *
 *   node scripts/og-static.mjs          # needs @vercel/og, react, esbuild, sharp
 *   LIMIT=20 node scripts/og-static.mjs # try a few
 */
import { readFile, writeFile, mkdir, readdir, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { extname, join } from 'node:path';
import { build } from 'esbuild';
import sharp from 'sharp';

const OUT = 'og';
const LIMIT = Number(process.env.LIMIT || 0);
const CONCURRENCY = Number(process.env.CONCURRENCY || 4);

export function ogKey(params) {
  // Same rule as functions/api/og.js: a studio card is keyed by its name, a
  // collection card by kind + value. Other query parameters are ignored.
  const kind = (params.get('kind') || '').toLowerCase();
  const value = params.get('value') || '';
  const key = kind && value ? `kind=${kind}&value=${value}` : `name=${(params.get('name') || 'Just a Design List').slice(0, 80)}`;
  return createHash('sha1').update(key).digest('hex').slice(0, 16);
}

// Serve the repo so the card renderer can fetch fonts and studios.json.
const TYPES = { '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png' };
function serve() {
  return new Promise((ok) => {
    const srv = createServer(async (req, res) => {
      try {
        const p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
        if (p.includes('..')) throw 0;
        const body = await readFile(join(process.cwd(), p));
        res.writeHead(200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' });
        res.end(body);
      } catch { res.writeHead(404); res.end(); }
    });
    srv.listen(0, '127.0.0.1', () => ok(srv));
  });
}

const list = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);

(async () => {
  // Bundle api/og.tsx for Node.
  await build({ entryPoints: ['api/og.tsx'], bundle: true, platform: 'node', format: 'esm', outfile: '.og-render.mjs', external: ['@vercel/og', 'react'], jsx: 'automatic', logLevel: 'error' });
  const { default: render } = await import(process.cwd() + '/.og-render.mjs');
  const srv = await serve();
  const origin = `http://127.0.0.1:${srv.address().port}`;

  const studios = JSON.parse(await readFile('studios.json', 'utf8')).filter((s) => s && s.name);
  const jobs = new Map(); // key -> { query, sig }
  for (const s of studios) {
    const q = new URLSearchParams({ name: s.name });
    jobs.set(ogKey(q), { query: q.toString(), sig: [s.name, s.city, s.country, s.category].join('|') });
  }
  const KIND = { city: 'city', country: 'country', discipline: 'category' };
  for (const [kind, field] of Object.entries(KIND)) {
    const counts = new Map();
    for (const s of studios) for (const v of new Set(list(s[field]))) counts.set(v, (counts.get(v) || 0) + 1);
    for (const [value, n] of counts) {
      const q = new URLSearchParams({ kind, value });
      jobs.set(ogKey(q), { query: q.toString(), sig: `${kind}|${value}|${n}` });
    }
  }
  // Regions: the card shows the count of studios in the region.
  const regionsSrc = await readFile('scripts/regions.mjs', 'utf8').catch(() => '');
  if (regionsSrc) {
    const { REGIONS, regionOf } = await import(process.cwd() + '/scripts/regions.mjs');
    const counts = new Map();
    for (const s of studios) { const r = regionOf(s.country); if (r) counts.set(r, (counts.get(r) || 0) + 1); }
    const names = [...(REGIONS || []).map((r) => (Array.isArray(r) ? r[0] : r.name)), 'Rest of the world'];
    for (const name of names) {
      const q = new URLSearchParams({ kind: 'region', value: name });
      jobs.set(ogKey(q), { query: q.toString(), sig: `region|${name}|${counts.get(name) || 0}` });
    }
  }

  await mkdir(OUT, { recursive: true });
  let manifest = {};
  try { manifest = JSON.parse(await readFile(`${OUT}/manifest.json`, 'utf8')); } catch {}
  const have = new Set((await readdir(OUT)).filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)));

  let todo = [...jobs.entries()].filter(([k, j]) => manifest[k] !== j.sig || !have.has(k));
  if (LIMIT) todo = todo.slice(0, LIMIT);
  console.log(`Share cards: ${jobs.size} in total, ${todo.length} to render.`);

  let i = 0, done = 0, failed = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (i < todo.length) {
      const [k, j] = todo[i++];
      try {
        const res = await render(new Request(`${origin}/api/og?${j.query}`));
        if (!res.ok) throw new Error(String(res.status));
        const png = Buffer.from(await res.arrayBuffer());
        const out = await sharp(png).png({ compressionLevel: 9, palette: true, quality: 90 }).toBuffer();
        await writeFile(`${OUT}/${k}.png`, out);
        manifest[k] = j.sig;
      } catch (e) { failed++; console.warn(`  failed ${j.query}: ${e.message || e}`); }
      if (++done % 100 === 0) console.log(`  ${done}/${todo.length}`);
    }
  }));

  // Remove cards that no longer belong to anything.
  for (const k of Object.keys(manifest)) if (!jobs.has(k)) delete manifest[k];
  for (const f of await readdir(OUT)) if (f.endsWith('.png') && !jobs.has(f.slice(0, -4))) await rm(`${OUT}/${f}`);
  const sorted = Object.fromEntries(Object.entries(manifest).sort());
  await writeFile(`${OUT}/manifest.json`, JSON.stringify(sorted, null, 0) + '\n');
  srv.close();
  await rm('.og-render.mjs', { force: true });
  console.log(`Rendered ${done - failed}, failed ${failed}.`);
})().catch((e) => { console.error('OG FAILED:', e); process.exit(1); });
