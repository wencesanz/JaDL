// /api/ogimage on Cloudflare Pages — same as api/ogimage.ts on Vercel: fetches
// a studio's homepage, finds its Open Graph image and redirects to it.
export async function onRequestGet({ request }) {
  const target = new URL(request.url).searchParams.get('url');
  if (!target || !/^https?:\/\//i.test(target)) return new Response('Bad url', { status: 400 });
  try {
    const res = await fetch(target, {
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; JustADesignListBot/1.0; +https://justadesignlist.com)',
        accept: 'text/html,application/xhtml+xml',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return new Response('Fetch failed', { status: 404 });
    const html = (await res.text()).slice(0, 150000);
    const pick = (prop) => {
      const a = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i'));
      if (a) return a[1];
      const b = html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, 'i'));
      return b ? b[1] : null;
    };
    let img = pick('og:image:secure_url') || pick('og:image:url') || pick('og:image') || pick('twitter:image') || pick('twitter:image:src');
    if (!img) return new Response('No image', { status: 404 });
    img = img.trim();
    if (img.startsWith('//')) img = 'https:' + img;
    else if (!/^https?:\/\//i.test(img)) img = new URL(img, target).href;
    return new Response(null, { status: 302, headers: { location: img, 'cache-control': 'public, max-age=86400, s-maxage=86400' } });
  } catch {
    return new Response('Error', { status: 404 });
  }
}
