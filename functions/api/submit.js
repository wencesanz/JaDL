// /api/submit on Cloudflare Pages — same as api/submit.mjs on Vercel: opens a
// GitHub issue for each studio suggestion. Set SUBMIT_GITHUB_TOKEN and
// SUBMIT_GITHUB_REPO in the Pages project (Settings → Variables and Secrets).

const MAX = (s, n) => String(s || '').slice(0, n).trim();

export async function onRequest({ request, env }) {
  const json = (status, data, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...extra } });
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed' }, { Allow: 'POST' });

  const token = env.SUBMIT_GITHUB_TOKEN;
  const repo = env.SUBMIT_GITHUB_REPO;
  if (!token || !repo) {
    return json(500, { error: 'Submission endpoint not configured.' });
  }

  let b = {};
  try { b = JSON.parse(await request.text()); } catch { b = {}; }
  if (!b || typeof b !== 'object') b = {};

  // Honeypot — bots fill every field; humans never see this one.
  if (b.website2) return json(200, { ok: true });

  const name = MAX(b.name, 120);
  const url = MAX(b.url, 300);
  if (!name || !url) {
    return json(400, { error: 'Studio name and website are required.' });
  }

  const row = (label, value) => `| ${label} | ${MAX(value, 300) || '—'} |`;
  const body = [
    '### Studio',
    '',
    '| | |',
    '|---|---|',
    row('Name', name),
    row('Website', url),
    row('Instagram', b.ig),
    row('Disciplines', b.categories),
    row('City', b.city),
    row('Country', b.country),
    row('Founded', b.founded),
    row('Team size', b.size),
    '',
    '### Description',
    '',
    MAX(b.description, 2000) || '—',
    '',
    '### Submitter',
    '',
    '| | |',
    '|---|---|',
    row('Name', b.submitterName),
    row('Email', b.submitterEmail),
    row('Relation', b.relation),
    '',
    '### Notes to editor',
    '',
    MAX(b.notes, 2000) || '—',
    '',
    '_Submitted via justadesignlist.com/submit_',
  ].join('\n');

  try {
    const gh = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Accept': 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'jadl-submit',
      },
      body: JSON.stringify({
        title: `Studio submission — ${name}`,
        body,
        labels: ['submission'],
      }),
    });

    if (!gh.ok) {
      const errText = await gh.text();
      console.error('GitHub API error', gh.status, errText);
      return json(502, { error: 'Could not record the submission.' });
    }

    return json(200, { ok: true });
  } catch (err) {
    console.error('submit failed', err);
    return json(502, { error: 'Could not record the submission.' });
  }
}
