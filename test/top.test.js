import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserStore } from '../public/lib/api.js';
import { createLeaving, topServices, mergeTops, TOP_SERVICES, TOP_TTL, MAX_PER_MONTH } from '../public/lib/leaving.js';
import { topPicks } from '../public/lib/browse.js';

const NOW = new Date(2026, 11, 8, 12, 0, 0).getTime();
const jsonRes = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
const row = (tmdbId, title) => ({ itemType: 'show', showType: tmdbId.startsWith('tv') ? 'series' : 'movie', id: tmdbId, imdbId: 'tt1', tmdbId, title });
const TOPS = {
  netflix: [row('tv/1', 'A'), row('movie/2', 'B'), row('tv/3', 'C')],
  apple: [row('tv/10', 'Nocturne'), row('tv/1', 'A again'), row('movie/12', 'D')],
  hbo: [],
};

function kit({ key = 'good-key', prefs = { region: 'US', brands: [], services: [] }, ls, status = 200, budget } = {}) {
  const mem = new Map();
  ls ??= { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const store = browserStore(ls);
  if (key) store.saveLocal('leaving.key', key);
  if (budget) store.saveLocal('leaving.budget', budget);
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, q: Object.fromEntries(u.searchParams), key: opts.headers?.['X-API-Key'] });
    if (status !== 200) return jsonRes(status, { message: 'Too many requests' });
    return jsonRes(200, TOPS[u.searchParams.get('service')] ?? []);
  };
  const clock = { t: NOW };
  const leaving = createLeaving({ store, fetchImpl, now: () => clock.t, prefs: () => prefs });
  return { leaving, store, calls, clock, ls };
}

test('TOP: your services map to the five ids the API can rank', () => {
  assert.deepEqual(topServices(['netflix', 'apple tv plus', 'hulu', 'peacock', 'max']),
    { ids: ['netflix', 'apple', 'hbo'], other: ['Hulu', 'Peacock'] });
  assert.deepEqual(topServices(['amazon prime video', 'disney plus', 'paramount plus', 'tubi']),
    { ids: ['prime', 'disney'], other: ['Paramount+', 'Tubi'] });
  assert.deepEqual(topServices(['hulu']), { ids: [], other: ['Hulu'] });
  // None picked: ask all five, nothing to say about the rest.
  assert.deepEqual(topServices([]), { ids: TOP_SERVICES, other: [] });
});

test('TOP: services take turns by rank, each title once, ranks kept', () => {
  const m = mergeTops([
    { id: 'netflix', items: [{ type: 'tv', id: 1 }, { type: 'movie', id: 2 }, { type: 'tv', id: 3 }] },
    { id: 'apple', items: [{ type: 'tv', id: 10 }, { type: 'tv', id: 1 }, { type: 'movie', id: 12 }] },
    { id: 'hbo', items: [] },
  ]);
  assert.deepEqual(m.map((e) => `${e.service}#${e.rank}:${e.type}:${e.id}`), [
    'netflix#1:tv:1', 'apple#1:tv:10', 'netflix#2:movie:2', 'netflix#3:tv:3', 'apple#3:movie:12',
  ]); // apple's #2 is the same show as netflix #1, so it's dropped
  // A movie and a show with the same number are different titles.
  assert.equal(mergeTops([{ id: 'netflix', items: [{ type: 'tv', id: 5 }] }, { id: 'apple', items: [{ type: 'movie', id: 5 }] }]).length, 2);
});

test('TOP: one call per service, then 24 hours from the saved copy', async () => {
  const k = kit();
  const r = await k.leaving.top(['netflix', 'apple']);
  assert.equal(r.state, 'ok');
  assert.deepEqual(k.calls.map((c) => [c.path, c.q.service, c.q.country, c.key]), [
    ['/v4/shows/top', 'netflix', 'us', 'good-key'], ['/v4/shows/top', 'apple', 'us', 'good-key']]);
  assert.equal(k.calls[0].q.showType, undefined); // one call returns movies and shows
  assert.deepEqual(r.lists[1].items[0], { type: 'tv', id: 10 });
  assert.equal(k.store.loadLocal('leaving.top')['us:netflix'].list.length, 3);

  k.clock.t += TOP_TTL - 60 * 1000;
  assert.equal((await k.leaving.top(['netflix', 'apple'])).state, 'ok');
  assert.equal(k.calls.length, 2, 'no second fetch inside 24 hours');
  // Still there after a restart (a new instance over the same storage).
  const again = createLeaving({ store: browserStore(k.ls), fetchImpl: async () => { throw new Error('no fetch'); }, now: () => k.clock.t, prefs: () => ({ region: 'US', brands: [], services: [] }) });
  assert.equal((await again.top(['netflix'])).lists[0].items.length, 3);

  k.clock.t += 2 * 60 * 1000;
  await k.leaving.top(['netflix', 'apple']);
  assert.equal(k.calls.length, 4, 'a day later both are asked again');
  // A service with nothing to list is cached too.
  await k.leaving.top(['hbo']);
  await k.leaving.top(['hbo']);
  assert.equal(k.calls.length, 5);
});

test('TOP: no key, no request', async () => {
  const k = kit({ key: null });
  assert.deepEqual(await k.leaving.top(['netflix']), { state: 'nokey', lists: [] });
  assert.equal(k.calls.length, 0);
  assert.equal(k.store.loadLocal('leaving.budget'), null);
  // Unsupported ids and countries don't ask either.
  const c = kit({ prefs: { region: 'XX', brands: [], services: [] } });
  assert.equal((await c.leaving.top(['netflix'])).state, 'country');
  assert.equal((await kit().leaving.top(['hulu'])).state, 'none');
  assert.equal(c.calls.length, 0);
});

test('TOP: every call counts against the shared monthly budget', async () => {
  const k = kit();
  await k.leaving.top(['netflix', 'apple', 'prime']);
  assert.equal(k.store.loadLocal('leaving.budget').used, 3);
  assert.equal(k.leaving.lookupsLeft(), MAX_PER_MONTH - 3);
  await k.leaving.top(['netflix', 'apple', 'prime']); // saved copies: free
  assert.equal(k.store.loadLocal('leaving.budget').used, 3);

  // At the cap: nothing goes out.
  const full = kit({ budget: { month: '2026-12', used: MAX_PER_MONTH, out: false } });
  assert.deepEqual(await full.leaving.top(['netflix']), { state: 'quota', lists: [] });
  assert.equal(full.calls.length, 0);

  // A 429 marks the month as used up; a failed service is left alone for a few minutes.
  const q = kit({ status: 429 });
  assert.equal((await q.leaving.top(['netflix'])).state, 'quota');
  assert.equal(q.store.loadLocal('leaving.budget').out, true);
  await q.leaving.top(['netflix']);
  assert.equal(q.calls.length, 1);
});

test('TOP: an old copy beats nothing when the lookup fails', async () => {
  const k = kit();
  await k.leaving.top(['netflix']);
  const later = kit({ ls: k.ls, budget: { month: '2026-12', used: MAX_PER_MONTH, out: false } });
  later.clock.t += 2 * TOP_TTL; // the saved copy is a day old, and no lookups are left
  const r = await later.leaving.top(['netflix']);
  assert.equal(later.calls.length, 0);
  assert.equal(r.state, 'ok');
  assert.equal(r.lists[0].items.length, 3);
});

test('TOP: titles come back in service order, kept even when already marked, only Type applies', async () => {
  const det = (id, name, type) => ({ id, title: name, name, release_date: '2020-05-01', first_air_date: '2020-05-01', genres: [], vote_average: 7, vote_count: 100, poster_path: '/p.jpg', external_ids: {},
    ...(type === 'tv' ? { type: 'Scripted' } : {}), 'watch/providers': { results: { US: { flatrate: [{ provider_id: 350, provider_name: 'Apple TV', logo_path: '/a.jpg' }], link: 'x' } } } });
  const tmdb = { details: async (type, id) => (id === 99 ? null : det(id, `T${id}`, type)) };
  const profile = { region: 'US', kind: 'all', services: [350], serviceBrands: ['apple tv'], ratings: [{ type: 'tv', tmdbId: 10, rating: 5 }], watchlist: [], maybe: [], passed: [{ type: 'movie', tmdbId: 2 }] };
  const entries = [{ type: 'tv', id: 10, rank: 1, service: 'apple' }, { type: 'movie', id: 2, rank: 2, service: 'netflix' }, { type: 'movie', id: 99, rank: 3, service: 'hbo' }];
  const r = await topPicks(tmdb, profile, entries);
  assert.deepEqual(r.items.map((i) => [i.type, i.tmdbId, i.top.rank, i.top.service]), [['tv', 10, 1, 'apple'], ['movie', 2, 2, 'netflix']]);
  const movies = await topPicks(tmdb, { ...profile, kind: 'movie' }, entries);
  assert.deepEqual(movies.items.map((i) => i.tmdbId), [2]);
});
