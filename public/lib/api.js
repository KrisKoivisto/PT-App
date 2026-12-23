import { createTmdb, pool } from './tmdb.js';
import { shape, matchServices, brand, seenSet, isSeen } from './titles.js';
import { browse, comingSoon, listed, topPicks, search, detail, CATEGORIES, subsOf, KINDS, matchesKind } from './browse.js';
import { lastAired, newSeason, ONGOING } from './seasons.js';
import { moreLikeThis } from './similar.js';
import { forYou } from './foryou.js';
import { cleanTaste, emptyTaste } from './taste.js';
import { cleanView, defaultView, openView, applyView, unionItems } from './filters.js';
import { createSync, encodeSeen, encodeInterest, REMOTE_OF } from './sync.js';
import { REACTIONS, WHYS, annotate, reactionOfScore, scoreOf } from './mine.js';

export const defaultProfile = () => ({ newDefaults: true, region: 'US', kind: 'all', view: defaultView(), services: [], serviceBrands: [], taste: emptyTaste(), ratings: [], watchlist: [], maybe: [], passed: [] });
// watchlist = "Gotta watch", maybe = "Later" (put off: not yes, not no; it
// sinks to the bottom of Find). The old Maybe bookmark's storage, so it
// already syncs, backs up and moves to the iPhone app.
const LISTS = ['ratings', 'watchlist', 'maybe', 'passed'];
// Marking a title on one list takes it off these.
const DROPS = {
  ratings: ['watchlist', 'maybe', 'passed'],
  passed: ['watchlist', 'maybe', 'ratings'],
  watchlist: ['maybe', 'passed'],
  maybe: ['watchlist', 'passed'],
};

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const clean = (s, max) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

// Everything the app does, with no server: the page calls these directly and
// talks to TMDB itself. `store` persists the profile, key and response cache
// (localStorage in the browser, memory in tests). A key pasted in Settings
// wins over `builtInKey`. With `readToken`, the list syncs through the
// user's TMDB account (see sync.js).
export function createApi({ store, base, fetchImpl, builtInKey = null, readToken = null, syncBase }) {
  const loaded = store.loadProfile();
  const profile = { ...defaultProfile(), ...(loaded ?? {}) };
  // Saved before the default changed and never touched: take the new default.
  if (loaded && !loaded.newDefaults) {
    const v = cleanView(profile.view);
    const o = openView();
    if ((v.sort === o.sort || v.sort === 'popular') && v.where === o.where && v.rating === o.rating && v.released === o.released) profile.view = defaultView();
    profile.newDefaults = true;
  }
  const cache = store.cache;
  const make = (k) => (k ? createTmdb({ key: k, base, cache, fetchImpl }) : null);
  let tmdb = make(store.loadKey() || builtInKey);

  const needKey = () => tmdb ?? (() => { throw fail('Add your TMDB key in Settings first.'); })();
  const save = () => store.saveProfile(profile);

  // --- sync through TMDB -----------------------------------------------------------
  const sync = readToken && store.loadSync
    ? createSync({ readToken, base: syncBase, fetchImpl, store: { load: store.loadSync, save: store.saveSync } })
    : null;
  const prefsOf = () => ({ region: profile.region, services: profile.services, serviceBrands: profile.serviceBrands, kind: profile.kind, view: profile.view, taste: profile.taste });
  const queuePrefs = () => sync?.signedIn && sync.queue({ kind: 'prefs', prefs: prefsOf() });
  // The remote side of marking a title: same moves as the local lists.
  function queueMark(list, item) {
    if (!sync?.signedIn) return;
    const others = DROPS[list];
    sync.queue(
      { kind: 'add', list: REMOTE_OF[list], item, comment: list === 'ratings' ? encodeSeen(item) : encodeInterest(item) },
      ...others.map((l) => ({ kind: 'remove', list: REMOTE_OF[l], item })),
    );
  }
  // Replace the local lists with what's on TMDB (after sending local changes).
  function adopt(remote) {
    profile.watchlist = remote.watchlist;
    profile.maybe = remote.maybe;
    profile.ratings = remote.ratings;
    profile.passed = remote.passed;
    const p = remote.prefs;
    if (p && typeof p === 'object' && Object.keys(p).length) {
      if (typeof p.region === 'string') profile.region = p.region;
      if (Array.isArray(p.services)) profile.services = p.services;
      if (Array.isArray(p.serviceBrands)) profile.serviceBrands = p.serviceBrands;
      if (KINDS.includes(p.kind)) profile.kind = p.kind;
      if (p.view) profile.view = cleanView(p.view);
      if (p.taste) profile.taste = cleanTaste(p.taste);
    }
    save();
  }
  const done = (x) => { cache.save?.(); return x; };

  return {
    async setKey(k) {
      k = clean(k, 1000);
      if (!k) throw fail('Paste your key first.');
      const t = make(k);
      await t.verify(); // throws on a bad key
      tmdb = t;
      store.saveKey(k);
      return { ok: true };
    },

    status() {
      const counts = { want: profile.watchlist.length, maybe: profile.maybe.length, seen: profile.ratings.length, passed: profile.passed.length };
      return { hasKey: !!tmdb, ownKey: !!store.loadKey(), kind: profile.kind, view: cleanView(profile.view), region: profile.region, services: profile.services, serviceBrands: profile.serviceBrands, name: typeof profile.name === 'string' ? profile.name : null, taste: cleanTaste(profile.taste), counts };
    },

    // Favorite actors: people matching what you typed, with photos.
    people: async (q) => done({ people: clean(q, 60).length < 2 ? [] : await needKey().searchPeople(clean(q, 60)) }),

    providers: async (region = profile.region) => done(await needKey().providerList(region.toUpperCase())),

    // Pull-to-refresh: forget the saved list answers (categories, search, More like this) so the next load asks
    // TMDB again. Title details stay cached, so it's quick.
    refreshLists() {
      for (const k of Object.keys(cache.data)) if (/^\/(discover|search)\/|\/recommendations\?/.test(k)) delete cache.data[k];
      cache.save?.();
      return { ok: true };
    },

    settings(body) {
      if (typeof body.region === 'string' && /^[A-Za-z]{2}$/.test(body.region)) profile.region = body.region.toUpperCase();
      if (KINDS.includes(body.kind)) profile.kind = body.kind;
      // The name friends see on a shared link: '' means "asked, would rather not say".
      if (typeof body.name === 'string') profile.name = body.name.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
      if (body.view && typeof body.view === 'object') profile.view = cleanView(body.view);
      if (body.taste && typeof body.taste === 'object') profile.taste = cleanTaste(body.taste);
      if (Array.isArray(body.services)) {
        profile.services = body.services.map(Number).filter(Number.isInteger);
        // Names too, so "Netflix Standard with Ads" counts when you ticked Netflix.
        profile.serviceBrands = (Array.isArray(body.serviceNames) ? body.serviceNames : []).map((n) => brand(String(n))).filter(Boolean);
      }
      save();
      queuePrefs();
      return { ok: true };
    },

    categories: () => ({
      categories: CATEGORIES.map(({ key, name }) => ({ key, name })),
      // Subcategories for each category that has them.
      subs: Object.fromEntries(CATEGORIES.map((c) => [c.key, subsOf(c.key).map(({ key, name }) => ({ key, name }))]).filter(([, l]) => l.length)),
    }),

    async browse(p = {}) {
      const r = await browse(needKey(), profile, {
        category: p.category,
        sub: p.sub || null,
        page: Math.max(1, Math.min(500, Number(p.page) || 1)),
      });
      return done({ ...r, items: annotate(profile, r.items) });
    },

    // Several categories at once (the picker lets you tick more than one):
    // the same page of each, merged, each title once, in the chosen order.
    // 'foryou' ("Picked for you") is one page only, so it joins page 1 and its
    // copy of a title wins. Pages past a short category's last just add nothing.
    async browseMany(p = {}) {
      const keys = [...new Set(p.categories ?? [])];
      const page = Math.max(1, Math.min(500, Number(p.page) || 1));
      const lists = [];
      let totalPages = 1;
      let reason;
      await Promise.all(keys.map(async (key, i) => {
        if (key === 'foryou') {
          if (page > 1) return;
          const r = await forYou(needKey(), profile);
          reason = r.reason;
          lists[i] = annotate(profile, r.items);
          return;
        }
        const r = await browse(needKey(), profile, { category: key, page });
        totalPages = Math.max(totalPages, r.totalPages);
        lists[i] = annotate(profile, r.items);
      }));
      return done({ items: unionItems(lists.filter(Boolean), cleanView(profile.view).sort), page, totalPages, reason });
    },

    async comingSoon(p = {}) {
      const r = await comingSoon(needKey(), profile, { page: Math.max(1, Math.min(500, Number(p.page) || 1)) });
      return done({ ...r, items: annotate(profile, r.items) });
    },

    // Titles by id, a page at a time (for lists with no TMDB query behind them).
    async listed(entries, p = {}) {
      const r = await listed(needKey(), profile, entries, { page: Math.max(1, Number(p.page) || 1) });
      return done({ ...r, items: annotate(profile, r.items) });
    },

    // Each service's top 10 (see leaving.js), as full items. Respects Type and
    // the services filter of Sort & filter, not Released or Rating, and keeps
    // titles already on your list.
    async topOnServices(entries) {
      const r = await topPicks(needKey(), profile, Array.isArray(entries) ? entries : []);
      const view = { ...cleanView(profile.view), rating: 0, released: 'any' };
      return done({ ...r, items: applyView(annotate(profile, r.items), view, profile, { sort: false }) });
    },

    async search(q) {
      q = clean(q, 200);
      if (!q) return { suggestions: [], people: [], items: [], topic: null };
      const r = await search(needKey(), profile, q);
      return done({
        ...r,
        items: annotate(profile, r.items),
        topic: r.topic && { ...r.topic, items: annotate(profile, r.topic.items) },
      });
    },

    // Everything for the detail screen: the title, where to watch, and cast.
    async title(type, tmdbId) {
      const t = needKey();
      const [items, credits] = await Promise.all([
        detail(t, profile, [{ type, id: tmdbId }]),
        t.credits(type, tmdbId),
      ]);
      if (!items.length) throw fail('TMDB has no such title.', 404);
      return done({ ...annotate(profile, items)[0], cast: credits?.cast ?? [] });
    },

    // Titles that are about the same things as this one (see similar.js).
    async similar(type, tmdbId) {
      const r = await moreLikeThis(needKey(), profile, type, tmdbId);
      return done({ ...r, items: annotate(profile, r.items) });
    },

    // Suggestions tailored to your ratings (see foryou.js).
    async forYou() {
      const r = await forYou(needKey(), profile);
      return done({ ...r, items: annotate(profile, r.items) });
    },

    // An actor (or director) and the titles they're known for.
    async person(id) {
      const t = needKey();
      const p = await t.person(id);
      if (!p) throw fail('TMDB has no such person.', 404);
      const items = await detail(t, profile, p.credits);
      const roles = new Map(p.credits.map((c) => [`${c.type}:${c.id}`, c.character]));
      return done({
        id: p.id, name: p.name, profile: p.profile, dept: p.dept,
        items: annotate(profile, items).map((i) => ({ ...i, role: roles.get(`${i.type}:${i.tmdbId}`) || '' })),
      });
    },

    // Your list: bookmarked, seen, or passed, newest first, with where each
    // one streams now.
    async list(show = 'want') {
      const src = { want: profile.watchlist, maybe: profile.maybe, seen: profile.ratings, passed: profile.passed }[show];
      if (!src) throw fail('Unknown list.');
      const t = needKey();
      const items = (await pool(src.filter((i) => i.tmdbId).reverse(), 8, async (i) => {
        const d = await t.details(i.type, i.tmdbId, profile.region);
        if (!d) return null;
        const item = shape(i.type, d, profile.region);
        return { ...item, services: matchServices(item, profile) };
      })).filter(Boolean);
      return done({ items: annotate(profile, items) });
    },

    // Mark a title: bookmarked (watchlist), seen (with an optional reaction,
    // reasons and note), or passed. Seen and passed rule each other out, and
    // either one takes a title off the watchlist.
    async mark(body) {
      const { list, type, tmdbId } = body;
      if (!LISTS.includes(list) || !['movie', 'tv'].includes(type) || !Number.isInteger(tmdbId)) {
        throw fail('Bad title.');
      }
      const score = Number.isInteger(body.score) && body.score >= -10 && body.score <= 10 ? body.score : null;
      if (body.interest != null && !(Number.isInteger(body.interest) && body.interest >= -10 && body.interest <= 10)) throw fail('Interest goes from -10 to 10.');
      if (body.score != null && score == null) throw fail('Ratings go from -10 to 10.');
      if (list === 'ratings' && !REACTIONS[body.reaction] && score == null) throw fail('Pick how you felt about it.');
      const season = (x) => (x === undefined ? undefined : Number.isInteger(x) && x >= 0 && x < 1000 ? x : (() => { throw fail('Bad season.'); })());
      const through = season(body.through);
      const d = await needKey().details(type, tmdbId, profile.region);
      if (!d) throw fail('TMDB has no such title.', 404);
      const item = {
        imdbId: d.external_ids?.imdb_id || null,
        tmdbId,
        type,
        title: d.title ?? d.name,
        year: Number((d.release_date ?? d.first_air_date ?? '').slice(0, 4)) || null,
        genres: (d.genres ?? []).map((g) => g.name),
        poster: d.poster_path ?? null,
      };
      if (list === 'ratings') {
        // A score (-10 to 10) decides the reaction; without one it's what was sent.
        if (score != null) item.score = score;
        item.reaction = score != null ? reactionOfScore(score) : body.reaction;
        item.reasons = (Array.isArray(body.reasons) ? body.reasons : [])
          .map((r) => clean(r, 40)).filter(Boolean).slice(0, 12);
        item.note = clean(body.note, 300);
      }
      const same = (i) => (i.tmdbId === tmdbId && i.type === type) || (item.imdbId && i.imdbId === item.imdbId);
      if (list === 'watchlist' || list === 'passed') {
        // How much you want it. Marking it again on the same list keeps the number unless a new one is sent.
        const old = profile[list].find(same)?.interest;
        const v = body.interest ?? old;
        if (Number.isInteger(v)) item.interest = v;
        // A pass keeps the reason it was given, if marked again.
        const why = list === 'passed' ? profile.passed.find(same)?.why : null;
        if (WHYS.includes(why)) item.why = why;
      }
      if (list === 'ratings' && type === 'tv') {
        // Which season you're caught up through. Re-rating keeps it; marking
        // a show seen for the first time means all of it, unless you said
        // otherwise (the app asks when the newest season is recent).
        const old = profile.ratings.find(same);
        const t = through ?? (old ? old.through : lastAired(d.seasons)?.n);
        if (Number.isInteger(t)) item.through = t;
        if (Number.isInteger(old?.skipped)) item.skipped = old.skipped;
      }
      profile[list] = [...profile[list].filter((i) => !same(i)), item];
      const drop = DROPS[list];
      for (const l of drop) profile[l] = profile[l].filter((i) => !same(i));
      save();
      queueMark(list, item);
      return done(annotate(profile, [item])[0]);
    },

    // A show's seasons: caught up through `through`, or skip up to `skipped`
    // (null clears either). Stays on Seen, and on any bookmark it's on.
    season({ type, tmdbId, through, skipped }) {
      const r = profile.ratings.find((i) => i.type === type && i.tmdbId === tmdbId);
      if (!r) throw fail('Mark it seen first.');
      for (const [k, v] of [['through', through], ['skipped', skipped]]) {
        if (v === undefined) continue;
        if (v === null) delete r[k];
        else if (Number.isInteger(v) && v >= 0 && v < 1000) r[k] = v;
        else throw fail('Bad season.');
      }
      save();
      if (sync?.signedIn) sync.queue({ kind: 'add', list: REMOTE_OF.ratings, item: r, comment: encodeSeen(r) });
      return { ok: true };
    },

    // New seasons of shows you've seen (and didn't rate below 0), newest
    // first. Shows already bookmarked are left out: they're on your list.
    async newSeasons() {
      if (profile.kind === 'movie') return { items: [] };
      const t = needKey();
      const listed = seenSet([...profile.watchlist, ...profile.maybe, ...profile.passed]);
      const shows = profile.ratings.filter((r) => r.type === 'tv' && r.tmdbId && !((scoreOf(r) ?? 0) < 0) && !isSeen(listed, r));
      let items = (await pool(shows, 8, async (r) => {
        const d = await t.details('tv', r.tmdbId, profile.region);
        if (!d || ONGOING.includes(d.type) || !newSeason(r, d.seasons)) return null;
        const item = shape('tv', d, profile.region);
        return { ...item, services: matchServices(item, profile) };
      })).filter(Boolean).filter((i) => matchesKind(i, profile.kind));
      // Where it streams still applies; release date and rating don't (it's an old show's new season).
      items = applyView(items, { ...cleanView(profile.view), rating: 0, released: 'any' }, profile, { sort: false });
      const out = annotate(profile, items).sort((a, b) => (b.mine.newSeason.date > a.mine.newSeason.date ? 1 : -1));
      return done({ items: out });
    },

    // How much you want a bookmarked or passed title (-10 to 10, null clears it).
    interest({ list, type, tmdbId, interest }) {
      if (list !== 'watchlist' && list !== 'passed') throw fail('Only bookmarks and passes take interest.');
      if (interest !== null && !(Number.isInteger(interest) && interest >= -10 && interest <= 10)) throw fail('Interest goes from -10 to 10.');
      const e = profile[list].find((i) => i.type === type && i.tmdbId === tmdbId);
      if (!e) throw fail(list === 'watchlist' ? 'Bookmark it first.' : 'Pass on it first.');
      if (interest === null) delete e.interest;
      else e.interest = interest;
      save();
      if (sync?.signedIn) sync.queue({ kind: 'add', list: REMOTE_OF[list], item: e, comment: encodeInterest(e) ?? '{}' });
      return { ok: true, interest: e.interest ?? null };
    },

    // Why you said no thanks (one of WHYS, or null to clear it). Saved with the pass.
    why({ type, tmdbId, why }) {
      if (why != null && !WHYS.includes(why)) throw fail('Bad reason.');
      const e = profile.passed.find((i) => i.type === type && i.tmdbId === tmdbId);
      if (!e) throw fail('Pass on it first.');
      if (why == null) delete e.why;
      else e.why = why;
      save();
      if (sync?.signedIn) sync.queue({ kind: 'add', list: REMOTE_OF.passed, item: e, comment: encodeInterest(e) ?? '{}' });
      return { ok: true, why: e.why ?? null };
    },

    unmark({ list, type, tmdbId, imdbId }) {
      if (!LISTS.includes(list)) throw fail('Bad list.');
      const gone = profile[list].filter((i) => (i.tmdbId === tmdbId && i.type === type) || (imdbId && i.imdbId === imdbId));
      profile[list] = profile[list].filter((i) => !gone.includes(i));
      save();
      if (sync?.signedIn) for (const i of gone) if (i.tmdbId) sync.queue({ kind: 'remove', list: REMOTE_OF[list], item: i });
      return { ok: true };
    },

    // Backup: your list and settings, as JSON. The key isn't included.
    exportData: () => JSON.stringify({ app: 'what-to-watch', version: 1, profile }, null, 1),

    importData(text) {
      let data;
      try { data = JSON.parse(text); } catch { throw fail("That file isn't a backup from this app."); }
      if (data?.app !== 'what-to-watch' || !data.profile) throw fail("That file isn't a backup from this app.");
      const p = data.profile;
      Object.assign(profile, defaultProfile(), {
        region: typeof p.region === 'string' ? p.region : 'US',
        services: Array.isArray(p.services) ? p.services : [],
        serviceBrands: Array.isArray(p.serviceBrands) ? p.serviceBrands : [],
        taste: cleanTaste(p.taste),
        ratings: Array.isArray(p.ratings) ? p.ratings : [],
        watchlist: Array.isArray(p.watchlist) ? p.watchlist : [],
        maybe: Array.isArray(p.maybe) ? p.maybe : [],
        passed: Array.isArray(p.passed) ? p.passed : [],
      });
      save();
      return { ratings: profile.ratings.length, watchlist: profile.watchlist.length, maybe: profile.maybe.length, passed: profile.passed.length };
    },

    reset() {
      // Deleting your list deletes it everywhere you're signed in.
      if (sync?.signedIn) {
        for (const l of ['watchlist', 'maybe', 'ratings', 'passed']) {
          for (const i of profile[l]) if (i.tmdbId) sync.queue({ kind: 'remove', list: REMOTE_OF[l], item: i });
        }
      }
      Object.assign(profile, defaultProfile());
      save();
      return { ok: true };
    },

    sync: {
      status: () => ({ available: !!sync, signedIn: !!sync?.signedIn, waiting: !!sync?.waiting, lastSync: sync?.lastSync ?? null, pending: sync?.pendingChanges ?? 0 }),
      startSignIn: (returnUrl) => sync.startSignIn(returnUrl),

      // Finishes sign-in once approved, then merges this device's list with
      // what's already on TMDB: nothing on either side is lost.
      async finishSignIn() {
        if (!(await sync.finishSignIn())) return false;
        const remote = await sync.pull();
        const has = (l, i) => remote[l].some((r) => r.tmdbId === i.tmdbId && r.type === i.type);
        for (const l of ['watchlist', 'maybe', 'ratings', 'passed']) {
          for (const i of profile[l]) if (i.tmdbId && !has(l, i)) queueMark(l, i);
        }
        const remotePrefs = remote.prefs && Object.keys(remote.prefs).length;
        if (!remotePrefs) queuePrefs();
        await sync.flush();
        adopt(await sync.pull());
        return true;
      },

      // Send this device's changes, then take what's on TMDB.
      async now() {
        if (!sync?.signedIn) return false;
        await sync.flush();
        adopt(await sync.pull());
        return true;
      },
      // Just send changes (after a tap), without reloading the lists.
      push: () => (sync?.signedIn ? sync.flush() : Promise.resolve()),
      signOut: () => sync.signOut(),
    },
  };
}

// Storage that never throws: some browsers (private windows, locked-down
// frames) refuse localStorage outright, and then the app runs from memory.
export function safeStorage() {
  try {
    const ls = globalThis.localStorage;
    ls.getItem('wtw.probe');
    return ls;
  } catch {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  }
}

// localStorage-backed store for the browser. The response cache is capped so
// it can't fill the ~5 MB quota; on a quota error it shrinks and tries again.
// `prefix` keeps sample mode's data apart from the real list.
export function browserStore(ls = safeStorage(), prefix = 'wtw.') {
  const k = (name) => prefix + name;
  const read = (name) => { try { return JSON.parse(ls.getItem(k(name))); } catch { return null; } };
  const write = (name, v) => { try { ls.setItem(k(name), JSON.stringify(v)); return true; } catch { return false; } };
  const remove = (name) => { try { ls.removeItem(k(name)); } catch {} };
  const cache = { data: read('cache') ?? {} };
  let timer;
  cache.save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      for (const cap of [400, 150, 40, 0]) {
        const keep = Object.entries(cache.data).sort((a, b) => b[1].t - a[1].t).slice(0, cap);
        cache.data = Object.fromEntries(keep);
        if (write('cache', cache.data)) return;
      }
    }, 500);
  };
  return {
    cache,
    loadProfile: () => read('profile'),
    saveProfile: (p) => {
      if (!write('profile', p)) {
        // Make room by dropping the cache, then retry: the profile matters more.
        remove('cache');
        cache.data = {};
        if (!write('profile', p)) throw fail('Your phone ran out of storage for this app.');
      }
    },
    loadKey: () => { try { return ls.getItem(k('key')); } catch { return null; } },
    loadSync: () => read('sync'),
    saveSync: (v) => write('sync', v),
    saveKey: (key) => { try { ls.setItem(k('key'), key); } catch {} },
    // Small things that stay on this device only (not synced, not in a backup).
    loadLocal: (name) => read(`local.${name}`),
    saveLocal: (name, v) => write(`local.${name}`, v),
    removeLocal: (name) => remove(`local.${name}`),
  };
}
