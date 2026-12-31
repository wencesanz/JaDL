#!/usr/bin/env node
/**
 * build.mjs — compiles the view sources (*.jsx in the repo root) into the
 * files the site loads (dist/*.js).
 *
 *   node scripts/build.mjs           # write dist/*.js
 *   node scripts/build.mjs --check   # fail if dist/ is out of date
 *
 * The .jsx files are the only place to edit views. Each is wrapped in its own
 * function scope, exactly as the site expects; shared pieces are passed on
 * window (see Object.assign(window, …) at the end of each file).
 * Then it joins every script the page needs (except React) into one file,
 * dist/bundle.<hash>.js, and points index.html at it: one request instead of
 * ~20 per visit, cached for a year (the name changes when the content does).
 * The order is the BUNDLE list below. Run the prerender scripts afterwards so
 * the generated pages pick up the new name.
 */
import { readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { transform } from 'esbuild';

const check = process.argv.includes('--check');
const names = (await readdir('.')).filter((f) => f.endsWith('.jsx')).map((f) => f.replace(/\.jsx$/, '')).sort();

let stale = [];
for (const name of names) {
  const src = await readFile(`${name}.jsx`, 'utf8');
  const { code } = await transform(src, { loader: 'jsx', jsx: 'transform', charset: 'utf8', sourcefile: `${name}.jsx`, target: 'es2020' });
  const out = `(function(){\n"use strict";\n${code}})();\n`;
  const path = `dist/${name}.js`;
  let current = null;
  try { current = await readFile(path, 'utf8'); } catch {}
  if (current === out) continue;
  if (check) stale.push(path);
  else { await writeFile(path, out, 'utf8'); console.log(`built ${path}`); }
}
if (check) {
  if (stale.length) {
    console.error(`Out of date (run node scripts/build.mjs): ${stale.join(', ')}`);
    process.exit(1);
  }
  console.log(`dist/ is up to date (${names.length} files).`);
}

// ---- one bundle for the page ----
const BUNDLE = [
  'data.js', 'scroll_fx.js', 'social.js', 'community.js', 'sound.js', 'track.js',
  'dist/chrome.js', 'dist/home_shots.js', 'dist/index_view.js', 'dist/studios_view.js', 'dist/other_views.js',
  'dist/geo_map.js', 'dist/project_view.js', 'dist/ig_share.js', 'dist/submit_view.js',
  'dist/tweaks.js', 'dist/favorites.js', 'dist/random.js', 'dist/todays_pick.js',
  'dist/recently_viewed.js', 'dist/collections.js', 'dist/app.js', 'webmcp.js',
];
let joined = '';
for (const f of BUNDLE) joined += `/* ${f} */\n${await readFile(f, 'utf8')}\n;\n`;
const { code: bundled } = await transform(joined, { loader: 'js', minifyWhitespace: true, minifySyntax: true, target: 'es2020', charset: 'utf8' });
const hash = createHash('sha256').update(bundled).digest('hex').slice(0, 10);
const bundleName = `dist/bundle.${hash}.js`;
const tag = `<script src="/${bundleName}"></script>`;
const html = await readFile('index.html', 'utf8');
const re = /<!-- bundle:start -->[\s\S]*?<!-- bundle:end -->/;
if (!re.test(html)) { console.error('index.html has no <!-- bundle:start --> ... <!-- bundle:end --> block'); process.exit(1); }
const nextHtml = html.replace(re, `<!-- bundle:start -->\n  ${tag}\n  <!-- bundle:end -->`);
let haveBundle = true;
try { await readFile(bundleName); } catch { haveBundle = false; }
if (check) {
  if (!haveBundle || nextHtml !== html) {
    console.error(`Bundle out of date (run node scripts/build.mjs): ${bundleName}`);
    process.exit(1);
  }
  console.log(`bundle is up to date (${bundleName}).`);
} else {
  if (!haveBundle) await writeFile(bundleName, bundled, 'utf8');
  if (nextHtml !== html) await writeFile('index.html', nextHtml, 'utf8');
  for (const f of await readdir('dist')) if (/^bundle\.[0-9a-f]+\.js$/.test(f) && `dist/${f}` !== bundleName) await unlink(`dist/${f}`);
  console.log(`bundle ${bundleName} (${(bundled.length / 1024).toFixed(0)} KB, ${BUNDLE.length} files)`);
}
