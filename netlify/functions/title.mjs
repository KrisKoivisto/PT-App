// The page behind a shared title: https://what-to-watch.kriskoivisto.com/t/movie/155
// Messages, Slack and the rest read its <meta> tags to build the preview: the title, a line about it, and a
// wide picture from the film. A person who opens it sees the poster and two buttons: get the app, or use the web version.
import { BUILT_IN_KEY } from '../../public/lib/config.js';
import { API_BASE, COUNTRIES, SERVICES, TOP_NAMES, pickLinks, safeLink } from '../../public/lib/leaving.js';
import { brand } from '../../public/lib/titles.js';

export const SITE = 'https://what-to-watch.kriskoivisto.com';
export const APP_LINK = `${SITE}/get`; // netlify.toml sends /get to the App Store, so changing it there changes every shared page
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

// One-tap links from the site's own Movie of the Night key (STREAMING_KEY in Netlify), for a share whose sender's phone had
// none. Off without the key, in an uncovered country, or when the free plan runs out: then it's {} and the page
// falls back to "More ways to watch". Remembered a few hours per title so a preview crawler plus a few friends
// opening the same link cost one lookup, not many. Never throws.
const SERVER_LINKS_TTL = 6 * 60 * 60 * 1000;
const serverLinks = new Map();
export async function fetchLinks(key, type, id, region, { fetchImpl = (...a) => globalThis.fetch(...a), now = Date.now } = {}) {
  try {
    const r = String(region).toLowerCase();
    if (!key || !COUNTRIES.has(r) || !['movie', 'tv'].includes(type) || !/^\d{1,9}$/.test(String(id))) return {};
    const ck = `${r}:${type}:${id}`;
    const hit = serverLinks.get(ck);
    if (hit && now() - hit.at < SERVER_LINKS_TTL) return hit.links;
    const res = await fetchImpl(`${API_BASE}/shows/${type}/${id}?${new URLSearchParams({ country: r })}`, { headers: { 'X-API-Key': key, Accept: 'application/json' } });
    if (!res.ok) return {}; // 404, quota (429/403), anything else: quiet
    const links = pickLinks((await res.json())?.streamingOptions?.[r]);
    serverLinks.set(ck, { at: now(), links });
    if (serverLinks.size > 500) serverLinks.delete(serverLinks.keys().next().value);
    return links;
  } catch { return {}; }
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
export function page(t, { type, id, from = '', tiles = [], region = 'US', more = null, credit = false }) {
  const url = `${SITE}/t/${type}/${id}`;
  const who = cleanName(from);
  const name = t ? `${t.title}${t.year ? ` (${t.year})` : ''}` : 'What Should I Watch?';
  const kind = type === 'tv' ? 'Series' : 'Movie';
  const line = t ? [kind, ...t.genres].join(' · ') : '';
  const pitch = who ? `${who} thinks you’ll like` : 'A friend thinks you’ll like';
  const ogTitle = t ? `${pitch} ${t.title}` : 'What Should I Watch?';
  const desc = t
    ? clip(`${name}. ${t.score ? `★ ${t.score} · ` : ''}${line}. ${t.overview}`, 200)
    : 'Better than IMDb: one tap play on the services you pay for. Interested? Swipe right. Not your type? Swipe left.';
  // A wide picture makes a big preview; a poster only gets a small card.
  const wide = t?.backdrop ? `${IMG}/w1280${t.backdrop}` : null;
  const image = wide ?? (t?.poster ? `${IMG}/w780${t.poster}` : `${SITE}/icon-512.png`);
  const card = wide ? 'summary_large_image' : 'summary';
  const tile = (x) => {
    const logo = x.logo ? `<img src="${esc(`${IMG}/w92${x.logo}`)}" alt="">` : `<span class="nologo">${esc(x.name.slice(0, 2))}</span>`;
    return `<a class="svc${x.exact ? ' exact' : ''}" href="${esc(x.href ?? '#')}"${x.href ? ' rel="noopener"' : ''}><span class="lg">${logo}${x.exact ? '<i class="play"></i>' : ''}</span><span>${esc(x.name)}</span></a>`;
  };
  const oneTap = tiles.some((x) => x.exact);
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(ogTitle)} · What Should I Watch?</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<link rel="icon" href="${SITE}/icon-192.png">
<meta property="og:site_name" content="What Should I Watch?">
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
*{box-sizing:border-box}:root{--a:#17d2d9}body{margin:0;min-height:100vh;background:#111;color:#fff;font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.bg{position:fixed;inset:0;background:${wide ? `url(${esc(wide)}) center/cover` : '#111'};opacity:.28;filter:blur(2px)}
/* Safe zones: stay clear of the Dynamic Island / notch, the home bar and landscape edges. */
main{position:relative;max-width:560px;margin:0 auto;padding:calc(env(safe-area-inset-top,0px) + 18px) calc(env(safe-area-inset-right,0px) + 20px) calc(env(safe-area-inset-bottom,0px) + 40px) calc(env(safe-area-inset-left,0px) + 20px)}
.top{display:flex;align-items:center;gap:12px;margin:0 0 24px}
.top p{margin:0;flex:1;min-width:0;font-weight:800;font-size:1.05rem;line-height:1.2}
.getapp{flex:none;display:flex;align-items:center;gap:8px;padding:5px 12px 5px 5px;border:1.5px solid rgba(255,255,255,.55);border-radius:14px;background:rgba(17,17,17,.62);color:#fff;font:800 .78rem/1.05 system-ui;text-decoration:none;white-space:nowrap}.getapp img{width:30px;height:30px;border-radius:8px}.top b{color:var(--a)}
.top small{display:block;margin-top:2px;font:700 .62rem/1 system-ui;letter-spacing:.14em;text-transform:uppercase;color:#999}
.row{display:flex;gap:16px;align-items:flex-end}
.poster{width:128px;flex:none;border-radius:4px;box-shadow:0 10px 30px rgba(0,0,0,.5);aspect-ratio:2/3;background:#222}
h1{margin:0;font:800 1.9rem/1.08 system-ui;letter-spacing:-.02em}
.meta{margin:8px 0 0;color:#bbb;font-size:.9rem}
.score{margin:6px 0 0;font-weight:700;color:var(--a)}
p.about{margin:22px 0 24px;color:#ddd}
h2{margin:0 0 10px;font:800 .7rem/1 system-ui;letter-spacing:.14em;text-transform:uppercase;color:#999}
.one{color:var(--a)}
.svcs{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 28px}
.svc{display:flex;flex-direction:column;align-items:center;gap:6px;width:76px;color:#fff;text-decoration:none;font-size:.72rem;font-weight:600;text-align:center}
.lg{position:relative;display:block;width:60px;height:60px}
.svc img,.nologo{width:60px;height:60px;border-radius:13px;display:grid;place-items:center;background:#222;font-weight:800}
.play{position:absolute;left:50%;top:50%;width:0;height:0;margin:-13px 0 0 -8px;border-style:solid;border-width:13px 0 13px 22px;border-color:transparent transparent transparent rgba(255,255,255,.62);filter:drop-shadow(0 1px 4px rgba(0,0,0,.45))}
.svc.exact img,.svc.exact .nologo{box-shadow:0 0 0 2px var(--a)}
.more{margin:-14px 0 24px}.more a{color:var(--a);font-weight:700;font-size:.88rem;text-decoration:none}.more svg{width:13px;height:13px;margin-left:3px;vertical-align:-1px}
.fine{margin-top:22px;color:#888;font-size:.78rem}.fine a{color:inherit}
</style></head>
<body><div class="bg"></div><main>
<div class="top"><p>${who ? `<b>${esc(who)}</b> thinks you’ll like…` : 'A friend thinks you’ll like…'}<small>What Should I Watch?</small></p><a class="getapp" href="${esc(APP_LINK)}"><img src="${SITE}/icon-192.png" alt="">Get the app</a></div>
${t ? `<div class="row">${t.poster ? `<img class="poster" src="${esc(`${IMG}/w342${t.poster}`)}" alt="">` : ''}<div>
<h1>${esc(t.title)}</h1>
<p class="meta">${esc([t.year, line].filter(Boolean).join(' · '))}</p>
${t.score ? `<p class="score">★ ${esc(t.score)} <span style="font-weight:400;color:#999">TMDB</span></p>` : ''}
</div></div>
<p class="about">${esc(clip(t.overview, 420))}</p>` : '<h1>One tap play.</h1><p class="about">Better than IMDb: it knows the services you pay for and plays the title in one tap. Interested? Swipe right. Not your type? Swipe left.</p>'}
${tiles.length ? `<h2${oneTap ? ' class="one"' : ''}>${oneTap ? '▶ One tap to watch' : `Streaming on · ${esc(region)}`}</h2><div class="svcs">${tiles.map(tile).join('')}</div>` : ''}
${more ? `<p class="more"><a href="${esc(more)}" rel="noopener">More ways to watch<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a></p>` : ''}
<p class="fine">Movie and TV info from TMDB. Where to watch from JustWatch.${credit ? ' Streaming links by <a href="https://www.movieofthenight.com/about/api" rel="noopener">Movie of the Night</a>.' : ''}</p>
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
  let links = exactLinks(u.searchParams);
  let fromSite = false;
  if (!Object.keys(links).length && process.env.STREAMING_KEY) {
    links = await fetchLinks(process.env.STREAMING_KEY, type, id, region);
    fromSite = Object.keys(links).length > 0;
  }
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
  return html(page(t, { type, id, from: u.searchParams.get('from') ?? '', tiles: tilesFor(providers, links, logos), region, more: providers?.link ?? null, credit: fromSite }));
};

export const config = { path: '/t/:type/:id' };
