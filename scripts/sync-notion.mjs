#!/usr/bin/env node
/**
 * sync-notion.mjs
 *
 * Reads a Notion database and writes studios.json in the exact format
 * the Design Index site expects.
 *
 * Required env vars:
 *   NOTION_TOKEN  — Internal integration token (secret_...)
 *   DATABASE_ID   — The Notion database UUID
 *
 * Optional env vars:
 *   OUTPUT_PATH   — Default: studios.json
 *
 * This script has ZERO dependencies — uses built-in fetch (Node 18+).
 */

const NOTION_TOKEN = process.env.NOTION_TOKEN;
const DATABASE_ID = process.env.DATABASE_ID;
const OUTPUT_PATH = process.env.OUTPUT_PATH || 'studios.json';
const NOTION_VERSION = '2022-06-28';

if (!NOTION_TOKEN || !DATABASE_ID) {
  console.error('Missing NOTION_TOKEN or DATABASE_ID env var');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// Property name mapping
// ---------------------------------------------------------------------------
// Change these strings if your Notion columns are named differently.
// The script is case-insensitive and tolerant of extra spaces.
// ---------------------------------------------------------------------------
const FIELD_MAP = {
  name:     ['name', 'studio', 'nombre', 'title'],
  category: ['category', 'categoría', 'categoria', 'disciplines', 'discipline', 'tags'],
  city:     ['city', 'ciudad'],
  country:  ['country', 'país', 'pais'],
  ig:       ['ig', 'instagram'],
  url:      ['url', 'website', 'web', 'site'],
};

function findProp(properties, candidates) {
  const keys = Object.keys(properties);
  const lookup = new Map(keys.map(k => [k.toLowerCase().trim(), k]));
  for (const c of candidates) {
    const k = lookup.get(c.toLowerCase().trim());
    if (k) return properties[k];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Extract a plain-string value from any Notion property type
// ---------------------------------------------------------------------------
// Notion URLs typed without "https://" would become relative links on the site.
function withScheme(u) {
  const v = String(u || '').trim();
  if (!v) return v;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : 'https://' + v.replace(/^\/+/, '');
}

function extractValue(prop) {
  if (!prop) return '';
  switch (prop.type) {
    case 'title':
      return prop.title.map(t => t.plain_text).join('').trim();
    case 'rich_text':
      return prop.rich_text.map(t => t.plain_text).join('').trim();
    case 'url':
      return prop.url || '';
    case 'email':
      return prop.email || '';
    case 'phone_number':
      return prop.phone_number || '';
    case 'select':
      return prop.select?.name || '';
    case 'multi_select':
      return prop.multi_select.map(s => s.name).join(', ');
    case 'status':
      return prop.status?.name || '';
    case 'number':
      return prop.number != null ? String(prop.number) : '';
    case 'checkbox':
      return prop.checkbox ? 'true' : '';
    case 'date':
      return prop.date?.start || '';
    case 'people':
      return prop.people.map(p => p.name || '').join(', ');
    case 'files':
      return prop.files.map(f => f.external?.url || f.file?.url || '').join(', ');
    case 'formula':
      return extractFormula(prop.formula);
    case 'rollup':
      return extractRollup(prop.rollup);
    default:
      return '';
  }
}

function extractFormula(f) {
  if (!f) return '';
  if (f.type === 'string') return f.string || '';
  if (f.type === 'number') return f.number != null ? String(f.number) : '';
  if (f.type === 'boolean') return f.boolean ? 'true' : '';
  if (f.type === 'date') return f.date?.start || '';
  return '';
}

function extractRollup(r) {
  if (!r) return '';
  if (r.type === 'array') {
    return r.array.map(extractValue).filter(Boolean).join(', ');
  }
  if (r.type === 'number') return r.number != null ? String(r.number) : '';
  if (r.type === 'date') return r.date?.start || '';
  if (r.type === 'string') return r.string || '';
  return '';
}

// ---------------------------------------------------------------------------
// Query the Notion DB, paginating through all pages
// ---------------------------------------------------------------------------
async function fetchAllPages() {
  const all = [];
  let cursor = undefined;
  let page = 0;

  while (true) {
    page++;
    const body = {
      page_size: 100,
      ...(cursor ? { start_cursor: cursor } : {}),
    };

    // Retry with exponential backoff on 429 (rate limit) and 5xx errors.
    // Notion's public API limit is ~3 req/s averaged — we play it safe.
    let res;
    let attempt = 0;
    const maxAttempts = 6;
    while (true) {
      attempt++;
      res = await fetch(
        `https://api.notion.com/v1/databases/${DATABASE_ID}/query`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${NOTION_TOKEN}`,
            'Notion-Version': NOTION_VERSION,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        },
      );

      if (res.ok) break;

      const retriable = res.status === 429 || (res.status >= 500 && res.status < 600);
      if (!retriable || attempt >= maxAttempts) {
        const errText = await res.text();
        throw new Error(`Notion API error ${res.status}: ${errText}`);
      }

      // Honour Retry-After if present, otherwise exponential backoff
      const ra = Number(res.headers.get('retry-after'));
      const waitMs = (!isNaN(ra) && ra > 0)
        ? ra * 1000
        : Math.min(30000, 1000 * Math.pow(2, attempt));
      console.log(`  page ${page}: ${res.status}, retry ${attempt}/${maxAttempts - 1} in ${Math.round(waitMs / 1000)}s`);
      await new Promise((r) => setTimeout(r, waitMs));
    }

    const json = await res.json();
    all.push(...json.results);
    console.log(`  page ${page}: +${json.results.length} rows (total ${all.length})`);

    if (!json.has_more) break;
    cursor = json.next_cursor;

    // Gentle pacing between pages to stay under Notion's ~3 req/s ceiling
    await new Promise((r) => setTimeout(r, 350));
  }

  return all;
}

// ---------------------------------------------------------------------------
// Map a Notion page to our studio shape
// ---------------------------------------------------------------------------
function mapPage(page) {
  const p = page.properties;
  const studio = {
    name:     extractValue(findProp(p, FIELD_MAP.name)),
    category: extractValue(findProp(p, FIELD_MAP.category)),
    city:     extractValue(findProp(p, FIELD_MAP.city)),
    country:  extractValue(findProp(p, FIELD_MAP.country)),
    ig:       extractValue(findProp(p, FIELD_MAP.ig)),
    url:      withScheme(extractValue(findProp(p, FIELD_MAP.url))),
    created:  page.created_time || '',
    edited:   page.last_edited_time || '',
  };
  return studio;
}

// ---------------------------------------------------------------------------
// RSS feed
// ---------------------------------------------------------------------------
const SITE_URL   = process.env.SITE_URL   || 'https://justadesignlist.com';
const SITE_TITLE = process.env.SITE_TITLE || 'Just a Design List';
const SITE_DESC  = process.env.SITE_DESC  || 'A hand-edited list of design studios and freelances around the world. Curated by Wences Sanz-Alonso, from Madrid.';

function xmlEsc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// Must match slugify() in app.jsx so sitemap URLs resolve to real routes.
function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
// Studios whose names give the same slug (e.g. "Ensemble" and "ENSEMBLE") keep
// the plain slug for the oldest entry; later ones get their first city appended.
function studioSlug(s, list) {
  const base = slugify(s && s.name);
  const same = (list || []).filter((x) => x && x.name && slugify(x.name) === base);
  if (same.length < 2) return base;
  same.sort((a, b) => String(a.created || "").localeCompare(String(b.created || "")) || String(a.name).localeCompare(String(b.name)));
  if (same[0].name === s.name) return base;
  const city = slugify(String(s.city || "").split(",")[0]);
  return base + "-" + (city || String(same.findIndex((x) => x.name === s.name) + 1));
}

async function updateIndexDescription(studios) {
  const { readFile, writeFile } = await import('node:fs/promises');
  const path = 'index.html';
  let html;
  try {
    html = await readFile(path, 'utf8');
  } catch {
    console.warn(`Skipped ${path} (not found) — could not refresh the description count.`);
    return;
  }
  const countryCount = new Set(studios.map(s => s.country).filter(Boolean)).size;
  const sentence = `${studios.length} entries across ${countryCount} countries.`;
  const updated = html.replace(/\d+ entries across \d+ countries\./, sentence);
  if (updated !== html) {
    await writeFile(path, updated, 'utf8');
    console.log(`Updated index.html description: ${sentence}`);
  } else {
    console.log('index.html description already current.');
  }
}

async function writeSitemap(studios) {
  const { writeFile } = await import('node:fs/promises');
  const today = new Date().toISOString().slice(0, 10);
  const lines = [];
  const staticPages = [
    ['', '1.0', 'daily'],
    ['studios', '0.8', 'weekly'],
    ['geography', '0.6', 'weekly'],
    ['categories', '0.6', 'weekly'],
    ['look', '0.5', 'weekly'],
    ['about', '0.4', 'monthly'],
    ['submit', '0.4', 'monthly'],
  ];
  for (const [path, pr, cf] of staticPages) {
    lines.push(`  <url><loc>${SITE_URL}/${path}</loc><changefreq>${cf}</changefreq><priority>${pr}</priority></url>`);
  }
  const seen = new Set();
  for (const s of studios) {
    const slug = studioSlug(s, studios);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    let lastmod = today;
    if (s.edited) {
      const dt = new Date(s.edited);
      if (!isNaN(dt.getTime())) lastmod = dt.toISOString().slice(0, 10);
    }
    lines.push(`  <url><loc>${SITE_URL}/studio/${slug}</loc><lastmod>${lastmod}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>`);
  }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join('\n')}\n</urlset>\n`;
  await writeFile('sitemap.xml', xml, 'utf8');
}

async function writeFeed(studios) {
  const { writeFile } = await import('node:fs/promises');
  const sorted = [...studios].sort((a, b) => {
    const ta = (a.created || a.edited) ? new Date(a.created || a.edited).getTime() : 0;
    const tb = (b.created || b.edited) ? new Date(b.created || b.edited).getTime() : 0;
    return tb - ta;
  });
  const recent = sorted.slice(0, 30);

  const items = recent.map((s) => {
    const ts = (s.created || s.edited) ? new Date(s.created || s.edited).toUTCString() : new Date().toUTCString();
    const link = s.url || SITE_URL;
    const cats = (s.category || '').split(',').map(x => x.trim()).filter(Boolean);
    const loc = [s.city, s.country].filter(Boolean).join(', ');
    const desc = `${cats.join(' · ')}${loc ? ' — ' + loc : ''}.`;
    const guid = `${SITE_URL}/studio/${studioSlug(s, studios)}`;
    return `    <item>
      <title>${xmlEsc(s.name)}</title>
      <link>${xmlEsc(link)}</link>
      <guid isPermaLink="false">${xmlEsc(guid)}</guid>
      <pubDate>${ts}</pubDate>
      <description>${xmlEsc(desc)}</description>
${cats.map(c => `      <category>${xmlEsc(c)}</category>`).join('\n')}
    </item>`;
  }).join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEsc(SITE_TITLE)}</title>
    <link>${xmlEsc(SITE_URL)}</link>
    <description>${xmlEsc(SITE_DESC)}</description>
    <language>en</language>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    <atom:link href="${xmlEsc(SITE_URL)}/feed.xml" rel="self" type="application/rss+xml"/>
${items}
  </channel>
</rss>
`;
  await writeFile('feed.xml', xml, 'utf8');
}

// ---------------------------------------------------------------------------
// http -> https
// ---------------------------------------------------------------------------
// The same place written two ways in Notion ("Malaga" / "Málaga",
// "St.Gallen" / "St. Gallen") would give two collections with one address:
// the prerendered page shows one, the app the other, and Google sees a
// "soft 404". Use one spelling per place: the most common one; on a tie, the
// one with accents or spaces (usually the correct one).
function unifySpellings(studios) {
  const slug = (v) => String(v || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const parts = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const field of ['city', 'country', 'category']) {
    const seen = new Map();
    for (const s of studios) for (const v of parts(s[field])) {
      const k = slug(v);
      if (!seen.has(k)) seen.set(k, new Map());
      seen.get(k).set(v, (seen.get(k).get(v) || 0) + 1);
    }
    const best = new Map();
    for (const [k, forms] of seen) {
      if (forms.size < 2) continue;
      const score = (v) => [forms.get(v), (v.match(/[^\x00-\x7F]/g) || []).length, (v.match(/ /g) || []).length];
      const pick = [...forms.keys()].sort((a, b) => {
        const A = score(a), B = score(b);
        return B[0] - A[0] || B[1] - A[1] || B[2] - A[2] || a.localeCompare(b);
      })[0];
      best.set(k, pick);
      console.log(`Spelling: ${[...forms.keys()].join(' / ')} -> ${pick} (${field})`);
    }
    if (!best.size) continue;
    for (const s of studios) {
      if (!s[field]) continue;
      s[field] = parts(s[field]).map((v) => best.get(slug(v)) || v).join(', ');
    }
  }
}

async function upgradeToHttps(studios) {
  const todo = studios.filter((s) => /^http:\/\//i.test(s.url || ''));
  if (!todo.length) return;
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
  const label = (h) => { const p = h.split('.'); return p.length > 2 && p[p.length - 2].length <= 3 ? p[p.length - 3] : p[p.length - 2] || h; };
  const probe = async (url) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(url, { redirect: 'follow', signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 JustADesignList-Sync' } });
      try { await res.body?.cancel(); } catch {}
      return res.status < 400 || [401, 403, 429].includes(res.status) ? (res.url || url) : null;
    } catch { return null; } finally { clearTimeout(t); }
  };
  // Sites already verified stay upgraded without asking again, so a passing
  // network hiccup never flips a link back and forth between runs.
  const { readFile, writeFile } = await import('node:fs/promises');
  const KNOWN = 'scripts/https-ok.json';
  let known = [];
  try { known = JSON.parse(await readFile(KNOWN, 'utf8')); } catch {}
  const knownSet = new Set(known);
  let i = 0, up = 0, fresh = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < todo.length) {
      const s = todo[i++];
      const https = s.url.replace(/^http:/i, 'https:');
      if (knownSet.has(s.url)) { s.url = https; up++; continue; }
      const final = await probe(https);
      if (final && /^https:/i.test(final) && label(host(final)) === label(host(s.url))) { knownSet.add(s.url); s.url = https; up++; fresh++; }
    }
  }));
  const still = new Set(todo.map((s) => s.url.replace(/^https:/i, 'http:')));
  const next = [...knownSet].filter((u) => still.has(u)).sort();
  if (JSON.stringify(next) !== JSON.stringify(known)) await writeFile(KNOWN, JSON.stringify(next, null, 1) + '\n', 'utf8');
  console.log(`https: ${up} of ${todo.length} http:// websites shown as https:// (${fresh} newly checked).`);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------
(async () => {
  console.log(`Fetching from Notion database ${DATABASE_ID}...`);
  const pages = await fetchAllPages();
  console.log(`Fetched ${pages.length} rows total.`);

  const studios = pages
    .map(mapPage)
    .filter(s => s.name) // drop blank rows
    .sort((a, b) => a.name.localeCompare(b.name));

  console.log(`Mapped ${studios.length} studios.`);

  // Show http:// websites as https:// when the https version works and stays
  // on the same site. Notion keeps whatever was typed; only the site changes.
  await upgradeToHttps(studios);
  unifySpellings(studios);

  // Write JSON (compact-ish: one studio per line via indent 2)
  const { writeFile } = await import('node:fs/promises');
  await writeFile(OUTPUT_PATH, JSON.stringify(studios, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${OUTPUT_PATH}`);

  // Write RSS feed (latest 30 by Notion last_edited_time)
  await writeFeed(studios);
  console.log('Wrote feed.xml');

  // Write sitemap.xml (every page + one URL per studio)
  await writeSitemap(studios);
  console.log('Wrote sitemap.xml');

  // Keep the static homepage description (used by og:description, since the
  // homepage isn't prerendered) in sync with the real studio/country counts.
  await updateIndexDescription(studios);

  // Quick diagnostics
  const missing = studios.filter(s => !s.url && !s.ig);
  if (missing.length) {
    console.log(`Note: ${missing.length} studios have no url or ig.`);
  }
})().catch(err => {
  console.error('SYNC FAILED:', err);
  process.exit(1);
});
