#!/usr/bin/env node
/**
 * prerender.mjs
 *
 * Generates one STATIC html file per studio at studio/<slug>.html, using
 * index.html as the template but with per-studio <title>, meta description,
 * canonical, Open Graph / Twitter tags and JSON-LD (schema.org) baked into
 * the HTML source.
 *
 * Why: the site is a client-side SPA. Social crawlers (WhatsApp, X, LinkedIn,
 * Facebook, iMessage) do NOT run JavaScript, so they only ever see index.html's
 * generic <title>. Search engines render JS slowly and inconsistently. Baking
 * the meta + a small crawlable content snapshot into a real file per studio
 * fixes both — and the SPA still boots and hydrates over it as normal.
 *
 * "cleanUrls": true is set. An address with no file gets 404.html.
 *
 * Zero dependencies. Run after sync-notion.mjs (studios.json must exist).
 *
 * Env:
 *   TEMPLATE_PATH  default "index.html"
 *   DATA_PATH      default "studios.json"
 *   OUT_DIR        default "studio"
 *   SITE_BASE      default "https://justadesignlist.com"
 */

import { regionOf } from './regions.mjs';
import { place } from './places.mjs';
import { ogStatic } from './og-key.mjs';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';

const TEMPLATE_PATH = process.env.TEMPLATE_PATH || 'index.html';
const DATA_PATH     = process.env.DATA_PATH     || 'studios.json';
const OUT_DIR       = process.env.OUT_DIR       || 'studio';
const SITE_BASE     = process.env.SITE_BASE     || 'https://justadesignlist.com';

// Must match slugify() in app.jsx so URLs resolve to real routes.
function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
let ALL = [];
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

function attrEsc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
function htmlEsc(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

// Factual, per-studio description (no editorial blurb): disciplines, place,
// how many studios share its city or country, and when it was added.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function studioDesc(s, loc, all) {
  const list = (v) => String(v || '').split(',').map((t) => t.trim()).filter(Boolean);
  const cats = list(s.category).map((c) => c.toLowerCase()).slice(0, 3);
  const what = cats.length ? (cats.length > 1 ? cats.slice(0, -1).join(', ') + ' and ' + cats[cats.length - 1] : cats[0]) + ' practice' : 'design practice';
  const city = list(s.city)[0], country = list(s.country)[0];
  const n = (field, v) => all.filter((x) => x && list(x[field]).includes(v)).length;
  let where = '';
  const nc = city ? n('city', city) : 0;
  const nk = country ? n('country', country) : 0;
  if (nc > 1) where = ` One of ${nc} studios from ${city} on Just a Design List`;
  else if (nk > 1) where = ` ${city ? `The only studio from ${city}` : 'One'}${city ? ', one of' : ' of'} ${nk} from ${country} on Just a Design List`;
  else where = ' On Just a Design List';
  const d = s.created ? new Date(s.created) : null;
  const added = d && !isNaN(d) ? `, added in ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}` : '';
  return `${s.name}: ${what}${loc ? ' based in ' + loc : ''}.${where}${added}.`;
}

// Mirror of setMeta() in app.jsx for the "studio" route.
function metaForStudio(s) {
  const cat = (s.category || '').split(',')[0].trim();
  const loc = place(s, ALL, 'full');
  const loc1 = place(s, ALL, 'primary');
  const title = `${s.name} — ${cat}${loc1 ? ', ' + loc1 : ''} · Just a Design List`;
  const desc = studioDesc(s, loc1, ALL);
  const url = `${SITE_BASE}/studio/${studioSlug(s, ALL)}`;
  // Per-studio Open Graph card, generated on the fly by /api/og (see api/og.tsx).
  // A dynamic edge image keeps the repo clean and updates automatically as the
  // directory grows — reliable for crawlers like LinkedIn (unlike lazy mshots).
  const metaLine = [cat, loc1].filter(Boolean).join(' · ') || 'A curated directory of design practices';
  // v=2: block layout matching the "From the list" posts (bump to refresh crawler caches).
  const image = ogStatic({ name: s.name }, SITE_BASE, `${SITE_BASE}/api/og?name=${encodeURIComponent(s.name)}&meta=${encodeURIComponent(metaLine)}&v=2`);
  return { title, desc, url, image, cat, loc };
}

// Structured data — helps search engines understand each studio.
function jsonLd(s, m) {
  const sameAs = [];
  if (s.url) sameAs.push(s.url);
  if (s.ig) {
    const handle = String(s.ig).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, '').replace(/\/$/, '');
    if (handle) sameAs.push(`https://www.instagram.com/${handle}/`);
  }
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: s.name,
    url: m.url,
    description: m.desc,
  };
  if (sameAs.length) data.sameAs = sameAs;
  if (s.city || s.country) {
    data.address = {
      '@type': 'PostalAddress',
      ...(s.city ? { addressLocality: s.city } : {}),
      ...(s.country ? { addressCountry: s.country } : {}),
    };
  }
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: (() => {
      const country = String(s.country || '').split(',')[0].trim();
      const pairs = [['Home', `${SITE_BASE}/`]];
      if (country) pairs.push([country, `${SITE_BASE}/country/${slugify(country)}`]);
      else pairs.push(['Studios', `${SITE_BASE}/studios`]);
      pairs.push([s.name, m.url]);
      return pairs.map(([name, item], i) => ({ '@type': 'ListItem', position: i + 1, name, item }));
    })(),
  };
  return [data, breadcrumb]
    .map((d) => `<script type="application/ld+json">${JSON.stringify(d)}</script>`)
    .join('\n');
}

// A minimal, real content block for crawlers. The SPA replaces #root's
// children on hydration, so this only needs to be valid + informative.
function bodySnapshot(s, m) {
  const first = (v) => String(v || '').split(',')[0].trim();
  const city = first(s.city), country = first(s.country), cat = first(s.category);
  const region = regionOf(s.country);
  const facts = [
    ['Discipline', s.category],
    ['City', s.city],
    ['Country', s.country],
  ].filter(([, v]) => v);
  // Crawlable links to the collection pages this studio belongs to.
  const colls = [
    cat && [`/discipline/${slugify(cat)}`, cat],
    city && [`/city/${slugify(city)}`, city],
    country && [`/country/${slugify(country)}`, country],
    region && [`/region/${slugify(region)}`, region],
  ].filter(Boolean);
  // A few studios from the same city (or region), for internal linking.
  const near = ALL.filter((x) => x && x.name && x.name !== s.name && (city
    ? String(x.city || '').split(',').map((c) => c.trim()).includes(city)
    : region && regionOf(x.country) === region)).slice(0, 6);
  const collHtml = colls.length ? `<nav><ul>${colls.map(([href, label]) => `<li><a href="${attrEsc(href)}">${htmlEsc(label)}</a></li>`).join('')}</ul></nav>` : '';
  const nearHtml = near.length ? `<section><h2>More from ${htmlEsc(city || region)}</h2><ul>${near.map((x) => `<li><a href="/studio/${studioSlug(x, ALL)}">${htmlEsc(x.name)}</a></li>`).join('')}</ul></section>` : '';
  return `<div class="page" data-screen-label="studio"><main class="view wrap"><article><h1>${htmlEsc(s.name)}</h1><p>${htmlEsc(m.desc)}</p><dl>${facts.map(([k, v]) => `<dt>${htmlEsc(k)}</dt><dd>${htmlEsc(v)}</dd>`).join('')}</dl>${s.url ? `<p><a href="${attrEsc(s.url)}" rel="noopener">Visit ${htmlEsc(s.name)} \u2197\uFE0E</a></p>` : ''}${collHtml}</article>${nearHtml}</main></div>`;
}

function renderPage(template, s) {
  const m = metaForStudio(s);
  let html = template;

  const repl = (re, out) => { html = html.replace(re, out); };

  repl(/<title>[\s\S]*?<\/title>/, `<title>${htmlEsc(m.title)}</title>`);
  repl(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${attrEsc(m.desc)}">`);
  repl(/<link rel="canonical" href="[^"]*">/, `<link rel="canonical" href="${attrEsc(m.url)}">`);
  repl(/<meta property="og:type" content="[^"]*">/, `<meta property="og:type" content="article">`);
  repl(/<meta property="og:title" content="[^"]*">/, `<meta property="og:title" content="${attrEsc(m.title)}">`);
  repl(/<meta property="og:description" content="[^"]*">/, `<meta property="og:description" content="${attrEsc(m.desc)}">`);
  repl(/<meta property="og:url" content="[^"]*">/, `<meta property="og:url" content="${attrEsc(m.url)}">`);
  repl(/<meta name="twitter:title" content="[^"]*">/, `<meta name="twitter:title" content="${attrEsc(m.title)}">`);
  repl(/<meta name="twitter:description" content="[^"]*">/, `<meta name="twitter:description" content="${attrEsc(m.desc)}">`);

  // Point og:image / twitter:image at this studio's dynamic card.
  repl(/(<meta property="og:image" content=")[^"]*(">)/, `$1${attrEsc(m.image)}$2`);
  repl(/(<meta name="twitter:image" content=")[^"]*(">)/, `$1${attrEsc(m.image)}$2`);

  // JSON-LD before </head>.
  html = html.replace(/<\/head>/, `${jsonLd(s, m)}\n</head>`);

  // Swap the (template's) #root snapshot for this studio's snapshot.
  html = html.replace(
    /<div id="root">[\s\S]*?<\/div>(\s*<script src="(?:https:\/\/unpkg\.com\/react|\/vendor\/react))/,
    `<div id="root">${bodySnapshot(s, m)}</div>$1`
  );

  return html;
}

(async () => {
  const template = await readFile(TEMPLATE_PATH, 'utf8');
  const studios = JSON.parse(await readFile(DATA_PATH, 'utf8'));
  ALL = studios;

  // Clean & recreate the output dir so removed studios don't linger.
  await rm(OUT_DIR, { recursive: true, force: true });
  await mkdir(OUT_DIR, { recursive: true });

  const seen = new Set();
  let count = 0;
  for (const s of studios) {
    if (!s || !s.name) continue;
    const slug = studioSlug(s, studios);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    const html = renderPage(template, s);
    await writeFile(`${OUT_DIR}/${slug}.html`, html, 'utf8');
    count++;
  }
  console.log(`Prerendered ${count} studio pages into ${OUT_DIR}/`);
})().catch((err) => {
  console.error('PRERENDER FAILED:', err);
  process.exit(1);
});
