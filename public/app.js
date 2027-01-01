import { createApi, browserStore, safeStorage } from './lib/api.js';
import { demoFetch } from './lib/demo.js';
import { reasonsFor } from './lib/reasons.js';
import { brand, newTag, kindLabel } from './lib/titles.js';
import { createLeaving, linkForService, topServices, mergeTops, TOP_NAMES } from './lib/leaving.js';
import { newSeason, isRecent, ONGOING } from './lib/seasons.js';
import { WHEN, WHEN_LABEL, WHYS, WHY_LABEL, WHY_OFFER, WHY_OFFER_LABEL, whenOf } from './lib/mine.js';
import { BUILT_IN_KEY, BUILT_IN_READ_TOKEN, APP_LINK } from './lib/config.js';
import { NEW_HOME, isOldHome, isEmpty } from './lib/move.js';
import { carryOver, readLegacy, inBundledApp, inAndroidApp } from './lib/carryover.js';
import { cloudReady, pullCloud, withCloud } from './lib/cloud.js';
import { SINCE } from './lib/taste.js';
import { createRecents } from './lib/recents.js';
import { SORTS, RATINGS, RELEASED, defaultView, openView as openViewDefaults, describeView, activeFilters } from './lib/filters.js';

const $ = (s) => document.querySelector(s);
const IMG = 'https://image.tmdb.org/t/p';
const REGIONS = {
  US: 'United States', CA: 'Canada', GB: 'United Kingdom', AU: 'Australia', NZ: 'New Zealand',
  IE: 'Ireland', DE: 'Germany', FR: 'France', ES: 'Spain', IT: 'Italy', NL: 'Netherlands',
  SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland', BR: 'Brazil', MX: 'Mexico',
  IN: 'India', JP: 'Japan', KR: 'South Korea',
};
// Dates: "Sep 2026", and "September 12" (with the year if it isn't this one).
const day = (d) => new Date(`${d}T12:00:00`);
const fmtMonth = (d) => day(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
const fmtDay = (d) => day(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(day(d).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
// "Season 3 is out · Sep 2026", or "Seasons 3–4 are out" when you're two behind.
const seasonLine = (ns) => (ns.from === ns.to ? `Season ${ns.to} is out` : `Seasons ${ns.from}–${ns.to} are out`) + ` · ${fmtMonth(ns.date)}`;

// Your rating as shown: "+8", "0", "-5".
const fmtScore = (s) => (s > 0 ? `+${s}` : `${s}`);
const scoreWord = (s) => (s >= 10 ? 'Perfection' : s >= 7 ? 'Loved it' : s >= 3 ? 'Liked it' : s >= 1 ? 'It was fine' : s === 0 ? 'Right in the middle'
  : s > -3 ? 'Meh' : s > -7 ? "Didn't like it" : s > -10 ? 'Hated it' : 'Worst thing ever');
// How much interest you have in something you passed on: -10 (never) to +10. Sorts Passed; low ones steer For You.
const interestWord = (s) => (s >= 10 ? 'Must watch' : s >= 7 ? "Can't wait" : s >= 3 ? 'Pretty into it' : s >= 1 ? 'Kinda curious' : s === 0 ? 'On the fence'
  : s > -3 ? 'Meh' : s > -7 ? 'Not really' : s > -10 ? 'Nope' : 'Never ever');

const PATHS = {
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  up: '<path d="M7 10v10H4V10zM7 10l4-7c1.7 0 2.5 1 2.3 2.6L13 9h5.5c1.2 0 2 1.1 1.8 2.2l-1.4 7A2 2 0 0 1 17 20H7"/>',
  // a thumbs up: Seen it
  up: '<path d="M7 10v10H4V10zM7 10l4-7c1.7 0 2.5 1 2.3 2.6L13 9h5.5c1.2 0 2 1.1 1.8 2.2l-1.4 7A2 2 0 0 1 17 20H7"/>',
  down: '<g transform="rotate(180 12 12)"><path d="M7 10v10H4V10zM7 10l4-7c1.7 0 2.5 1 2.3 2.6L13 9h5.5c1.2 0 2 1.1 1.8 2.2l-1.4 7A2 2 0 0 1 17 20H7"/></g>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  // a house: Home
  home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v10h4v-6h4v6h4V10"/>',
  // a play triangle: tap to watch now
  play: '<path d="M8 5.5v13l11-6.5z"/>',
  star: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  // the iOS share glyph: a box with an arrow leaving the top
  share: '<path d="M12 15V4M8.5 7.5 12 4l3.5 3.5"/><path d="M7 10.5H6a1 1 0 0 0-1 1V19a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7.5a1 1 0 0 0-1-1h-1"/>',
  // a clock: how soon, on the detail screen
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  // a bookmark with a plus: save it to Watch later
  listadd: '<path d="M6 3h12v18l-6-4-6 4z"/><path d="M12 7.5v5M9.5 10h5"/>',
};
const icon = (name, filled = false) => `<svg class="i${filled ? ' fill' : ''}" viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

// Sample mode: made-up titles and no TMDB key needed. On with ?demo, or when
// the page that loads this sets window.WTW_DEMO (the shareable preview).
// In the bundled iPhone app, first bring over the list the old (website) version kept; see lib/carryover.js.
const BUNDLED = inBundledApp();
const ANDROID = inAndroidApp(); // the Android app (what-to-watch-android); it never had an older list to carry over
if (BUNDLED && !ANDROID && !window.WTW_DEMO) await carryOver({ ls: safeStorage(), read: readLegacy }).catch(() => {});
const DEMO = !!window.WTW_DEMO || new URLSearchParams(location.search).has('demo');
// In the iPhone and iPad app the list is also kept in iCloud, under the device's Apple ID (see lib/cloud.js),
// and in the Android app in a file that Android's backup includes:
// a newer copy there (another device, or this one before a reinstall) comes in before anything loads.
const CLOUD = BUNDLED && !DEMO && cloudReady();
const inTime = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms, false))]);
if (CLOUD) await inTime(pullCloud(browserStore(), safeStorage()), 3000).catch(() => {});
const store = DEMO ? browserStore(safeStorage(), 'wtw.demo.') : CLOUD ? withCloud(browserStore(), safeStorage()) : browserStore();
if (CLOUD) {
  // Leaving the app sends what changed right away; coming back takes anything newer from your other device.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return store.flushCloud();
    if (await inTime(pullCloud(browserStore(), safeStorage()), 3000).catch(() => false)) location.reload();
  });
}
if (DEMO && !store.loadKey()) {
  store.saveKey('sample');
  store.saveProfile({ services: [8, 15], serviceBrands: ['netflix', 'hulu'] }); // so the rings show
}
const api = createApi({
  store, fetchImpl: DEMO ? demoFetch : undefined,
  builtInKey: DEMO ? null : BUILT_IN_KEY,
  readToken: DEMO ? null : BUILT_IN_READ_TOKEN, // sync between devices (not in sample mode)
});
// The old GitHub Pages address: it offers to copy the list over (see lib/move.js).
const OLD_HOME = !DEMO && isOldHome(location.hostname);
const moveFlags = safeStorage();
// Recent searches and opened titles: this device only, never synced. Sample mode keeps its own.
const recents = createRecents(safeStorage(), DEMO ? 'wtw.demo.' : 'wtw.');
const img = (size, path) => (path.startsWith('data:') ? path : `${IMG}/${size}${path}`);

// LEAVING tags: needs the user's own Movie of the Night key (see lib/leaving.js).
const leaving = createLeaving({
  store,
  prefs: () => ({ region: status?.region, brands: status?.serviceBrands ?? [], services: status?.services ?? [] }),
  // No key on this phone: the site looks the links up (Tap a service to open it there). Not in sample mode.
  siteBase: DEMO ? null : NEW_HOME,
});

let status;
const items = new Map(); // "type:id" -> latest item, shared by every view

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const keyOf = (it) => `${it.type}:${it.tmdbId}`;

let toastTimer;
// Brief message at the bottom; with `onUndo` it carries an Undo button.
function toast(msg, onUndo) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${onUndo ? '<button type="button" class="undo">Undo</button>' : ''}`;
  if (onUndo) el.querySelector('.undo').onclick = () => { el.hidden = true; onUndo(); };
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, onUndo ? 15000 : 4000);
}

// The key box only shows up if there's no key or TMDB turned the key down.
let keyRejected = false;

function show(id, msg, isErr) {
  if (isErr && /rejected the API key/.test(msg)) {
    keyRejected = true;
    $('#key-card').hidden = false;
    msg = "TMDB stopped accepting this app's key. Open Settings to paste a new one.";
  }
  // The browser's own wording for "no connection" ("Failed to fetch", Safari's "Load failed") says nothing useful.
  if (isErr && /^(failed to fetch|load failed|networkerror)/i.test(msg)) msg = "Couldn't reach TMDB. Check your connection, then tap Try again.";
  const el = $(id);
  el.textContent = msg;
  el.className = 'msg' + (isErr ? ' err' : '');
}

// Streaming (and free) services for a title, one per brand (shown under its
// plain name, not "... Amazon Channel"), yours first.
const variant = (p) => /channel$|with ads$/i.test(p.name);
function services(it) {
  const seen = new Set();
  return [...it.stream, ...it.free]
    .sort((a, b) => Number(variant(a)) - Number(variant(b)))
    .filter((p) => !seen.has(brand(p.name)) && seen.add(brand(p.name)))
    .map((p) => ({ ...p, yours: status.services.includes(p.id) || status.serviceBrands.includes(brand(p.name)) }))
    // Services you're filtering by come first (so they're the logos you see),
    // then yours.
    .map((p) => ({ ...p, picked: pickedBrands().has(brand(p.name)) || selectedServices().has(p.id) }))
    .sort((a, b) => Number(b.picked) - Number(a.picked) || Number(b.yours) - Number(a.yours));
}

// The flag at a poster's top-right corner, for a title that isn't on one of your services:
//   FREE (free or ad-supported somewhere), + (only through an extra-cost add-on, like a Prime Video
//   Channel or YouTube TV), NOT YOURS (streams, but on a service you don't have), $ (rent or buy only).
// Nothing when it's on yours, or when it isn't anywhere (the "Not streaming" stamp says so).
const ADDON = /channel$|youtube tv|fubo|sling|philo|directv|live tv/i;
function flagOf(it) {
  const all = services(it);
  if (all.some((p) => p.yours)) return null;
  const free = new Set((it.free ?? []).map((p) => p.id));
  if (all.some((p) => free.has(p.id) && !ADDON.test(p.name))) return { t: 'FREE', cls: 'free', why: 'Free to watch' };
  if (all.length && all.every((p) => ADDON.test(p.name))) return { t: '+', cls: 'addon', why: 'Costs extra: an add-on channel' };
  if (all.length && (status.services.length || status.serviceBrands.length)) return { t: 'NOT YOURS', cls: 'other', why: 'On a service you don\u2019t have' };
  if (!all.length && it.rentBuy?.length) return { t: '$', cls: 'cost', why: 'Rent or buy only' };
  return null;
}
const flagHtml = (it) => { const f = flagOf(it); return f ? `<b class="flag ${f.cls}" title="${esc(f.why)}">${esc(f.t)}</b>` : ''; };

// "HBO Max Amazon Channel" -> "HBO Max", "Disney Plus" -> "Disney+".
const shortName = (p) => p.name
  .replace(/\s+(amazon channel|apple tv channel|roku premium channel)$/i, '')
  .replace(/\s+(standard )?with ads$/i, '')
  .replace(/\s+(premium plus|premium|essential|basic)$/i, '')
  .replace(/^amazon prime video$/i, 'Prime Video')
  .replace(/ plus$/i, '+');

const logoImg = (p, size = 'w92') => (p.logo
  ? `<img src="${img(size, p.logo)}" alt="${esc(p.name)}">`
  : `<span class="logo-text">${esc(p.name.slice(0, 2))}</span>`);

// "Dec 21", with the year if it isn't this one.
const fmtShortDay = (d) => day(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(day(d).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
// "Leaves Netflix Dec 21", on the title sheet.
function leavesLine(it) {
  const l = leavingOf(it);
  return l ? `<p class="leaves">Leaves ${esc(shortName({ name: l.service }))} ${esc(fmtShortDay(l.on))}</p>` : '';
}
// Leaving a service within 30 days: { service, on } or null. Never throws.
function leavingOf(it) {
  try { return leaving.has(it) ? leaving.leavingFor(it, services(it)) : null; } catch { return null; }
}

// Tags stacked at a poster's top-left corner, most urgent first.
const tagsOf = (it) => [leavingOf(it) && 'LEAVING', newTag(it)].filter(Boolean);
function tagStack(it) {
  const tags = tagsOf(it);
  return tags.length ? `<span class="tags">${tags.map((t) => `<b class="tag${t === 'LEAVING' ? ' leave' : ''}">${t}</b>`).join('')}</span>` : '';
}
// Put fresh tags on what's already on screen (after the LEAVING data lands).
function repaintTags() {
  for (const el of document.querySelectorAll('.tile[data-key]')) {
    const it = items.get(el.dataset.key);
    const box = el.querySelector('.poster, .thumb');
    if (!it || !box) continue;
    const html = tagStack(it);
    const old = box.querySelector('.tags');
    if (old) { if (old.outerHTML !== html) old.outerHTML = html; }
    else if (html) box.insertAdjacentHTML('beforeend', html);
  }
  // The open title sheet: touch only the tag and the line, so a note being typed stays put.
  const top = stack.at(-1);
  const it = top?.kind === 'title' ? items.get(top.key) : null;
  if (!it) return;
  const art = document.querySelector('#sheet-body .head-art');
  if (art) {
    const html = tagStack(it);
    const old = art.querySelector('.tags');
    if (old) { if (old.outerHTML !== html) old.outerHTML = html; } else if (html) art.insertAdjacentHTML('beforeend', html);
  }
  const block = document.querySelector('#sheet-body .block');
  if (!block) return;
  block.querySelector('.leaves')?.remove();
  block.querySelector('.rent, .all-ways, .source')?.insertAdjacentHTML('beforebegin', leavesLine(it));
}

// Share a title: the phone's share sheet with a link to its page on the website. That page carries the
// poster, title and a line about it, so Messages and the rest show a proper preview, says "Kris thinks you'll
// like...", lists where it streams, and has Get the app / Use it on the web. If this phone knows the exact link
// into a service (see lib/leaving.js), it rides along so one tap opens the title there. With no share sheet (a
// browser on a computer) the link is copied instead.
const SHARE_BASE = 'https://what-to-watch.kriskoivisto.com';

// The first time: ask what name friends should see. Resolves true to carry on (name saved, or skipped), false if closed.
function askName() {
  return new Promise((resolve) => {
    const panel = $('#name-panel');
    const input = $('#name-input');
    input.value = '';
    panel.hidden = false;
    document.body.classList.add('locked');
    setTimeout(() => input.focus(), 50);
    const done = (ok, name) => {
      panel.removeEventListener('click', onClick);
      input.removeEventListener('keydown', onKey);
      panel.hidden = true;
      if (!stack.length) document.body.classList.remove('locked');
      if (ok) { api.settings({ name }); refresh(); const f = $('#my-name'); if (f) f.value = status.name ?? ''; }
      resolve(ok);
    };
    const onClick = (e) => {
      if (e.target.id === 'name-panel') return done(false);
      if (e.target.closest('#name-go')) return done(true, input.value);
      if (e.target.closest('#name-skip')) return done(true, '');
    };
    const onKey = (e) => { if (e.key === 'Enter') done(true, input.value); else if (e.key === 'Escape') done(false); };
    panel.addEventListener('click', onClick);
    input.addEventListener('keydown', onKey);
  });
}

async function shareUrl(it) {
  const q = new URLSearchParams();
  if (status.name) q.set('from', status.name);
  q.set('r', status.region);
  const top = stack.at(-1);
  let links = top?.kind === 'title' && top.key === keyOf(it) ? top.links : null;
  if (!links) links = await Promise.race([leaving.linksFor(it), new Promise((r) => setTimeout(() => r({}), 2500))]).catch(() => ({}));
  for (const [id, url] of Object.entries(links ?? {}).slice(0, 4)) q.append('l', `${id}|${url}`);
  return `${SHARE_BASE}/t/${it.type === 'tv' ? 'tv' : 'movie'}/${it.tmdbId}?${q}`;
}

async function shareTitle(it) {
  if (!it?.tmdbId) return;
  if (status.name === null && !(await askName())) return;
  const url = await shareUrl(it);
  const text = `${status.name ? `${status.name} thinks you’ll like` : 'Have you seen'} ${it.title}${it.year ? ` (${it.year})` : ''}${status.name ? '.' : '?'}`;
  try {
    if (navigator.share) { await navigator.share({ title: it.title, text, url }); return; }
  } catch (err) { if (err?.name === 'AbortError') return; } // closing the sheet isn't a failure
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Link copied.'); } catch { toast(url); }
}

// Share the app itself: the iOS share sheet with a link to the app (TestFlight now, the App Store later, see /get).
$('#share-app').addEventListener('click', async () => {
  const text = `${status.name ? `${status.name} uses` : 'Try'} What Should I Watch? to find what to watch on the streaming services you have.`;
  const link = ANDROID ? `${SHARE_BASE}/` : APP_LINK; // /get is the App Store; Android friends get the web version
  try {
    if (navigator.share) { await navigator.share({ title: 'What Should I Watch?', text, url: link }); return; }
  } catch (err) { if (err?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${link}`); toast('Link copied.'); } catch { toast(link); }
});

$('#my-name').addEventListener('change', () => { api.settings({ name: $('#my-name').value }); refresh(); $('#my-name').value = status.name ?? ''; });

// --- your taste (Settings) -----------------------------------------------------
// A minimum year, favorite genres and kinds, favorite actors. Picked for you
// starts from these, before any ratings, and leans on them after.
const initials = (n) => n.split(' ').map((w) => w[0]).join('').slice(0, 2);
const faceOf = (a) => (a.profile ? `<img src="${img('w92', a.profile)}" alt="">` : `<i>${esc(initials(a.name))}</i>`);
function setTaste(patch) {
  api.settings({ taste: { ...status.taste, ...patch } });
  refresh();
}
function renderTaste() {
  const t = status.taste;
  $('#taste-since').innerHTML = SINCE.map((y) => `<button data-since="${y}" class="${t.since === y ? 'on' : ''}" aria-pressed="${t.since === y}">${y ? `${y} on` : 'Any year'}</button>`).join('');
  const { categories, subs } = api.categories();
  $('#taste-genres').innerHTML = categories.map((c) => `<button data-genre="${c.key}" class="${t.genres.includes(c.key) ? 'on' : ''}" aria-pressed="${t.genres.includes(c.key)}">${esc(c.name)}</button>`).join('');
  $('#taste-subs').innerHTML = categories.filter((c) => t.genres.includes(c.key) && subs[c.key]?.length).map((c) => `
    <p class="taste-sub"><b>${esc(c.name)}</b>, especially:</p>
    <div class="chips wrap">${subs[c.key].map((s) => { const on = t.subs.includes(`${c.key}:${s.key}`); return `<button data-sub="${c.key}:${s.key}" class="${on ? 'on' : ''}" aria-pressed="${on}">${esc(s.name)}</button>`; }).join('')}</div>`).join('');
  $('#taste-actors').innerHTML = t.actors.length
    ? t.actors.map((a) => `<button class="svc x" data-actor-off="${a.id}" aria-label="Remove ${esc(a.name)}">${faceOf(a)}${esc(a.name)}</button>`).join('')
    : '';
}
const toggleIn = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
$('#taste-card').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const t = status.taste;
  if (b.dataset.since !== undefined) setTaste({ since: Number(b.dataset.since) });
  else if (b.dataset.genre) {
    const genres = toggleIn(t.genres, b.dataset.genre);
    setTaste({ genres, subs: t.subs.filter((s) => genres.includes(s.split(':')[0])) });
  } else if (b.dataset.sub) setTaste({ subs: toggleIn(t.subs, b.dataset.sub) });
  else if (b.dataset.actorOff) setTaste({ actors: t.actors.filter((a) => a.id !== Number(b.dataset.actorOff)) });
  else if (b.dataset.actorAdd) {
    const a = foundActors.find((x) => x.id === Number(b.dataset.actorAdd));
    if (a && !t.actors.some((x) => x.id === a.id)) setTaste({ actors: [...t.actors, a] });
    $('#taste-q').value = '';
    $('#taste-found').innerHTML = '';
  }
});
let foundActors = [];
let tasteTimer;
$('#taste-q').addEventListener('input', () => {
  clearTimeout(tasteTimer);
  const q = $('#taste-q').value.trim();
  if (q.length < 2) { $('#taste-found').innerHTML = ''; return; }
  tasteTimer = setTimeout(async () => {
    try {
      const r = await api.people(q);
      if ($('#taste-q').value.trim() !== q) return;
      foundActors = r.people.filter((p) => !status.taste.actors.some((a) => a.id === p.id));
      $('#taste-found').innerHTML = foundActors.length
        ? foundActors.map((p) => `<button class="svc" data-actor-add="${p.id}">${faceOf(p)}${esc(p.name)}</button>`).join('')
        : '<span class="count">No one by that name.</span>';
    } catch { $('#taste-found').innerHTML = ''; }
  }, 300);
});

// --- poster tiles --------------------------------------------------------------
// The three one-tap marks on every poster, also at the top of the detail screen,
// left to right: thumbs down no thanks, ✓ seen it (grey), thumbs up want to see it (green). All three are gestures too on a poster:
// swipe left for no thanks (it asks why), swipe right for want to see it, double tap or press and hold for seen it (slide to rate).
// Watch later asks how soon: ASAP or Rainy day. No pick means Not sure, and that sinks to the bottom of Find.
function quickButtons(m, attr) {
  const seen = !!m.reaction;
  return [
    ['pass', 'No thanks', 'No thanks', 'down', !!m.passed],
    ['seen', 'Seen it', 'Seen', 'check', seen],
    ['want', 'Want to see it', 'Want to see it', 'up', !!(m.want || m.maybe)],
  ].map(([k, label, onLabel, ic, on]) =>
    `<button ${attr}="${k}" class="q ${k}${on ? ' on' : ''}" aria-pressed="${on}" aria-label="${on ? onLabel : label}">${icon(ic)}<span>${on ? onLabel : label}</span></button>`).join('');
}

// On a new-season poster: ✓ means you've seen the new season, ✕ skips it
// (the show stays on your Seen list either way).
function newsButtons(m) {
  return [
    ['skip', 'Skip this season', 'x', 'pass', false],
    ['caught', 'Seen the new season', 'check', 'seen', false],
    ['want', 'Want to see it', 'up', 'want', !!(m.want || m.maybe)],
  ].map(([k, label, ic, cls, on]) =>
    `<button data-quick="${k}" class="q ${cls}${on ? ' on' : ''}" aria-pressed="${on}" aria-label="${label}">${icon(ic)}<span>${label}</span></button>`).join('');
}

function tile(it) {
  const m = it.mine ?? {};
  const news = it.news && m.newSeason;
  // Only your services on the poster (the details sheet lists the rest). If none of yours has it,
  // the services you're filtering by, so a filtered result still says where it is.
  const all = services(it);
  const mine = all.filter((p) => p.yours);
  const where = status.services.length || status.serviceBrands.length ? (mine.length ? mine : all.filter((p) => p.picked)) : all;
  const sub = it.role || [it.year, kindLabel(it)].filter(Boolean).join(' · ');
  return `<div class="tile${m.passed ? ' passed' : ''}" data-key="${keyOf(it)}"${it.role ? ` data-role="${esc(it.role)}"` : ''}${it.news ? ' data-news="1"' : ''}>
    <button class="poster" data-open aria-label="${esc(it.title)}: details and where to watch${flagOf(it) ? `. ${flagOf(it).why}` : ''}">
      ${it.poster ? `<img loading="lazy" draggable="false" src="${img('w500', it.poster)}" alt="">` : `<span class="noposter">${esc(it.title)}</span>`}
      ${tagStack(it)}${flagHtml(it)}
      <span class="stamps"><span class="kindrow"><span class="kind">${kindLabel(it)}</span></span>${where.length
        ? where.slice(0, 3).map((p) => `<span class="stamp${p.yours ? ' yours' : ''}" title="${esc(shortName(p))}">${logoImg(p)}</span>`).join('')
          + (where.length > 3 ? `<span class="stamp more">+${where.length - 3}</span>` : '')
        : flagOf(it) ? '' : `<span class="stamp none">${all.length ? 'Not on yours' : it.rentBuy?.length ? 'Rent/buy' : 'Not streaming'}</span>`}</span>
    </button>
    <div class="quick">${news ? newsButtons(m) : quickButtons(m, 'data-quick')}</div>
    <span class="t">${esc(it.title)}</span>
    <span class="y">${esc(sub)}</span>
  </div>`;
}

// My list shows rows: a small poster, the title, where it streams, and on the
// right your rating (Seen), ASAP, Rainy day or Not sure (Watch later), or your interest (Passed).
function row(it) {
  const m = it.mine ?? {};
  const where = services(it);
  const kind = kindLabel(it);
  const season = it.type !== 'movie' && m.reaction && m.through ? `Season ${m.through}${it.seasons ? ` of ${it.seasons}` : ''}` : '';
  const sub = [it.year, kind, season].filter(Boolean).join(' · ');
  const seen = !!m.reaction;
  const when = whenKey(m);
  const score = !seen && (m.want || m.maybe) ? (when ? `<span class="row-score when ${when}">${WHEN_LABEL[when]}</span>` : '')
    : !seen ? (m.interest == null ? '' : `<span class="row-score int${m.interest < 0 ? ' neg' : ''}" title="${esc(interestWord(m.interest))}">${fmtScore(m.interest)}</span>`)
    : m.score == null ? '<span class="row-score none">Not rated</span>'
    : `<span class="row-score${m.score < 0 ? ' neg' : ''}">${fmtScore(m.score)}</span>`;
  return `<div class="tile lrow${m.passed ? ' passed' : ''}" data-key="${keyOf(it)}">
    <button class="row-main" data-open aria-label="${esc(it.title)}: details and where to watch">
      <span class="thumb">${it.poster ? `<img loading="lazy" draggable="false" src="${img('w185', it.poster)}" alt="">` : ''}${tagStack(it)}</span>
      <span class="row-text">
        <span class="t">${esc(it.title)}</span>
        <span class="y">${esc(sub)}</span>
        <span class="row-svc">${where.length
          ? where.slice(0, 3).map((p) => `<span class="rs${p.yours ? ' yours' : ''}">${logoImg(p)}<span>${esc(shortName(p))}</span></span>`).join('')
          : `<span class="rs none">${it.rentBuy?.length ? 'Rent or buy' : 'Not streaming'}</span>`}</span>
      </span>
      ${score}
    </button>
    ${seen ? '' : `<div class="quick">${quickButtons(m, 'data-quick')}</div>`}
  </div>`;
}

// The role under a poster belongs to the actor page it's on, so it's passed
// along per wall, not stored with the title.
const inView = (it) => ({ ...items.get(keyOf(it)), role: it.role, news: it.news });

function renderWall(sel, list, append = false) {
  for (const it of list) remember(it);
  const html = list.map((it) => tile(inView(it))).join('');
  if (append) $(sel).insertAdjacentHTML('beforeend', html);
  else $(sel).innerHTML = html;
}

// Keep the latest copy of each title without losing what other views know.
function remember(it) {
  const { role, news, ...rest } = it;
  items.set(keyOf(it), { ...items.get(keyOf(it)), ...rest });
}

function updateTiles(it) {
  // Tiles being rated or on their way out stay as they are; redrawing one would bring it back.
  document.querySelectorAll(`.tile[data-key="${keyOf(it)}"]:not(.leaving):not(.rating)`).forEach((el) => {
    el.outerHTML = el.classList.contains('lrow') ? row(it) : tile({ ...it, role: el.dataset.role, news: !!el.dataset.news });
  });
}

// --- the detail sheet (title or person), stacked so Back works -----------------
const stack = [];

function openSheet(v) {
  stack.push(v);
  try { history.pushState({ ...history.state, view, sheet: stack.length }, ''); } catch {}
  renderSheet();
}

function closeSheet(all = false) {
  const n = all ? stack.length : 1;
  if (!n) return;
  try { history.go(-n); } catch { stack.length -= n; renderSheet(); }
}

window.addEventListener('popstate', () => {
  const st = history.state ?? {};
  stack.length = Math.min(stack.length, st.sheet ?? 0);
  renderSheet();
  const v = st.view ?? 'find';
  if (v !== view) showView(v);
  if (homePending) finishHome();
});

function renderSheet(keepScroll = false) {
  syncHome();
  const sheet = $('#sheet');
  const panel = sheet.querySelector('.sheet-panel');
  panel.style.transform = ''; // after a swipe back from the edge
  if (!stack.length) {
    sheet.hidden = true;
    document.body.classList.remove('locked');
    if (view === 'list' && !sheet.dataset.closed) loadList(); // a title may have moved lists
    sheet.dataset.closed = '1';
    return;
  }
  delete sheet.dataset.closed;
  const top = stack.at(-1);
  const scroll = panel.scrollTop;
  sheet.hidden = false;
  document.body.classList.add('locked');
  $('#sheet-close').innerHTML = stack.length > 1 ? icon('back') : icon('x');
  $('#sheet-close').setAttribute('aria-label', stack.length > 1 ? 'Back' : 'Close');
  $('#sheet-body').innerHTML = top.kind === 'title' ? titleView(top) : top.kind === 'similar' ? similarView(top) : personView(top);
  panel.scrollTop = keepScroll ? scroll : 0;
  if (!top.loaded && !top.loading) load(top);
  loadLinks(top);
}

async function load(view) {
  view.loading = true;
  try {
    if (view.kind === 'title') {
      const [type, id] = view.key.split(':');
      const r = await api.title(type, Number(id));
      view.cast = r.cast;
      remember(r);
      recents.addTitle(r);
    } else if (view.kind === 'similar') {
      const [type, id] = view.key.split(':');
      view.similar = await api.similar(type, Number(id));
      view.similar.items.forEach(remember);
    } else {
      view.person = await api.person(view.id);
      view.person.items.forEach(remember);
    }
  } catch (e) {
    view.error = e.message;
  }
  view.loaded = true;
  view.loading = false;
  if (stack.at(-1) === view) renderSheet(true);
}

// The service tiles. With an exact link (see leaving.linksFor) a tile opens the
// title right on that service; without one it looks as it always did.
// Tiles that open the show in that service come first (yours before the rest). One you have gets a play badge on the
// logo and a WATCH NOW button, so it's plain that one tap plays it. One you don't have still opens, quietly ("Open").
// With no services picked every one counts as yours, since there's no telling.
function servicesHtml(where, links) {
  const hrefOf = (p) => linkForService(links, p.name);
  const loud = (p) => !!hrefOf(p) && (p.yours || !status.services.length);
  const rank = (p) => (loud(p) ? 0 : hrefOf(p) ? 1 : p.yours ? 2 : 3);
  const sorted = [...where].sort((a, b) => rank(a) - rank(b));
  return `<div class="services">${sorted.some(loud) ? '<p class="svc-hint">Tap a logo to watch now</p>' : ''}${sorted.map((p) => {
    const href = hrefOf(p);
    const on = loud(p);
    const inner = `<span class="service-logo">${logoImg(p, 'w154')}${on ? `<span class="svc-play">${icon('play', true)}</span>` : ''}</span>
          <span class="service-name">${esc(shortName(p))}</span>
          ${p.yours ? '<span class="service-tag">You have it</span>' : ''}${href ? (on ? '<span class="service-open">Watch now</span>' : '<span class="service-open quiet">Open ›</span>') : ''}`;
    return href
      ? `<a class="service has-link${on ? ' loud' : ''}${p.yours ? ' yours' : ''}" href="${esc(href)}" target="_blank" rel="noopener" aria-label="${on ? 'Watch now on' : 'Open on'} ${esc(shortName(p))}">${inner}</a>`
      : `<div class="service${p.yours ? ' yours' : ''}">${inner}</div>`;
  }).join('')}</div>`;
}

// Ask once per open title for its exact links; paint just the tiles when they
// arrive, if that title is still on top. No key: no request at all.
function loadLinks(top) {
  if (top.kind !== 'title' || top.linksAsked || !leaving.canLink()) return;
  const it = items.get(top.key);
  if (!it) return;
  top.linksAsked = true;
  leaving.linksFor(it).then((links) => {
    if (!links || !Object.keys(links).length) return;
    top.links = links;
    const box = stack.at(-1) === top ? document.querySelector('#sheet-body .services') : null;
    const where = services(it);
    if (box && where.length) box.outerHTML = servicesHtml(where, links);
  }, () => {});
}

function titleView(view) {
  const it = items.get(view.key);
  const m = it.mine ?? { reasons: [] };
  const where = services(it);
  const meta = [
    it.year,
    it.type === 'tv' ? (it.seasons ? `${it.seasons} season${it.seasons > 1 ? 's' : ''}` : 'Series') : it.runtime ? `${Math.floor(it.runtime / 60)}h ${it.runtime % 60}m` : 'Film',
    it.genres.slice(0, 3).join(', '),
  ].filter(Boolean).join(' · ');
  const s = m.score;
  const when = whenKey(m);
  const why = s > 0 ? reasonsFor(it, 'like', m.reasons) : s < 0 ? reasonsFor(it, 'dislike', m.reasons) : null;
  const rent = it.rentBuy ?? [];

  return `<div class="hero">
      ${it.backdrop ? `<img src="${img('w780', it.backdrop)}" alt="">` : it.poster ? `<img class="blur" src="${img('w342', it.poster)}" alt="">` : ''}
    </div>
    <div class="head">
      ${it.poster ? `<span class="head-art"><img class="head-poster" src="${img('w342', it.poster)}" alt="">${tagStack(it)}</span>` : ''}
      <div class="head-text">
        <h2>${esc(it.title)}</h2>
        <p class="meta">${esc(meta)}</p>
        ${it.voteCount >= 50 ? `<p class="score">${icon('star', true)} ${it.voteAverage.toFixed(1)} <span>TMDB</span></p>` : ''}
        <button type="button" class="share-btn" data-share aria-label="Share ${esc(it.title)}">${icon('share')}<span>Share</span></button>
      </div>
    </div>

    <section class="block">
      <h3>Where to watch</h3>
      ${where.length ? servicesHtml(where, view.links)
      : `<p class="msg">Not streaming in ${esc(status.region)} right now.</p>`}
      ${leavesLine(it)}
      ${rent.length ? `<p class="rent">Rent or buy: ${esc([...new Set(rent.map((p) => p.name))].join(', '))}</p>` : ''}
      ${it.link ? `<a class="all-ways" href="${esc(it.link)}" target="_blank" rel="noopener">Every way to watch ›</a>` : ''}
      <p class="source">Availability from JustWatch</p>
    </section>

    <section class="block">
      <h3>Your take</h3>
      <div class="quick big">${quickButtons(m, 'data-act')}</div>
      ${m.reaction && m.newSeason ? `<div class="season-note">
        <p><b>${esc(seasonLine(m.newSeason))}.</b> Seen ${m.newSeason.from === m.newSeason.to ? 'it' : 'them'}?</p>
        <div class="season-btns"><button data-season="caught" class="primary">Yes, caught up</button><button data-season="skip">Not watching ${m.newSeason.from === m.newSeason.to ? 'it' : 'them'}</button></div>
      </div>` : m.reaction && it.type === 'tv' && m.through && it.lastSeason?.n > 1 ? `<p class="season-line">Seen through season ${m.through}</p>` : ''}
      ${m.reaction ? `<p class="why-label">How was it? <span>${s == null ? 'Slide to rate' : m.scored ? 'Your rating' : 'From your old rating; slide to change'}</span></p>
      <div class="rate">
        <div class="rate-top"><output id="rate-val" class="rate-val ${s == null ? 'none' : s > 0 ? 'pos' : s < 0 ? 'neg' : 'zero'}">${s == null ? '–' : fmtScore(s)}</output>
          <span id="rate-word" class="rate-word">${s == null ? 'Not rated yet' : scoreWord(s)}</span>
          ${s != null ? '<button data-act="unrate" class="link-btn rate-clear">Clear</button>' : ''}</div>
        <input id="rate" class="rate-range${s == null ? ' unset' : ''}" type="range" min="-10" max="10" step="1" value="${s ?? 0}" aria-label="Your rating from -10 to 10">
        <div class="rate-ends"><span>−10 Worst ever</span><span>0</span><span>+10 Perfection</span></div>
      </div>` : ''}
      ${!m.reaction && (m.want || m.maybe) ? `<p class="why-label">How soon? <span>${when ? 'Tap it again to clear' : 'Groups your list'}</span></p>
      <div class="when-pick">${PICKS.map((k) => `<button data-when="${k}" class="${when === k ? 'on' : ''}" aria-pressed="${when === k}">${WHEN_LABEL[k]}</button>`).join('')}</div>` : ''}
      ${!m.reaction && m.passed ? `<p class="why-label">Any interest at all? <span>${m.interest == null ? 'Slide to set; it sorts your list' : 'Sorts your list'}</span></p>
      <div class="rate">
        <div class="rate-top"><output id="interest-val" class="rate-val ${m.interest == null ? 'none' : m.interest > 0 ? 'pos' : m.interest < 0 ? 'neg' : 'zero'}">${m.interest == null ? '–' : fmtScore(m.interest)}</output>
          <span id="interest-word" class="rate-word">${m.interest == null ? 'Not set yet' : interestWord(m.interest)}</span>
          ${m.interest != null ? '<button data-interest-clear class="link-btn rate-clear">Clear</button>' : ''}</div>
        <input id="interest" class="rate-range${m.interest == null ? ' unset' : ''}" type="range" min="-10" max="10" step="1" value="${m.interest ?? 0}" aria-label="How much you want it, from -10 to 10">
        <div class="rate-ends"><span>−10 Never ever</span><span>0</span><span>+10 Must watch</span></div>
      </div>
      <p class="hint">Low scores push lookalikes down in For You.</p>` : ''}
      ${why ? `<p class="why-label">${s < 0 ? "What didn't work?" : 'What stood out?'} <span>Tap any that fit</span></p>
      <div class="why">
        ${why.map((r) => `<button data-reason="${esc(r)}" class="${m.reasons.includes(r) ? 'on' : ''}">${esc(r)}</button>`).join('')}
        <input id="note" data-note placeholder="Anything else? (optional)" value="${esc(m.note)}" maxlength="300">
      </div>` : ''}
    </section>

    ${it.overview ? `<p class="overview">${esc(it.overview)}</p>` : ''}
    ${it.because?.title ? `<p class="because">${it.because.swiped ? `Suggested because you saved ${esc(it.because.title)}` : `Suggested because you gave ${esc(it.because.title)} ${fmtScore(it.because.score)}`}</p>` : ''}

    <section class="block">
      <h3>Cast</h3>
      ${view.cast ? (view.cast.length ? `<div class="cast scroll">${view.cast.map((c) => `
        <button class="person" data-person="${c.id}">
          <span class="face">${c.profile ? `<img loading="lazy" src="${img('w185', c.profile)}" alt="">` : `<span>${esc(c.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}</span>`}</span>
          <span class="pn">${esc(c.name)}</span>
          ${c.character ? `<span class="pc">${esc(c.character)}</span>` : ''}
        </button>`).join('')}</div>` : '<p class="msg">No cast listed.</p>')
      : view.error ? `<p class="msg err">${esc(view.error)}</p>` : '<p class="msg">Loading cast…</p>'}
    </section>
    <section class="block">
      <button class="more-like" data-similar>More like this <span>Matched on what it's actually about</span></button>
    </section>
    ${it.imdbId ? `<p class="imdb"><a href="https://www.imdb.com/title/${it.imdbId}/" target="_blank" rel="noopener">Open on IMDb ›</a></p>` : ''}`;
}

function similarView(view) {
  const src = items.get(view.key);
  const r = view.similar;
  const head = `<div class="similar-head">
      <p class="eyebrow">More like</p>
      <h2>${esc(src?.title ?? '')}</h2>
      <p class="meta">Titles that share what this one is about. The tags they share are under each poster.</p>
    </div>`;
  if (!r) return head + (view.error ? `<p class="msg err pad-x">${esc(view.error)}</p>` : '<p class="msg pad-x">Finding titles about the same things…</p>');
  if (!r.items.length) {
    return head + `<p class="msg pad-x">No close matches${status.kind !== 'all' ? ' with the Movies / Shows / Limited filter you have on' : ''}. TMDB doesn't have enough detail on this one to be sure, and a vague list isn't worth your time.</p>`;
  }
  return head + `<section class="block"><div class="wall" data-clear>${r.items.map((i) => tile({ ...inView(i), role: i.because.join(' · ') })).join('')}</div></section>`;
}

function personView(view) {
  const p = view.person;
  if (!p) return view.error ? `<p class="msg err pad">${esc(view.error)}</p>` : '<p class="msg pad">Loading…</p>';
  return `<div class="person-head">
      <span class="face big">${p.profile ? `<img src="${img('h632', p.profile)}" alt="">` : `<span>${esc(p.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}</span>`}</span>
      <div>
        <h2>${esc(p.name)}</h2>
        ${p.dept ? `<p class="meta">${esc(p.dept === 'Acting' ? 'Actor' : p.dept)} · ${p.items.length} title${p.items.length === 1 ? '' : 's'}</p>` : ''}
      </div>
    </div>
    <section class="block">
      <h3>Known for</h3>
      <div class="wall">${p.items.map((i) => tile(inView(i))).join('')}</div>
    </section>`;
}

// --- marking ------------------------------------------------------------------------
async function saveRating(it, reaction, reasons = [], note = '', score = undefined, through = undefined) {
  return (await api.mark({ list: 'ratings', type: it.type, tmdbId: it.tmdbId, reaction, reasons, note, score, through })).mine;
}

// A small question with a few answers; resolves to the answer's value, or
// null if you back out.
function ask(title, text, options) {
  return new Promise((resolve) => {
    $('#ask-title').textContent = title;
    $('#ask-text').textContent = text;
    $('#ask-btns').innerHTML = options.map(([label, , cls], i) => `<button data-ask="${i}" class="${cls ?? ''}">${esc(label)}</button>`).join('');
    $('#ask').hidden = false;
    const done = (v) => { $('#ask').hidden = true; $('#ask').onclick = null; resolve(v); };
    $('#ask').onclick = (e) => {
      const b = e.target.closest('[data-ask]');
      if (b) done(options[b.dataset.ask][1]);
      else if (e.target.id === 'ask' || e.target.closest('[data-ask-cancel]')) done(null);
    };
    $('#ask-btns button').focus();
  });
}

// Marking a show seen when its newest season came out in the last six
// months: check you've actually seen that season. Returns the season you're
// caught up through, undefined when there's nothing to ask, null to cancel.
function checkSeason(it) {
  const last = it.lastSeason;
  if (it.type !== 'tv' || ONGOING.includes(it.tvType) || !last || last.n < 2 || !isRecent(last.date)) return undefined;
  return ask(`Seen season ${last.n}?`, `Season ${last.n} of ${it.title} came out ${fmtDay(last.date)}. Have you watched it yet?`, [
    [`Yes, I'm caught up`, last.n, 'primary'],
    [`No, just through season ${last.n - 1}`, last.n - 1],
  ]);
}

// Caught up on a show's new season, or skipping it. The show stays on Seen.
function setSeason(it, change) {
  api.season({ type: it.type, tmdbId: it.tmdbId, ...change });
  const m = { ...it.mine, ...change };
  const next = { ...it, mine: { ...m, newSeason: it.seasonList ? newSeason(m, it.seasonList) : null } };
  items.set(keyOf(it), next);
  updateTiles(next);
  if (stack.at(-1)?.key === keyOf(it)) renderSheet(true);
  pushSoon();
  return next;
}
const keptScore = (m) => (m.scored ? m.score : undefined);

// One handler for every mark, from a poster or the detail screen. Tapping an
// active mark again undoes it.
async function act(key, what, extra = {}) {
  const it = items.get(key);
  const m = it.mine ?? { reasons: [], note: '' };
  const ref = { type: it.type, tmdbId: it.tmdbId, imdbId: it.imdbId };
  let mine;
  if (what === 'seen') {
    if (m.reaction) {
      api.unmark({ ...ref, list: 'ratings' });
      mine = { ...m, reaction: null, reasons: [], note: '' };
    } else {
      const through = await checkSeason(it);
      if (through === null) return null; // backed out
      mine = await saveRating(it, 'seen', [], '', undefined, through);
    }
  } else if (what === 'want') {
    // Watch later is one mark with three picks. ASAP and Rainy day live on the watchlist,
    // Not sure on the old "maybe" list (both sync and back up already). Tapping it again clears it.
    if (m.want || m.maybe) {
      api.unmark({ ...ref, list: m.want ? 'watchlist' : 'maybe' });
      mine = { ...m, want: false, maybe: false };
    } else mine = (await api.mark({ ...ref, list: 'watchlist' })).mine;
  } else if (what === 'when') {
    // extra.pick: an ASAP / Rainy day number, null for no pick, or 'unsure'.
    const p = extra.pick;
    if (p === 'unsure') mine = m.maybe ? m : (await api.mark({ ...ref, list: 'maybe' })).mine;
    else if (m.want) mine = { ...m, interest: api.interest({ list: 'watchlist', type: it.type, tmdbId: it.tmdbId, interest: p ?? null }).interest };
    else mine = (await api.mark({ ...ref, list: 'watchlist', interest: p ?? undefined })).mine;
  } else if (what === 'pass') {
    if (m.passed) {
      api.unmark({ ...ref, list: 'passed' });
      mine = { ...m, passed: false };
    } else mine = (await api.mark({ ...ref, list: 'passed' })).mine;
  } else if (what === 'score') {
    // Reasons carry over while the rating stays on the same side of 0.
    const same = Math.sign(m.score ?? 0) === Math.sign(extra.score) && extra.score !== 0;
    mine = await saveRating(it, 'seen', same ? m.reasons : [], same ? m.note : '', extra.score);
  } else if (what === 'unrate') {
    mine = await saveRating(it, 'seen');
  } else if (what === 'reason') {
    const reasons = m.reasons.includes(extra.reason) ? m.reasons.filter((x) => x !== extra.reason) : [...m.reasons, extra.reason];
    mine = await saveRating(it, m.reaction, reasons, extra.note ?? m.note, keptScore(m));
  } else if (what === 'note') {
    mine = await saveRating(it, m.reaction, m.reasons, extra.note, keptScore(m));
  } else return;
  const next = { ...it, mine };
  items.set(key, next);
  updateTiles(next);
  if (stack.at(-1)?.key === key) renderSheet(true);
  refresh();
  pushSoon();
  return { prev: m, next: mine };
}

const DONE_MSG = { seen: 'Marked seen.', want: 'Added to Watch later.', pass: 'No thanks.' };

// Watch later's three picks, in the order they're offered. 'unsure' is the Not sure one.
const PICKS = ['asap', 'sometime', 'unsure'];
// A poster only offers the first two. Not picking one is the third: Not sure.
const OFFER = ['asap', 'sometime'];

// Which pick a title has: ASAP / Rainy day by its number, Not sure when it's on the maybe list.
const whenKey = (m) => (m.maybe ? 'unsure' : m.want ? whenOf(m.interest) : null);
const pickValue = (k) => (k === 'unsure' ? 'unsure' : WHEN[k]);

// The number on a bookmarked or passed title, from a poster or the detail screen:
// ASAP or Rainy day for a bookmark (see WHEN), -10 to 10 for a pass.
function setInterest(key, v) {
  const it = items.get(key);
  const m = it.mine ?? {};
  const list = m.want ? 'watchlist' : m.passed ? 'passed' : null;
  if (!list) return;
  const r = api.interest({ list, type: it.type, tmdbId: it.tmdbId, interest: v });
  const next = { ...it, mine: { ...m, interest: r.interest } };
  items.set(key, next);
  updateTiles(next);
  if (stack.at(-1)?.key === key) renderSheet(true);
  pushSoon();
}

// Why you said no thanks (WHYS), from the question on the poster. Saved with the pass.
function setWhy(key, w) {
  const it = items.get(key);
  const m = it?.mine ?? {};
  if (!m.passed) return;
  const r = api.why({ type: it.type, tmdbId: it.tmdbId, why: w });
  const next = { ...it, mine: { ...m, why: r.why } };
  items.set(key, next);
  updateTiles(next);
  if (stack.at(-1)?.key === key) renderSheet(true);
  pushSoon();
}

// Seen, bookmark or pass from a poster: the title leaves the Find screen (and
// a More like this list), everything below moves up, and Undo puts it back.
// On My list it leaves the tab it no longer belongs to.
// Each mark tapped (or swiped) on a poster or row first asks one thing, right
// there: slide your rating for ✓ (rateFirst), tap ASAP or Rainy day for the list-add
// (whenFirst, and waiting means Not sure), or tap why for the thumbs down (whyFirst).
async function quick(key, what, from, finger = null) {
  if (what === 'caught' || what === 'skip') return seasonQuick(key, what);
  const wall = from?.parentElement;
  const done = await act(key, what);
  if (!done) return;
  const { prev, next } = done;
  const marked = next.reaction || next.want || next.passed || next.maybe;
  if (marked && ['seen', 'want', 'pass'].includes(what)) noteSignal();
  const belongs = { later: next.want || next.maybe, seen: !!next.reaction, passed: next.passed }[listShow];
  // Not sure on a Find poster: it drops to the Not sure shelf at the bottom (already there, it stays).
  const onShelf = (el) => el.closest('#later-grid');
  const leaving = [...document.querySelectorAll(`.tile[data-key="${key}"]`)].filter((el) =>
    (el.closest('[data-clear]') && marked && !(next.maybe && onShelf(el))) || (el.closest('#list-grid') && !belongs));
  const okMark = (what === 'seen' && next.reaction) || (what === 'want' && next.want) || (what === 'pass' && next.passed);
  // The poster you tapped may not be one that leaves (a person's Known for, a list inside the detail screen, a tab it already
  // belongs to). The one question is still asked right on it, then it clears away and the poster stays.
  // (marking redraws the tile, so find it again in its wall instead of trusting the element that was tapped)
  const tapped = from?.classList?.contains('tile') ? (wall?.querySelector(`.tile[data-key="${key}"]`) ?? null) : null;
  const stay = tapped && okMark && !leaving.includes(tapped) ? tapped : null;
  const clearStay = () => { if (stay) { stay.querySelector('.qrate')?.remove(); stay.classList.remove('rating'); } };
  if (!leaving.length) {
    let pick = stay ? await askFirst(stay, what, finger) : null;
    clearStay();
    // No pick on a first want is Not sure.
    if (what === 'want' && next.want && next.interest == null && (pick == null || pick === 'unsure')) { await act(key, 'when', { pick: 'unsure' }); pick = null; }
    let note = marked ? DONE_MSG[what] : what === 'want' ? 'Off Watch later.' : null;
    if (pick != null) note = await applyPick(key, what, pick);
    if (!note && !marked) note = 'Removed.';
    if (note) toast(note, () => restore(key, prev));
    return;
  }
  const host = (wall && okMark ? leaving.find((el) => el.parentElement === wall) : null) || stay;
  let score = host ? await askFirst(host, what, finger) : null;
  if (host === stay) clearStay();
  // Marked from somewhere with no poster to ask on (the detail screen): no pick yet is Not sure.
  if (!host && what === 'want' && next.want && next.interest == null) score = 'unsure';
  const unsure = score === 'unsure';
  if (unsure) score = null;
  const spots = leaving.map((el) => ({ wall: el.parentElement, before: el.nextElementSibling, role: el.dataset.role, news: !!el.dataset.news, row: el.classList.contains('lrow') }));
  leaving.forEach(removeTile);
  // Watch later's third pick: move it from the watchlist to Not sure, then it sinks like any Not sure.
  let sunk = null;
  if (unsure) {
    await act(key, 'when', { pick: 'unsure' });
    const at = spots.find((s) => s.wall.id === 'browse-grid');
    sunk = at ? toLater(key, at.role) : null;
  }
  topUp();
  let msg = marked ? DONE_MSG[what] : what === 'want' ? 'Off Watch later.' : 'Removed.';
  if (unsure) msg = 'Not sure: moved to the bottom.';
  if (score != null) msg = await applyPick(key, what, score);
  if (view === 'list' && what === 'want' && listShow === 'later') loadList(); // a pick can move it under another heading
  toast(msg, async () => {
    await restore(key, prev);
    // restore redraws the tile, so find the Not sure copy again
    if (sunk) document.querySelectorAll(`#later-grid .tile[data-key="${key}"]`).forEach((el) => el.remove());
    showLater();
    putBack(key, spots);
  });
}

// Save the answer to the one question a mark asks (a rating, ASAP / Rainy day, or a reason); returns the toast line.
async function applyPick(key, what, pick) {
  try {
    if (what === 'seen') {
      await act(key, 'score', { score: pick });
      return `Seen it, rated ${fmtScore(pick)}.`;
    }
    if (what === 'want') {
      setInterest(key, pick);
      return `Want to see it: ${WHEN_LABEL[whenOf(pick)]}.`;
    }
    setWhy(key, pick);
    return `No thanks: ${WHY_LABEL[pick].toLowerCase()}.`;
  } catch (err) { return err.message; }
}

// The Not sure shelf at the bottom of Find: titles you put off, out of the way but not gone.
function toLater(key, role) {
  if ($(`#later-grid .tile[data-key="${key}"]`)) return null;
  $('#later-grid').insertAdjacentHTML('afterbegin', tile({ ...items.get(key), role }));
  showLater();
  return $(`#later-grid .tile[data-key="${key}"]`);
}
const showLater = () => { $('#later').hidden = !$('#later-grid .tile:not(.leaving)'); };

// Four seconds to rate, right on the poster you just marked. It stays solid for
// the first two, then fades out; touch it and it goes solid and waits while
// you slide. Let go and it resolves to the rating. Untouched, or touched
// without sliding, it resolves to null. The fade runs off the same
// --win as the timer, so the two can't drift apart (see .qrate in style.css).
// The number sits at the top of the poster, well clear of the thumb.
// The slide counts from where your thumb lands (0 there, 7px a point), so a
// narrow poster still gets every number from -10 to +10.
const RATE_WINDOW = 4000;
const RATE_STEP = 7;
const RATE_ASK = ['Rate it?', scoreWord, 'Rate it'];
// again: it's already marked, so waiting changes nothing (a first mark with no pick is Not sure).
const askFirst = (host, what, finger, again = false) => (what === 'want' ? whenFirst(host, finger, again ? null : 'unsure')
  : what === 'pass' ? whyFirst(host, finger) : rateFirst(host, ...RATE_ASK, finger));

// Put a question over the tile you just marked. On a poster it covers the
// picture and the buttons under it.
function cover(host, el) {
  const q = host.querySelector('.quick');
  if (!host.classList.contains('lrow') && q) el.style.height = `${q.offsetTop + q.offsetHeight}px`;
  host.classList.add('rating');
  host.append(el);
}

function rateFirst(host, ask, words = scoreWord, label = 'Rate it', finger = null) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'qrate';
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', `${label} from -10 to +10`);
    el.setAttribute('aria-valuemin', '-10');
    el.setAttribute('aria-valuemax', '10');
    el.style.setProperty('--win', `${RATE_WINDOW}ms`);
    el.innerHTML = `<i class="qr-clock"></i>
      <output class="qr-val none">${ask}</output><span class="qr-word">Slide to rate</span>
      <span class="qr-track"><i class="qr-mid"></i><b class="qr-knob"></b></span>
      <span class="qr-ends"><span>−10</span><span>+10</span></span>`;
    cover(host, el);
    let v = null;
    let x0 = 0;
    let timer = setTimeout(() => finish(null), RATE_WINDOW);
    function finish(s) {
      clearTimeout(timer);
      timer = null;
      resolve(s);
    }
    const set = (x) => {
      const dx = x - x0;
      if (v == null && Math.abs(dx) < 4) return; // a touch, not a slide yet
      v = Math.max(-10, Math.min(10, Math.round(dx / RATE_STEP)));
      el.querySelector('.qr-knob').style.left = `${((v + 10) / 20) * 100}%`;
      const out = el.querySelector('.qr-val');
      out.textContent = fmtScore(v);
      out.className = `qr-val ${v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero'}`;
      el.querySelector('.qr-word').textContent = words(v);
      el.setAttribute('aria-valuenow', v);
    };
    el.addEventListener('pointerdown', (e) => {
      if (!timer) return;
      clearTimeout(timer);
      timer = 0;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch {}
      el.classList.add('held');
      x0 = e.clientX - (v ?? 0) * RATE_STEP; // touching again carries on from the number shown
    });
    el.addEventListener('pointermove', (e) => { if (timer === 0) set(e.clientX); });
    const letGo = () => {
      if (timer !== 0) return;
      timer = setTimeout(() => finish(v), 900); // a beat to see the number, once the thumb is off it
    };
    el.addEventListener('pointerup', letGo);
    el.addEventListener('pointercancel', letGo);
    // Press and hold: the finger that marked it is still down, so sliding it rates.
    if (finger && !finger.lifted) {
      clearTimeout(timer);
      timer = 0;
      el.classList.add('held');
      x0 = finger.x;
      finger.move = (x) => { if (timer === 0) set(x); };
      finger.up = letGo;
    }
  });
}

// Watch later asks ASAP or Rainy day instead of a number: big buttons where the slider
// would be. Tap one and it resolves to that pick's number (WHEN). Left alone it goes away
// on its own, like the slider, and resolves to `fallback`: 'unsure' (Not sure) for a first mark.
// Same four seconds as the slider, and the same fade.
const WHEN_WINDOW = 4000;
function whenFirst(host, finger = null, fallback = null) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'qrate qwhen';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'How soon do you want to watch it?');
    el.style.setProperty('--win', `${WHEN_WINDOW}ms`);
    el.innerHTML = `<i class="qr-clock"></i>
      <span class="qw-ask">How soon?</span>
      ${OFFER.map((k) => `<button type="button" data-qw="${k}" class="qw-btn ${k}">${WHEN_LABEL[k]}</button>`).join('')}
      <span class="qw-skip">${fallback === 'unsure' ? 'or wait: not sure' : 'or wait to skip'}</span>`;
    cover(host, el);
    const shown = performance.now();
    const timer = setTimeout(() => resolve(fallback), WHEN_WINDOW);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-qw]');
      if (!b || performance.now() - shown < 250) return; // not the second half of a double tap
      // After a press and hold: not the finger that held, only a fresh tap after it lifts.
      if (finger && (!finger.lifted || performance.now() - finger.upAt < 250)) return;
      clearTimeout(timer);
      resolve(pickValue(b.dataset.qw));
    });
  });
}

// No thanks asks why: three one-tap reasons where the slider would be. Left alone it
// goes away on its own and resolves to null (no reason). Same four seconds and fade.
function whyFirst(host, finger = null) {
  return new Promise((resolve) => {
    const el = document.createElement('div');
    el.className = 'qrate qwhen qwhy';
    el.setAttribute('role', 'group');
    el.setAttribute('aria-label', 'Why not?');
    el.style.setProperty('--win', `${WHEN_WINDOW}ms`);
    el.innerHTML = `<i class="qr-clock"></i>
      <span class="qw-ask">Why not?</span>
      ${WHY_OFFER.map((k) => `<button type="button" data-qy="${k}" class="qw-btn why">${WHY_OFFER_LABEL[k]}</button>`).join('')}
      <span class="qw-skip">or wait: no reason</span>`;
    cover(host, el);
    const shown = performance.now();
    const timer = setTimeout(() => resolve(null), WHEN_WINDOW);
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-qy]');
      if (!b || performance.now() - shown < 250) return;
      if (finger && (!finger.lifted || performance.now() - finger.upAt < 250)) return;
      clearTimeout(timer);
      resolve(b.dataset.qy === 'other' ? null : b.dataset.qy); // Something else: no reason saved
    });
  });
}

function putBack(key, spots) {
  for (const { wall, before, role, news, row: isRow } of spots) {
    if (!wall.isConnected) continue;
    const html = isRow ? row(items.get(key)) : tile({ ...items.get(key), role, news });
    if (before?.isConnected) before.insertAdjacentHTML('beforebegin', html);
    else wall.insertAdjacentHTML('beforeend', html);
  }
  if (spots.some((s) => s.news)) $('#news').hidden = false;
  countGroups();
}

// ✓ or ✕ on a new-season poster.
async function seasonQuick(key, what) {
  const it = items.get(key);
  const ns = it?.mine?.newSeason;
  if (!ns) return;
  const before = { through: it.mine.through, skipped: it.mine.skipped };
  setSeason(it, what === 'caught' ? { through: ns.to } : { skipped: ns.to });
  const leaving = [...document.querySelectorAll(`#news-grid .tile[data-key="${key}"]`)];
  const spots = leaving.map((el) => ({ wall: el.parentElement, before: el.nextElementSibling, role: el.dataset.role, news: true }));
  leaving.forEach(removeTile);
  toast(what === 'caught' ? `Caught up on ${it.title}.` : `Skipping season ${ns.to}.`, () => {
    setSeason(items.get(key), before);
    putBack(key, spots);
  });
}

function removeTile(el) {
  const gone = () => {
    el.remove();
    // The new-seasons row goes away once you've dealt with all of them.
    $('#news').hidden = !$('#news-grid .tile');
    $('#picks-label').hidden = $('#news').hidden || !$('#browse-grid .tile');
    showLater();
    countGroups();
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return gone();
  el.classList.add('leaving');
  setTimeout(gone, 200);
}

// Put a title's marks back exactly as they were before.
async function restore(key, prev) {
  const it = items.get(key);
  const ref = { type: it.type, tmdbId: it.tmdbId, imdbId: it.imdbId };
  for (const list of ['ratings', 'watchlist', 'maybe', 'passed']) api.unmark({ ...ref, list });
  let mine = { reaction: null, reasons: [], note: '', want: false, maybe: false, passed: false, interest: null, why: null };
  if (prev.reaction) {
    mine = await saveRating(it, prev.reaction, prev.reasons, prev.note, keptScore(prev), prev.through ?? undefined);
    if (prev.skipped != null) mine = setSeason({ ...it, mine }, { skipped: prev.skipped }).mine;
  }
  const interest = prev.interest ?? undefined;
  if (prev.want) mine = (await api.mark({ ...ref, list: 'watchlist', interest })).mine;
  if (prev.passed) {
    mine = (await api.mark({ ...ref, list: 'passed', interest })).mine;
    if (prev.why) mine = { ...mine, why: api.why({ ...ref, why: prev.why }).why };
  }
  if (prev.maybe) mine = (await api.mark({ ...ref, list: 'maybe' })).mine;
  const back = { ...it, mine };
  items.set(key, back);
  updateTiles(back);
  if (stack.at(-1)?.key === key) renderSheet(true);
  refresh();
  pushSoon();
}

const DOUBLE_TAP_MS = 260;
let tapWait = 0;
let tapTile = null;
document.addEventListener('click', async (e) => {
  const q = e.target.closest('[data-quick]');
  const a = e.target.closest('#sheet-body [data-act]');
  const r = e.target.closest('#sheet-body [data-reason]');
  try {
    if (q) return await quick(q.closest('.tile').dataset.key, q.dataset.quick, q.closest('.tile'));
    if (a) return await (['seen', 'want', 'later', 'pass'].includes(a.dataset.act) ? quick : act)(stack.at(-1).key, a.dataset.act);
    if (e.target.closest('#sheet-body [data-share]')) return shareTitle(items.get(stack.at(-1).key));
    if (e.target.closest('#sheet-body [data-interest-clear]')) return setInterest(stack.at(-1).key, null);
    // ASAP / Rainy day / Not sure on the detail screen: tap one to set it, tap the lit one to clear it.
    const w = e.target.closest('#sheet-body [data-when]');
    if (w) {
      const key = stack.at(-1).key;
      const pick = whenKey(items.get(key).mine ?? {}) === w.dataset.when ? null : pickValue(w.dataset.when);
      return await act(key, 'when', { pick });
    }
    if (r) return await act(stack.at(-1).key, 'reason', { reason: r.dataset.reason, note: $('#note')?.value });
    const sb = e.target.closest('#sheet-body [data-season]');
    if (sb) {
      const it = items.get(stack.at(-1).key);
      const ns = it.mine.newSeason;
      const before = { through: it.mine.through, skipped: it.mine.skipped };
      setSeason(it, sb.dataset.season === 'caught' ? { through: ns.to } : { skipped: ns.to });
      document.querySelectorAll(`#news-grid .tile[data-key="${keyOf(it)}"]`).forEach(removeTile);
      return toast(sb.dataset.season === 'caught' ? `Caught up on ${it.title}.` : `Skipping season ${ns.to}.`, () => setSeason(items.get(keyOf(it)), before));
    }
  } catch (err) { return toast(err.message); }
  const t = e.target.closest('[data-open]');
  if (t) {
    // One tap opens the title (after a beat, to see if a second tap follows); a double tap is "seen it" and asks for the rating.
    const tile = t.closest('.tile');
    if (tapWait && tapTile === tile) { clearTimeout(tapWait); tapWait = 0; tapTile = null; return gestureMark(tile, 'seen'); }
    clearTimeout(tapWait);
    tapTile = tile;
    tapWait = setTimeout(() => { tapWait = 0; tapTile = null; openSheet({ kind: 'title', key: tile.dataset.key }); }, DOUBLE_TAP_MS);
    return;
  }
  if (e.target.closest('#sheet-body [data-similar]')) return openSheet({ kind: 'similar', key: stack.at(-1).key });
  const p = e.target.closest('[data-person]');
  if (p) return openSheet({ kind: 'person', id: Number(p.dataset.person) });
});
document.addEventListener('change', (e) => {
  if (e.target.matches('#sheet-body [data-note]')) act(stack.at(-1).key, 'note', { note: e.target.value }).catch((err) => toast(err.message));
  // The rating saves when you let go of the slider.
  if (e.target.id === 'rate') act(stack.at(-1).key, 'score', { score: Number(e.target.value) }).catch((err) => toast(err.message));
  if (e.target.id === 'interest') { try { setInterest(stack.at(-1).key, Number(e.target.value)); } catch (err) { toast(err.message); } }
});
// While sliding: show the number and what it means.
document.addEventListener('input', (e) => {
  const k = e.target.id;
  if (k !== 'rate' && k !== 'interest') return;
  const v = Number(e.target.value);
  e.target.classList.remove('unset');
  $(`#${k}-val`).textContent = fmtScore(v);
  $(`#${k}-val`).className = `rate-val ${v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero'}`;
  $(`#${k}-word`).textContent = (k === 'rate' ? scoreWord : interestWord)(v);
});
$('#sheet-close').addEventListener('click', () => closeSheet());
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(true); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) closeSheet(); });


// --- gestures on posters and My list rows ---------------------------------------
// Swipe left: no thanks (then why). Swipe right: Watch later (then ASAP or Rainy day). Press and hold:
// seen it (then slide to rate). Each asks the same question a tap on its button does.
// Touch only; with a mouse the buttons do it. In the iPhone app a swipe in from
// the left edge goes back one page (a browser has its own).
// The iOS shell's user agent still says WhatToWatchApp (the app was renamed, the shell's id was not); keep matching it.
const IN_APP = /WhatToWatchApp\//.test(navigator.userAgent) || navigator.standalone === true
  || matchMedia('(display-mode: standalone)').matches;
const EDGE = 24;      // px at the left edge that belong to Back
const SLOP = 6;       // px before a touch counts as a drag
const HOLD_MS = 450;
let gest = null;

const swipeable = (tile) => tile && !tile.dataset.news && !tile.classList.contains('rating') && !tile.classList.contains('leaving')
  && !!tile.querySelector('.quick [data-quick]');
// Android has its own back gesture.
const canGoBack = () => IN_APP && !ANDROID && (stack.length > 0 || view !== 'find');

// A swipe or hold on something already marked that way just changes its number
// (or its ASAP / Rainy day, or the reason for a no thanks).
async function gestureMark(tile, what, finger = null) {
  const key = tile.dataset.key;
  const m = items.get(key)?.mine ?? {};
  const on = what === 'seen' ? !!m.reaction : what === 'want' ? !!(m.want || m.maybe) : m.passed;
  if (!on) return quick(key, what, tile, finger);
  const v = await askFirst(tile, what, finger, true);
  tile.querySelector('.qrate')?.remove();
  tile.classList.remove('rating');
  if (v == null) return;
  // Changing a mark you already made: Undo puts back exactly what it was.
  const undo = async () => { await restore(key, m); if (view === 'list') loadList(); };
  if (what === 'seen') {
    await act(key, 'score', { score: v });
    toast(`Rated ${fmtScore(v)}.`, undo);
  } else if (what === 'want') {
    await act(key, 'when', { pick: v });
    toast(v === 'unsure' ? 'Not sure: moved to the bottom.' : `Want to see it: ${WHEN_LABEL[whenOf(v)]}.`, undo);
    if (view === 'list' && listShow === 'later') loadList(); // it may belong under another heading now
  } else {
    setWhy(key, v);
    toast(`No thanks: ${WHY_LABEL[v].toLowerCase()}.`, undo);
  }
}

function holdFired(g) {
  if (gest !== g) return;
  g.fired = true;
  g.tile.classList.remove('pressing');
  g.finger = { x: g.x };
  navigator.vibrate?.(12);
  gestureMark(g.tile, 'seen', g.finger).catch((err) => toast(err.message));
}

let edgeTip = null;
function dragEdge(g, dx) {
  const p = Math.min(1, dx / (g.w * 0.33));
  if (g.panel) {
    g.panel.style.transform = `translateX(${Math.max(0, dx)}px)`;
    $('#sheet').style.setProperty('--edge', 1 - p * 0.7);
    return;
  }
  edgeTip ??= Object.assign(document.body.appendChild(document.createElement('div')), { id: 'edge-back', innerHTML: icon('back') });
  edgeTip.style.transform = `translate(${Math.min(dx, 96) * 0.7 - 44}px, -50%) scale(${0.7 + p * 0.3})`;
  edgeTip.classList.toggle('armed', dx > 80);
}

function releaseEdge(g, cancelled) {
  const dx = g.dx ?? 0;
  const flick = dx > 40 && (g.vx ?? 0) > 0.45;
  if (g.panel) {
    const go = !cancelled && (dx > g.w * 0.33 || flick);
    g.panel.classList.add('edge-snap');
    g.panel.style.transform = go ? 'translateX(100%)' : '';
    $('#sheet').style.removeProperty('--edge');
    setTimeout(() => {
      g.panel.classList.remove('edge-snap');
      if (go) closeSheet(); // renderSheet puts the panel back once Back has happened
    }, 180);
    return;
  }
  if (edgeTip) {
    edgeTip.style.transform = '';
    edgeTip.classList.remove('armed');
  }
  if (!cancelled && (dx > 80 || flick)) history.back();
}

function dragTile(g, dx) {
  const t = g.tile;
  t.classList.add('dragging');
  t.dataset.swipe = dx > 0 ? 'want' : 'pass';
  t.style.transform = `translateX(${dx}px) rotate(${t.classList.contains('lrow') ? 0 : dx / 45}deg)`;
  t.style.setProperty('--sw', Math.min(1, Math.abs(dx) / (g.w * 0.4)).toFixed(2));
}

function releaseTile(g, cancelled) {
  const t = g.tile;
  const dx = g.dx ?? 0;
  const flick = Math.abs(dx) > 30 && Math.abs(g.vx ?? 0) > 0.5 && Math.sign(g.vx) === Math.sign(dx);
  const go = !cancelled && (Math.abs(dx) > g.w * 0.4 || flick);
  t.classList.remove('dragging');
  t.classList.add('snapping');
  t.style.transform = '';
  setTimeout(() => {
    t.classList.remove('snapping');
    delete t.dataset.swipe;
    t.style.removeProperty('--sw');
  }, 260);
  if (go) gestureMark(t, dx > 0 ? 'want' : 'pass').catch((err) => toast(err.message));
}

document.addEventListener('touchstart', (e) => {
  if (gest || e.touches.length !== 1) { // a second finger: drop whatever was going on
    if (gest) {
      clearTimeout(gest.hold);
      gest.tile?.classList.remove('pressing');
      if (gest.tile?.classList.contains('dragging')) releaseTile(gest, true);
      if (gest.fired) { gest.finger.lifted = true; gest.finger.up?.(); }
    }
    gest = null;
    return;
  }
  const t = e.touches[0];
  const base = { x0: t.clientX, y0: t.clientY, x: t.clientX, t: e.timeStamp, dir: null };
  if (t.clientX <= EDGE && canGoBack() && !$('.panel:not([hidden])') && $('#ask').hidden) {
    const panel = stack.length ? $('#sheet .sheet-panel') : null;
    gest = { ...base, kind: 'edge', panel, w: panel?.offsetWidth ?? innerWidth };
    return;
  }
  const tile = e.target.closest('.wall .tile, #list-grid .tile');
  if (!swipeable(tile) || e.target.closest('.quick, .qrate')) return;
  gest = { ...base, kind: 'tile', tile, w: tile.offsetWidth };
  tile.classList.add('pressing');
  gest.hold = setTimeout(holdFired, HOLD_MS, gest);
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  const g = gest;
  if (!g) return;
  const t = e.touches[0];
  if (g.fired) { // holding: sliding rates it
    if (e.cancelable) e.preventDefault();
    g.finger?.move?.(t.clientX);
    return;
  }
  const dx = t.clientX - g.x0;
  const dy = t.clientY - g.y0;
  if (!g.dir) {
    if (Math.hypot(dx, dy) < SLOP) return;
    clearTimeout(g.hold);
    g.tile?.classList.remove('pressing');
    g.dir = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
    if (g.dir === 'y' || (g.kind === 'edge' && dx < 0)) { gest = null; return; } // scrolling: let it
  }
  if (e.cancelable) e.preventDefault();
  const dt = e.timeStamp - g.t;
  if (dt > 0) g.vx = (t.clientX - g.x) / dt;
  g.x = t.clientX;
  g.t = e.timeStamp;
  g.dx = dx;
  (g.kind === 'tile' ? dragTile : dragEdge)(g, dx);
}, { passive: false });

function endTouch(e) {
  const g = gest;
  if (!g) return;
  gest = null;
  clearTimeout(g.hold);
  g.tile?.classList.remove('pressing');
  const cancelled = e.type === 'touchcancel';
  if (g.fired) { // the hold marked it: no tap on top of that
    if (e.cancelable) e.preventDefault();
    g.finger.lifted = true;
    g.finger.upAt = performance.now();
    g.finger.up?.();
    return;
  }
  if (g.dir !== 'x') return;
  if (e.cancelable) e.preventDefault();
  (g.kind === 'tile' ? releaseTile : releaseEdge)(g, cancelled);
}
document.addEventListener('touchend', endTouch, { passive: false });
document.addEventListener('touchcancel', endTouch);
// No "Save image" menu when a finger holds a poster (a mouse's right-click still works).
document.addEventListener('contextmenu', (e) => { if (gest?.kind === 'tile') e.preventDefault(); });

// --- the top bar slides away while you scroll down and comes back as soon as you
// scroll up, wherever you are on the page ------------------------------------------
const topBar = document.querySelector('header');
let lastY = 0;
addEventListener('scroll', () => {
  if (document.body.classList.contains('locked')) return;
  const max = document.documentElement.scrollHeight - innerHeight;
  const y = Math.min(Math.max(0, scrollY), Math.max(0, max)); // ignore the bounce past either end
  const d = y - lastY;
  if (y <= topBar.offsetHeight) topBar.classList.remove('tuck');
  else if (d > 6) topBar.classList.add('tuck');
  else if (d < -6) topBar.classList.remove('tuck');
  if (Math.abs(d) > 6 || y <= topBar.offsetHeight) lastY = y;
  topBar.classList.toggle('lifted', y > 2);
  syncHome();
}, { passive: true });

// --- find: Movies / Shows / Limited series (the "Type" row in Sort & filter) ---------
const KIND_LABEL = { all: 'All', movie: 'Movies', show: 'Shows', limited: 'Limited series' };
let lastQuery = null;

// --- find: tap a service logo to see only what's on it -------------------------
// Same filter as "Streaming on" in Sort & filter: tap Netflix for Netflix only,
// tap Max too for either, tap again to turn one off.
function pickedBrands() {
  const v = status.view;
  return new Set(v.where === 'pick' ? v.picks.map((p) => p.brand) : v.where === 'mine' ? status.serviceBrands : []);
}

function selectedServices() {
  const v = status.view;
  if (v.where === 'mine') return new Set(status.services);
  if (v.where === 'pick') return new Set(v.picks.map((p) => p.id));
  return new Set();
}

// Where Find opens: on your own services once you've ticked them, else on the big eight. A one-logo
// tap or a stale "My services" (after the list is emptied) goes back to that. A view you cleared with Reset (anywhere)
// stays as it is.
const sameIds = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
function homeView() {
  const v = status.view;
  if (status.services.length) return v.where === 'pick' ? { ...v, where: 'mine', picks: [] } : v;
  return v.where === 'mine' ? { ...v, where: 'pick', picks: defaultView().picks } : v;
}
// Right after you tick (or empty) your services: if Find was still on the big eight, move it onto yours.
function moveHomeAfterServices() {
  const v = status.view;
  const untouched = v.where === 'pick' && sameIds(v.picks.map((p) => p.id), defaultView().picks.map((p) => p.id));
  if (status.services.length ? untouched : v.where === 'mine') {
    api.settings({ view: status.services.length ? { ...v, where: 'mine', picks: [] } : { ...v, where: 'pick', picks: defaultView().picks } });
    refresh();
  }
}

// Eight logos in one row: yours first, then the big ones. Gray means off.
// With every logo on, tapping one shows only that service; tap more to add
// them, tap a lit one to turn it off, and turning off the last one lights
// them all again.
const BIG = ['netflix', 'max', 'hulu', 'amazon prime video', 'peacock', 'apple tv', 'disney plus', 'paramount plus'];
let logoRow = [];
function renderLogos() {
  if (!providerChoices.length) { $('#logos').hidden = true; return; }
  const on = selectedServices();
  const mine = new Set(status.services);
  const rank = (p) => (mine.has(p.id) ? -1 : BIG.includes(brand(p.name)) ? BIG.indexOf(brand(p.name)) : BIG.length);
  logoRow = providerChoices.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i)
    .map(({ p }) => p).filter((p, i) => i < 8 || on.has(p.id));
  const all = !on.size || logoRow.every((p) => on.has(p.id));
  $('#logos').hidden = false;
  $('#logos').classList.toggle('many', logoRow.length > 8);
  $('#logos').innerHTML = logoRow.map((p) => {
    const lit = all || on.has(p.id);
    return `<button data-svc="${p.id}" class="logo-btn${lit ? '' : ' off'}" aria-pressed="${lit}" aria-label="${esc(shortName(p))}" title="${esc(shortName(p))}">
      ${p.logo ? `<img src="${img('w92', p.logo)}" alt="">` : `<span>${esc(shortName(p))}</span>`}</button>`;
  }).join('');
}

$('#logos').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-svc]');
  if (!b) return;
  let on = selectedServices();
  const id = Number(b.dataset.svc);
  const all = !on.size || logoRow.every((p) => on.has(p.id));
  if (all) on = new Set([id]);
  else on.has(id) ? on.delete(id) : on.add(id);
  const named = (id) => providerChoices.find((p) => p.id === id) ?? status.view.picks.find((p) => p.id === id) ?? { id, name: '' };
  const picks = [...on].map((id) => ({ id, name: named(id).name }));
  api.settings({ view: { ...status.view, where: picks.length ? 'pick' : 'any', picks } });
  refresh();
  rerunFind();
});

async function loadLogos() {
  if (!status.hasKey) return;
  try { providerChoices = await api.providers(status.region); } catch { return; }
  renderLogos();
}

// --- find: sort & filter -----------------------------------------------------------
let draft = null; // the panel's choices until "Show results"
let draftKind = 'all';
let providerChoices = [];

function renderFilterBar() {
  const n = activeFilters(status.view) + (status.kind !== 'all');
  $('#filter-count').hidden = !n;
  $('#filter-count').textContent = n;
  $('#open-filters').classList.toggle('on', n > 0);
  const kind = status.kind !== 'all' ? `${KIND_LABEL[status.kind]} · ` : '';
  $('#open-filters').setAttribute('aria-label', n ? `Sort and filter: ${kind}${describeView(status.view)}` : 'Sort and filter');
  renderLogos();
}

// Is anything narrowing Find: a streaming filter, a year, a rating, a type?
const narrowed = () => status.view.where !== 'any' || status.view.released !== 'any' || status.view.rating > 0 || status.kind !== 'all';
$('#browse-widen').addEventListener('click', () => {
  api.settings({ kind: 'all', view: { ...status.view, where: 'any', picks: [], released: 'any', rating: 0 } });
  refresh();
  renderLogos();
  rerunFind();
});

$('#browse-retry').addEventListener('click', () => loadBrowse());
$('#search-retry').addEventListener('click', () => { if (lastQuery) runSearch(lastQuery); });
$('#list-retry').addEventListener('click', () => loadList());

function rerunFind() {
  if (browseState.cats.length) loadBrowse();
  else if (lastQuery) runSearch(lastQuery);
}

function chip(attr, value, label, on) {
  return `<button ${attr}="${esc(String(value))}" class="${on ? 'on' : ''}" aria-pressed="${on}">${esc(label)}</button>`;
}

function renderPanel() {
  const v = draft;
  const picked = new Set(v.picks.map((p) => p.id));
  // Your services first, then the big ones, then the next most common,
  // plus anything already picked.
  const mine = new Set(status.services);
  const big = ['netflix', 'amazon prime video', 'max', 'hulu', 'disney plus', 'apple tv', 'peacock', 'paramount plus'];
  const rank = (p) => (big.includes(brand(p.name)) ? big.indexOf(brand(p.name)) : big.length);
  const others = providerChoices.filter((p) => !mine.has(p.id)).map((p, i) => ({ p, i }))
    .sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map(({ p }) => p);
  const list = [...providerChoices.filter((p) => mine.has(p.id)), ...others.slice(0, 12)];
  for (const p of v.picks) if (!list.some((x) => x.id === p.id)) list.push(p);
  $('#panel-body').innerHTML = `
    <h3>Type</h3>
    <div class="chips wrap">${Object.entries(KIND_LABEL).map(([k, l]) => chip('data-kind', k, l, draftKind === k)).join('')}</div>
    <h3>Sort by</h3>
    <div class="chips wrap">${Object.entries(SORTS).map(([k, l]) => chip('data-sort', k, l, v.sort === k)).join('')}</div>
    <h3>Streaming on</h3>
    <div class="chips wrap">
      ${chip('data-where', 'any', 'Anywhere', v.where === 'any')}
      ${status.services.length ? chip('data-where', 'mine', 'My services', v.where === 'mine') : ''}
      ${list.map((p) => `<button data-pick="${p.id}" data-name="${esc(p.name)}" class="svc${v.where === 'pick' && picked.has(p.id) ? ' on' : ''}" aria-pressed="${v.where === 'pick' && picked.has(p.id)}">
        ${p.logo ? `<img src="${img('w92', p.logo)}" alt="">` : ''}${esc(shortName(p))}</button>`).join('')}
    </div>
    <h3>Rating</h3>
    <div class="chips wrap">${RATINGS.map((r) => chip('data-rating', r, r ? `${r}+` : 'Any', v.rating === r)).join('')}</div>
    <h3>Released</h3>
    <div class="chips wrap">${Object.entries(RELEASED).map(([k, l]) => chip('data-released', k, l, v.released === k)).join('')}</div>`;
}

async function openPanel() {
  draft = structuredClone(status.view);
  draftKind = status.kind;
  $('#panel').hidden = false;
  document.body.classList.add('locked');
  renderPanel();
  if (!providerChoices.length && status.hasKey) {
    try { providerChoices = await api.providers(status.region); renderPanel(); } catch {}
  }
}

function closePanel() {
  $('#panel').hidden = true;
  if (!stack.length) document.body.classList.remove('locked');
}

$('#open-filters').addEventListener('click', openPanel);
$('#panel').addEventListener('click', (e) => {
  if (e.target.id === 'panel') return closePanel();
  const b = e.target.closest('button');
  if (!b || !draft) return;
  if (b.dataset.kind) draftKind = b.dataset.kind;
  else if (b.dataset.sort) draft.sort = b.dataset.sort;
  else if (b.dataset.where) { draft.where = b.dataset.where; draft.picks = []; }
  else if (b.dataset.pick) {
    const id = Number(b.dataset.pick);
    const picks = draft.where === 'pick' ? draft.picks : [];
    draft.picks = picks.some((p) => p.id === id) ? picks.filter((p) => p.id !== id) : [...picks, { id, name: b.dataset.name }];
    draft.where = draft.picks.length ? 'pick' : 'any';
  } else if (b.dataset.rating) draft.rating = Number(b.dataset.rating);
  else if (b.dataset.released) draft.released = b.dataset.released;
  else if (b.id === 'panel-reset') {
    // A true reset: sort All, any service, any rating, any year, any type. It applies right away.
    draft = openViewDefaults();
    draftKind = 'all';
    api.settings({ view: draft, kind: draftKind });
    refresh();
    rerunFind();
  }
  else if (b.id === 'panel-done') {
    api.settings({ view: draft, kind: draftKind });
    refresh();
    closePanel();
    return rerunFind();
  } else return;
  renderPanel();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#panel').hidden) closePanel(); });

// --- find: search and categories -----------------------------------------------
// `cats` is what's ticked in the picker (one or several category keys). Besides
// the categories there are four special entries: 'foryou' (Picked for you,
// built from your ratings; it mixes with categories), and 'coming', 'leaving'
// and 'top' (Coming soon, Leaving soon, Top on your services; each stands
// alone, because they have their own logic and no category to combine with).
const browseState = { cats: [], sub: null, page: 1, totalPages: 0, shown: new Set() };
let categories = [];
let subsByCat = {};

function loadCategories() {
  ({ categories, subs: subsByCat } = api.categories());
}

const SPECIAL = [{ key: 'foryou', name: 'Picked for you' }, { key: 'coming', name: 'Coming soon' }, { key: 'leaving', name: 'Leaving soon' }, { key: 'top', name: 'Top on your services' }];
const SOLO = ['coming', 'leaving', 'top'];
const pickerList = () => [...SPECIAL, ...categories];
const catName = (key) => pickerList().find((c) => c.key === key)?.name ?? 'Categories';
const sameCats = (a, b) => a.length === b.length && a.every((k) => b.includes(k));
// "Crime", or "Crime + 2 more" (the first in picker order, so it doesn't jump around as you tick).
const headingOf = (cats) => {
  const order = pickerList().map((c) => c.key);
  const [first, ...rest] = [...cats].sort((x, y) => order.indexOf(x) - order.indexOf(y));
  return !first ? 'Categories' : rest.length ? `${catName(first)} + ${rest.length} more` : catName(first);
};
// Where it opens: your own picks once you've rated something; until then there's nothing to base them on.
let filtersCleared = false; // the category sheet's Clear also reset the filters, so Done reloads
// Picked for you opens first once there's something to go on: a rating, or what you said you like.
const hasTasteSet = () => status.taste.genres.length + status.taste.subs.length + status.taste.actors.length > 0;
const defaultCats = () => (status.counts.seen || hasTasteSet() ? ['foryou'] : ['true-crime']);

// The category is the heading; tap it for every category in one list. When
// one category is picked and it has kinds (True crime has 17), a second
// dropdown sits beside the heading.
function renderChips() {
  const cats = browseState.cats;
  $('#cat-name').textContent = headingOf(cats);
  const subs = (cats.length === 1 && subsByCat[cats[0]]) || [];
  $('#sub-btn').hidden = !subs.length;
  $('#cat-head').classList.toggle('has-sub', subs.length > 0); // the Filters button drops its word so all three fit on one row
  if (subs.length) $('#sub-name').textContent = subs.find((s) => s.key === browseState.sub)?.name ?? 'All kinds';
}

// The sheet is a tick list: tap to tick or untick, Done (or tapping outside)
// shows the union. Nothing is loaded until then. True crime also has a "17
// kinds" button (every category that has them) that drills into its kinds,
// and picking one of those shows just that kind.
let sheetCat = null;
let ticked = new Set();
function renderCatSheet() {
  const check = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7"/></svg>';
  const chev = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
  $('#catsheet-back').hidden = !sheetCat;
  $('#catsheet-foot').hidden = !!sheetCat;
  $('#catsheet-title').textContent = sheetCat ? catName(sheetCat) : ticked.size > 1 ? `Categories (${ticked.size})` : 'Categories';
  if (sheetCat) {
    const here = sameCats(browseState.cats, [sheetCat]);
    $('#cat-list').innerHTML = [{ key: '', name: `All ${catName(sheetCat).toLowerCase()}` }, ...subsByCat[sheetCat]]
      .map((x) => {
        const on = here && (browseState.sub ?? '') === x.key;
        return `<li><button data-pick-sub="${x.key}" class="${on ? 'on' : ''}" aria-current="${on}"><span>${esc(x.name)}</span>${on ? check : ''}</button></li>`;
      }).join('');
    return;
  }
  $('#catsheet-clear').hidden = !ticked.size && !narrowed() && status.view.sort === 'all';
  $('#cat-list').innerHTML = pickerList().map((c) => {
    const on = ticked.has(c.key);
    const drill = subsByCat[c.key]?.length;
    return `<li class="${drill ? 'has-drill' : ''}"><button data-toggle="${c.key}" class="${on ? 'on' : ''}" aria-pressed="${on}"><i class="tick">${on ? check : ''}</i><span>${esc(c.name)}</span></button>${
      drill ? `<button data-drill="${c.key}" class="drill" aria-label="${esc(c.name)} kinds">${subsByCat[c.key].length}${chev}</button>` : ''}</li>`;
  }).join('');
}

function toggleDraft(key) {
  if (ticked.has(key)) return void ticked.delete(key);
  if (SOLO.includes(key)) ticked = new Set(); // these two stand alone
  else for (const k of SOLO) ticked.delete(k);
  ticked.add(key);
}

function openCatSheet(cat = null) {
  sheetCat = cat;
  ticked = new Set(browseState.cats);
  renderCatSheet();
  $('#catsheet').hidden = false;
  document.body.classList.add('locked');
}
function closeCatSheet() {
  $('#catsheet').hidden = true;
  if (!stack.length) document.body.classList.remove('locked');
}
// Done: show what's ticked. Nothing ticked means the default, so Clear then
// Done is a reset. Nothing changed means nothing reloads.
function applyCatSheet() {
  const order = pickerList().map((c) => c.key);
  const picked = [...ticked].filter((k) => order.includes(k)).sort((x, y) => order.indexOf(x) - order.indexOf(y));
  closeCatSheet();
  const cats = picked.length ? picked : defaultCats();
  if (sameCats(cats, browseState.cats) && !filtersCleared) return;
  filtersCleared = false;
  window.scrollTo(0, 0);
  openCategories(cats);
}
$('#cat-btn').addEventListener('click', () => openCatSheet());
$('#sub-btn').addEventListener('click', () => openCatSheet(browseState.cats[0]));
$('#catsheet').addEventListener('click', (e) => {
  if (e.target.id === 'catsheet' || e.target.closest('#catsheet-done, #catsheet-apply')) return applyCatSheet();
  if (e.target.closest('#catsheet-clear')) {
    // Clear means everything: the ticked categories, and the sort, filters and type behind them.
    ticked.clear();
    if (narrowed() || status.view.sort !== 'all') { api.settings({ view: openViewDefaults(), kind: 'all' }); refresh(); filtersCleared = true; }
    return renderCatSheet();
  }
  if (e.target.closest('#catsheet-back')) { sheetCat = null; return renderCatSheet(); }
  const d = e.target.closest('[data-drill]');
  if (d) { sheetCat = d.dataset.drill; return renderCatSheet(); }
  const t = e.target.closest('[data-toggle]');
  if (t) {
    toggleDraft(t.dataset.toggle);
    renderCatSheet();
    $(`#cat-list [data-toggle="${t.dataset.toggle}"]`)?.focus({ preventScroll: true }); // the list was redrawn
    return;
  }
  const s = e.target.closest('[data-pick-sub]');
  if (!s) return;
  closeCatSheet();
  window.scrollTo(0, 0);
  openCategories([sheetCat], s.dataset.pickSub || null);
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#catsheet').hidden) applyCatSheet(); });
$('#browse-settings').addEventListener('click', () => {
  openView('settings');
  $(`#${$('#browse-settings').dataset.to || 'leave-card'}`)?.scrollIntoView({ block: 'start' });
});

function openCategory(category, sub = null) { openCategories([category], sub); }
function openCategories(cats, sub = null) {
  lastQuery = null;
  searchReq++;
  browseState.cats = cats;
  browseState.sub = cats.length === 1 ? sub : null;
  $('#q').value = '';
  $('#q-clear').hidden = true;
  $('#search-results').hidden = true;
  $('#browse-results').hidden = false;
  renderChips();
  loadBrowse();
  syncHome();
}
// Each load gets a number; when a newer one has started (you tapped another
// category before this one finished), its results are thrown away.
let browseReq = 0;
let searchReq = 0;
let listReq = 0;

// Leaving soon: what your saved Movie of the Night data says drops off your
// services in the next 30 days. Needs the user's free key (Settings › Leaving
// soon); without it, or without data, the answer is a message, not an empty grid.
// -> { message, settings } or { items, totalPages }
async function leavingPage(page) {
  if (DEMO) return { message: 'Leaving soon needs a real Movie of the Night key, so it is off in sample mode.' };
  if (!leaving.hasKey()) return { message: 'Leaving soon needs your free Movie of the Night key. Add it in Settings › Leaving soon.', settings: true };
  if (!leaving.active()) {
    const r = await leaving.refresh();
    if (!leaving.active()) return { message: LEAVE_TEXT[r.state === 'off' ? 'country' : r.state] ?? LEAVE_TEXT.offline, settings: r.state === 'bad' };
  }
  const entries = leaving.soon();
  if (!entries.length) return { items: [], totalPages: 1 };
  const r = await api.listed(entries, { page });
  const on = new Map(entries.map((e) => [`${e.type}:${e.id}`, e.on]));
  return { totalPages: r.totalPages, items: r.items.map((i) => {
    const l = leavingOf(i);
    return { ...i, role: l ? `Leaves ${shortName({ name: l.service })} ${fmtShortDay(l.on)}` : `Leaves ${fmtShortDay(on.get(keyOf(i)) ?? '')}` };
  }) };
}

// Top on your services: each of your services' own top 10 (Movie of the Night,
// same free key as Leaving soon), one list, services taking turns. Titles you
// already marked stay, with their normal state.
// -> { message, settings } or { items, totalPages }
let topNote = '';
async function topPage() {
  topNote = '';
  if (!leaving.hasKey()) return { message: 'Top on your services needs your free Movie of the Night key. Add it in Settings › Leaving soon.', settings: true };
  const { ids, other } = topServices(status.serviceBrands ?? []);
  const sayOther = other.length ? `${other.join(', ')} ${other.length === 1 ? 'doesn’t' : 'don’t'} publish a top 10 we can read.` : '';
  if (!ids.length) return { message: sayOther || 'None of your services publish a top 10 we can read.' };
  const t = await leaving.top(ids);
  if (!t.lists.length) {
    const text = { ...LEAVE_TEXT, quota: 'Out of lookups for this month. Top 10s come back when it resets.', nokey: LEAVE_TEXT.offline, none: LEAVE_TEXT.offline };
    return { message: text[t.state] ?? LEAVE_TEXT.offline, settings: t.state === 'bad' };
  }
  const entries = mergeTops(t.lists);
  const r = await api.topOnServices(entries);
  topNote = sayOther;
  return { totalPages: 1, items: r.items.map((i) => ({ ...i, role: `#${i.top.rank} on ${TOP_NAMES[i.top.service]}` })) };
}

const pickRole = (i) => (i.because?.pref ? { ...i, role: i.because.pref }
  : i.because?.wild ? { ...i, role: `Wild card: ${i.because.genre}` }
  : i.because?.swiped ? { ...i, role: `Like ${i.because.title}` }
  : i.because ? { ...i, role: `Like ${i.because.title} (${fmtScore(i.because.score)})` }
  : i.comesOn ? { ...i, role: `Out ${fmtShortDay(i.comesOn)}` } : i);

// Picked for you learns as you go: every few marks it quietly works out the list again and swaps in the new order
// under the card you're looking at (that one and the next stay put, so nothing jumps).
const PICKS_EVERY = 4;
let swipesSincePicks = 0;
function noteSignal() {
  if (++swipesSincePicks < PICKS_EVERY) return;
  if (browseState.cats.length !== 1 || browseState.cats[0] !== 'foryou' || browseState.loading) return;
  refreshPicks();
}
async function refreshPicks() {
  swipesSincePicks = 0;
  const req = browseReq;
  const r = await api.forYou().catch(() => null);
  if (!r?.items?.length || req !== browseReq || browseState.cats.join() !== 'foryou') return;
  const grid = $('#browse-grid');
  const kept = [...grid.querySelectorAll(':scope > .tile:not(.leaving)')].filter((t, n) => n < 2 || t.classList.contains('rating'));
  const keptKeys = new Set(kept.map((t) => t.dataset.key));
  grid.querySelectorAll(':scope > .tile').forEach((t) => { if (!kept.includes(t) && !t.classList.contains('leaving')) t.remove(); });
  const fresh = r.items.filter((i) => !i.mine?.maybe && !keptKeys.has(keyOf(i))).map(pickRole);
  renderWall('#browse-grid', fresh, true);
}

async function loadBrowse(append = false) {
  const cats = browseState.cats;
  if (!cats.length || (append && browseState.loading)) return;
  const req = ++browseReq;
  browseState.loading = true;
  if (!append) {
    browseState.page = 1;
    browseState.shown = new Set();
    $('#browse-grid').innerHTML = '';
    $('#news-grid').innerHTML = ''; // or marking a poster in another category brings these back (removeTile)
    $('#later-grid').innerHTML = '';
    $('#later').hidden = true;
    $('#news').hidden = true;
    $('#picks-label').hidden = true;
  }
  $('#more').hidden = true;
  $('#browse-settings').hidden = true;
  delete $('#browse-settings').dataset.to;
  $('#browse-widen').hidden = true;
  $('#browse-retry').hidden = true;
  show('#browse-msg', 'Loading…');
  try {
    // "Picked for you" is picks from your ratings. There is no "new seasons, are you caught up?" shelf on top of it:
    // it showed the same shows on every open until each was answered. Alone it is its own list; ticked with categories it joins them.
    // Several categories load the same page of each and merge (api.browseMany).
    const one = cats.length === 1 ? cats[0] : null;
    const r = await (
      one === 'coming' ? api.comingSoon({ page: browseState.page })
        : one === 'leaving' ? leavingPage(browseState.page)
        : one === 'top' ? topPage()
        : one === 'foryou' ? api.forYou().then((x) => ({ ...x, totalPages: 1 }))
        : one ? api.browse({ category: one, sub: browseState.sub, page: browseState.page })
        : api.browseMany({ categories: cats, page: browseState.page })
    );
    if (req !== browseReq) return;
    if (r.message) {
      show('#browse-msg', r.message);
      $('#browse-settings').hidden = !r.settings;
      return;
    }
    if (r.reason === 'no-likes' && one === 'foryou') {
      show('#browse-msg', "Rate a few things you've seen, above 0 for what you liked and below 0 for what you didn't, and suggestions built from your ratings show up here. Or tell it what you like up front in Settings, under Your taste.");
      $('#browse-settings').hidden = false;
      $('#browse-settings').dataset.to = 'taste-card';
      return;
    }
    let list = r.items.map(pickRole);
    // A later page of several categories can repeat a title an earlier one showed.
    if (cats.length > 1) {
      list = list.filter((i) => !browseState.shown.has(keyOf(i)));
      for (const i of list) browseState.shown.add(keyOf(i));
    }
    browseState.totalPages = r.totalPages;
    // Titles you're not sure about (Watch later > Not sure) go to the shelf at the very bottom, below Show more.
    const later = list.filter((i) => i.mine?.maybe && !$(`#later-grid .tile[data-key="${keyOf(i)}"]`));
    list = list.filter((i) => !i.mine?.maybe);
    renderWall('#browse-grid', list, append);
    if (later.length) renderWall('#later-grid', later, true);
    showLater();
    const empty = one === 'top' ? (activeFilters(status.view) ? 'Nothing in your services’ top 10s matches your sort & filter. Loosen the services, or tap Reset in there.'
        : status.kind !== 'all' ? `No ${KIND_LABEL[status.kind].toLowerCase()} in your services’ top 10s. Set Type to All in Sort & filter.` : 'Nothing in your services’ top 10s right now.')
      : one === 'leaving' ? 'Nothing on your services is leaving in the next 30 days.'
      : one === 'coming' ? (status.kind !== 'all' ? `Nothing coming soon for ${KIND_LABEL[status.kind].toLowerCase()}. Set Type to All in Sort & filter.` : 'Nothing listed for the next 90 days yet.')
      : activeFilters(status.view) ? 'Nothing here matches your sort & filter. Loosen them, or tap Reset in there.'
      : status.kind !== 'all' ? `Nothing here for ${KIND_LABEL[status.kind].toLowerCase()}. Set Type to All in Sort & filter.`
      : one === 'foryou' ? 'No strong matches yet. Rate a few more things you liked and this fills in.' : 'Nothing here yet. Try another category.';
    show('#browse-msg', $('#browse-grid').children.length ? (one === 'coming' ? SOON_LEGEND : one === 'leaving' ? LEAVING_LEGEND : one === 'top' ? topNote || legend() : legend()) : (one === 'top' && topNote ? `${empty} ${topNote}` : empty));
    $('#more').hidden = browseState.page >= browseState.totalPages;
    // Nothing came back while a filter is narrowing it: one tap to look at everything.
    $('#browse-widen').hidden = !!$('#browse-grid').children.length || !narrowed();
  } catch (e) {
    if (req === browseReq) {
      show('#browse-msg', e.message, true);
      $('#browse-retry').hidden = false;
    }
  } finally {
    if (req === browseReq) browseState.loading = false;
  }
  if (req === browseReq) topUp();
}

// As you clear posters off a category, quietly load the next page so the
// wall never runs dry.
function topUp() {
  const left = $('#browse-grid').querySelectorAll('.tile:not(.leaving)').length;
  if (browseState.cats.length && !browseState.loading && left < 12 && browseState.page < browseState.totalPages) {
    browseState.page++;
    loadBrowse(true);
  }
}

const SOON_LEGEND = 'Out in the next 90 days. Where to watch shows up closer to release. Tap a poster for the details.';
const LEAVING_LEGEND = 'Leaving your services in the next 30 days, soonest first. Swipe or tap a mark and the poster moves off this screen.';
const legend = () => (status.services.length
  ? 'Logos = your services it\'s on. Flags: $ rent or buy, + costs extra, NOT YOURS = another service. Swipe left: no thanks. Swipe right: watch later. Double tap or hold: seen it.'
  : 'Tap a poster for cast and where to watch. Add your services in Settings to see which you already have.');

let searchWas = null; // the category you were in before a search, so the X can take you back
async function runSearch(q) {
  lastQuery = q;
  if (browseState.cats.length) searchWas = { cats: browseState.cats, sub: browseState.sub };
  browseState.cats = [];
  syncHome();
  renderChips();
  $('#browse-results').hidden = true;
  $('#search-results').hidden = false;
  for (const id of ['#search-grid', '#topic-grid', '#people', '#suggest']) $(id).innerHTML = '';
  for (const id of ['#topic', '#people-block', '#titles-label']) $(id).hidden = true;
  $('#search-retry').hidden = true;
  show('#search-msg', 'Searching…');
  const req = ++searchReq;
  browseReq++; // a category still loading must not land on top of these results
  try {
    const r = await api.search(q);
    if (req !== searchReq || lastQuery !== q) return;
    $('#suggest').innerHTML = r.suggestions
      .map((s) => `<button data-go-cat="${s.category}" data-go-sub="${s.sub ?? ''}">See all: ${esc(s.label)}</button>`).join('');
    if (r.people.length) {
      $('#people-block').hidden = false;
      $('#people').innerHTML = r.people.map((p) => `<button class="person" data-person="${p.id}">
        <span class="face">${p.profile ? `<img loading="lazy" src="${img('w185', p.profile)}" alt="">` : `<span>${esc(p.name.split(' ').map((w) => w[0]).join('').slice(0, 2))}</span>`}</span>
        <span class="pn">${esc(p.name)}</span>${p.dept ? `<span class="pc">${esc(p.dept === 'Acting' ? 'Actor' : p.dept)}</span>` : ''}
      </button>`).join('');
    }
    $('#titles-label').hidden = !r.items.length;
    renderWall('#search-grid', r.items);
    if (r.topic) {
      $('#topic').hidden = false;
      $('#topic-label').textContent = `About: ${r.topic.label}`;
      renderWall('#topic-grid', r.topic.items);
    }
    const n = r.items.length + (r.topic?.items.length ?? 0) + r.people.length;
    if (n) recents.addSearch(q);
    const why = 'with Type on All';
    const hidden = r.hiddenByKind ? ` ${r.hiddenByKind} more match${r.hiddenByKind === 1 ? 'es' : ''} ${why}.` : '';
    show('#search-msg', (n ? legend() : r.suggestions.length ? 'No titles matched, but try the category above.' : 'Nothing matched. Try fewer words, or someone in the cast.') + hidden);
  } catch (e) { if (req === searchReq) { show('#search-msg', e.message, true); $('#search-retry').hidden = false; } }
}

$('#suggest').addEventListener('click', (e) => {
  const b = e.target.closest('[data-go-cat]');
  if (b) openCategory(b.dataset.goCat, b.dataset.goSub || null);
});
$('#search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('#q').value.trim();
  if (!q) return;
  $('#q').blur(); // drop the phone keyboard so results are visible
  hideRecents();
  runSearch(q);
});
// Tapping into an empty search shows what you searched and opened lately, so getting back to it is one tap.
const RC_SEARCHES = 6, RC_TITLES = 12;
function renderRecents() {
  const box = $('#recents');
  const searches = recents.searches().slice(0, RC_SEARCHES);
  const titles = recents.titles().slice(0, RC_TITLES);
  if ($('#q').value || (!searches.length && !titles.length)) { box.hidden = true; return; }
  $('#rc-searches').innerHTML = searches.map((s) => `<span class="rc-chip"><button type="button" class="rc-go" data-rc-q="${esc(s)}">${esc(s)}</button><button type="button" class="rc-x" data-rc-del="${esc(s)}" aria-label="Remove ${esc(s)}">×</button></span>`).join('');
  $('#rc-searches').previousElementSibling.hidden = !searches.length;
  $('#rc-searches').hidden = !searches.length;
  $('#rc-jump-label').hidden = !titles.length;
  $('#rc-titles').hidden = !titles.length;
  $('#rc-titles').innerHTML = titles.map((t) => `<button type="button" class="rc-title" data-rc-open="${esc(t.key)}" aria-label="${esc(t.title)}">
    ${t.poster ? `<img loading="lazy" draggable="false" src="${img('w185', t.poster)}" alt="">` : `<img alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">`}<span>${esc(t.title)}</span></button>`).join('');
  box.hidden = false;
}
const hideRecents = () => { $('#recents').hidden = true; };
$('#q').addEventListener('focus', renderRecents);
// Any tap outside the search box and this panel puts it away (it does not depend on the keyboard closing).
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#search-form, #recents')) hideRecents(); });
$('#recents').addEventListener('click', (e) => {
  const go = e.target.closest('[data-rc-q]'), del = e.target.closest('[data-rc-del]'), open = e.target.closest('[data-rc-open]');
  if (go) { const q = go.dataset.rcQ; $('#q').value = q; syncClear(); hideRecents(); $('#q').blur(); runSearch(q); }
  else if (del) { recents.removeSearch(del.dataset.rcDel); renderRecents(); }
  else if (open) { hideRecents(); $('#q').blur(); openSheet({ kind: 'title', key: open.dataset.rcOpen }); }
  else if (e.target.closest('#rc-clear')) { recents.clear(); hideRecents(); }
});

const syncClear = () => { $('#q-clear').hidden = !$('#q').value; };
$('#q').addEventListener('input', () => { syncClear(); if ($('#q').value) hideRecents(); else renderRecents(); });
$('#q-clear').addEventListener('click', () => {
  $('#q').value = '';
  syncClear();
  if (lastQuery && searchWas) openCategories(searchWas.cats, searchWas.sub); // out of the results, back to where you were
  else if (lastQuery) { lastQuery = null; searchReq++; $('#search-results').hidden = true; $('#browse-results').hidden = false; }
  $('#q').focus();
  renderRecents();
});
$('#more').addEventListener('click', () => { browseState.page++; loadBrowse(true); });

// --- pull down to refresh -----------------------------------------------------------
// At the very top of Find or My list, drag down and let go: the lists load again from TMDB. It
// sits alongside the poster gestures: it only starts from a downward drag that begins while the page
// is at the top, never from the left edge (that is Back), and it gives way to a swipe or hold on a poster.
const PULL = 80;
let pull = null;
const ptr = $('#ptr');
const canPull = () => stack.length === 0 && !$('.panel:not([hidden])') && $('#ask').hidden && (view === 'find' || view === 'list') && window.scrollY <= 0;
function showPull(dy) {
  const d = Math.min(dy, PULL * 1.4);
  ptr.hidden = false;
  ptr.classList.remove('busy');
  ptr.textContent = dy >= PULL ? 'Let go to refresh' : 'Pull to refresh';
  ptr.style.opacity = String(Math.min(1, d / PULL));
  ptr.style.transform = `translate(-50%, ${Math.round(d * 0.5)}px)`;
}
function hidePull() {
  ptr.hidden = true;
  ptr.classList.remove('busy');
  ptr.style.opacity = '';
  ptr.style.transform = '';
}
async function pullRefresh() {
  ptr.hidden = false;
  ptr.classList.add('busy');
  ptr.style.opacity = '';
  ptr.style.transform = '';
  ptr.textContent = 'Refreshing…';
  try {
    api.refreshLists();
    if (view === 'list') await loadList();
    else if (browseState.cats.length) await loadBrowse();
    else if (lastQuery) await runSearch(lastQuery);
  } catch (err) { toast(err.message); }
  hidePull();
}
document.addEventListener('touchstart', (e) => {
  pull = e.touches.length === 1 && e.touches[0].clientX > EDGE && canPull() ? { x0: e.touches[0].clientX, y0: e.touches[0].clientY, dy: 0, on: false } : null;
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!pull) return;
  if (e.touches.length !== 1 || window.scrollY > 0) { pull = null; hidePull(); return; }
  const dy = e.touches[0].clientY - pull.y0;
  const dx = e.touches[0].clientX - pull.x0;
  if (!pull.on) {
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { pull = null; return; } // a sideways swipe: not ours
    if (dy < -10) { pull = null; return; } // scrolling down the page
    if (dy < 14) return;
    if (gest && (gest.dir === 'x' || gest.fired)) { pull = null; return; } // a poster is being swiped or held
    pull.on = true;
  }
  pull.dy = dy;
  showPull(dy);
}, { passive: true });
const endPull = () => {
  const p = pull;
  pull = null;
  if (!p?.on) return;
  if (p.dy >= PULL) pullRefresh(); else hidePull();
};
document.addEventListener('touchend', endPull);
document.addEventListener('touchcancel', () => { pull = null; hidePull(); });

// --- my list ----------------------------------------------------------------------
// Watch later is two lists underneath: the watchlist (ASAP, Rainy day) and the maybe list (Not sure).
// The tab shows both, in groups.
const LIST_TABS = { later: 'Watch later', seen: 'Seen', passed: 'Passed' };
const LIST_EMPTY = {
  later: 'Nothing here yet. Swipe a poster to the right, or tap its list icon.',
  seen: "Nothing marked seen yet. Double tap or hold a poster you've watched, or tap its ✓.",
  passed: 'Nothing here yet. Swipe a poster left, or tap its thumbs down.',
};
// Seen sorts by your rating and Passed by your interest. Watch later goes in
// groups: ASAP, Rainy day, no pick, then Not sure.
const SORT_LABELS = {
  seen: ['Your rating, high to low', 'Your rating, low to high'],
  later: ['ASAP first', 'Not sure first'],
  passed: ['Most interest first', 'Least interest first'],
};
const laterCount = (c) => c.want + c.maybe;
let listShow = 'later';

// Each Watch later heading counts the rows under it, and hides when they're all gone.
function countGroups() {
  for (const h of document.querySelectorAll('#list-grid .group')) {
    let n = 0;
    for (let el = h.nextElementSibling; el && !el.classList.contains('group'); el = el.nextElementSibling) n += !el.classList.contains('leaving');
    h.querySelector('.count').textContent = n;
    h.hidden = !n;
  }
}

function renderListTabs() {
  $('#list-tabs').innerHTML = Object.entries(LIST_TABS)
    .map(([k, l]) => `<button data-show="${k}" class="${k === listShow ? 'on' : ''}" aria-pressed="${k === listShow}">${l}<span class="count">${k === 'later' ? laterCount(status.counts) : status.counts[k]}</span></button>`).join('');
  const [hi, lo] = SORT_LABELS[listShow];
  $('#list-sort option[value="high"]').textContent = hi;
  $('#list-sort option[value="low"]').textContent = lo;
  $('#list-sort').setAttribute('aria-label', `Sort ${LIST_TABS[listShow]}`);
}

async function loadList() {
  $('#list-retry').hidden = true;
  renderListTabs();
  if (!$('#list-grid').children.length) show('#list-msg', 'Loading…');
  const req = ++listReq;
  try {
    let list;
    if (listShow === 'later') list = [...(await api.list('want')).items, ...(await api.list('maybe')).items];
    else ({ items: list } = await api.list(listShow));
    if (req !== listReq) return;
    const sort = $('#list-sort').value;
    let groups = null;
    if (listShow === 'later' && sort !== 'recent') {
      // The ones with no pick sit between Rainy day and Not sure; inside a group the newest is first.
      groups = (sort === 'low' ? ['unsure', 'sometime', 'asap', null] : ['asap', 'sometime', null, 'unsure'])
        .map((w) => ({ name: w ? WHEN_LABEL[w] : 'No pick', rows: list.filter((i) => whenKey(i.mine ?? {}) === w) }))
        .filter((g) => g.rows.length);
      list = groups.flatMap((g) => g.rows);
    } else if (sort !== 'recent' && listShow !== 'later') {
      // Unrated ones go last either way.
      const dir = sort === 'low' ? 1 : -1;
      const sc = (i) => (listShow === 'seen' ? i.mine?.score : i.mine?.interest);
      list = list.map((i, n) => ({ i, n })).sort((a, b) => (sc(a.i) == null) - (sc(b.i) == null)
        || (sc(a.i) - sc(b.i)) * dir || a.n - b.n).map(({ i }) => i);
    }
    for (const it of list) remember(it);
    const rows = (l) => l.map((it) => row(items.get(keyOf(it)))).join('');
    $('#list-grid').innerHTML = groups
      ? groups.map((g) => `<h3 class="group">${g.name}<span class="count">${g.rows.length}</span></h3>${rows(g.rows)}`).join('')
      : rows(list);
    if (!list.length) return show('#list-msg', LIST_EMPTY[listShow]);
    const streaming = list.filter((i) => i.services.length).length;
    show('#list-msg', listShow === 'later' && status.services.length
      ? `${streaming} of ${list.length} streaming on your services now.`
      : '');
  } catch (e) { show('#list-msg', e.message, true); $('#list-retry').hidden = false; }
}
$('#list-sort').addEventListener('change', () => loadList());
$('#list-tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-show]');
  if (b && b.dataset.show !== listShow) {
    listShow = b.dataset.show;
    $('#list-grid').innerHTML = '';
    loadList();
  }
});

// --- settings ---------------------------------------------------------------------
async function loadProviders() {
  if (!status.hasKey) { $('#providers').innerHTML = ''; return; }
  try {
    const list = await api.providers(status.region);
    $('#providers').innerHTML = list.slice(0, 60).map((p) => `<label class="prov" title="${esc(p.name)}">
      <input type="checkbox" value="${p.id}" data-name="${esc(p.name)}" ${status.services.includes(p.id) ? 'checked' : ''}>
      ${p.logo ? `<img src="${img('w92', p.logo)}" alt="">` : ''}<span>${esc(p.name)}</span></label>`).join('');
    show('#settings-msg', '');
  } catch (e) { show('#settings-msg', e.message, true); }
}

function renderStatus() {
  $('#region').innerHTML = Object.entries(REGIONS).map(([c, n]) => `<option value="${c}" ${c === status.region ? 'selected' : ''}>${n}</option>`).join('');
  $('#key-card').hidden = DEMO || (status.hasKey && !keyRejected);
  $('#key-state').textContent = status.ownKey ? 'Using the key you pasted on this phone. ✓' : '';
  renderFilterBar();
  const total = laterCount(status.counts) + status.counts.seen;
  $('#list-count').textContent = total || '';
  document.body.classList.toggle('has-services', status.services.length > 0);
  if (document.activeElement !== $('#my-name')) $('#my-name').value = status.name ?? '';
  renderTaste();
}

function refresh() {
  status = api.status();
  renderStatus();
  renderLeaving();
  renderSync();
  renderMove();
}

// --- moving to the new address ----------------------------------------------------
// The old address says "moved" and copies the list; the new one, while its list is
// empty, offers to paste it. "Not now" or a paste puts the offer away for good.
function renderMove() {
  $('#move-banner').hidden = !OLD_HOME;
  $('#paste-banner').hidden = DEMO || ANDROID || OLD_HOME || !isEmpty(status.counts) || moveFlags.getItem('wtw.moved') === '1';
}

$('#move-copy').addEventListener('click', async () => {
  const btn = $('#move-copy');
  try {
    await navigator.clipboard.writeText(api.exportData());
    btn.textContent = 'Copied ✓';
    btn.classList.remove('primary');
    $('#move-open').classList.add('primary');
  } catch {
    btn.textContent = "Couldn't copy. Use Save backup in Settings.";
  }
});

async function pasteList(text) {
  try {
    const r = api.importData(text);
    moveFlags.setItem('wtw.moved', '1');
    refresh();
    const parts = [[r.ratings, 'seen'], [r.watchlist + (r.maybe ?? 0), 'watch later'], [r.passed, 'passed']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`);
    toast(parts.length ? `Moved your list: ${parts.join(', ')}.` : 'Moved your settings. The list was empty.');
    providerChoices = [];
    await loadProviders();
    loadLogos();
    if (view === 'find') openCategory(r.ratings || r.watchlist || hasTasteSet() ? 'foryou' : 'true-crime');
  } catch {
    $('#paste-msg').hidden = false;
    show('#paste-msg', "That's not a list yet. On the old address, tap Copy my list first.", true);
  }
}

$('#move-paste').addEventListener('click', async () => {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch {}
  if (text.trim()) return pasteList(text);
  // No clipboard access here: paste into the box instead.
  $('#paste-box').hidden = false;
  $('#paste-box').focus();
});
$('#paste-box').addEventListener('input', (e) => { if (e.target.value.trim()) pasteList(e.target.value); });
$('#paste-skip').addEventListener('click', () => { moveFlags.setItem('wtw.moved', '1'); renderMove(); });

// --- sync between devices (through the user's TMDB account) -------------------------
let syncError = '';
let syncPoll = null;
let pushTimer = null;

// Send changes a moment after a tap (taps in a row go together).
function pushSoon() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => api.sync.push().then(renderSync, syncFailed), 800);
}

function syncFailed(e) {
  syncError = e.code === 'signed-out' ? e.message : `Couldn't sync just now (${e.message}). It'll try again; nothing is lost.`;
  if (e.code === 'signed-out') api.sync.signOut();
  renderSync();
}

function ago(t) {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

function renderSync() {
  const s = api.sync.status();
  $('#sync-card').hidden = !s.available;
  $('#icloud-note').hidden = !CLOUD;
  $('#sync-nudge').hidden = !s.available || s.signedIn || CLOUD; // in the app the list is already in iCloud
  if (!s.available) return;
  let html;
  if (s.signedIn) {
    html = `<p>Your list and services are saved to private lists on your TMDB account, so every device you sign in on shows the same thing.</p>
      <p class="msg ok">Synced${s.lastSync ? ` ${ago(s.lastSync)}` : ''}.${s.pending ? ` ${s.pending} change${s.pending === 1 ? '' : 's'} waiting to send.` : ''}</p>
      <div class="row"><button id="sync-now">Sync now</button><button id="sync-out" class="link-btn">Sign out of sync</button></div>`;
  } else if (s.waiting) {
    html = `<p>Approve What Should I Watch? on the TMDB page that opened, then come back here. This finishes on its own once you do.</p>
      <div class="row"><button id="sync-check" class="primary">I've approved it</button><button id="sync-reopen">Open TMDB again</button><button id="sync-cancel" class="link-btn">Cancel</button></div>`;
  } else {
    html = `<p>Sign in with your TMDB account on each device (phone and computer) and your list stays the same everywhere. It saves to private lists on your account. Nothing else to set up.</p>
      <div class="row"><button id="sync-in" class="primary">Sign in with TMDB</button></div>`;
  }
  $('#sync-body').innerHTML = html + (syncError ? `<p class="msg err">${esc(syncError)}</p>` : '');
}

async function startSync() {
  syncError = '';
  try {
    // Inside the app this page is capacitor://localhost, which TMDB can't send people back to, so it
    // returns to the website; the app finishes the sign-in on its own by checking TMDB (see pollSignIn).
    const back = BUNDLED ? NEW_HOME : `${location.origin}${location.pathname}`;
    const url = await api.sync.startSignIn(`${back}?tmdb-approved=1`);
    renderSync();
    // A new tab where we can; otherwise this page goes to TMDB and comes back. In the app the
    // shell hands the link to Safari itself, so one open is enough.
    const tab = window.open(url, '_blank');
    if (tab) tab.opener = null;
    else if (!BUNDLED) location.assign(url);
    pollSignIn();
  } catch (e) { syncFailed(e); }
}

// Check every few seconds (and whenever you come back to the app) until the
// approval goes through.
function pollSignIn() {
  clearInterval(syncPoll);
  syncPoll = setInterval(() => checkSignIn(true), 3000);
  setTimeout(() => clearInterval(syncPoll), 15 * 60 * 1000);
}

async function checkSignIn(quiet = false) {
  try {
    if (!(await api.sync.finishSignIn())) {
      if (!quiet) toast("TMDB hasn't got your approval yet. Tap Approve on the TMDB page.");
      return;
    }
    clearInterval(syncPoll);
    syncError = '';
    toast('Synced. This device now shares your list.');
    afterSync();
  } catch (e) {
    clearInterval(syncPoll);
    syncFailed(e);
  }
}

async function syncNow() {
  syncError = '';
  try { if (await api.sync.now()) afterSync(); } catch (e) { syncFailed(e); }
}

// Show what came in from the other device.
function afterSync() {
  refresh();
  providerChoices = [];
  loadProviders();
  loadLogos();
  leaveSoon();
  if (view === 'list') loadList();
  else if (view === 'find') rerunFind(); // titles marked on the other device drop off
}

$('#sync-body').addEventListener('click', async (e) => {
  const id = e.target.closest('button')?.id;
  if (id === 'sync-in' || id === 'sync-reopen') startSync();
  else if (id === 'sync-check') checkSignIn();
  else if (id === 'sync-now') { await syncNow(); if (!syncError) toast('Synced.'); }
  else if (id === 'sync-cancel') { await api.sync.signOut(); clearInterval(syncPoll); renderSync(); }
  else if (id === 'sync-out') { await api.sync.signOut(); toast('This device is no longer syncing. Your list stays here and on TMDB.'); renderSync(); }
});
$('#sync-nudge-btn').addEventListener('click', () => { openView('settings'); startSync(); });

$('#key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  show('#key-msg', 'Checking…');
  try {
    await api.setKey($('#key').value);
    $('#key').value = '';
    keyRejected = false;
    show('#key-msg', 'That works. Now tick your streaming services below.');
    refresh();
    await loadProviders();
    loadLogos();
  } catch (err) {
    show('#key-msg', /rejected/.test(err.message) ? "TMDB didn't accept that key. Copy it again from your TMDB settings." : err.message, true);
  }
});

// --- leaving soon (Settings) ----------------------------------------------------------
const LEAVE_TEXT = {
  bad: 'That key didn’t work. Copy it again from your Movie of the Night dashboard.',
  offline: 'Couldn’t reach Movie of the Night. Try again.',
  quota: 'Out of lookups for this month. Tags come back when it resets.',
  country: 'Movie of the Night doesn’t cover your country yet.',
};
const leaveOk = (n) => `Key works. ${n} title${n === 1 ? '' : 's'} leaving your services in the next 30 days.`;
let leaveBusy = false;
function renderLeaving() {
  $('#leave-card').hidden = DEMO;
  const st = leaving.status();
  $('#leave-form').hidden = st.saved;
  $('#leave-saved').hidden = !st.saved;
  if (leaveBusy) return;
  show('#leave-msg', st.saved ? (st.state === 'ok' ? leaveOk(st.count) : LEAVE_TEXT[st.state] ?? '') : '', st.saved && !!LEAVE_TEXT[st.state]);
}
// After a refresh: update the line and the tags on screen.
function leaveDone(r) {
  renderLeaving();
  if (r?.changed) repaintTags();
}
// Services or country changed: look again once they stop tapping.
let leaveTimer;
function leaveSoon() {
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => leaving.refresh().then(leaveDone, () => {}), 1500);
}
$('#leave-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const box = $('#leave-key');
  if (!box.value.trim() || leaveBusy) return;
  leaveBusy = true;
  show('#leave-msg', 'Checking…');
  try {
    const r = await leaving.setKey(box.value);
    if (r.state !== 'ok') return show('#leave-msg', LEAVE_TEXT[r.state] ?? LEAVE_TEXT.offline, true);
    box.value = '';
    $('#leave-form').hidden = true;
    $('#leave-saved').hidden = false;
    const full = await leaving.refresh({ force: true });
    leaveBusy = false;
    leaveDone(full);
    // The first page worked, so the key is good even if the rest couldn't load.
    if (full.state === 'ok') show('#leave-msg', leaveOk(full.count));
    else if (full.state !== 'fresh') show('#leave-msg', LEAVE_TEXT[full.state] ?? '', true);
  } catch {
    show('#leave-msg', LEAVE_TEXT.offline, true);
  } finally {
    leaveBusy = false;
  }
});
$('#leave-remove').addEventListener('click', () => {
  leaving.removeKey();
  show('#leave-msg', '');
  renderLeaving();
  repaintTags();
});

$('#providers').addEventListener('change', () => {
  const checked = [...document.querySelectorAll('#providers input:checked')];
  api.settings({ services: checked.map((i) => Number(i.value)), serviceNames: checked.map((i) => i.dataset.name) });
  refresh();
  moveHomeAfterServices();
  renderSvcNudge();
  repaintTags(); // LEAVING only counts services you have
  leaveSoon();
});
$('#region').addEventListener('change', async () => {
  api.settings({ region: $('#region').value, services: [] });
  refresh();
  moveHomeAfterServices();
  renderSvcNudge();
  leaveSoon();
  await loadProviders();
  loadLogos();
});

$('#backup').addEventListener('click', () => {
  const name = `what-to-watch-backup-${new Date().toISOString().slice(0, 10)}.json`;
  if (ANDROID) return window.wtwStore?.saveFile(name, api.exportData()); // a web view can't download; Android asks where to save
  const blob = new Blob([api.exportData()], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#restore').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const r = api.importData(await file.text());
    show('#backup-msg', `Restored ${r.ratings} seen and ${r.watchlist} watchlist titles.`);
    refresh();
    await loadProviders();
    loadLogos();
  } catch (err) { show('#backup-msg', err.message, true); }
  e.target.value = '';
});

// Two taps to delete, instead of a confirm() dialog.
let resetArmed;
$('#reset').addEventListener('click', () => {
  const btn = $('#reset');
  if (!resetArmed) {
    btn.textContent = 'Tap again to delete your whole list';
    resetArmed = setTimeout(() => { resetArmed = null; btn.textContent = 'Delete my list'; }, 4000);
    return;
  }
  clearTimeout(resetArmed);
  resetArmed = null;
  btn.textContent = 'Delete my list';
  const keep = { region: status.region, services: status.services, serviceNames: status.serviceBrands };
  api.reset();
  api.settings(keep); // the list goes; your country and services stay
  toast('Your list is deleted.');
  refresh();
});

// --- views: Find, My list, Settings ------------------------------------------------
let view = 'find';
// My list and Settings are a page on top of Find, so Back (or a swipe in from
// the left edge) takes you back to Find.
function openView(name) {
  let st = {};
  try { st = history.state ?? {}; } catch {}
  const here = st.view ?? 'find';
  try {
    if (name === 'find') {
      if (here !== 'find' && st.pushed && !st.sheet) return history.back(); // popstate shows Find
      history.replaceState({ view: 'find' }, '');
    } else if (here === 'find' && !st.sheet) history.pushState({ view: name, pushed: true }, '');
    else history.replaceState({ ...st, view: name }, '');
  } catch {}
  showView(name);
}
function showView(name) {
  view = name;
  document.querySelectorAll('.switch button').forEach((x) => x.classList.toggle('on', x.dataset.view === name));
  document.querySelectorAll('main > section').forEach((s) => (s.hidden = s.id !== name));
  $('#open-settings').classList.toggle('on', name === 'settings');
  if (name === 'list') loadList();
  window.scrollTo(0, 0);
  syncHome();
}
document.querySelectorAll('.switch button').forEach((b) => b.addEventListener('click', () => openView(b.dataset.view)));
$('#open-settings').addEventListener('click', () => openView(view === 'settings' ? 'find' : 'settings'));
$('#close-settings').addEventListener('click', () => {
  openView('find');
  if (browseState.cats.length) loadBrowse(); // services may have changed
});

if (DEMO) {
  $('#demo-banner').hidden = false;
  $('#demo-exit').hidden = !!window.WTW_DEMO; // the preview page has nothing to exit to
  for (const id of ['#key-card', '#backup-card']) $(id).hidden = true;
}


// --- the guide: from Settings > Show the guide ------------
// Three cards: the shortcuts, why rating matters, your services.
const MARKS = [['down', 'No thanks', 'pass'], ['check', 'Seen it', 'seen'], ['up', 'Want to see it', 'want']];
const demoPoster = (cls, stamp) => `<span class="gd-poster ${cls}"><b>${stamp}</b></span>`;
const GUIDE = [
  () => `<h2 id="guide-title">Swipe it. Tap it twice.</h2>
    <ul class="gd-moves">
      <li>${demoPoster('left', 'NO THANKS')}<p><b>Swipe left: no thanks</b>Then tell it why: not my genre, too old, or something else.</p></li>
      <li>${demoPoster('right', 'WANT TO SEE IT')}<p><b>Swipe right: want to see it</b>Pick ASAP or Rainy day. Skip the pick and it's Not sure.</p></li>
      <li>${demoPoster('hold', 'SEEN IT')}<p><b>Double tap or hold: seen it</b>Then slide to rate it.</p></li>
    </ul>
    <div class="gd-marks">${MARKS.map(([ic, l, k]) => `<span class="gd-mark ${k}">${icon(ic)}<small>${l}</small></span>`).join('')}</div>
    <p class="gd-note">Or tap the buttons. <b>Not sure</b> drops it to the bottom.</p>`,
  () => `<h2 id="guide-title">Rate what you've seen</h2>
    <div class="gd-rate"><span class="gd-track"><i></i><b></b></span><span class="gd-ends"><span>−10</span><span>0</span><span>+10</span></span></div>
    <ul class="gd-why">
      <li><b>Every rating teaches it your taste.</b> Picked for you is built from them.</li>
      <li><b>Above 0</b> = more like this. <b>Below 0</b> = less like this.</li>
      <li><b>10 ratings</b> and the picks start to feel like yours.</li>
    </ul>`,
  () => `<h2 id="guide-title">Your services</h2>
    <div class="gd-svc">${['N', 'max', 'hulu', 'tv+'].map((x) => `<span>${x}</span>`).join('')}</div>
    <ul class="gd-why">
      <li><b>Tick what you pay for.</b> Posters show only those logos.</li>
      <li><b>No extra-cost stuff.</b> Rentals and add-on channels stay off the posters.</li>
    </ul>
    <p class="gd-have">${status.services.length ? `You've picked ${status.services.length}.` : "You haven't picked any yet."}</p>
    <button class="gd-svc-btn" data-guide-services>${status.services.length ? 'Change my services' : 'Pick my services'}</button>`,
];
let guideStep = 0;
function showGuide(step = 0) {
  guideStep = step;
  $('#guide-body').innerHTML = GUIDE[step]();
  $('#guide-dots').innerHTML = GUIDE.map((_, i) => `<i class="${i === step ? 'on' : ''}"></i>`).join('');
  $('#guide-next').textContent = step === GUIDE.length - 1 ? 'Got it' : 'Next';
  $('#guide').hidden = false;
  document.body.classList.add('locked');
}
function closeGuide() {
  $('#guide').hidden = true;
  if (!stack.length) document.body.classList.remove('locked');
}
$('#guide-next').addEventListener('click', () => (guideStep < GUIDE.length - 1 ? showGuide(guideStep + 1) : closeGuide()));
$('#guide-open').addEventListener('click', () => showGuide(0));
$('#guide').addEventListener('click', (e) => {
  if (e.target.closest('[data-guide-services]')) {
    closeGuide();
    openView('settings');
    $('#services-card').scrollIntoView({ block: 'start' });
  }
});
// Swipe the card sideways to move between steps.
{
  let x0 = null;
  $('#guide').addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
  $('#guide').addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (dx < -50 && guideStep < GUIDE.length - 1) showGuide(guideStep + 1);
    else if (dx > 50 && guideStep > 0) showGuide(guideStep - 1);
  });
}
// The swipe overlay (like Bumble's): opaque, drawn with the real button colours and icons, the first three times the app
// opens. Tap anywhere to start. The longer guide (rating, services) stays under Settings > Show the guide.
const COACH_OPENS = 3;
const coach = $('#coach');
// An opaque overlay, laid out like a real card with the real three buttons under it, centred on screen.
function placeCoach() {
  if (coach.hidden) return;
  const vw = innerWidth;
  const vh = innerHeight;
  const width = Math.min(vw * 0.66, 300);
  const height = Math.min(width * 1.5, vh - 300);
  const top = Math.max(24, (vh - height - 130) / 2);
  const left = (vw - width) / 2;
  Object.assign(coach.querySelector('.co-zone').style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  Object.assign(coach.querySelector('.co-btns').style, { left: `${left - 2}px`, width: `${width + 4}px`, top: `${top + height + 14}px` });
}
function showCoach() {
  coach.querySelector('.co-btns').innerHTML = [['pass', 'down', 'No thanks'], ['seen', 'check', 'Seen it'], ['want', 'up', 'Want to see it']]
    .map(([k, ic, label]) => `<span class="co-b"><span class="q ${k}">${icon(ic)}</span><small>${label}</small></span>`).join('');
  coach.hidden = false;
  document.body.classList.add('locked');
  placeCoach();
}
function closeCoach() {
  coach.hidden = true;
  if (!stack.length) document.body.classList.remove('locked');
}
addEventListener('resize', placeCoach);
coach.addEventListener('click', closeCoach);
addEventListener('keydown', (e) => { if (!coach.hidden && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); closeCoach(); } });
// Shown the first three times the app opens, then it stays out of the way.
function maybeGuide() {
  if (new URLSearchParams(location.search).has('noguide')) return;
  let n = 0;
  try { n = Number(moveFlags.getItem('wtw-coach-opens')) || 0; } catch {}
  if (n >= COACH_OPENS) return;
  try { moveFlags.setItem('wtw-coach-opens', String(n + 1)); } catch {}
  showCoach();
}

// --- Home: a round button over everything, from anywhere ----------------------------
// Shows whenever you're not already at the top of Find on its first screen: inside a title or person, on My list or
// Settings, down the page, or in a search or another category. One tap closes every sheet and lands on Find, at the top.
function atHome() {
  return view === 'find' && !stack.length && scrollY < 240 && !lastQuery && !browseState.sub
    && (!browseState.cats.length || sameCats(browseState.cats, defaultCats()));
}
function syncHome() {
  const b = $('#home-btn');
  if (b) b.hidden = atHome();
}
// Go back to where the history starts (every sheet, and the My list / Settings page, were pushed on top of it), so the
// back swipe after Home doesn't land somewhere stale. Then reset Find: the first screen, at the top.
let homePending = null;
function finishHome() {
  homePending = null;
  stack.length = 0;
  try { history.replaceState({ view: 'find' }, ''); } catch {}
  renderSheet();
  showView('find');
  topBar.classList.remove('tuck');
  if (!(sameCats(browseState.cats, defaultCats()) && !lastQuery && !browseState.sub)) openCategories(defaultCats());
  syncHome();
}
function goHome() {
  closeGuide();
  closeCoach();
  let st = {};
  try { st = history.state ?? {}; } catch {}
  const back = stack.length + (st.pushed ? 1 : 0);
  if (!back) return finishHome();
  homePending = finishHome;
  try { history.go(-back); } catch { return finishHome(); }
  setTimeout(() => { if (homePending) finishHome(); }, 600); // if the browser never says it went back
}
$('#home-btn').innerHTML = icon('home');
$('#home-btn').addEventListener('click', goHome);

// A reload keeps the page's place in history; start clean on Find.
try { if (history.state) history.replaceState(null, ''); } catch {}
refresh();
loadCategories();
loadLogos();
maybeGuide();
syncHome();
// Coming back from approving on TMDB, or just opening the app: sync.
if (new URLSearchParams(location.search).has('tmdb-approved')) {
  history.replaceState(null, '', location.pathname);
  if (api.sync.status().waiting) checkSignIn(true);
  else if (!api.sync.status().signedIn) toast('Approved. Switch back to the What Should I Watch? app where you started signing in.');
} else if (api.sync.status().waiting) {
  checkSignIn(true);
  pollSignIn();
} else if (api.sync.status().signedIn) {
  syncNow();
}
loadProviders();
if (!DEMO) leaving.refresh().then(leaveDone, () => {}); // in the background; tags appear when it lands
if (!status.hasKey) openView('settings');
// Open on your own picks once you've rated something; until then there's nothing to base them on.
else {
  // Opens fresh every time: Picked for you once you've rated something, else True crime, with the big
  // services on. It used to remember the last category and a one-logo tap, which could open on nothing.
  // Once your services are ticked it opens on those instead.
  const home = homeView();
  const bigEight = status.view.where === 'pick' && !status.services.length; // a one-logo tap goes back to all eight
  if (bigEight || home !== status.view) { api.settings({ view: bigEight ? { ...status.view, picks: defaultView().picks } : home }); refresh(); renderLogos(); }
  openCategories(defaultCats());
}
setTimeout(() => $('#tvon')?.remove(), 1700);

// Android app only: the back button, the share sheet and Android wording (lib/android.js).
if (ANDROID) import('./lib/android.js').then((m) => m.installAndroid({ closeGuide }));

// --- a now-and-then reminder to tick your services ------------------------------------
// Until you've ticked any, a quiet card in Find asks: from the second time you open the app, then again
// every 3 days. "Later" waits for the next round, "Stop asking" ends it. Ticking a service ends it too.
const NUDGE_KEY = 'wtw.svcnudge';
const NUDGE_EVERY = 3 * 24 * 60 * 60 * 1000;
const nudgeState = () => { try { return { opens: 0, last: 0, off: false, ...JSON.parse(moveFlags.getItem(NUDGE_KEY) || '{}') }; } catch { return { opens: 0, last: 0, off: false }; } };
const saveNudge = (n) => { try { moveFlags.setItem(NUDGE_KEY, JSON.stringify(n)); } catch {} };
let nudgeUp = false;
function renderSvcNudge() { $('#svc-nudge').hidden = !nudgeUp || status.services.length > 0; }
function svcNudgeOnOpen(now = Date.now()) {
  if (DEMO || !status.hasKey) return;
  const n = nudgeState();
  n.opens++;
  nudgeUp = !status.services.length && !n.off && (n.last ? now - n.last > NUDGE_EVERY : n.opens >= 2);
  if (nudgeUp) n.last = now;
  saveNudge(n);
  renderSvcNudge();
}
$('#svc-nudge-go').addEventListener('click', () => {
  nudgeUp = false; renderSvcNudge();
  openView('settings');
  $('#services-card')?.scrollIntoView({ block: 'start' });
});
$('#svc-nudge-later').addEventListener('click', () => { nudgeUp = false; renderSvcNudge(); });
$('#svc-nudge-off').addEventListener('click', () => { nudgeUp = false; renderSvcNudge(); saveNudge({ ...nudgeState(), off: true }); });
if (status.hasKey) svcNudgeOnOpen();

// A home screen app can sit in memory for days without reloading, which kept
// old versions running. Coming back after 15+ minutes away reloads it (your
// list and settings are saved, so nothing is lost).
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (hiddenAt && Date.now() - hiddenAt > 15 * 60 * 1000 && !window.WTW_DEMO) return location.reload();
  // Back in the app: finish a sign-in, or pick up changes from the other device.
  const s = api.sync.status();
  if (s.waiting) checkSignIn(true);
  else if (s.signedIn) syncNow();
});

// A shared link opened the app on the iPhone (IncomingLink in ShellViewController.swift hands over the path, like /t/movie/807):
// show that title. Answers true once it has, so the app knows it arrived; false while the page isn't ready.
window.wtwOpenLink = (path) => {
  const m = /^\/t\/(movie|tv)\/(\d+)$/.exec(String(path));
  if (!m || !status.hasKey) return false;
  const key = `${m[1]}:${m[2]}`;
  // The sheet draws from the titles the page already holds; a shared title may not be one of them, so fetch it first.
  const show = () => openSheet({ kind: 'title', key });
  if (items.has(key)) show();
  else api.title(m[1], Number(m[2])).then((r) => { remember(r); show(); }).catch(() => toast('Could not open that title.'));
  return true;
};

// Ask the browser not to clear our storage (Safari otherwise can after a week
// of not opening the site, unless it's been added to the home screen).
navigator.storage?.persist?.().catch(() => {});
// Off inside the bundled app: the files are already on the phone, and a worker would only serve stale copies.
if ('serviceWorker' in navigator && location.protocol === 'https:' && !BUNDLED && !window.WTW_DEMO) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
