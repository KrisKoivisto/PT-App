// The page behind a shared title: https://what-to-watch-kk.netlify.app/t/movie/155
// Messages, Slack and the rest read its <meta> tags to build the preview: the title, a line about it, and a
// wide picture from the film. A person who opens it sees the poster and two buttons: get the app, or use the web version.
import { BUILT_IN_KEY } from '../../public/lib/config.js';
import { SERVICES, TOP_NAMES, safeLink } from '../../public/lib/leaving.js';
import { brand } from '../../public/lib/titles.js';

export const SITE = 'https://what-to-watch-kk.netlify.app';
export const APP_LINK = 'https://testflight.apple.com/join/xJhHzkgp'; // the friends link, until the App Store listing is live
const IMG = 'https://image.tmdb.org/t/p';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };

const NAMES = { ...TOP_NAMES, hulu: 'Hulu', peacock: 'Peacock', paramount: 'Paramount+', starz: 'Starz', pbs: 'PBS' };
const serviceId = (providerName) => Object.keys(SERVICES).find((id) => SERVICES[id].includes(brand(providerName))) ?? null;

// The sharer's name, as it may appear on the page: one line, no longer than a first name plus a bit.
export const cleanName = (v) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);

// Exact links the sharer's phone knew: ?l=netflix|https://www.netflix.com/title/70... (up to 4). Only a service's own
// host is believed, so a made-up link can't send anyone anywhere else.
export function exactLinks(params) {
  const out = {};
  for (const v of params.getAll('l').slice(0, 4)) {
    const i = v.indexOf('|');
    const id = v.slice(0, i);
    const url = i > 0 ? safeLink(id, v.slice(i + 1)) : null;
    if (url && !out[id]) out[id] = url;
  }
  return out;
}

// Where it streams, as logo tiles. The big services come first, most popular first; live-TV bundles (fubo,
// YouTube TV...) don't get a tile. A tile opens the title on that service when the sharer's phone knew
// the exact link, else the list of every way to watch (TMDB's page, from JustWatch). `logos` fills in a service's logo
// when TMDB's list for this title doesn't carry one, by service id.
const ORDER = ['netflix', 'prime', 'disney', 'hbo', 'hulu', 'apple', 'peacock', 'paramount', 'starz', 'pbs'];
const LIVE_TV = /fubo|youtube tv|sling|philo|directv|live tv|spectrum|vidgo/i;
export function tilesFor(providers, links, logos = {}) {
  const seen = new Set();
  const tiles = [];
  for (const p of providers?.list ?? []) {
    const id = serviceId(p.provider_name);
    const key = id ?? brand(p.provider_name);
    if (seen.has(key)) continue;
    seen.add(key);
    tiles.push({ id, name: NAMES[id] ?? p.provider_name.replace(/\s+(amazon channel|apple tv channel)$/i, ''), logo: p.logo_path, live: !id && LIVE_TV.test(p.provider_name), href: (id && links[id]) || providers.link || null, exact: !!(id && links[id]) });
  }
  for (const [id, href] of Object.entries(links)) if (!seen.has(id)) tiles.push({ id, name: NAMES[id] ?? id, logo: null, live: false, href, exact: true });
  for (const t of tiles) if (!t.logo && t.id) t.logo = logos[t.id] ?? null;
  const rank = (t) => (t.id ? ORDER.indexOf(t.id) : ORDER.length + (t.live ? 1 : 0));
  // One tap first, then the popular services in order; unknown ones keep TMDB's order.
  const sorted = tiles.map((t, i) => ({ t, i })).sort((a, b) => Number(b.t.exact) - Number(a.t.exact) || rank(a.t) - rank(b.t) || a.i - b.i).map(({ t }) => t);
  return sorted.filter((t) => !t.live).slice(0, 6);
}

// What a TMDB title record gives us, as the few fields the page needs.
export function shape(type, d) {
  if (!d || !(d.title || d.name)) return null;
  const date = d.release_date || d.first_air_date || '';
  return {
    type,
    id: d.id,
    title: d.title || d.name,
    year: date.slice(0, 4),
    overview: d.overview || d.tagline || '',
    poster: d.poster_path || null,
    backdrop: d.backdrop_path || null,
    score: d.vote_count >= 50 ? Number(d.vote_average).toFixed(1) : null,
    genres: (d.genres ?? []).slice(0, 3).map((g) => g.name),
  };
}

// The whole page. `t` is shape()'s answer, or null when TMDB had nothing (the page still works, just plain).
// `from` is the sharer's name, `tiles` where it streams (tilesFor).
export function page(t, { type, id, from = '', tiles = [], region = 'US', more = null }) {
  const url = `${SITE}/t/${type}/${id}`;
  const who = cleanName(from);
  const name = t ? `${t.title}${t.year ? ` (${t.year})` : ''}` : 'Have You Seen...';
  const kind = type === 'tv' ? 'Series' : 'Movie';
  const line = t ? [kind, ...t.genres].join(' · ') : '';
  const pitch = who ? `${who} thinks you’ll like` : 'A friend thinks you’ll like';
  const ogTitle = t ? `${pitch} ${t.title}` : 'Have You Seen...';
  const desc = t
    ? clip(`${name}. ${t.score ? `★ ${t.score} · ` : ''}${line}. ${t.overview}`, 200)
    : 'Swipe to keep track of what you have seen, and find what to watch next on the services you have.';
  // A wide picture makes a big preview; a poster only gets a small card.
  const wide = t?.backdrop ? `${IMG}/w1280${t.backdrop}` : null;
  const image = wide ?? (t?.poster ? `${IMG}/w780${t.poster}` : `${SITE}/icon-512.png`);
  const card = wide ? 'summary_large_image' : 'summary';
  const tile = (x) => `<a class="svc${x.exact ? ' exact' : ''}" href="${esc(x.href ?? '#')}"${x.href ? ' rel="noopener"' : ''}>${x.logo ? `<img src="${esc(`${IMG}/w92${x.logo}`)}" alt="">` : `<span class="nologo">${esc(x.name.slice(0, 2))}</span>`}<span>${esc(x.name)}</span>${x.exact ? '<em>▶ Watch</em>' : ''}</a>`;
  const oneTap = tiles.some((x) => x.exact);
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(ogTitle)} · Have You Seen...</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="${SITE}/icon-192.png">
<meta property="og:site_name" content="Have You Seen...">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(ogTitle)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image)}">${wide ? '\n<meta property="og:image:width" content="1280">\n<meta property="og:image:height" content="720">' : ''}
<meta name="twitter:card" content="${card}">
<meta name="twitter:title" content="${esc(ogTitle)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="theme-color" content="#111111">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#111;color:#fff;font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.bg{position:fixed;inset:0;background:${wide ? `url(${esc(wide)}) center/cover` : '#111'};opacity:.28;filter:blur(2px)}
main{position:relative;max-width:560px;margin:0 auto;padding:22px 20px 40px}
.top{display:flex;align-items:center;gap:12px;margin:0 0 24px}
.top img{width:40px;height:40px;border-radius:9px;flex:none}
.top p{margin:0;font-weight:800;font-size:1.05rem;line-height:1.2}.top b{color:#ffd400}
.top small{display:block;margin-top:2px;font:700 .62rem/1 system-ui;letter-spacing:.14em;text-transform:uppercase;color:#999}
.row{display:flex;gap:16px;align-items:flex-end}
.poster{width:128px;flex:none;border-radius:4px;box-shadow:0 10px 30px rgba(0,0,0,.5);aspect-ratio:2/3;background:#222}
h1{margin:0;font:800 1.9rem/1.08 system-ui;letter-spacing:-.02em}
.meta{margin:8px 0 0;color:#bbb;font-size:.9rem}
.score{margin:6px 0 0;font-weight:700;color:#ffd400}
p.about{margin:22px 0 24px;color:#ddd}
h2{margin:0 0 10px;font:800 .7rem/1 system-ui;letter-spacing:.14em;text-transform:uppercase;color:#999}
.svcs{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 28px}
.svc{display:flex;flex-direction:column;align-items:center;gap:6px;width:76px;color:#fff;text-decoration:none;font-size:.72rem;font-weight:600;text-align:center}
.svc img,.nologo{width:60px;height:60px;border-radius:13px;display:grid;place-items:center;background:#222;font-weight:800}
.svc.exact img,.svc.exact .nologo{box-shadow:0 0 0 2px #ffd400}
.one{display:flex;flex-direction:column;gap:3px;margin:0 0 14px;padding:12px 14px;border-radius:12px;background:#ffd400;color:#111}.one b{font:900 1.15rem/1.1 system-ui;letter-spacing:.02em;text-transform:uppercase}.one span{font-size:.82rem;font-weight:600}
.svc em{font-style:normal;font-size:.62rem;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#111;background:#ffd400;border-radius:4px;padding:2px 5px;margin-top:-2px}
.more{margin:-14px 0 24px}.more a{color:#ffd400;font-weight:700;font-size:.88rem}
.go{margin-top:6px}
.big{display:flex;align-items:center;gap:14px;padding:12px 16px;border-radius:16px;background:#1b1b1b;border:1.5px solid #333;color:#fff;text-decoration:none;font-weight:800;font-size:.9rem;text-align:center}
.big img{width:52px;height:52px;border-radius:12px}
.big.app{border-color:#ffd400}.big small{display:block;margin-top:2px;font-weight:600;font-size:.72rem;color:#999}
.fine{margin-top:22px;color:#888;font-size:.78rem}
</style></head>
<body><div class="bg"></div><main>
<div class="top"><img src="${SITE}/icon-192.png" alt=""><p>${who ? `<b>${esc(who)}</b> thinks you’ll like…` : 'A friend thinks you’ll like…'}<small>Have You Seen...</small></p></div>
${t ? `<div class="row">${t.poster ? `<img class="poster" src="${esc(`${IMG}/w342${t.poster}`)}" alt="">` : ''}<div>
<h1>${esc(t.title)}</h1>
<p class="meta">${esc([t.year, line].filter(Boolean).join(' · '))}</p>
${t.score ? `<p class="score">★ ${esc(t.score)} <span style="font-weight:400;color:#999">TMDB</span></p>` : ''}
</div></div>
<p class="about">${esc(clip(t.overview, 420))}</p>` : '<h1>Have You Seen...</h1><p class="about">Swipe to keep track of what you have seen, and find what to watch next on the services you have.</p>'}
${oneTap ? `<div class="one"><b>▶ One tap to watch</b><span>Opens it right in the streaming app. No searching.</span></div>` : ''}
${tiles.length ? `${oneTap ? '' : `<h2>Streaming on · ${esc(region)}</h2>`}<div class="svcs">${tiles.map(tile).join('')}</div>` : ''}
${more ? `<p class="more"><a href="${esc(more)}" rel="noopener">${tiles.length ? 'Every way to watch, rent or buy' : 'Where to watch, rent or buy'} ›</a></p>` : ''}
<div class="go">
<a class="big app" href="${esc(APP_LINK)}"><img src="${SITE}/icon-192.png" alt=""><span>Get the app<small>Free on iPhone</small></span></a>
</div>
<p class="fine">Movie and TV info from TMDB. Where to watch from JustWatch.</p>
</main></body></html>`;
}

const html = (body, status = 200) => new Response(body, {
  status,
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600, s-maxage=86400' },
});

export default async (req) => {
  const u = new URL(req.url);
  const [, , type, id] = u.pathname.split('/');
  if (!['movie', 'tv'].includes(type) || !/^\d{1,9}$/.test(id ?? '')) return html(page(null, { type: 'movie', id: 0 }), 404);
  const region = /^[A-Za-z]{2}$/.test(u.searchParams.get('r') ?? '') ? u.searchParams.get('r').toUpperCase() : 'US';
  const links = exactLinks(u.searchParams);
  const key = process.env.TMDB_KEY || BUILT_IN_KEY;
  const get = async (path) => { try { const r = await fetch(`https://api.themoviedb.org/3/${path}${path.includes('?') ? '&' : '?'}api_key=${key}`); return r.ok ? await r.json() : null; } catch { return null; } };
  // A service's logo, for a tile whose service TMDB's list for this title doesn't mention (only asked for when there are exact links).
  const logoList = async () => (Object.keys(links).length ? (await get(`watch/providers/${type}?watch_region=${region}`))?.results ?? [] : []);
  const [d, w, all] = await Promise.all([get(`${type}/${id}?language=en-US`), get(`${type}/${id}/watch/providers`), logoList()]);
  const logos = {};
  for (const p of all) { const sid = serviceId(p.provider_name); if (sid && p.logo_path && !logos[sid]) logos[sid] = p.logo_path; }
  const t = shape(type, d);
  const here = w?.results?.[region];
  const providers = here && { link: here.link ?? null, list: [...(here.flatrate ?? []), ...(here.free ?? []), ...(here.ads ?? [])] };
  return html(page(t, { type, id, from: u.searchParams.get('from') ?? '', tiles: tilesFor(providers, links, logos), region, more: providers?.link ?? null }));
};

export const config = { path: '/t/:type/:id' };
