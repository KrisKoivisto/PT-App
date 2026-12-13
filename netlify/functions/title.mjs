// The page behind a shared title: https://what-to-watch-kk.netlify.app/t/movie/155
// Messages, Slack and the rest read its <meta> tags to build the preview: the title, a line about it, and a
// wide picture from the film. A person who opens it sees the poster and two buttons: get the app, or use the web version.
import { BUILT_IN_KEY } from '../../public/lib/config.js';

export const SITE = 'https://what-to-watch-kk.netlify.app';
export const APP_LINK = 'https://testflight.apple.com/join/xJhHzkgp'; // the friends link, until the App Store listing is live
const IMG = 'https://image.tmdb.org/t/p';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clip = (s, n) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s; };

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
export function page(t, { type, id }) {
  const url = `${SITE}/t/${type}/${id}`;
  const name = t ? `${t.title}${t.year ? ` (${t.year})` : ''}` : 'Have You Seen...';
  const kind = type === 'tv' ? 'Series' : 'Movie';
  const line = t ? [kind, ...t.genres].join(' · ') : '';
  const desc = t
    ? clip(`${t.score ? `★ ${t.score} · ` : ''}${line}. ${t.overview}`, 200)
    : 'Swipe to keep track of what you have seen, and find what to watch next on the services you have.';
  // A wide picture makes a big preview; a poster only gets a small card.
  const wide = t?.backdrop ? `${IMG}/w1280${t.backdrop}` : null;
  const image = wide ?? (t?.poster ? `${IMG}/w780${t.poster}` : `${SITE}/icon-512.png`);
  const card = wide ? 'summary_large_image' : 'summary';
  return `<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(name)} · Have You Seen...</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:site_name" content="Have You Seen...">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(url)}">
<meta property="og:title" content="${esc(name)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image)}">${wide ? '\n<meta property="og:image:width" content="1280">\n<meta property="og:image:height" content="720">' : ''}
<meta name="twitter:card" content="${card}">
<meta name="twitter:title" content="${esc(name)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="theme-color" content="#111111">
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;background:#111;color:#fff;font:16px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.bg{position:fixed;inset:0;background:${wide ? `url(${esc(wide)}) center/cover` : '#111'};opacity:.28;filter:blur(2px)}
main{position:relative;max-width:560px;margin:0 auto;padding:28px 20px 40px}
.brand{font:800 .75rem/1 system-ui;letter-spacing:.14em;text-transform:uppercase;color:#ffd400;margin:0 0 22px}
.row{display:flex;gap:16px;align-items:flex-end}
.poster{width:128px;flex:none;border-radius:4px;box-shadow:0 10px 30px rgba(0,0,0,.5);aspect-ratio:2/3;background:#222}
h1{margin:0;font:800 1.9rem/1.08 system-ui;letter-spacing:-.02em}
.meta{margin:8px 0 0;color:#bbb;font-size:.9rem}
.score{margin:6px 0 0;font-weight:700;color:#ffd400}
p.about{margin:22px 0 28px;color:#ddd}
.btn{display:block;text-align:center;padding:15px 18px;border-radius:10px;font-weight:800;text-decoration:none;margin-top:10px}
.go{background:#ffd400;color:#111}.web{border:2px solid #fff;color:#fff}
.fine{margin-top:22px;color:#888;font-size:.78rem}
</style></head>
<body><div class="bg"></div><main>
<p class="brand">Have You Seen...</p>
${t ? `<div class="row">${t.poster ? `<img class="poster" src="${esc(`${IMG}/w342${t.poster}`)}" alt="">` : ''}<div>
<h1>${esc(t.title)}</h1>
<p class="meta">${esc([t.year, line].filter(Boolean).join(' · '))}</p>
${t.score ? `<p class="score">★ ${esc(t.score)} <span style="font-weight:400;color:#999">TMDB</span></p>` : ''}
</div></div>
<p class="about">${esc(clip(t.overview, 420))}</p>` : '<h1>Have You Seen...</h1><p class="about">Swipe to keep track of what you have seen, and find what to watch next on the services you have.</p>'}
<a class="btn go" href="${esc(APP_LINK)}">Get the app</a>
<a class="btn web" href="${esc(SITE)}/">Use it on the web</a>
<p class="fine">Movie and TV info from TMDB. Where to watch from JustWatch.</p>
</main></body></html>`;
}

const html = (body, status = 200) => new Response(body, {
  status,
  headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600, s-maxage=86400' },
});

export default async (req) => {
  const [, , type, id] = new URL(req.url).pathname.split('/');
  if (!['movie', 'tv'].includes(type) || !/^\d{1,9}$/.test(id ?? '')) return html(page(null, { type: 'movie', id: 0 }), 404);
  let t = null;
  try {
    const r = await fetch(`https://api.themoviedb.org/3/${type}/${id}?api_key=${process.env.TMDB_KEY || BUILT_IN_KEY}&language=en-US`);
    if (r.ok) t = shape(type, await r.json());
  } catch {}
  return html(page(t, { type, id }));
};

export const config = { path: '/t/:type/:id' };
