import { brand } from './titles.js';

// The LEAVING tag: titles about to drop off a streaming service, from the
// Streaming Availability API by Movie of the Night. The user brings their own
// free key. It lives on this device only (never in the synced profile or the
// response cache). Without a key, or in a country the API doesn't cover,
// everything here stays off and quiet.

export const API_BASE = 'https://api.movieofthenight.com/v4';
export const MAX_PER_MONTH = 900; // the free plan stops at 1,000
export const MAX_PAGES = 15;      // per refresh, 25 changes a page
export const FRESH_DAYS = 3;
export const WINDOW_DAYS = 30;
const DAY = 24 * 60 * 60 * 1000;
const RETRY_AFTER = 60 * 60 * 1000; // after a failed refresh, wait an hour

// The API's service id -> the app's brand() names for it.
export const SERVICES = {
  netflix: ['netflix'],
  prime: ['amazon prime video', 'prime video'],
  disney: ['disney plus'],
  hbo: ['max'],
  hulu: ['hulu'],
  apple: ['apple tv', 'apple tv plus'],
  peacock: ['peacock'],
  paramount: ['paramount plus'],
  starz: ['starz'],
  pbs: ['pbs'],
};
// With no services picked: the big eight.
export const BIG_EIGHT = ['netflix', 'prime', 'disney', 'hbo', 'hulu', 'apple', 'peacock', 'paramount'];

// Countries the API covers (its Countries & Services guide).
export const COUNTRIES = new Set(('ae ar at au az be bg bo br ca ch cl co cr cy cz de dk ec ee eg es fi fr gb gr gt hk hn hr hu id ie il in is it jp kr lt lv '
  + 'ma md mk mx my nl no nz pa pe ph pl pt qa ro rs sa se sg si sk sv th tr ua us ve vn za').split(' '));

// --- top 10s: what each service itself is pushing right now ------------------------
// GET /shows/top covers only these five; the rest come back empty.
export const TOP_SERVICES = ['netflix', 'prime', 'disney', 'apple', 'hbo'];
export const TOP_NAMES = { netflix: 'Netflix', prime: 'Prime Video', disney: 'Disney+', apple: 'Apple TV', hbo: 'Max' };
export const TOP_SIZE = 10;
export const TOP_TTL = DAY; // one call per service a day
const TOP_RETRY = 5 * 60 * 1000; // after a failed call, leave that service alone for a bit
const OTHER_NAMES = { hulu: 'Hulu', peacock: 'Peacock', 'paramount plus': 'Paramount+', starz: 'Starz', pbs: 'PBS' };

const idOfBrand = (b) => Object.keys(SERVICES).find((id) => SERVICES[id].includes(b)) ?? null;
// The user's services (brand() names) split for the top 10s: the ids we can
// ask for, in a steady order, and the display names of the rest. With none
// picked, all five are asked for (like the big eight for Leaving soon).
export function topServices(brands = []) {
  const want = new Set();
  const other = [];
  for (const b of brands) {
    const id = idOfBrand(b);
    if (TOP_SERVICES.includes(id)) want.add(id);
    else {
      const name = OTHER_NAMES[b] ?? b.replace(/ plus$/, '+').replace(/\b\w/g, (c) => c.toUpperCase());
      if (name && !other.includes(name)) other.push(name);
    }
  }
  return { ids: brands.length ? TOP_SERVICES.filter((id) => want.has(id)) : [...TOP_SERVICES], other: brands.length ? other : [] };
}

// Round-robin the services' lists (1st of each, then 2nd of each, ...), each
// title once (the first copy wins). lists: [{ id, items: [{ type, id }] }]
// -> [{ type, id, rank, service }]
export function mergeTops(lists) {
  const out = [];
  const seen = new Set();
  const longest = Math.max(0, ...lists.map((l) => l.items.length));
  for (let i = 0; i < longest; i++) {
    for (const l of lists) {
      const it = l.items[i];
      if (!it || seen.has(`${it.type}:${it.id}`)) continue;
      seen.add(`${it.type}:${it.id}`);
      out.push({ type: it.type, id: it.id, rank: i + 1, service: l.id });
    }
  }
  return out;
}

const brandsOfId = (id) => SERVICES[id] ?? [];

// --- tap to open: exact links ------------------------------------------------------
export const LINKS_DAYS = 7;
export const LINKS_MAX = 300;
// Hosts each service's links may point to (the host or any subdomain of it).
export const LINK_HOSTS = {
  netflix: ['netflix.com'],
  prime: ['primevideo.com', 'amazon.com'],
  disney: ['disneyplus.com'],
  hbo: ['max.com', 'hbomax.com'],
  hulu: ['hulu.com'],
  apple: ['tv.apple.com'],
  peacock: ['peacocktv.com'],
  paramount: ['paramountplus.com'],
  starz: ['starz.com'],
  pbs: ['pbs.org'],
};

// A link we trust for this service, or null: https only, and the host is the
// service's own.
export function safeLink(id, link) {
  if (typeof link !== 'string' || link.length > 2000 || !LINK_HOSTS[id]) return null;
  let u;
  try { u = new URL(link); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  return LINK_HOSTS[id].some((d) => host === d || host.endsWith(`.${d}`)) ? u.href : null;
}

// From a show's streaming options for one country: { serviceId: url }.
// Subscription and free beat addon, rent and buy; any valid link is kept if
// it's the only one for that service.
export function pickLinks(options) {
  const best = {};
  for (const o of Array.isArray(options) ? options : []) {
    const id = o?.service?.id;
    const url = safeLink(id, o?.link);
    if (!url) continue;
    // Only what the plan already includes (or free). An add-on, rental or
    // purchase link opens a page asking for more money, so it's left out.
    if (o.type !== 'subscription' && o.type !== 'free') continue;
    if (!best[id]) best[id] = { rank: 0, url };
  }
  return Object.fromEntries(Object.entries(best).map(([id, v]) => [id, v.url]));
}

// The link for a tile, given the app's name for the service.
export function linkForService(links, name) {
  if (!links) return null;
  const b = brand(name);
  const id = idOfBrand(b);
  return id && typeof links[id] === 'string' ? links[id] : null;
}

// A /shows/top body -> its first ten as [{ type, id }] (what TMDB needs).
function topItems(body) {
  const out = [];
  for (const sh of body) {
    const m = /^(movie|tv)\/(\d+)$/.exec(sh?.tmdbId ?? '');
    if (m && !out.some((o) => o.type === m[1] && o.id === Number(m[2]))) out.push({ type: m[1], id: Number(m[2]) });
    if (out.length >= TOP_SIZE) break;
  }
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
// A moment as a calendar date on this device: "2026-12-21".
export const dateOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const monthOf = (ms) => dateOf(ms).slice(0, 7);

// `store` keeps three small things on the device, apart from the list:
// loadLocal(name) / saveLocal(name, value) / removeLocal(name).
//   leaving.key    the user's key
//   leaving.data   what's leaving, and when it was fetched
//   leaving.budget lookups used this month
//   leaving.links  exact links per title, 7 days (capped map)
//   leaving.top    each service's top 10, 24 hours: { "us:apple": { at, list } }
// `prefs()` says where the user is: { region, brands } (brands = picked services).
// `siteBase`, when given, is the site that answers /api/links for a phone with no key of its own.
export function createLeaving({ store, fetchImpl = (...a) => globalThis.fetch(...a), now = Date.now, prefs, siteBase = null }) {
  const read = (name) => { try { return store.loadLocal(name) ?? null; } catch { return null; } };
  const write = (name, v) => { try { store.saveLocal(name, v); } catch {} };
  const drop = (name) => { try { store.removeLocal(name); } catch {} };

  let key = read('leaving.key');
  let data = read('leaving.data');
  let budget = read('leaving.budget') ?? { month: '', used: 0, out: false };
  if (typeof key !== 'string' || !key) key = null;
  if (!data || typeof data !== 'object' || typeof data.map !== 'object') data = null;
  let running = null;
  let linkCacheMap = null;
  const linkJobs = new Map();
  const topFailed = new Map();
  const linkCache = () => {
    if (!linkCacheMap) {
      const c = read('leaving.links');
      linkCacheMap = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
    }
    return linkCacheMap;
  };

  const region = () => String(prefs?.().region ?? '').toLowerCase();
  const wantedIds = () => {
    const picked = (prefs?.().brands ?? []).map(idOfBrand).filter(Boolean);
    const brands = prefs?.().brands ?? [];
    // Picked services the API doesn't cover: nothing to ask for.
    return brands.length ? [...new Set(picked)] : BIG_EIGHT;
  };
  const supported = () => COUNTRIES.has(region()) && wantedIds().length > 0;

  // The site's lookup for a phone with no key: { serviceId: url }, each one checked to be that service's own address.
  async function fromSite(r, item) {
    let timer;
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      timer = setTimeout(() => ctl?.abort(), 6000);
      const q = new URLSearchParams({ type: item.type, id: String(item.tmdbId), region: r });
      const res = await fetchImpl(`${String(siteBase).replace(/\/+$/, '')}/api/links?${q}`, ctl ? { signal: ctl.signal } : undefined);
      if (!res.ok) return {};
      const body = await res.json();
      const out = {};
      for (const [id, link] of Object.entries(body?.links && typeof body.links === 'object' ? body.links : {}).slice(0, 12)) {
        const url = safeLink(id, link);
        if (url) out[id] = url;
      }
      return out;
    } catch { return {}; } finally { clearTimeout(timer); }
  }

  function month() {
    const m = monthOf(now());
    if (budget.month !== m) { budget = { month: m, used: 0, out: false }; write('leaving.budget', budget); }
    return budget;
  }
  const outOfLookups = () => month().out || month().used >= MAX_PER_MONTH;

  // One request. Counts against the month before it goes out.
  // Returns { state: 'ok', body } or { state: 'bad' | 'quota' | 'offline' }.
  async function request(k, path, q) {
    if (outOfLookups()) return { state: 'quota' };
    const b = month();
    b.used += 1;
    write('leaving.budget', b);
    let res;
    try {
      res = await fetchImpl(`${API_BASE}${path}?${q}`, { headers: { 'X-API-Key': k, Accept: 'application/json' } });
    } catch { return { state: 'offline' }; }
    if (res.status === 429) { b.out = true; write('leaving.budget', b); return { state: 'quota' }; }
    if (res.status === 401 || res.status === 403) {
      let msg = '';
      try { msg = String((await res.json())?.message ?? ''); } catch {}
      if (res.status === 403 && /quota|limit|exceed/i.test(msg)) { b.out = true; write('leaving.budget', b); return { state: 'quota' }; }
      return { state: 'bad' };
    }
    if (res.status === 404) return { state: 'missing' };
    if (!res.ok) return { state: 'offline' };
    let body;
    try { body = await res.json(); } catch { return { state: 'offline' }; }
    return { state: 'ok', body };
  }

  async function call(k, cursor, ids) {
    const t = now();
    const q = new URLSearchParams({
      country: region() || 'us',
      change_type: 'expiring',
      item_type: 'show',
      catalogs: ids.flatMap((id) => [`${id}.subscription`, `${id}.free`]).join(','),
      to: String(Math.floor((t + WINDOW_DAYS * DAY) / 1000)),
    });
    if (cursor) q.set('cursor', cursor);
    const r = await request(k, '/changes', q);
    if (r.state === 'missing') return { state: 'offline' };
    if (r.state === 'ok' && !Array.isArray(r.body?.changes)) return { state: 'offline' };
    return r;
  }

  // Fold a page of changes into the map: "movie:597" -> [{ service, on }].
  // Subscription and free only; no rent or buy; past days dropped.
  function fold(map, body, today) {
    for (const c of body.changes) {
      if (!['subscription', 'free'].includes(c?.streamingOptionType) || typeof c.timestamp !== 'number') continue;
      const id = c.service?.id;
      if (!SERVICES[id]) continue;
      const m = /^(movie|tv)\/(\d+)$/.exec(body.shows?.[c.showId]?.tmdbId ?? '');
      if (!m) continue;
      const on = dateOf(c.timestamp * 1000);
      if (on < today) continue;
      const list = (map[`${m[1]}:${m[2]}`] ??= []);
      const have = list.find((x) => x.service === id);
      if (!have) list.push({ service: id, on });
      else if (on < have.on) have.on = on;
    }
  }

  const countIn = (map, today) => {
    const end = dateOf(now() + WINDOW_DAYS * DAY);
    return Object.values(map).filter((l) => l.some((x) => x.on >= today && x.on <= end)).length;
  };

  const covers = () => {
    if (!data || data.region !== region()) return false;
    return wantedIds().every((id) => data.ids?.includes(id));
  };
  const fresh = () => !!data && covers() && now() - data.at < FRESH_DAYS * DAY && now() >= data.at;

  const api = {
    hasKey: () => !!key,
    // Is it on and ready: a key, a covered country, some data.
    active: () => !!key && supported() && !!data && data.region === region(),
    // Cheap check before the slower leavingFor.
    has: (item) => !!key && !!data && data.region === region() && !!data.map[`${item?.type}:${item?.tmdbId}`],

    // Check a pasted key with one real request; keep it only if it works.
    // -> { state: 'ok', count } | 'bad' | 'offline' | 'quota' | 'country'
    async setKey(raw) {
      const k = typeof raw === 'string' ? raw.trim().slice(0, 500) : '';
      if (!k) return { state: 'bad' };
      if (!supported()) return { state: 'country' };
      const r = await call(k, null, wantedIds());
      if (r.state !== 'ok') return { state: r.state };
      key = k;
      write('leaving.key', key);
      data = null; // pulled fresh by refresh()
      drop('leaving.data');
      const map = {};
      fold(map, r.body, dateOf(now()));
      return { state: 'ok', count: countIn(map, dateOf(now())), more: !!r.body.hasMore };
    },

    removeKey() {
      key = null;
      data = null;
      drop('leaving.key');
      drop('leaving.data');
      // The month's lookup count stays: removing a key doesn't give lookups back.
    },

    // Pull what's leaving, if there's a key and the saved data is old (or for
    // other services than now). Never throws.
    // -> { state: 'ok' | 'fresh' | 'off' | 'bad' | 'offline' | 'quota', count, changed }
    refresh({ force = false } = {}) {
      if (running) return running;
      const job = (async () => {
        try {
          if (!key || !supported()) return { state: 'off', count: 0, changed: false };
          const today = dateOf(now());
          if (!force && fresh()) return { state: 'fresh', count: countIn(data.map, today), changed: false };
          if (!force && data?.retryAt && now() < data.retryAt) return { state: data.last ?? 'offline', count: 0, changed: false };
          const ids = wantedIds();
          const map = {};
          let cursor = null;
          for (let page = 0; page < MAX_PAGES; page++) {
            const r = await call(key, cursor, ids);
            if (r.state === 'quota' && page > 0) {
              // Out of lookups part way: keep the soonest ones we did get (they come in date order).
              data = { at: now(), region: region(), ids, map, last: 'ok' };
              write('leaving.data', data);
              return { state: 'quota', count: countIn(map, today), changed: true };
            }
            if (r.state !== 'ok') {
              // Keep what we had; try again later.
              if (r.state === 'bad') { data = { ...(data ?? { map: {} }), at: 0, region: region(), ids, last: 'bad', retryAt: now() + 365 * DAY }; write('leaving.data', data); }
              else if (r.state === 'offline') { data = { ...(data ?? { map: {}, at: 0 }), retryAt: now() + RETRY_AFTER, last: 'offline' }; write('leaving.data', data); }
              return { state: r.state, count: data ? countIn(data.map, today) : 0, changed: false };
            }
            fold(map, r.body, today);
            cursor = r.body.nextCursor;
            if (!r.body.hasMore || !cursor) break;
          }
          data = { at: now(), region: region(), ids, map, last: 'ok' };
          write('leaving.data', data);
          return { state: 'ok', count: countIn(map, today), changed: true };
        } catch {
          return { state: 'offline', count: 0, changed: false };
        }
      })();
      running = job;
      const clear = () => { if (running === job) running = null; };
      job.then(clear, clear);
      return job;
    },

    // What Settings shows for a saved key: the last known state.
    status() {
      if (!key) return { saved: false };
      if (outOfLookups()) return { saved: true, state: 'quota' };
      if (data?.last === 'bad') return { saved: true, state: 'bad' };
      if (!data || !data.at) return { saved: true, state: data?.last === 'offline' ? 'offline' : 'wait' };
      return { saved: true, state: 'ok', count: countIn(data.map, dateOf(now())) };
    },

    // Exact links for one title: { serviceId: url } for this country. With the
    // user's key: one lookup (the same monthly budget), kept for 7 days. With no
    // key: the site's own lookup (/api/links), also kept for 7 days. An uncovered
    // country, no lookups left or no network: {}. Never throws.
    async linksFor(item) {
      try {
        const r = region();
        if (!(key || siteBase) || !COUNTRIES.has(r) || !item || !['movie', 'tv'].includes(item.type) || !Number.isInteger(item.tmdbId)) return {};
        const ck = `${r}:${item.type}:${item.tmdbId}`;
        const cache = linkCache();
        const hit = cache[ck];
        if (hit && typeof hit.at === 'number' && now() >= hit.at && now() - hit.at < LINKS_DAYS * DAY && hit.links && typeof hit.links === 'object') return hit.links;
        if (linkJobs.has(ck)) return linkJobs.get(ck);
        const job = (async () => {
          try {
            let links;
            if (key) {
              const res = await request(key, `/shows/${encodeURIComponent(`${item.type}/${item.tmdbId}`)}`, new URLSearchParams({ country: r }));
              if (res.state !== 'ok' || !res.body || typeof res.body !== 'object') return {};
              links = pickLinks(res.body.streamingOptions?.[r]);
            } else {
              links = await fromSite(r, item);
              if (!Object.keys(links).length) return {}; // not remembered: ask again next time
            }
            const c = linkCache();
            delete c[ck]; // re-add at the end: newest last
            c[ck] = { at: now(), links };
            for (const old of Object.keys(c).slice(0, Math.max(0, Object.keys(c).length - LINKS_MAX))) delete c[old];
            linkCacheMap = c;
            write('leaving.links', c);
            return links;
          } catch { return {}; }
        })();
        linkJobs.set(ck, job);
        const clear = () => linkJobs.delete(ck);
        job.then(clear, clear);
        return await job;
      } catch { return {}; }
    },

    // True when a title's service tiles can ask for exact links: the user's key, or the site's lookup.
    canLink: () => !!key || !!siteBase,

    // Each service's own top 10 for this country: one lookup per service (the
    // same monthly budget), then kept for 24 hours. `ids` are service ids from
    // TOP_SERVICES. Never throws.
    // -> { state: 'ok' | 'nokey' | 'country' | 'none' | 'bad' | 'quota' | 'offline', lists: [{ id, items: [{ type, id }] }] }
    async top(ids) {
      try {
        const r = region();
        if (!key) return { state: 'nokey', lists: [] };
        if (!COUNTRIES.has(r)) return { state: 'country', lists: [] };
        const want = [...new Set(ids ?? [])].filter((id) => TOP_SERVICES.includes(id));
        if (!want.length) return { state: 'none', lists: [] };
        const raw = read('leaving.top');
        const cache = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
        const lists = [];
        let failed = null;
        let dirty = false;
        for (const id of want) {
          const ck = `${r}:${id}`;
          const hit = cache[ck];
          const ok = hit && typeof hit.at === 'number' && Array.isArray(hit.list);
          if (ok && now() >= hit.at && now() - hit.at < TOP_TTL) { lists.push({ id, items: hit.list }); continue; }
          const res = topFailed.has(ck) && now() - topFailed.get(ck).at < TOP_RETRY
            ? { state: topFailed.get(ck).state }
            : await request(key, '/shows/top', new URLSearchParams({ country: r, service: id }));
          const items = res.state === 'ok' && Array.isArray(res.body) ? topItems(res.body) : null;
          if (items) {
            topFailed.delete(ck);
            cache[ck] = { at: now(), list: items };
            dirty = true;
            lists.push({ id, items });
            continue;
          }
          const state = res.state === 'ok' || res.state === 'missing' ? 'offline' : res.state;
          topFailed.set(ck, { at: now(), state });
          failed ??= state;
          if (ok) lists.push({ id, items: hit.list }); // stale beats nothing
        }
        if (dirty) write('leaving.top', cache);
        return lists.length ? { state: 'ok', lists } : { state: failed ?? 'offline', lists };
      } catch { return { state: 'offline', lists: [] }; }
    },

    lookupsLeft: () => Math.max(0, MAX_PER_MONTH - month().used),

    // Everything leaving in the next 30 days, soonest first, for the Leaving
    // soon list: [{ type, id, on, service }]. The saved data was already asked
    // for your services (or the big eight), so no more filtering here. Empty
    // with no key, or no data yet.
    soon() {
      if (!key || !data || data.region !== region()) return [];
      const today = dateOf(now());
      const end = dateOf(now() + WINDOW_DAYS * DAY);
      const out = [];
      for (const [k, list] of Object.entries(data.map)) {
        const next = list.filter((l) => l.on >= today && l.on <= end).sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0))[0];
        const m = /^(movie|tv):(\d+)$/.exec(k);
        if (next && m) out.push({ type: m[1], id: Number(m[2]), on: next.on, service: next.service });
      }
      return out.sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
    },

    // The soonest leaving date within 30 days, on a service the app shows for
    // this title. `services` is the app's list for it: [{ name, yours }].
    // With services picked, only yours count; with none picked, any listed.
    // -> { service (the app's name for it), on: 'YYYY-MM-DD' } | null
    leavingFor(item, services) {
      if (!key || !data || data.region !== region() || !item || !Array.isArray(services)) return null;
      const list = data.map[`${item.type}:${item.tmdbId}`];
      if (!list?.length) return null;
      const today = dateOf(now());
      const end = dateOf(now() + WINDOW_DAYS * DAY);
      const picked = (prefs?.().brands ?? []).length > 0 || (prefs?.().services ?? []).length > 0;
      let best = null;
      for (const l of list) {
        if (l.on < today || l.on > end) continue;
        const hit = services.find((s) => brandsOfId(l.service).includes(brand(s.name)) && (!picked || s.yours));
        if (hit && (!best || l.on < best.on)) best = { service: hit.name, on: l.on };
      }
      return best;
    },
  };
  return api;
}
