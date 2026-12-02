#!/usr/bin/env node
/**
 * cloudflare.mjs — writes the Cloudflare Pages versions of vercel.json, so the
 * same repo can be served by either host:
 *
 *   _headers      response headers (vercel.json "headers")
 *   _redirects    redirects (vercel.json "redirects") and the page rewrites
 *   _routes.json  only /api/* runs Functions; everything else is static
 *
 * Runs in the sync, so redirects added there reach both hosts. Cloudflare
 * already serves /about for about.html (like cleanUrls) and 404.html for
 * unknown addresses. Functions live in functions/api/ (Pages Functions).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const cfg = JSON.parse(await readFile('vercel.json', 'utf8'));

// Vercel source patterns → Cloudflare paths. Cloudflare uses * (splat) and
// :name placeholders; alternations like (a|b|c) are expanded into one line each.
function expand(source) {
  const alt = source.match(/\(([^()*]+\|[^()*]+)\)/);
  if (alt && !alt[1].includes('.*')) {
    return alt[1].split('|').flatMap((v) => expand(source.replace(alt[0], v)));
  }
  let n = 0;
  return [source
    .replace(/\(\.\*\)/g, () => (n++ === 0 ? '*' : `:p${n}`))
    .replace(/:path\*$/, '*')];
}

// ---- _headers ----
const blocks = [];
for (const h of cfg.headers || []) {
  for (const path of expand(h.source)) {
    blocks.push([path, ...h.headers.map((x) => `  ${x.key}: ${x.value}`)].join('\n'));
  }
}
// Long-lived bundle: on Vercel /dist/(.*) covers it; keep explicit here too.
const headers = `# Generated from vercel.json by scripts/cloudflare.mjs — do not edit.\n\n${blocks.join('\n\n')}\n`;

// ---- _redirects ----
const lines = ['# Generated from vercel.json by scripts/cloudflare.mjs — do not edit.'];
for (const r of cfg.redirects || []) {
  for (const from of expand(r.source)) lines.push(`${from} ${r.destination} ${r.permanent === false ? 302 : 301}`);
}
// Rewrites: app routes served by the single-page index (status 200).
for (const r of cfg.rewrites || []) {
  for (const from of expand(r.source)) {
    // Cloudflare applies _redirects before static files, so only rewrite
    // addresses that have no prerendered page of their own.
    if (existsSync(`.${from}.html`)) continue;
    const to = r.destination === '/index' ? '/' : r.destination;
    lines.push(`${from} ${to} 200`);
  }
}
const redirects = lines.join('\n') + '\n';

// ---- _routes.json ----
const routes = JSON.stringify({ version: 1, include: ['/api/*'], exclude: [] }, null, 2) + '\n';

let changed = 0;
for (const [file, body] of [['_headers', headers], ['_redirects', redirects], ['_routes.json', routes]]) {
  let cur = '';
  try { cur = await readFile(file, 'utf8'); } catch {}
  if (cur !== body) { await writeFile(file, body); changed++; }
}
console.log(`Cloudflare files: ${changed ? 'updated' : 'unchanged'} (${(cfg.redirects || []).length} redirects, ${blocks.length} header rules).`);
