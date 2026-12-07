// Static share cards live in og/<key>.png (made by og-static.mjs). Same key rule
// as og-static.mjs and functions/api/og.js. If the card isn't there yet (a studio
// added in this same sync), keep the dynamic /api/og URL as a fallback.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';

export function ogStatic({ kind, value, name }, base, fallback) {
  const k = kind && value ? `kind=${String(kind).toLowerCase()}&value=${value}` : `name=${String(name || 'Just a Design List').slice(0, 80)}`;
  const key = createHash('sha1').update(k).digest('hex').slice(0, 16);
  return existsSync(`og/${key}.png`) ? `${base}/og/${key}.png` : fallback;
}
