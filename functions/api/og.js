// /api/og on Cloudflare Pages: serves the pre-rendered share card
// (og/<key>.png, made by scripts/og-static.mjs) for the same URLs the pages
// already use, e.g. /api/og?name=Kontrapunkt or /api/og?kind=city&value=Berlin.
// Falls back to the site card when a card is missing.
async function keyFor(params) {
  const kind = (params.get('kind') || '').toLowerCase();
  const value = params.get('value') || '';
  const key = kind && value ? `kind=${kind}&value=${value}` : `name=${(params.get('name') || 'Just a Design List').slice(0, 80)}`;
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const key = await keyFor(url.searchParams);
  let res = await env.ASSETS.fetch(new URL(`/og/${key}.png`, url.origin));
  if (!res.ok) res = await env.ASSETS.fetch(new URL('/og-jadl.png', url.origin));
  return new Response(res.body, {
    status: 200,
    headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400, s-maxage=604800' },
  });
}
