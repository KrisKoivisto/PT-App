import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApi, browserStore } from '../public/lib/api.js';
import { matchCategories, CATEGORIES } from '../public/lib/browse.js';
import { demoFetch } from '../public/lib/demo.js';
import { reasonsFor, kindOf } from '../public/lib/reasons.js';
import { SORTS, discoverParams, applyView, cleanView, describeView, activeFilters, openView, defaultView, unionItems, comingSoonParams, COMING_DAYS } from '../public/lib/filters.js';
import { createServer } from '../server.js';
import { encodeSeen, decodeSeen, encodeInterest, decodeInterest } from '../public/lib/sync.js';
import { createTmdb } from '../public/lib/tmdb.js';
import { scoreOf, whenOf, WHEN } from '../public/lib/mine.js';
import { newTag, kindLabel } from '../public/lib/titles.js';
import { forYou } from '../public/lib/foryou.js';
import { lastAired, assumedThrough, newSeason, isRecent } from '../public/lib/seasons.js';
import { createLeaving, MAX_PAGES, MAX_PER_MONTH, dateOf, pickLinks, safeLink, linkForService, LINKS_MAX } from '../public/lib/leaving.js';
import { isOldHome, isEmpty, NEW_HOME } from '../public/lib/move.js';

// --- fake TMDB ------------------------------------------------------------------
const NETFLIX = { provider_id: 8, provider_name: 'Netflix', logo_path: '/n.jpg' };
const HULU = { provider_id: 15, provider_name: 'Hulu', logo_path: '/h.jpg' };
const detail = (id, name, imdb, flatrate, extra = {}) => ({
  id, title: name, name, release_date: '2020-05-01', overview: 'o', genres: [{ name: 'Documentary' }, { name: 'Crime' }],
  runtime: 100, vote_average: 8, vote_count: 500, poster_path: `/p${id}.jpg`, backdrop_path: `/b${id}.jpg`,
  external_ids: { imdb_id: imdb },
  'watch/providers': { results: { US: { flatrate, rent: [HULU], link: 'https://tmdb/watch' } } }, ...extra,
});
const DB = {
  '/configuration': (u) => (u.searchParams.get('api_key') === 'bad' ? 401 : { images: {} }),
  '/movie/1': detail(1, 'Vault Job', 'tt1', [NETFLIX]),
  '/movie/2': detail(2, 'Con Man', 'tt2', [HULU]),
  '/tv/3': detail(3, 'Cold Trail', 'tt3', [NETFLIX], { number_of_seasons: 2, runtime: undefined }),
  '/movie/4': detail(4, 'Nowhere Doc', 'tt4', []),
  '/movie/807': detail(807, 'Se7en', 'tt0114369', [NETFLIX]),
  '/movie/1/credits': { cast: [{ id: 90, name: 'Ann Lee', character: 'Self', profile_path: '/a.jpg' }, ...Array.from({ length: 30 }, (_, i) => ({ id: 100 + i, name: `Extra ${i}`, character: '' }))] },
  '/tv/3/aggregate_credits': { cast: [{ id: 91, name: 'Bo Ray', roles: [{ character: 'Host' }], profile_path: null }] },
  '/person/90': { id: 90, name: 'Ann Lee', profile_path: '/a.jpg', known_for_department: 'Acting', combined_credits: { cast: [
    { id: 1, media_type: 'movie', character: 'Self', popularity: 5, vote_count: 900 },
    { id: 3, media_type: 'tv', character: 'Host', popularity: 9, vote_count: 400, episode_count: 12 },
    { id: 77, media_type: 'tv', character: 'Herself', popularity: 50, vote_count: 5000, genre_ids: [10767], episode_count: 9 }, // talk show
    { id: 78, media_type: 'tv', character: 'Herself (voice)', popularity: 90, vote_count: 9000, episode_count: 1 }, // one-off cameo
    { id: 1, media_type: 'movie', character: 'dup', popularity: 1, vote_count: 900 },
  ] } },
  '/search/multi': (u) => ({ results: u.searchParams.get('query') === 'ann lee'
    ? [{ id: 90, media_type: 'person', name: 'Ann Lee', profile_path: '/a.jpg', known_for_department: 'Acting', known_for: [{ id: 1, media_type: 'movie' }] }]
    : u.searchParams.get('query') === 'se7en' ? [{ id: 807, media_type: 'movie', title: 'Se7en', vote_count: 20000 }, { id: 2, media_type: 'movie', title: 'The Making of Se7en', vote_count: 5 }]
    : [{ id: 1, media_type: 'movie' }, { id: 3, media_type: 'tv' }] }),
  '/search/person': (u) => ({ results: u.searchParams.get('query') === 'ann lee'
    ? [{ id: 90, name: 'Ann Lee', profile_path: '/a.jpg', known_for_department: 'Acting' }] : [] }),
  '/person/90/combined_credits': { cast: [
    { id: 1, media_type: 'movie', title: 'Vault Job', overview: 'A crew plans to crack a bank vault.', vote_count: 900 },
    { id: 55, media_type: 'movie', title: 'Tiny Vault', overview: 'An obscure old vault short.', vote_count: 2, release_date: '1999-01-01' },
    { id: 3, media_type: 'tv', name: 'Cold Trail', overview: 'Two detectives reopen a cold case.', vote_count: 400, episode_count: 12 },
    { id: 77, media_type: 'tv', name: 'Late Night', overview: 'Ann tells a vault joke.', vote_count: 5000, genre_ids: [10767], episode_count: 9 },
  ] },
  '/search/keyword': (u) => ({ results: {
    nurse: [{ id: 500, name: 'nurse' }, { id: 502, name: 'nursery' }],
    killed: [{ id: 9, name: 'killer' }],
    murder: [{ id: 9826, name: 'murder' }, { id: 386821, name: 'murders' }],
    patient: [{ id: 501, name: 'patient' }],
  }[u.searchParams.get('query')] ?? [] }),
  '/genre/movie/list': { genres: [{ id: 80, name: 'Crime' }, { id: 53, name: 'Thriller' }, { id: 9648, name: 'Mystery' }] },
  '/genre/tv/list': { genres: [{ id: 80, name: 'Crime' }, { id: 9648, name: 'Mystery' }] },
  // Topic keywords (500 nurse, 501 patient, 9826 murder): only Con Man is
  // tagged nurse + patient, and nothing has all three.
  '/discover/movie': (u) => {
    const kw = u.searchParams.get('with_keywords') ?? '';
    if (/\b(500|501|9826)\b/.test(kw)) return { total_pages: 1, results: kw === '500,501' ? [{ id: 2, popularity: 5 }] : [] };
    return { total_pages: 3, results: [{ id: 1, popularity: 50 }, { id: 2, popularity: 10 }] };
  },
  '/discover/tv': (u) => (/\b(500|501|9826)\b/.test(u.searchParams.get('with_keywords') ?? '')
    ? { total_pages: 0, results: [] }
    : { total_pages: 1, results: [{ id: 3, popularity: 80 }] }),
  '/watch/providers/movie': { results: [{ ...NETFLIX, display_priorities: { US: 1 } }] },
  '/watch/providers/tv': { results: [{ ...HULU, display_priorities: { US: 2 } }] },
};

const calls = [];
const memStore = (key) => {
  // Tests start with no sort or filter on; the app's own default is tested on its own.
  const saved = { key, profile: { newDefaults: true, view: openView() } };
  return {
    saved, cache: { data: {} },
    loadProfile: () => saved.profile, saveProfile: (p) => { saved.profile = structuredClone(p); },
    loadKey: () => saved.key, saveKey: (k) => { saved.key = k; },
  };
};

async function setup(key = 'k', builtInKey = null) {
  const mock = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    calls.push(u);
    let hit = DB[u.pathname];
    if (typeof hit === 'function') hit = hit(u);
    const code = typeof hit === 'number' ? hit : hit ? 200 : 404;
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(code === 200 ? hit : { status_code: 34 }));
  });
  await new Promise((r) => mock.listen(0, r));
  const store = memStore(key);
  const api = createApi({ store, base: `http://127.0.0.1:${mock.address().port}`, builtInKey });
  return { api, store, base: `http://127.0.0.1:${mock.address().port}`, close: () => mock.close() };
}

// --- finding where to watch ----------------------------------------------------------
test('a title shows where it streams, rent/buy, and top-billed cast', async () => {
  const { api, close } = await setup();
  try {
    api.settings({ services: [8] });
    const t = await api.title('movie', 1);
    assert.equal(t.title, 'Vault Job');
    assert.deepEqual(t.stream.map((p) => p.name), ['Netflix']);
    assert.deepEqual(t.services.map((p) => p.name), ['Netflix'], 'marked as one of yours');
    assert.deepEqual(t.rentBuy.map((p) => p.name), ['Hulu']);
    assert.equal(t.backdrop, '/b1.jpg');
    assert.equal(t.cast.length, 16, 'cast trimmed before caching');
    assert.deepEqual(t.cast[0], { id: 90, name: 'Ann Lee', character: 'Self', profile: '/a.jpg' });

    const show = await api.title('tv', 3);
    assert.deepEqual(show.cast[0], { id: 91, name: 'Bo Ray', character: 'Host', profile: null });
    assert.equal(show.seasons, 2);
  } finally { close(); }
});

test('an actor page lists what they are known for, minus guest spots and repeats', async () => {
  const { api, close } = await setup();
  try {
    const p = await api.person(90);
    assert.equal(p.name, 'Ann Lee');
    // Best known (most votes) first; talk shows and one-episode cameos dropped
    assert.deepEqual(p.items.map((i) => [i.title, i.role]), [['Vault Job', 'Self'], ['Cold Trail', 'Host']]);
  } finally { close(); }
});

test('categories: genres by name, keywords for true crime, movies and shows mixed', async () => {
  const { api, close } = await setup();
  try {
    const { categories, subs } = api.categories();
    assert.equal(categories[0].name, 'True crime');
    assert.ok(subs['true-crime'].some((c) => c.name === 'Heists & robberies'));
    assert.ok(subs.horror.some((c) => c.name === 'Haunted houses'));
    assert.equal(subs.standup, undefined, 'stand-up has no subcategories');

    calls.length = 0;
    let r = await api.browse({ category: 'true-crime' });
    for (const u of calls.filter((x) => x.pathname.startsWith('/discover/'))) {
      assert.equal(u.searchParams.get('with_keywords'), '33722');
      assert.equal(u.searchParams.get('with_watch_providers'), null, 'any service by default');
      assert.equal(u.searchParams.get('with_watch_monetization_types'), 'flatrate|free|ads|rent|buy', 'but only things you can watch here');
      assert.equal(u.searchParams.get('watch_region'), 'US');
    }
    assert.deepEqual(r.items.map((i) => i.title), ['Cold Trail', 'Vault Job', 'Con Man']);
    assert.equal(r.totalPages, 3);

    calls.length = 0;
    await api.browse({ category: 'thriller' });
    assert.equal(calls.find((x) => x.pathname === '/discover/movie').searchParams.get('with_genres'), '53|9648');

    calls.length = 0;
    await api.browse({ category: 'horror' });
    assert.ok(!calls.some((x) => x.pathname === '/discover/tv'), 'no TV horror genre, so only movies');

    // Only my services passes them to TMDB; seen titles drop out
    api.settings({ services: [8, 15] });
    await api.mark({ list: 'ratings', type: 'movie', tmdbId: 1, reaction: 'love' });
    calls.length = 0;
    api.settings({ view: { where: 'mine' } });
    r = await api.browse({ category: 'crime' });
    const d = calls.find((x) => x.pathname === '/discover/tv');
    assert.equal(d.searchParams.get('with_watch_providers'), '8|15');
    assert.equal(d.searchParams.get('watch_region'), 'US');
    assert.ok(!r.items.some((i) => i.tmdbId === 1));

    await assert.rejects(api.browse({ category: 'nope' }), /Unknown category/);
  } finally { close(); }
});

test('true crime subcategory: true crime AND each topic, plus true-story crime and docs', async () => {
  const { api, close } = await setup();
  try {
    calls.length = 0;
    const r = await api.browse({ category: 'true-crime', sub: 'heist' });
    assert.equal(r.sub, 'Heists & robberies');
    const disc = calls.filter((u) => u.pathname === '/discover/movie').map((u) => [u.searchParams.get('with_keywords'), u.searchParams.get('with_genres')]);
    assert.equal(disc.length, 9);
    assert.deepEqual(disc.find(([k]) => k === '33722,10051'), ['33722,10051', null]);
    assert.deepEqual(disc.find(([k]) => k === '9672,10051'), ['9672,10051', '80']);
    assert.deepEqual(disc.find(([, g]) => g === '99'), ['10051|191845|15363|642', '99']);
    assert.deepEqual(r.items.map((i) => i.tmdbId), [3, 1, 2], 'each title once');
    await assert.rejects(api.browse({ category: 'true-crime', sub: 'nope' }), /Unknown subcategory/);
  } finally { close(); }
});

test('search: titles, people with photos, plot words as topics, category shortcuts', async () => {
  const { api, close } = await setup();
  try {
    let r = await api.search('ann lee');
    assert.deepEqual(r.people, [{ id: 90, name: 'Ann Lee', profile: '/a.jpg', dept: 'Acting' }]);
    assert.deepEqual(r.items.map((i) => i.title), ['Vault Job']);

    calls.length = 0;
    r = await api.search('nurse who killed patients');
    const tried = calls.filter((u) => u.pathname === '/discover/movie').map((u) => u.searchParams.get('with_keywords'));
    assert.deepEqual(tried, ['500,9826,501', '500,9826', '500,501', '9826,501']);
    // "killed" maps to the murder tag and "patients" to patient. No title has
    // all three, so it falls back to the best pair; "nursery" never matches.
    assert.equal(r.topic.label, 'nurse + patient');
    assert.deepEqual(r.topic.items.map((i) => i.title), ['Con Man']);

    assert.deepEqual((await api.search('  ')).items, []);
    assert.deepEqual(matchCategories('that bank heist doc').map((s) => s.label), ['Documentary', 'True crime › Heists & robberies', 'Crime › Heists']);
    assert.deepEqual(matchCategories("lover's quarrel").map((s) => s.label), ['True crime › Love gone wrong']);
    assert.deepEqual(matchCategories('con man').map((s) => s.label), ['True crime › Con artists & scams']);
    assert.deepEqual(matchCategories('the staircase'), []);
  } finally { close(); }
});

// --- your list ---------------------------------------------------------------------
test('one-tap marks: seen, bookmark, pass, and how they replace each other', async () => {
  const { api, store, close } = await setup();
  try {
    api.settings({ services: [8] });
    let m = (await api.mark({ list: 'watchlist', type: 'tv', tmdbId: 3 })).mine;
    assert.deepEqual([m.want, m.reaction, m.passed], [true, null, false]);
    await api.mark({ list: 'watchlist', type: 'movie', tmdbId: 4 });
    const list = (await api.list('want')).items;
    assert.deepEqual(list.map((i) => [i.title, i.services.length]), [['Nowhere Doc', 0], ['Cold Trail', 1]], 'newest first, with your services');

    // Seen it: one tap, no rating needed; takes it off the bookmarks
    m = (await api.mark({ list: 'ratings', type: 'tv', tmdbId: 3, reaction: 'seen' })).mine;
    assert.deepEqual([m.reaction, m.want, m.passed], ['seen', false, false]);
    assert.deepEqual(api.status().counts, { want: 1, maybe: 0, seen: 1, passed: 0 });

    // How was it (optional) with reasons; replaces, never duplicates
    m = (await api.mark({ list: 'ratings', type: 'tv', tmdbId: 3, reaction: 'love', reasons: ['Gripping case', ' ', 5], note: ' wow ' })).mine;
    assert.deepEqual(m, { reaction: 'love', reasons: ['Gripping case'], note: 'wow', score: 8, scored: false, through: null, skipped: null, newSeason: null, want: false, maybe: false, passed: false, interest: null, why: null });
    assert.equal(store.saved.profile.ratings.length, 1);

    // Pass undoes seen and bookmark; bookmarking undoes pass
    m = (await api.mark({ list: 'passed', type: 'tv', tmdbId: 3 })).mine;
    assert.deepEqual([m.reaction, m.want, m.passed], [null, false, true]);
    m = (await api.mark({ list: 'passed', type: 'movie', tmdbId: 4 })).mine;
    assert.deepEqual([m.want, m.passed], [false, true]);
    assert.deepEqual(api.status().counts, { want: 0, maybe: 0, seen: 0, passed: 2 });
    assert.deepEqual((await api.list('passed')).items.map((i) => i.title), ['Nowhere Doc', 'Cold Trail']);
    m = (await api.mark({ list: 'watchlist', type: 'movie', tmdbId: 4 })).mine;
    assert.deepEqual([m.want, m.passed], [true, false]);

    api.unmark({ list: 'passed', type: 'tv', tmdbId: 3 });
    assert.deepEqual(api.status().counts, { want: 1, maybe: 0, seen: 0, passed: 0 });

    await assert.rejects(api.mark({ list: 'ratings', type: 'movie', tmdbId: 1 }), /how you felt/);
    await assert.rejects(api.mark({ list: 'ratings', type: 'movie', tmdbId: 12345, reaction: 'seen' }), /no such title/);
    await assert.rejects(api.mark({ list: 'nope', type: 'movie', tmdbId: 1 }), /Bad title/);
    await assert.rejects(api.list('nope'), /Unknown list/);
  } finally { close(); }
});

test('seen and passed titles drop out of categories, but not search', async () => {
  const { api, close } = await setup();
  try {
    await api.mark({ list: 'ratings', type: 'movie', tmdbId: 1, reaction: 'seen' });
    await api.mark({ list: 'passed', type: 'tv', tmdbId: 3 });
    const r = await api.browse({ category: 'true-crime' });
    assert.deepEqual(r.items.map((i) => i.title), ['Con Man']);
    const s = await api.search('vault');
    assert.ok(s.items.some((i) => i.title === 'Vault Job' && i.mine.reaction === 'seen'));
  } finally { close(); }
});

test('Gotta watch and Later: one or the other, and seen or passed clears both', async () => {
  const { api, close } = await setup();
  try {
    let m = (await api.mark({ list: 'maybe', type: 'movie', tmdbId: 1 })).mine;
    assert.deepEqual([m.want, m.maybe], [false, true]);
    assert.deepEqual((await api.list('maybe')).items.map((i) => i.title), ['Vault Job']);
    m = (await api.mark({ list: 'watchlist', type: 'movie', tmdbId: 1 })).mine;
    assert.deepEqual([m.want, m.maybe], [true, false], 'Gotta watch replaces Maybe');
    m = (await api.mark({ list: 'maybe', type: 'movie', tmdbId: 1 })).mine;
    assert.deepEqual([m.want, m.maybe], [false, true], 'and the other way round');
    m = (await api.mark({ list: 'ratings', type: 'movie', tmdbId: 1, reaction: 'seen' })).mine;
    assert.deepEqual([m.reaction, m.want, m.maybe], ['seen', false, false], 'seeing it clears both');
    await api.mark({ list: 'maybe', type: 'tv', tmdbId: 3 });
    m = (await api.mark({ list: 'passed', type: 'tv', tmdbId: 3 })).mine;
    assert.deepEqual([m.maybe, m.passed], [false, true], 'passing clears Maybe');
    assert.deepEqual(api.status().counts, { want: 0, maybe: 0, seen: 1, passed: 1 });

    // Later titles stay in categories, marked, so the app can move them to the bottom
    await api.mark({ list: 'maybe', type: 'movie', tmdbId: 2 });
    const r = await api.browse({ category: 'true-crime' });
    assert.equal(r.items.find((i) => i.tmdbId === 2)?.mine.maybe, true);
    await api.mark({ list: 'watchlist', type: 'movie', tmdbId: 2 });
    assert.ok(!(await api.browse({ category: 'true-crime' })).items.some((i) => i.tmdbId === 2), 'a bookmark still drops out');
  } finally { close(); }
});

test('lists saved by older versions still count as seen', () => {
  const store = memStore('k');
  store.saved.profile = { ratings: [{ tmdbId: 1, type: 'movie', rating: 9 }, { tmdbId: 2, type: 'movie', rating: 6 }], watchlist: [] };
  const api = createApi({ store, base: 'http://127.0.0.1:1' });
  assert.deepEqual(api.status().counts, { want: 0, maybe: 0, seen: 2, passed: 0 });
});

test('pull-to-refresh forgets saved list answers but keeps title details', () => {
  const store = memStore('k');
  const api = createApi({ store, base: 'http://127.0.0.1:1' });
  const hit = { t: Date.now(), v: {} };
  store.cache.data = {
    '/discover/movie?page=1': hit, '/search/multi?query=heat': hit, '/movie/603/recommendations?page=1': hit,
    '/movie/603?append=x': hit, '/genre/movie/list?': hit, '/watch/providers/movie?': hit,
  };
  api.refreshLists();
  assert.deepEqual(Object.keys(store.cache.data).sort(), ['/genre/movie/list?', '/movie/603?append=x', '/watch/providers/movie?']);
});

test('built-in key works with nothing saved, so no setup is needed', async () => {
  const { api, store, close } = await setup(null, 'built-in');
  try {
    assert.deepEqual([api.status().hasKey, api.status().ownKey], [true, false]);
    assert.equal((await api.title('movie', 1)).title, 'Vault Job');
    assert.equal(calls.at(-1).searchParams.get('api_key'), 'built-in');
    await api.setKey('mine');
    assert.equal(store.saved.key, 'mine');
    assert.equal(api.status().ownKey, true);
    await api.title('movie', 2);
    assert.equal(calls.at(-1).searchParams.get('api_key'), 'mine', 'a pasted key wins');
  } finally { close(); }
});

test('key check, backup and restore', async () => {
  const { api, store, close } = await setup(null);
  try {
    assert.equal(api.status().hasKey, false);
    await assert.rejects(api.search('x'), /TMDB key/);
    await assert.rejects(api.setKey('bad'), /rejected/);
    assert.equal(store.saved.key, null);
    await api.setKey('  good  ');
    assert.equal(store.saved.key, 'good');
    await api.mark({ list: 'ratings', type: 'movie', tmdbId: 1, reaction: 'like', reasons: ['Bingeable'] });

    const backup = api.exportData();
    assert.ok(!backup.includes('good'), 'the key stays out of backups');
    api.reset();
    assert.equal(api.status().counts.seen, 0);
    assert.deepEqual(api.importData(backup), { ratings: 1, watchlist: 0, maybe: 0, passed: 0 });
    assert.equal(store.saved.profile.ratings[0].reasons[0], 'Bingeable');
    assert.throws(() => api.importData('{"hello":1}'), /backup/);
  } finally { close(); }
});

test('moving: the old address copies, a fresh new one pastes the same list', async () => {
  assert.equal(isOldHome('kriskoivisto.github.io'), true);
  assert.equal(isOldHome(new URL(NEW_HOME).hostname), false);
  const { api: old, close } = await setup();
  try {
    await old.mark({ list: 'ratings', type: 'movie', tmdbId: 1, reaction: 'like', reasons: ['Bingeable'], note: 'again' });
    await old.mark({ list: 'watchlist', type: 'tv', tmdbId: 3 });
    old.settings({ region: 'GB', services: [8] });
    const copied = old.exportData();
    // The new address starts with its own, empty storage.
    const fresh = createApi({ store: memStore(null), builtInKey: 'k' });
    assert.equal(isEmpty(fresh.status().counts), true);
    assert.deepEqual(fresh.importData(copied), { ratings: 1, watchlist: 1, maybe: 0, passed: 0 });
    assert.equal(isEmpty(fresh.status().counts), false);
    assert.equal(fresh.status().region, 'GB');
    assert.deepEqual(fresh.status().services, [8]);
    assert.deepEqual(JSON.parse(fresh.exportData()).profile.ratings, JSON.parse(copied).profile.ratings);
    assert.throws(() => fresh.importData('hello'), /backup/);
  } finally { close(); }
});

test('browser store: your list wins over the cache when storage is full', () => {
  const data = new Map();
  const ls = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      const used = [...data].reduce((n, [key, val]) => n + (key === k ? 0 : val.length), 0);
      if (used + v.length > 1000) throw new Error('QuotaExceededError');
      data.set(k, v);
    },
    removeItem: (k) => data.delete(k),
  };
  ls.setItem('wtw.cache', JSON.stringify({ x: { t: 1, v: 'y'.repeat(900) } }));
  const store = browserStore(ls);
  store.saveProfile({ ratings: ['z'.repeat(300)] });
  assert.ok(data.get('wtw.profile'));
  assert.equal(data.get('wtw.cache'), undefined);
  assert.throws(() => store.saveProfile({ ratings: ['z'.repeat(2000)] }), /storage/);
});

// --- the rest -------------------------------------------------------------------------
test('reasons fit the kind of title', () => {
  const tc = { genres: ['Documentary', 'Crime'] };
  assert.equal(kindOf(tc), 'truecrime');
  assert.ok(reasonsFor(tc, 'love').includes('Gripping case'));
  assert.ok(reasonsFor(tc, 'dislike').includes('Too graphic'));
  assert.equal(reasonsFor(tc, 'dislike').at(-1), "Didn't finish");
  assert.equal(kindOf({ genres: ['Comedy'] }), 'comedy');
  assert.equal(kindOf({ genres: ['Comedy', 'Romance'] }), 'romance');
  assert.equal(kindOf({ genres: ['Crime', 'Drama'] }), 'crime');
  assert.equal(kindOf({ genres: ['Sci-Fi & Fantasy', 'Drama'] }), 'spectacle');
  assert.equal(kindOf({ genres: ['Animation', 'Comedy'] }), 'family');
  assert.equal(kindOf({ genres: [] }), 'drama');
  // An old pick from another list still shows so it can be turned off
  assert.ok(reasonsFor({ genres: ['Comedy'] }, 'like', ['Story']).includes('Story'));
});

test('sample mode works end to end with no network', async () => {
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  api.settings({ services: [8, 15] });

  let r = await api.search('bank heist');
  assert.deepEqual(r.suggestions.map((x) => x.label), ['True crime › Heists & robberies', 'Crime › Heists']);
  assert.deepEqual(r.items.map((i) => i.title), ['Heist Week']);

  r = await api.browse({ category: 'true-crime', sub: 'heist' });
  assert.deepEqual(r.items.map((i) => i.title), ['The Vault Under Fifth Street', 'Heist Week', 'Getaway Driver']);
  assert.deepEqual(r.items[0].services.map((p) => p.name), ['Netflix']);

  const t = await api.title('tv', 102);
  assert.ok(t.cast.length >= 2 && t.cast[0].profile.startsWith('data:'));
  const p = await api.person(t.cast[0].id);
  assert.ok(p.items.some((i) => i.tmdbId === 102));

  r = await api.search('castellano');
  assert.deepEqual(r.people.map((x) => x.name), ['Ray Castellano']);
});

test('Movies / Shows / Limited series toggle', async () => {
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  const titles = async (kind) => {
    api.settings({ kind });
    return (await api.browse({ category: 'true-crime' })).items.map((i) => `${i.type}:${i.tvType ?? '-'}`);
  };
  assert.ok((await titles('all')).some((t) => t.startsWith('movie')) && (await titles('all')).some((t) => t.startsWith('tv')));
  assert.ok((await titles('movie')).every((t) => t.startsWith('movie')));
  assert.deepEqual([...new Set(await titles('limited'))], ['tv:Miniseries']);
  const shows = await titles('show');
  assert.ok(shows.length && shows.every((t) => t.startsWith('tv') && t !== 'tv:Miniseries'));
  assert.equal(api.status().kind, 'show');

  // Search keeps to the toggle too, and says how many it hid
  api.settings({ kind: 'movie' });
  const r = await api.search('heist');
  assert.ok(r.items.every((i) => i.type === 'movie'));
  assert.equal(r.hiddenByKind, 1, 'Heist Week is a show');
  api.settings({ kind: 'nonsense' });
  assert.equal(api.status().kind, 'movie', 'ignores unknown kinds');
});

test('more like this: shared story tags, best first, nothing vague, nothing you marked', async () => {
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  let r = await api.similar('movie', 101); // The Vault Under Fifth Street: true crime, heist, bank heist
  assert.equal(r.title, 'The Vault Under Fifth Street');
  assert.equal(r.items[0].title, 'Heist Week');
  assert.deepEqual(r.items[0].because.sort(), ['heist', 'true crime']);
  assert.ok(!r.items.some((i) => ['Laugh Track', 'The Last Laugh Tour', 'Small Town Secrets'].includes(i.title)), 'no unrelated titles');
  assert.ok(r.items.every((i) => i.because.length >= 2), 'every match shares at least two story tags');

  await api.mark({ list: 'passed', type: 'tv', tmdbId: 112 });
  r = await api.similar('movie', 101);
  assert.ok(!r.items.some((i) => i.title === 'Heist Week'), 'marked titles are left out');

  api.settings({ kind: 'movie' });
  r = await api.similar('tv', 102);
  assert.ok(r.items.every((i) => i.type === 'movie'));
});

test('sort and filter become the right TMDB queries for categories', async () => {
  const { api, close } = await setup();
  try {
    const now = new Date('2026-10-31T12:00:00Z');
    const profile = { region: 'US', services: [8], serviceBrands: ['netflix'] };
    let p = discoverParams(cleanView({ ...openView(), sort: 'top', rating: 7, released: 'five' }), 'movie', profile, now);
    assert.deepEqual(p, {
      sort_by: 'vote_average.desc', 'vote_count.gte': 200, 'vote_average.gte': 7,
      'primary_release_date.gte': '2021-10-31', 'primary_release_date.lte': '2026-10-31',
      watch_region: 'US', with_watch_monetization_types: 'flatrate|free|ads|rent|buy',
    });
    p = discoverParams(cleanView({ ...openView(), sort: 'newest', where: 'pick', picks: [{ id: 8, name: 'Netflix' }, { id: 1899, name: 'HBO Max' }] }), 'tv', profile, now);
    assert.equal(p.sort_by, 'first_air_date.desc');
    assert.equal(p['first_air_date.lte'], '2026-10-31', 'nothing that is not out yet');
    assert.equal(p.with_watch_providers, '8|1899');
    p = discoverParams(cleanView({ ...openView(), released: 'year' }), 'tv', profile, now);
    assert.deepEqual([p['air_date.gte'], p['air_date.lte'], p['first_air_date.gte']], ['2025-10-31', '2026-10-31', undefined], 'shows: any episode in the past year');
    p = discoverParams(cleanView({ ...openView(), sort: 'oldest', released: 'classic' }), 'tv', profile, now);
    assert.deepEqual([p.sort_by, p['first_air_date.lte'], p['first_air_date.gte']], ['first_air_date.asc', '1999-12-31', undefined]);

    // Movies and shows from separate calls merge in the chosen order
    api.settings({ view: { ...openView(), sort: 'top' } });
    calls.length = 0;
    const r = await api.browse({ category: 'true-crime' });
    assert.ok(calls.filter((u) => u.pathname.startsWith('/discover/')).every((u) => u.searchParams.get('sort_by') === 'vote_average.desc'));
    assert.equal(r.items.length, 3);
    assert.equal(api.status().view.sort, 'top');
    api.settings({ view: { sort: 'loudest', rating: 9.5, where: 'nowhere' } });
    assert.deepEqual(api.status().view, cleanView({}), 'junk falls back to defaults');
  } finally { close(); }
});

test('filters apply to search results; sorting only when you pick one', () => {
  const now = new Date('2026-10-31T12:00:00Z');
  const item = (title, extra) => ({ title, stream: [], free: [], voteAverage: 7, voteCount: 100, popularity: 1, releaseDate: '2020-01-01', ...extra });
  const items = [
    item('Old Netflix', { stream: [{ id: 1796, name: 'Netflix Standard with Ads' }], releaseDate: '1995-05-05', voteAverage: 8.4, popularity: 5 }),
    item('New Hulu', { stream: [{ id: 15, name: 'Hulu' }], releaseDate: '2026-01-01', voteAverage: 6.1, popularity: 50 }),
    item('Rated by three', { stream: [{ id: 8, name: 'Netflix' }], voteAverage: 9.9, voteCount: 3, popularity: 9 }),
  ];
  const profile = { services: [8], serviceBrands: ['netflix'] };
  const titles = (v, opts) => applyView(items, cleanView({ ...openView(), ...v }), profile, { now, ...opts }).map((i) => i.title);

  assert.deepEqual(titles({ where: 'mine' }, { sort: false }), ['Old Netflix', 'Rated by three'], 'ad tier counts as Netflix');
  assert.deepEqual(titles({ rating: 7 }), ['Old Netflix'], 'a 9.9 from three votes is not a 7+');
  assert.deepEqual(titles({ released: 'year' }), ['New Hulu']);
  assert.deepEqual(titles({ released: 'classic' }), ['Old Netflix']);
  assert.deepEqual(titles({ sort: 'newest' }), ['New Hulu', 'Rated by three', 'Old Netflix']);
  assert.deepEqual(titles({ sort: 'oldest' }), ['Old Netflix', 'Rated by three', 'New Hulu']);
  assert.deepEqual(titles({ sort: 'top' }), ['Rated by three', 'Old Netflix', 'New Hulu']);
  assert.deepEqual(titles({ sort: 'popular' }), ['New Hulu', 'Rated by three', 'Old Netflix']);

  const v = cleanView({ ...openView(), sort: 'top', where: 'pick', picks: [{ id: 8, name: 'Netflix' }], rating: 7, released: 'five' });
  assert.equal(describeView(v, (p) => p.brand === 'netflix' ? 'Netflix' : p.brand), 'Top rated · Netflix · 7+ rating · Last 5 years');
  assert.equal(activeFilters(v), 4);
  assert.equal(activeFilters(cleanView(openView())), 0);

  // Shows count as recent by their latest episode (Dateline since 1992 is in the past year).
  const shows = [
    item('Dateline', { type: 'tv', releaseDate: '1992-03-31', lastAirDate: '2026-10-30' }),
    item('Ended show', { type: 'tv', releaseDate: '2018-01-01', lastAirDate: '2019-01-01' }),
  ];
  const showTitles = (released) => applyView(shows, cleanView({ ...openView(), released }), profile, { now }).map((i) => i.title);
  assert.deepEqual(showTitles('year'), ['Dateline']);
  assert.deepEqual(showTitles('classic'), ['Dateline'], 'before 2000 still goes by when it started');
});

test('every category but stand-up has subcategories, queried as genre AND topic', async () => {
  const { api, close } = await setup();
  try {
    calls.length = 0;
    let r = await api.browse({ category: 'thriller', sub: 'spy' });
    assert.equal(r.sub, 'Spies');
    let u = calls.find((x) => x.pathname === '/discover/movie');
    assert.deepEqual([u.searchParams.get('with_genres'), u.searchParams.get('with_keywords')], ['53|9648', '470|5265']);

    // Keyword category + keyword sub: one AND call per keyword
    calls.length = 0;
    await api.browse({ category: 'true-story', sub: 'music' });
    assert.deepEqual(calls.filter((x) => x.pathname === '/discover/movie').map((x) => x.searchParams.get('with_keywords')).sort(), ['9672,283297', '9672,4048']);
    // Keyword category + genre sub
    calls.length = 0;
    await api.browse({ category: 'true-story', sub: 'crime' });
    u = calls.find((x) => x.pathname === '/discover/movie');
    assert.deepEqual([u.searchParams.get('with_keywords'), u.searchParams.get('with_genres')], ['9672', '80']);

    await assert.rejects(api.browse({ category: 'crime', sub: 'heist-of-the-century' }), /Unknown subcategory/);
    assert.deepEqual(matchCategories('haunted house movie').map((x) => x.label), ['Horror › Haunted houses']);
    assert.ok(matchCategories('time travel').some((x) => x.label === 'Sci-fi & fantasy › Time travel'));
  } finally { close(); }
});

// --- sync between devices ------------------------------------------------------------
// A fake TMDB v4 (sign-in and lists) shared by two "devices".
async function fakeTmdbAccount() {
  const lists = new Map(); // id -> { name, description, public, items: [{media_type, id, ...}], comments: {} }
  let nextList = 100;
  let approved = false;
  const READ = 'read-token';
  const USER = 'user-token';
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    let body = '';
    for await (const c of req) body += c;
    const data = body ? JSON.parse(body) : {};
    const auth = (req.headers.authorization ?? '').replace('Bearer ', '');
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const p = u.pathname;
    if (p === '/4/auth/request_token' && req.method === 'POST') return auth === READ ? send(200, { success: true, request_token: 'rt-1' }) : send(401, {});
    if (p === '/4/auth/access_token' && req.method === 'POST') {
      if (auth !== READ) return send(401, {});
      return approved ? send(200, { success: true, access_token: USER, account_id: 'acct-1' })
        : send(422, { success: false, status_code: 41, status_message: "This request token hasn't been approved by the user." });
    }
    if (p === '/4/auth/access_token' && req.method === 'DELETE') return send(200, { success: true });
    if (auth !== USER) return send(401, { success: false, status_code: 3 });
    if (p === '/4/account/acct-1/lists') {
      return send(200, { page: 1, total_pages: 1, results: [...lists].map(([id, l]) => ({ id, name: l.name, description: l.description })) });
    }
    if (p === '/4/list' && req.method === 'POST') {
      const id = nextList++;
      lists.set(id, { name: data.name, description: data.description ?? '', public: data.public, items: [], comments: {} });
      return send(201, { success: true, id });
    }
    const m = p.match(/^\/4\/list\/(\d+)(\/items)?$/);
    const l = m && lists.get(Number(m[1]));
    if (!l) return send(404, { success: false, status_code: 34 });
    if (!m[2] && req.method === 'GET') {
      const page = Number(u.searchParams.get('page') ?? 1);
      const results = l.items.slice((page - 1) * 2, page * 2); // 2 per page, to exercise paging
      return send(200, { results, comments: Object.fromEntries(results.map((x) => [`${x.media_type}:${x.id}`, l.comments[`${x.media_type}:${x.id}`] ?? null])),
        description: l.description, page, total_pages: Math.max(1, Math.ceil(l.items.length / 2)), public: l.public });
    }
    if (!m[2] && req.method === 'PUT') { l.description = data.description; return send(200, { success: true }); }
    const key = (x) => `${x.media_type}:${x.media_id}`;
    if (req.method === 'POST') {
      for (const x of data.items) if (!l.items.some((i) => `${i.media_type}:${i.id}` === key(x))) l.items.push({ media_type: x.media_type, id: x.media_id, title: `T${x.media_id}`, name: `T${x.media_id}`, poster_path: `/p${x.media_id}.jpg` });
      return send(200, { success: true });
    }
    if (req.method === 'PUT') { for (const x of data.items) l.comments[key(x)] = x.comment; return send(200, { success: true }); }
    if (req.method === 'DELETE') {
      l.items = l.items.filter((i) => !data.items.some((x) => key(x) === `${i.media_type}:${i.id}`));
      return send(200, { success: true });
    }
    send(404, {});
  });
  await new Promise((r) => server.listen(0, r));
  return { lists, approve: () => { approved = true; }, base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

const device = (tmdbBase, syncBase) => {
  const store = memStore('k');
  let syncState = null;
  store.loadSync = () => syncState;
  store.saveSync = (v) => { syncState = structuredClone(v); };
  return { store, api: createApi({ store, base: tmdbBase, readToken: 'read-token', syncBase }) };
};

test('sync: phone and computer share one list through the TMDB account', async () => {
  const { base: tmdbBase, close } = await setup();
  const acct = await fakeTmdbAccount();
  try {
    const phone = device(tmdbBase, acct.base).api;
    const computer = device(tmdbBase, acct.base).api;

    // The phone already has a list before signing in
    await phone.mark({ list: 'watchlist', type: 'tv', tmdbId: 3 });
    await phone.mark({ list: 'ratings', type: 'movie', tmdbId: 1, reaction: 'love', reasons: ['Gripping case'], note: 'wow' });
    phone.settings({ services: [8], serviceNames: ['Netflix'], kind: 'limited' });

    // Sign in: waits for approval, then merges
    await phone.sync.startSignIn('https://app/?tmdb-approved=1');
    assert.equal(phone.sync.status().waiting, true);
    assert.equal(await phone.sync.finishSignIn(), false, 'not approved yet');
    acct.approve();
    assert.equal(await phone.sync.finishSignIn(), true);
    assert.equal(phone.sync.status().signedIn, true);
    const names = [...acct.lists.values()].map((l) => l.name).sort();
    assert.deepEqual(names, ['What to Watch · Bookmarked', 'What to Watch · Maybe', 'What to Watch · Passed', 'What to Watch · Seen', 'What to Watch · Settings']);
    assert.ok([...acct.lists.values()].every((l) => l.public === false), 'private lists');

    // The computer signs in and gets everything, including how it was and the services
    await computer.sync.startSignIn('https://app/');
    assert.equal(await computer.sync.finishSignIn(), true);
    assert.deepEqual(computer.status().counts, { want: 1, maybe: 0, seen: 1, passed: 0 });
    const seen = (await computer.list('seen')).items[0];
    assert.equal(seen.title, 'Vault Job');
    assert.deepEqual(seen.mine, { reaction: 'love', reasons: ['Gripping case'], note: 'wow', score: 8, scored: false, through: null, skipped: null, newSeason: null, want: false, maybe: false, passed: false, interest: null, why: null });
    assert.deepEqual([computer.status().services, computer.status().kind], [[8], 'limited']);
    assert.equal(acct.lists.size, 5, 'the computer reused the same lists');

    // Changes on the computer show up on the phone after a sync
    await computer.mark({ list: 'passed', type: 'tv', tmdbId: 3 }); // passing takes it off Bookmarked too
    await computer.mark({ list: 'ratings', type: 'movie', tmdbId: 1, reaction: 'dislike' });
    await computer.sync.push();
    await phone.sync.now();
    assert.deepEqual(phone.status().counts, { want: 0, maybe: 0, seen: 1, passed: 1 });
    assert.equal((await phone.list('seen')).items[0].mine.reaction, 'dislike');

    // Maybe syncs too, and moving a title from Maybe to Gotta watch carries over
    await computer.mark({ list: 'maybe', type: 'movie', tmdbId: 2 });
    await computer.sync.push();
    await phone.sync.now();
    assert.equal(phone.status().counts.maybe, 1);
    await phone.mark({ list: 'watchlist', type: 'movie', tmdbId: 2 });
    await phone.sync.push();
    await computer.sync.now();
    assert.deepEqual([computer.status().counts.want, computer.status().counts.maybe], [1, 0]);
    computer.unmark({ list: 'watchlist', type: 'movie', tmdbId: 2 });
    await computer.sync.push();
    await phone.sync.now();

    // Unmarking and deleting carry over too
    phone.unmark({ list: 'passed', type: 'tv', tmdbId: 3 });
    await phone.sync.push();
    await computer.sync.now();
    assert.equal(computer.status().counts.passed, 0);
    computer.reset();
    await computer.sync.push();
    await phone.sync.now();
    assert.deepEqual(phone.status().counts, { want: 0, maybe: 0, seen: 0, passed: 0 });

    // Changes made while TMDB can't be reached wait and go later
    acct.close();
    await phone.mark({ list: 'watchlist', type: 'movie', tmdbId: 2 });
    await assert.rejects(phone.sync.push());
    assert.equal(phone.sync.status().pending, 3, 'kept for later (add to Gotta watch, take off Maybe and Passed)');

    await phone.sync.signOut();
    assert.equal(phone.sync.status().signedIn, false);
  } finally { close(); acct.close(); }
});

test('interest: bookmarks and passes carry how much you want them, on TMDB too', async () => {
  const { base: tmdbBase, close } = await setup();
  const acct = await fakeTmdbAccount();
  try {
    const phone = device(tmdbBase, acct.base).api;
    const computer = device(tmdbBase, acct.base).api;
    let m = (await phone.mark({ list: 'watchlist', type: 'movie', tmdbId: 1 })).mine;
    assert.equal(m.interest, null, 'nothing until you slide');
    assert.deepEqual(phone.interest({ list: 'watchlist', type: 'movie', tmdbId: 1, interest: 8 }), { ok: true, interest: 8 });
    m = (await phone.mark({ list: 'watchlist', type: 'movie', tmdbId: 1 })).mine;
    assert.equal(m.interest, 8, 'marking it again keeps the number');
    await phone.mark({ list: 'passed', type: 'tv', tmdbId: 3, interest: -6 });
    await phone.mark({ list: 'watchlist', type: 'movie', tmdbId: 2, interest: 3 });
    assert.deepEqual((await phone.list('want')).items.map((i) => [i.tmdbId, i.mine.interest]), [[2, 3], [1, 8]]);
    assert.throws(() => phone.interest({ list: 'watchlist', type: 'movie', tmdbId: 1, interest: 11 }), /-10 to 10/);
    assert.throws(() => phone.interest({ list: 'ratings', type: 'movie', tmdbId: 1, interest: 1 }), /bookmarks and passes/);
    assert.throws(() => phone.interest({ list: 'passed', type: 'movie', tmdbId: 1, interest: 1 }), /Pass on it first/);

    // Sign in on both: the numbers ride in the TMDB list comments
    await phone.sync.startSignIn('https://app/');
    acct.approve();
    assert.equal(await phone.sync.finishSignIn(), true);
    await computer.sync.startSignIn('https://app/');
    assert.equal(await computer.sync.finishSignIn(), true);
    const want = Object.fromEntries((await computer.list('want')).items.map((i) => [i.tmdbId, i.mine.interest]));
    assert.deepEqual(want, { 1: 8, 2: 3 });
    assert.equal((await computer.list('passed')).items[0].mine.interest, -6);

    // Changing or clearing it carries over
    computer.interest({ list: 'watchlist', type: 'movie', tmdbId: 1, interest: -2 });
    computer.interest({ list: 'watchlist', type: 'movie', tmdbId: 2, interest: null });
    await computer.sync.push();
    await phone.sync.now();
    const now = Object.fromEntries((await phone.list('want')).items.map((i) => [i.tmdbId, i.mine.interest]));
    assert.deepEqual(now, { 1: -2, 2: null });
  } finally { close(); acct.close(); }
});

test('Later syncs through TMDB and stays Later', async () => {
  const { base: tmdbBase, close } = await setup();
  const acct = await fakeTmdbAccount();
  try {
    const phone = device(tmdbBase, acct.base).api;
    await phone.mark({ list: 'maybe', type: 'movie', tmdbId: 2 });
    await phone.mark({ list: 'watchlist', type: 'movie', tmdbId: 1 });
    await phone.sync.startSignIn('https://app/');
    acct.approve();
    assert.equal(await phone.sync.finishSignIn(), true);
    await phone.sync.now();
    assert.deepEqual([phone.status().counts.want, phone.status().counts.maybe], [1, 1], 'nothing folds into Gotta watch');
    const lists = Object.fromEntries([...acct.lists.values()].map((l) => [l.name, l.items?.length ?? 0]));
    assert.equal(lists['What to Watch · Maybe'], 1);
  } finally { close(); acct.close(); }
});

test('interest rides in a list comment and bad comments are ignored', () => {
  assert.equal(encodeInterest({ interest: 7 }), '{"i":7}');
  assert.equal(encodeInterest({}), undefined);
  assert.deepEqual(decodeInterest('{"i":-4}'), { interest: -4 });
  assert.deepEqual(decodeInterest('{"i":40}'), {});
  assert.deepEqual(decodeInterest('nope'), {});
  assert.deepEqual(decodeInterest(undefined), {});
});

test('Gotta watch: ASAP or Sometime, read from the interest number', async () => {
  assert.deepEqual(WHEN, { asap: 10, sometime: 3 });
  assert.equal(whenOf(WHEN.asap), 'asap');
  assert.equal(whenOf(WHEN.sometime), 'sometime');
  // Older bookmarks hold any number from -10 to 10: 6 and up is ASAP, the rest Sometime.
  assert.deepEqual([10, 7, 6].map(whenOf), ['asap', 'asap', 'asap']);
  assert.deepEqual([5, 3, 1, 0, -1, -10].map(whenOf), Array(6).fill('sometime'));
  // No number, or something that isn't a whole number, is no pick.
  assert.deepEqual([null, undefined, '10', 6.5, NaN].map(whenOf), Array(5).fill(null));

  // Both picks save through the same field a number did, and clear the same way.
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  await api.mark({ list: 'watchlist', type: 'movie', tmdbId: 101 });
  await api.mark({ list: 'watchlist', type: 'tv', tmdbId: 102 });
  await api.mark({ list: 'watchlist', type: 'movie', tmdbId: 103 });
  api.interest({ list: 'watchlist', type: 'movie', tmdbId: 101, interest: WHEN.sometime });
  api.interest({ list: 'watchlist', type: 'tv', tmdbId: 102, interest: WHEN.asap });
  const picks = () => api.list('want').then((r) => Object.fromEntries(r.items.map((i) => [i.tmdbId, whenOf(i.mine.interest)])));
  assert.deepEqual(await picks(), { 101: 'sometime', 102: 'asap', 103: null });
  api.interest({ list: 'watchlist', type: 'tv', tmdbId: 102, interest: null });
  assert.equal((await picks())[102], null);
  assert.equal(decodeInterest(encodeInterest({ interest: WHEN.asap })).interest, 10, 'rides in the same TMDB comment');
});

test('services: a brand ranks where its best entry does, so HBO Max makes the list', async () => {
  // TMDB (US) ranks "HBO Max Amazon Channel" 16th but plain "HBO Max" 156th.
  const row = ([id, name, pr]) => ({ provider_id: id, provider_name: name, logo_path: `/${id}.jpg`, display_priorities: { US: pr } });
  const movie = { results: [[8, 'Netflix', 1], [1825, 'HBO Max Amazon Channel', 16], ...Array.from({ length: 80 }, (_, i) => [5000 + i, `Service ${i}`, 20 + i]), [1899, 'HBO Max', 156]].map(row) };
  const fetchImpl = async (u) => ({ ok: true, status: 200, json: async () => (String(u).includes('/movie') ? movie : { results: [] }) });
  const t = createTmdb({ key: 'k', base: 'https://tmdb.invalid', cache: { data: {}, save() {} }, fetchImpl });
  const list = await t.providerList('US');
  const hbo = list.filter((p) => /hbo/i.test(p.name));
  assert.deepEqual(hbo.map((p) => [p.id, p.name]), [[1899, 'HBO Max']], 'one HBO Max, under its plain name');
  assert.ok(list.indexOf(hbo[0]) < 60, `HBO Max is in the first 60 (at ${list.indexOf(hbo[0])})`);
});

test('services: in the US the most used come first, however TMDB spells them', async () => {
  const lists = (names) => {
    const results = names.map(([name, pr], i) => ({ provider_id: 100 + i, provider_name: name, logo_path: `/${i}.jpg`, display_priorities: { US: pr, CA: pr } }));
    const fetchImpl = async (u) => ({ ok: true, status: 200, json: async () => (String(u).includes('/movie') ? { results } : { results: [] }) });
    const t = createTmdb({ key: 'k', base: 'https://tmdb.invalid', cache: { data: {}, save() {} }, fetchImpl });
    return async (region) => (await t.providerList(region)).map((p) => p.name);
  };
  // TMDB's own US order today (the number is its display priority).
  const tmdbOrder = [['Netflix', 3], ['Amazon Prime Video', 7], ['Apple TV', 8], ['Disney Plus', 9], ['Hulu', 10], ['fuboTV', 14], ['HBO Max Amazon Channel', 16],
    ['Crunchyroll', 18], ['Paramount Plus Premium', 20], ['Peacock Premium', 22], ['PBS', 47], ['Netflix Kids', 65], ['PBS Kids', 73], ['Starz', 94], ['HBO Max', 156]];
  let list = lists(tmdbOrder);
  assert.deepEqual(await list('US'), ['Netflix', 'Amazon Prime Video', 'Disney Plus', 'Apple TV', 'Hulu', 'HBO Max', 'Peacock Premium', 'Paramount Plus Premium', 'PBS', 'Starz',
    'fuboTV', 'Crunchyroll', 'Netflix Kids', 'PBS Kids'], 'the ten most used, then the rest as TMDB orders them');
  assert.deepEqual(await list('CA'), ['Netflix', 'Amazon Prime Video', 'Apple TV', 'Disney Plus', 'Hulu', 'fuboTV', 'HBO Max', 'Crunchyroll', 'Paramount Plus Premium',
    'Peacock Premium', 'PBS', 'Netflix Kids', 'PBS Kids', 'Starz'], 'other countries keep TMDB\'s order');

  // Other spellings of the same ten land in the same places.
  list = lists([['Starz Apple TV Channel', 1], ['PBS', 2], ['Paramount+ with Showtime', 3], ['Paramount+', 4], ['Peacock', 5], ['Max', 6], ['Hulu', 7], ['Apple TV+', 8],
    ['Disney+', 9], ['Amazon Prime Video with Ads', 10], ['Netflix Standard with Ads', 11], ['Apple TV Store', 12]]);
  assert.deepEqual(await list('US'), ['Netflix Standard with Ads', 'Amazon Prime Video with Ads', 'Disney+', 'Apple TV+', 'Hulu', 'Max', 'Peacock', 'Paramount+', 'PBS',
    'Starz Apple TV Channel', 'Paramount+ with Showtime']);
});

test('static server serves the app and nothing outside it', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let res = await fetch(base + '/');
    assert.match(await res.text(), /What Should I Watch/);
    res = await fetch(base + '/lib/api.js');
    assert.equal(res.headers.get('content-type'), 'text/javascript');
    res = await fetch(base + '/manifest.webmanifest');
    assert.equal((await res.json()).display, 'standalone');
    res = await fetch(base + '/%2e%2e/package.json');
    assert.ok([403, 404].includes(res.status));
  } finally { server.close(); }
});

test('ratings go from -10 to 10, and old loved/liked/not for me carry over', async () => {
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  let m = (await api.mark({ list: 'ratings', type: 'movie', tmdbId: 101, score: 9 })).mine;
  assert.equal(m.score, 9);
  assert.equal(m.scored, true);
  assert.equal(m.reaction, 'love');
  m = (await api.mark({ list: 'ratings', type: 'movie', tmdbId: 101, score: -3, reasons: ['Too slow'] })).mine;
  assert.equal(m.reaction, 'dislike');
  assert.deepEqual(m.reasons, ['Too slow']);
  m = (await api.mark({ list: 'ratings', type: 'movie', tmdbId: 101, score: 0 })).mine;
  assert.equal(m.score, 0);
  assert.equal(m.reaction, 'seen');
  for (const bad of [11, -11, 3.5, '7']) {
    await assert.rejects(api.mark({ list: 'ratings', type: 'movie', tmdbId: 101, score: bad }), /-10 to 10/);
  }
  // Clearing the rating keeps it as seen.
  m = (await api.mark({ list: 'ratings', type: 'movie', tmdbId: 101, reaction: 'seen' })).mine;
  assert.equal(m.score, null);
  assert.equal(m.reaction, 'seen');

  // Ratings from before the scale count as roughly +8, +5 and -5.
  assert.equal(scoreOf({ reaction: 'love' }), 8);
  assert.equal(scoreOf({ reaction: 'like' }), 5);
  assert.equal(scoreOf({ reaction: 'dislike' }), -5);
  assert.equal(scoreOf({ reaction: 'seen' }), null);
  assert.equal(scoreOf({ reaction: 'love', score: 10 }), 10);

  // The score rides along in the synced Seen list.
  assert.equal(decodeSeen(encodeSeen({ reaction: 'dislike', score: -7, reasons: ['x'] })).score, -7);
  assert.equal(decodeSeen(encodeSeen({ reaction: 'like' })).score, undefined);
});

test('for you: built from your ratings, high pulls in, low pushes away', async () => {
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  assert.equal((await api.forYou()).reason, 'no-likes');
  await api.mark({ list: 'ratings', type: 'movie', tmdbId: 114, score: -6 });
  assert.equal((await api.forYou()).reason, 'no-likes', 'only dislikes is not enough to go on');

  await api.mark({ list: 'ratings', type: 'movie', tmdbId: 101, score: 9 }); // bank heist doc
  let r = await api.forYou();
  assert.equal(r.items[0].title, 'Heist Week');
  assert.deepEqual(r.items[0].because, { title: 'The Vault Under Fifth Street', score: 9 });
  assert.ok(!r.items.some((i) => [101, 114].includes(i.tmdbId) && i.type === 'movie'), 'nothing you already rated');
  assert.ok(!r.items.some((i) => ['Laugh Track', 'The Last Laugh Tour', 'Small Town Secrets'].includes(i.title)), 'nothing unrelated');
  const alone = r.items[0].match;

  // Hating a robbery movie pulls Heist Week (also a robbery) down.
  await api.mark({ list: 'ratings', type: 'movie', tmdbId: 109, score: -10 });
  r = await api.forYou();
  assert.ok((r.items.find((i) => i.title === 'Heist Week')?.match ?? 0) < alone);

  // Later titles stay, marked (the app moves them to the bottom); bookmarks drop off; the toggle applies.
  await api.mark({ list: 'maybe', type: 'tv', tmdbId: 112 });
  assert.equal((await api.forYou()).items.find((i) => i.title === 'Heist Week')?.mine.maybe, true);
  await api.mark({ list: 'watchlist', type: 'tv', tmdbId: 112 });
  assert.ok(!(await api.forYou()).items.some((i) => i.title === 'Heist Week'));
  api.settings({ kind: 'movie' });
  assert.ok((await api.forYou()).items.every((i) => i.type === 'movie'));
});

// A hand-made TMDB for For You: details by id, and discover by keyword ("a,b" = both).
const fakeTmdb = (titles) => {
  const fetched = [];
  const GENRES = { Crime: 80, Comedy: 35 };
  const tagIds = new Map();
  const tagId = (name) => tagIds.get(name) ?? tagIds.set(name, 7000 + tagIds.size).get(name);
  const all = titles.map((t) => ({ id: t.id, title: t.title, release_date: '2020-05-01', vote_average: 7, vote_count: 500,
    genres: t.genres.map((name) => ({ id: GENRES[name], name })), keywords: t.tags.map((name) => ({ id: tagId(name), name })) }));
  return {
    fetched,
    details: async (type, id) => { fetched.push(id); return (type === 'movie' && all.find((d) => d.id === id)) || null; },
    discover: async (type, params) => {
      const want = String(params.with_keywords).split(',').map(Number);
      const hits = type === 'movie' ? all.filter((d) => want.every((k) => d.keywords.some((x) => x.id === k))) : [];
      return { total_results: hits.length, results: hits.map((d) => ({ id: d.id, genre_ids: d.genres.map((g) => g.id) })) };
    },
  };
};

test('for you: swipes count (right pulls, left pushes, the reason says how), and a pass never suggests anything', async () => {
  const titles = [
    { id: 1, title: 'Vault Night', genres: ['Crime'], tags: ['heist', 'bank vault', 'getaway driver', 'safecracker'] },          // you rate this +9
    { id: 2, title: 'Casino Crew', genres: ['Crime', 'Comedy'], tags: ['heist', 'casino', 'double cross', 'poker'] },            // you pass on this
    { id: 3, title: 'High Rollers', genres: ['Crime'], tags: ['heist', 'bank vault', 'casino', 'double cross', 'poker'] },       // like both
    { id: 4, title: 'Tunnel Job', genres: ['Crime'], tags: ['bank vault', 'getaway driver', 'safecracker'] },                    // like Vault Night only
    { id: 5, title: 'Laugh Heist', genres: ['Crime', 'Comedy'], tags: ['bank vault', 'getaway driver', 'safecracker'] },         // same, and a comedy
    ...Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, title: `Clown Show ${i}`, genres: ['Comedy'], tags: ['clown', 'circus'] })),
  ];
  const run = async (ratings, passed, watchlist = []) => {
    const tmdb = fakeTmdb(titles);
    const stamp = (l) => l.map((x) => ({ type: 'movie', ...x }));
    const profile = { region: 'US', kind: 'all', view: openView(), services: [], serviceBrands: [], ratings: stamp(ratings), watchlist: stamp(watchlist), maybe: [], passed: stamp(passed) };
    const r = await forYou(tmdb, profile);
    return { ...r, fetched: tmdb.fetched, match: Object.fromEntries(r.items.map((i) => [i.title, i.match])) };
  };
  const liked = { tmdbId: 1, score: 9 };

  // A plain No thanks (no reason, no score): hidden, and its lookalikes lose a little.
  // The baseline is the same title hidden with no push (rated 0), so both sides see the same candidates.
  const none = await run([liked, { tmdbId: 2, score: 0 }], []);
  const plain = await run([liked], [{ tmdbId: 2 }]);
  assert.ok('High Rollers' in none.match && !('Casino Crew' in plain.match), 'the passed title itself is never suggested');
  assert.ok(plain.match['Laugh Heist'] < none.match['Laugh Heist'] && plain.match['Tunnel Job'] === none.match['Tunnel Job'], 'only lookalikes lose');
  // The old scored passes (0 and up) mean the same as no score.
  for (const interest of [0, 1, 10]) assert.deepEqual((await run([liked], [{ tmdbId: 2, interest }])).match, plain.match, `a pass at ${interest} is a plain pass`);

  // The reason says how hard: "not my genre" pushes the genre, "too old" pushes that era, none of them make picks.
  const genre = await run([liked], [{ tmdbId: 2, why: 'genre' }]);
  assert.ok(genre.match['Laugh Heist'] < plain.match['Laugh Heist'], 'not my genre pushes harder');
  const old = await run([liked], [{ tmdbId: 2, why: 'old' }]);
  assert.ok(old.match['Tunnel Job'] < none.match['Tunnel Job'], 'too old pushes everything from that era and before');

  // Passed below 0 (the old way): its lookalike drops at -1 and is off the list at -10. A title that isn't like it stays put.
  const mild = await run([liked], [{ tmdbId: 2, interest: -1 }]);
  const low = await run([liked], [{ tmdbId: 2, interest: -10 }]);
  assert.ok(mild.match['High Rollers'] < none.match['High Rollers'], 'lower');
  assert.ok(none.match['High Rollers'] > 0 && !('High Rollers' in low.match), 'gone');
  assert.equal(low.match['Tunnel Job'], none.match['Tunnel Job']);
  assert.ok(Math.abs(none.match['Laugh Heist'] - low.match['Laugh Heist'] - 0.15 * 0.5) < 1e-9, 'its genre counts against that genre a little');
  assert.ok(low.items.every((i) => i.because.title === 'Vault Night'), 'a pass is never the reason for a pick');
  // It weighs half its number: a -10 pass counts the same as a -5 rating, a -2 pass as a -1 rating.
  assert.deepEqual(low.match, (await run([liked, { tmdbId: 2, score: -5 }], [])).match);
  assert.deepEqual((await run([liked], [{ tmdbId: 2, interest: -2 }])).match, (await run([liked, { tmdbId: 2, score: -1 }], [])).match);

  // Swiping right is enough to start from: no rating needed, and the pick says it came from something you saved.
  const saved = await run([], [], [{ tmdbId: 1 }]);
  assert.ok(saved.items.length > 0 && saved.items.every((i) => i.because.swiped && i.because.title === 'Vault Night'));
  assert.ok(!saved.items.some((i) => i.title === 'Vault Night'), 'and never the title you saved');
  // A rating still outranks a swipe on what drives the search.
  const both = await run([liked], [], [{ tmdbId: 4 }]);
  assert.ok(both.items.some((i) => i.because.title === 'Vault Night' && !i.because.swiped));

  // A pass on its own never makes suggestions, whatever its score.
  for (const interest of [-10, 10, undefined]) assert.deepEqual(await run([], [{ tmdbId: 2, interest }]).then((r) => [r.items, r.reason]), [[], 'no-likes']);
  assert.equal((await run([{ tmdbId: 4, score: -8 }], [{ tmdbId: 2, interest: -10 }])).reason, 'no-likes', 'a dislike and a low pass together still are not a like');

  // Only the 12 newest passes are looked up.
  const many = await run([liked], Array.from({ length: 20 }, (_, i) => ({ tmdbId: 100 + i, interest: -9 })));
  assert.deepEqual(many.fetched.filter((id) => id >= 100).sort((a, b) => a - b), Array.from({ length: 12 }, (_, i) => 108 + i));
});

test('for you: a wild card from a genre you have never touched is mixed in, and only once there is a list', async () => {
  const titles = [
    { id: 1, title: 'Vault Night', genres: ['Crime'], tags: ['heist', 'bank vault', 'getaway driver', 'safecracker'] },
    { id: 2, title: 'Casino Crew', genres: ['Crime'], tags: ['heist', 'casino', 'double cross', 'poker'] },
    { id: 3, title: 'High Rollers', genres: ['Crime'], tags: ['heist', 'bank vault', 'casino', 'double cross', 'poker'] },
    { id: 4, title: 'Tunnel Job', genres: ['Crime'], tags: ['bank vault', 'getaway driver', 'safecracker'] },
    { id: 5, title: 'Vault Two', genres: ['Crime'], tags: ['bank vault', 'getaway driver', 'safecracker', 'heist'] },
    { id: 100, title: 'Clown Show', genres: ['Comedy'], tags: ['clown', 'circus'] },
  ];
  const base = fakeTmdb(titles);
  const asked = [];
  const tmdb = {
    ...base,
    genres: async () => [{ id: 80, name: 'Crime' }, { id: 35, name: 'Comedy' }],
    discover: async (type, params) => {
      if (params.with_genres) { asked.push(params.with_genres); return { results: [{ id: 100, genre_ids: [35] }] }; }
      return base.discover(type, params);
    },
  };
  const profile = { region: 'US', kind: 'all', view: openView(), services: [], serviceBrands: [], watchlist: [], maybe: [], passed: [],
    ratings: [{ type: 'movie', tmdbId: 1, score: 9 }] };
  const r = await forYou(tmdb, profile);
  const wild = r.items.find((i) => i.because.wild);
  assert.equal(wild?.title, 'Clown Show');
  assert.equal(wild.because.genre, 'Comedy');
  assert.ok(asked.length > 0 && asked.every((g) => g === '35'), 'Crime is what you rate, so it asks for Comedy, never Crime');
  assert.ok(r.items.indexOf(wild) >= 3, 'after the first few real picks');
  // Nothing to be wild against: no wild card.
  const thin = await forYou({ ...tmdb, discover: async (t, p) => (p.with_genres ? { results: [{ id: 100, genre_ids: [35] }] } : { total_results: 0, results: [] }) }, profile);
  assert.ok(!thin.items.some((i) => i.because?.wild));
});

test('NEW tag: a recent release or a new season, by the calendar on this device', () => {
  const now = new Date(2026, 11, 8, 15, 0); // Dec 8, 2026, mid-afternoon here
  const movie = (releaseDate) => ({ type: 'movie', releaseDate });
  const show = (releaseDate, seasonList) => ({ type: 'tv', releaseDate, seasonList });

  // Movies: out within the last 90 days.
  assert.equal(newTag(movie('2026-12-08'), now), 'NEW', 'out today');
  assert.equal(newTag(movie('2026-09-09'), now), 'NEW', '90 days ago');
  assert.equal(newTag(movie('2026-09-08'), now), null, '91 days ago');
  assert.equal(newTag(movie('2026-12-09'), now), null, 'out tomorrow');
  assert.equal(newTag(movie('2027-03-01'), now), null);
  assert.equal(newTag(movie('2020-05-01'), now), null);

  // Shows: started within the last 60 days.
  assert.equal(newTag(show('2026-10-09'), now), 'NEW', '60 days ago');
  assert.equal(newTag(show('2026-10-08'), now), null, '61 days ago');
  assert.equal(newTag(show('2026-12-20'), now), null, 'not started yet');
  // Older shows: a season that started within the last 30 days.
  const S = (last) => [{ n: 0, date: '2026-12-01' }, { n: 1, date: '2019-03-01' }, { n: 2, date: last }, { n: 3, date: null }, { n: 4, date: '2027-06-01' }];
  assert.equal(newTag(show('2019-03-01', S('2026-11-08')), now), 'NEW SEASON', '30 days ago');
  assert.equal(newTag(show('2019-03-01', S('2026-11-07')), now), null, '31 days ago; specials, undated and future seasons do not count');
  assert.equal(newTag(show('2019-03-01', S('2026-12-08')), now), 'NEW SEASON', 'starts today');
  assert.equal(newTag(show('2026-11-20', S('2026-11-20')), now), 'NEW', 'a new show is NEW, not NEW SEASON');
  assert.equal(newTag({ ...movie('2020-05-01'), seasonList: S('2026-12-01') }, now), null, 'movies have no seasons');
  assert.equal(newTag(show('2019-03-01', null), now), null);
  assert.equal(newTag(show('2019-03-01', 'nope'), now), null);
  assert.equal(newTag(show(null, S('2026-12-01')), now), 'NEW SEASON', 'no start date, but a season just began');

  // Missing or broken dates never tag.
  for (const bad of [null, undefined, '', '2026', '2026-12', '2026-13-01', '2026-02-30', '2026-12-8', '12/08/2026', 'soon', 20261208, {}]) {
    assert.equal(newTag(movie(bad), now), null, `movie dated ${JSON.stringify(bad)}`);
    assert.equal(newTag(show('2019-03-01', [{ n: 2, date: bad }]), now), null, `season dated ${JSON.stringify(bad)}`);
  }
  for (const bad of [null, undefined, {}, { type: 'person', releaseDate: '2026-12-08' }]) assert.equal(newTag(bad, now), null);
  assert.equal(newTag(movie('2026-12-08'), new Date('nope')), null);
  // Without a `now` it uses the clock.
  const t = new Date();
  const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  assert.equal(newTag(movie(today)), 'NEW');

  // "2026-12-01" is that day on your calendar, not midnight in London.
  const tz = process.env.TZ;
  try {
    process.env.TZ = 'America/Los_Angeles';
    assert.equal(newTag(movie('2026-12-01'), new Date('2026-12-01T07:30:00Z')), null, '11:30pm Nov 30 in Los Angeles: not out yet');
    assert.equal(newTag(movie('2026-12-01'), new Date('2026-12-01T08:30:00Z')), 'NEW', '12:30am Dec 1 in Los Angeles');
    assert.equal(newTag(movie('2026-09-02'), new Date('2026-12-02T07:30:00Z')), 'NEW', 'still Dec 1 there, day 90');
    assert.equal(newTag(movie('2026-09-02'), new Date('2026-12-02T08:30:00Z')), null, 'Dec 2 there, day 91');
    process.env.TZ = 'Pacific/Auckland';
    assert.equal(newTag(movie('2026-12-01'), new Date('2026-11-30T10:30:00Z')), null, '11:30pm Nov 30 in Auckland');
    assert.equal(newTag(movie('2026-12-01'), new Date('2026-11-30T11:30:00Z')), 'NEW', '12:30am Dec 1 in Auckland');
    // Clocks changing in between doesn't shift the count (US clocks went back Nov 1, 2026).
    process.env.TZ = 'America/New_York';
    assert.equal(newTag(show('2026-10-09'), new Date(2026, 11, 8, 0, 5)), 'NEW');
    assert.equal(newTag(show('2026-10-08'), new Date(2026, 11, 8, 23, 55)), null);
  } finally {
    if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz;
  }
});

test('seasons: the newest one out, and what counts as new', () => {
  const now = Date.parse('2026-11-08T12:00:00Z');
  const S = [{ n: 0, date: '2015-01-01' }, { n: 1, date: '2019-03-01' }, { n: 2, date: '2021-05-01' }, { n: 3, date: '2026-09-12' }, { n: 4, date: '2027-06-01' }, { n: 5, date: null }];
  assert.deepEqual(lastAired(S, now), { n: 3, date: '2026-09-12' }, 'specials, future and undated seasons don\'t count');
  assert.equal(isRecent('2026-09-12', now), true);
  assert.equal(isRecent('2026-04-01', now), false);
  // Marked before seasons were tracked: everything older than six months counts as seen.
  assert.equal(assumedThrough(S, now), 2);
  assert.equal(assumedThrough(S.slice(0, 3), now), 2);
  assert.equal(assumedThrough([{ n: 1, date: '2026-10-01' }], now), 1, 'a brand new first season you marked seen is seen');
  assert.deepEqual(newSeason({}, S, now), { from: 3, to: 3, date: '2026-09-12' });
  assert.deepEqual(newSeason({ through: 1 }, S, now), { from: 2, to: 3, date: '2026-09-12' });
  assert.equal(newSeason({ through: 3 }, S, now), null);
  assert.equal(newSeason({ through: 2, skipped: 3 }, S, now), null);
});

test('new seasons of shows you have seen', async () => {
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  // Cold Trail: season 3 came out two months ago. Marked seen through season 2.
  let m = (await api.mark({ list: 'ratings', type: 'tv', tmdbId: 107, reaction: 'seen', through: 2 })).mine;
  assert.equal(m.through, 2);
  // Ponzi Kings: nothing recent, so marking it seen means all of it.
  m = (await api.mark({ list: 'ratings', type: 'tv', tmdbId: 104, reaction: 'seen' })).mine;
  assert.equal(m.through, 2);
  let r = await api.newSeasons();
  assert.deepEqual(r.items.map((i) => i.title), ['Cold Trail']);
  assert.deepEqual([r.items[0].mine.newSeason.from, r.items[0].mine.newSeason.to], [3, 3]);
  assert.equal(r.items[0].lastSeason.n, 3);

  // Rating it keeps the season; the rating sync carries it.
  m = (await api.mark({ list: 'ratings', type: 'tv', tmdbId: 107, score: 6 })).mine;
  assert.equal(m.through, 2);
  assert.deepEqual(decodeSeen(encodeSeen({ reaction: 'like', through: 2, skipped: 3 })), { reaction: 'like', reasons: [], note: '', through: 2, skipped: 3 });

  // Caught up: gone. Back to before tracking (no season saved): six-month rule says ask.
  api.season({ type: 'tv', tmdbId: 107, through: 3 });
  assert.equal((await api.newSeasons()).items.length, 0);
  api.season({ type: 'tv', tmdbId: 107, through: null });
  assert.equal((await api.newSeasons()).items.length, 1);
  // Skip it: gone, still on Seen.
  api.season({ type: 'tv', tmdbId: 107, skipped: 3 });
  assert.equal((await api.newSeasons()).items.length, 0);
  assert.equal(api.status().counts.seen, 2);
  api.season({ type: 'tv', tmdbId: 107, skipped: null });

  // Not for shows you rated below 0, bookmarked again, or with Movies on.
  await api.mark({ list: 'ratings', type: 'tv', tmdbId: 107, score: -4 });
  assert.equal((await api.newSeasons()).items.length, 0);
  await api.mark({ list: 'ratings', type: 'tv', tmdbId: 107, score: 4 });
  assert.equal((await api.newSeasons()).items.length, 1);
  await api.mark({ list: 'maybe', type: 'tv', tmdbId: 107 });
  assert.equal((await api.newSeasons()).items.length, 0);
  api.unmark({ list: 'maybe', type: 'tv', tmdbId: 107 });
  api.settings({ kind: 'movie' });
  assert.equal((await api.newSeasons()).items.length, 0);

  assert.throws(() => api.season({ type: 'tv', tmdbId: 112, through: 1 }), /seen first/);
  await assert.rejects(api.mark({ list: 'ratings', type: 'tv', tmdbId: 112, reaction: 'seen', through: -1 }), /Bad season/);
});

test('a true reset: sort All and nothing filtered, so the badge reads 0', () => {
  const v = openView();
  assert.deepEqual([v.sort, v.where, v.picks.length, v.rating, v.released], ['all', 'any', 0, 0, 'any']);
  assert.equal(activeFilters(v), 0);
  assert.equal(describeView(v), '');
  assert.equal(SORTS.all, 'All');
  assert.equal(Object.keys(SORTS)[0], 'all');
  assert.equal(activeFilters(defaultView()), 3);
  assert.equal(discoverParams(v, 'movie', { region: 'US' }).sort_by, 'popularity.desc');
  assert.equal(cleanView({ sort: 'all', where: 'any' }).sort, 'all');
});

test('the default: top rated, past year, on the big streaming services', async () => {
  const v = cleanView({});
  assert.deepEqual([v.sort, v.where, v.rating, v.released], ['top', 'pick', 0, 'year']);
  assert.deepEqual(v.picks.map((p) => p.name), ['Netflix', 'Amazon Prime Video', 'HBO Max', 'Hulu', 'Disney Plus', 'Apple TV', 'Peacock Premium', 'Paramount Plus Premium']);
  assert.deepEqual(defaultView(), v);
  // A list saved before, with nothing filtered, takes the new default once.
  let saved = { key: 'sample', profile: { view: openView(), ratings: [] } };
  const mk = () => createApi({ store: { cache: { data: {} }, loadProfile: () => saved.profile, saveProfile: (p) => { saved.profile = structuredClone(p); }, loadKey: () => saved.key, saveKey() {} }, fetchImpl: demoFetch });
  let api = mk();
  assert.equal(api.status().view.sort, 'top');
  // ...but only once: clear it after that and it stays cleared.
  api.settings({ view: openView() });
  api = mk();
  assert.equal(api.status().view.sort, 'all');
  // Someone who'd set their own filters keeps them.
  saved = { key: 'sample', profile: { view: { ...openView(), sort: 'newest' } } };
  assert.equal(mk().status().view.sort, 'newest');
  // Searching a name finds it even when it's older than the date filter, and even when
  // it's on none of the services picked (the poster flags it instead).
  api = mk();
  api.settings({ view: { ...defaultView(), released: 'classic' } });
  assert.ok((await api.search('Vault')).items.some((i) => i.title === 'The Vault Under Fifth Street'));
  api.settings({ view: { ...defaultView(), picks: [{ id: 999999, name: 'Nowhere' }] } });
  assert.ok((await api.search('Vault')).items.some((i) => i.title === 'The Vault Under Fifth Street'), 'outside the picked services still shows');
  // "These services" with none picked means anywhere.
  assert.equal(cleanView({ where: 'pick', picks: [] }).where, 'any');
});

// --- LEAVING tag (Movie of the Night) ----------------------------------------------------
// Shaped like the documented /changes response: { changes, shows, hasMore, nextCursor }.
const SERVICE_INFO = (id, name, home, color) => ({
  id, name, homePage: home, themeColorCode: color,
  imageSet: { lightThemeImage: `https://media.movieofthenight.com/services/${id}/logo-light-theme.svg`, darkThemeImage: `https://media.movieofthenight.com/services/${id}/logo-dark-theme.svg`, whiteImage: `https://media.movieofthenight.com/services/${id}/logo-white.svg` },
});
const MOTN = {
  netflix: SERVICE_INFO('netflix', 'Netflix', 'https://www.netflix.com/', '#E50914'),
  hulu: SERVICE_INFO('hulu', 'Hulu', 'https://www.hulu.com/', '#1ce783'),
  prime: SERVICE_INFO('prime', 'Prime Video', 'https://www.primevideo.com/', '#00A8E1'),
};
const NOW = new Date(2026, 11, 8, 12, 0, 0).getTime(); // Dec 8, noon, this device's time
const DAYMS = 24 * 60 * 60 * 1000;
// Last day to watch, 23:59 on the day `n` days from NOW, as a unix time in seconds.
const lastDay = (n) => { const d = new Date(NOW + n * DAYMS); d.setHours(23, 59, 0, 0); return Math.floor(d.getTime() / 1000); };
const change = (showId, svc, type, days, showType = 'movie') => ({
  changeType: 'expiring', itemType: 'show', showId: String(showId), showType, service: MOTN[svc],
  streamingOptionType: type, timestamp: lastDay(days), link: `https://example.test/${showId}`,
});
const show = (id, tmdbId, title, showType = 'movie') => ({
  itemType: 'show', showType, id: String(id), imdbId: `tt${id}`, tmdbId, title, overview: 'o', releaseYear: 2001, originalTitle: title,
  genres: [], directors: [], cast: [], rating: 70, imageSet: {}, streamingOptions: {},
});
const SHOWS = { 11: show(11, 'movie/597', 'Titanic'), 12: show(12, 'tv/1396', 'Breaking Bad', 'series'), 13: show(13, 'movie/603', 'The Matrix'), 14: show(14, 'movie/27205', 'Inception') };
const page = (changes, nextCursor) => ({ changes, shows: SHOWS, hasMore: !!nextCursor, ...(nextCursor ? { nextCursor } : {}) });
const jsonRes = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });

// A fake API: `pages[cursor || '']`; a key other than GOOD gets the documented 401.
function fakeMotn(pages, { good = 'good-key', status = 200 } = {}) {
  const calls = [];
  const fetchImpl = async (url, opts = {}) => {
    const u = new URL(url);
    calls.push({ url: u, key: opts.headers?.['X-API-Key'], cursor: u.searchParams.get('cursor') });
    if (fetchImpl.down) throw new TypeError('Failed to fetch');
    if (opts.headers?.['X-API-Key'] !== good) return jsonRes(401, { message: 'We could not recognize the API Key you provided' });
    if (status !== 200) return jsonRes(status, { message: 'Too many requests' });
    return jsonRes(200, pages[u.searchParams.get('cursor') ?? ''] ?? page([]));
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}
const memLs = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
function leavingKit({ pages, prefs = { region: 'US', brands: [], services: [] }, ls = memLs(), at = NOW, opts } = {}) {
  const store = browserStore(ls);
  const fetchImpl = fakeMotn(pages ?? {}, opts);
  const clock = { t: at };
  const leaving = createLeaving({ store, fetchImpl, now: () => clock.t, prefs: () => prefs });
  return { leaving, store, fetchImpl, clock, ls, prefs, again: () => createLeaving({ store: browserStore(ls), fetchImpl, now: () => clock.t, prefs: () => prefs }) };
}
const listed = (...names) => names.map((n) => ({ name: n, yours: false }));

test('LEAVING: a good key is checked with one real request and kept on the device', async () => {
  const k = leavingKit({ pages: { '': page([change(11, 'netflix', 'subscription', 5), change(12, 'hulu', 'free', 9, 'series')], 'c2') } });
  const r = await k.leaving.setKey('  good-key  ');
  assert.deepEqual([r.state, r.count], ['ok', 2]);
  assert.equal(k.fetchImpl.calls.length, 1);
  const { url, key } = k.fetchImpl.calls[0];
  assert.equal(key, 'good-key'); // trimmed
  assert.equal(`${url.origin}${url.pathname}`, 'https://api.movieofthenight.com/v4/changes');
  assert.deepEqual([url.searchParams.get('country'), url.searchParams.get('change_type'), url.searchParams.get('item_type')], ['us', 'expiring', 'show']);
  assert.ok(url.searchParams.get('catalogs').includes('netflix.subscription'));
  assert.ok(Number(url.searchParams.get('to')) <= Math.floor(NOW / 1000) + 31 * 86400); // inside the API's 31 days
  // Kept on this device, but not in the list, the TMDB key slot, or the response cache.
  assert.equal(k.again().hasKey(), true);
  assert.equal(k.store.loadKey(), null);
  assert.equal(k.store.loadProfile(), null);
  assert.ok(![...k.ls.getItem('wtw.cache') ?? ''].join('').includes('good-key'));
  assert.deepEqual(k.leaving.status(), { saved: true, state: 'wait' });
});

test('LEAVING: a bad key, no connection or no lookups left: not saved, plain answer', async () => {
  const k = leavingKit({ pages: { '': page([]) } });
  assert.deepEqual(await k.leaving.setKey('nope'), { state: 'bad' });
  assert.equal(k.leaving.hasKey(), false);
  assert.equal(k.again().hasKey(), false);
  assert.deepEqual(await k.leaving.setKey('   '), { state: 'bad' });
  assert.equal(k.fetchImpl.calls.length, 1); // an empty box costs nothing
  k.fetchImpl.down = true;
  assert.deepEqual(await k.leaving.setKey('good-key'), { state: 'offline' });
  assert.equal(k.leaving.hasKey(), false);
  const q = leavingKit({ pages: {}, opts: { status: 429 } });
  assert.deepEqual(await q.leaving.setKey('good-key'), { state: 'quota' });
  assert.equal(q.leaving.hasKey(), false);
  // A country the API doesn't cover: no request at all.
  const c = leavingKit({ pages: {}, prefs: { region: 'XX', brands: [], services: [] } });
  assert.deepEqual(await c.leaving.setKey('good-key'), { state: 'country' });
  assert.equal(c.fetchImpl.calls.length, 0);
});

test('LEAVING: refresh follows the cursor and builds the map', async () => {
  const k = leavingKit({ pages: {
    '': page([change(11, 'netflix', 'subscription', 5)], 'c2'),
    c2: page([change(12, 'hulu', 'free', 9, 'series'), change(11, 'hulu', 'subscription', 3)], 'c3'),
    c3: page([change(13, 'prime', 'subscription', 20)]),
  } });
  await k.leaving.setKey('good-key');
  k.fetchImpl.calls.length = 0;
  const r = await k.leaving.refresh();
  assert.deepEqual([r.state, r.count, r.changed], ['ok', 3, true]);
  assert.deepEqual(k.fetchImpl.calls.map((c) => c.cursor), [null, 'c2', 'c3']);
  const data = k.store.loadLocal('leaving.data');
  assert.deepEqual(data.map['movie:597'], [{ service: 'netflix', on: dateOf(lastDay(5) * 1000) }, { service: 'hulu', on: dateOf(lastDay(3) * 1000) }]);
  assert.deepEqual(Object.keys(data.map).sort(), ['movie:597', 'movie:603', 'tv:1396']);
  assert.equal(data.at, NOW);
  assert.equal(k.leaving.status().count, 3);
});

test('LEAVING: only subscription and free count, not rent, buy or add-on', async () => {
  const k = leavingKit({ pages: { '': page([
    change(11, 'netflix', 'rent', 4), change(12, 'prime', 'buy', 4, 'series'), change(13, 'hulu', 'addon', 4), change(14, 'hulu', 'subscription', 4),
  ]) } });
  await k.leaving.setKey('good-key');
  await k.leaving.refresh();
  assert.deepEqual(Object.keys(k.store.loadLocal('leaving.data').map), ['movie:27205']);
});

test('LEAVING: days already gone are dropped', async () => {
  const k = leavingKit({ pages: { '': page([change(11, 'netflix', 'subscription', -2), change(12, 'netflix', 'subscription', 0, 'series'), change(13, 'netflix', 'subscription', 4)]) } });
  await k.leaving.setKey('good-key');
  await k.leaving.refresh();
  assert.deepEqual(Object.keys(k.store.loadLocal('leaving.data').map).sort(), ['movie:603', 'tv:1396']); // today still counts: last day to watch
  // Days pass: what was saved is no longer leaving soon.
  k.clock.t = NOW + 6 * DAYMS;
  assert.equal(k.leaving.leavingFor({ type: 'movie', tmdbId: 603 }, listed('Netflix')), null);
  assert.equal(k.leaving.status().count, 0);
});

test('LEAVING: leavingFor picks your service, the soonest day, and nothing past 30 days', async () => {
  const k = leavingKit({ pages: { '': page([
    change(11, 'netflix', 'subscription', 12), change(11, 'hulu', 'subscription', 3), change(11, 'netflix', 'subscription', 8), change(11, 'netflix', 'free', 20),
    change(12, 'netflix', 'subscription', 45, 'series'),
    change(13, 'netflix', 'subscription', 29),
  ]) } });
  await k.leaving.setKey('good-key');
  await k.leaving.refresh();
  const titanic = { type: 'movie', tmdbId: 597 };
  const svc = (name, yours) => ({ name, yours });
  // Nothing picked: the soonest one the app lists for the title.
  assert.deepEqual(k.leaving.leavingFor(titanic, [svc('Netflix', false), svc('Hulu', false)]), { service: 'Hulu', on: dateOf(lastDay(3) * 1000) });
  // Services picked: only yours count, even when another leaves sooner.
  k.prefs.brands = ['netflix'];
  assert.deepEqual(k.leaving.leavingFor(titanic, [svc('Netflix', true), svc('Hulu', false)]), { service: 'Netflix', on: dateOf(lastDay(8) * 1000) }); // the earlier of two Netflix dates
  assert.equal(k.leaving.leavingFor(titanic, [svc('Hulu', false)]), null);
  // The app's own names for a service count ("... Standard with Ads"); a service it doesn't list for the title doesn't.
  assert.equal(k.leaving.leavingFor({ type: 'movie', tmdbId: 603 }, [svc('Netflix Standard with Ads', true)])?.service, 'Netflix Standard with Ads');
  assert.equal(k.leaving.leavingFor(titanic, [svc('Max', true)]), null);
  // Past 30 days, an unknown title, or a movie id that's a show id.
  assert.equal(k.leaving.leavingFor({ type: 'tv', tmdbId: 1396 }, [svc('Netflix', true)]), null);
  assert.equal(k.leaving.leavingFor({ type: 'movie', tmdbId: 1 }, [svc('Netflix', true)]), null);
  assert.equal(k.leaving.leavingFor({ type: 'movie', tmdbId: 1396 }, [svc('Netflix', true)]), null);
  assert.equal(k.leaving.has({ type: 'movie', tmdbId: 597 }), true);
  assert.equal(k.leaving.has({ type: 'movie', tmdbId: 1 }), false);
});

test('LEAVING: asks for your services, or the big eight', async () => {
  const k = leavingKit({ pages: { '': page([]) }, prefs: { region: 'US', brands: ['netflix', 'tubi'], services: [8] } });
  await k.leaving.setKey('good-key');
  assert.equal(k.fetchImpl.calls[0].url.searchParams.get('catalogs'), 'netflix.subscription,netflix.free');
  const all = leavingKit({ pages: { '': page([]) } });
  await all.leaving.setKey('good-key');
  const cats = all.fetchImpl.calls[0].url.searchParams.get('catalogs').split(',').map((c) => c.split('.')[0]);
  assert.deepEqual([...new Set(cats)], ['netflix', 'prime', 'disney', 'hbo', 'hulu', 'apple', 'peacock', 'paramount']);
  // A service it doesn't know and nothing else picked: nothing to ask for.
  const none = leavingKit({ pages: {}, prefs: { region: 'US', brands: ['tubi'], services: [73] } });
  assert.deepEqual(await none.leaving.setKey('good-key'), { state: 'country' });
  assert.equal(none.fetchImpl.calls.length, 0);
});

test('LEAVING: fresh data (under 3 days) makes no request; older data refreshes', async () => {
  const k = leavingKit({ pages: { '': page([change(11, 'netflix', 'subscription', 10)]) } });
  await k.leaving.setKey('good-key');
  assert.equal((await k.leaving.refresh()).state, 'ok');
  assert.equal(k.fetchImpl.calls.length, 2);
  k.clock.t = NOW + 3 * DAYMS - 1000;
  const again = k.again(); // a new visit
  assert.equal((await again.refresh()).state, 'fresh');
  assert.equal(k.fetchImpl.calls.length, 2);
  k.clock.t = NOW + 3 * DAYMS + 1000;
  assert.equal((await again.refresh()).state, 'ok');
  assert.equal(k.fetchImpl.calls.length, 3);
  // Different services or country: not covered by what's saved, so it looks again.
  k.prefs.brands = ['hulu'];
  assert.equal((await again.refresh()).state, 'fresh'); // hulu is in the big eight it already has
  k.prefs.region = 'GB';
  assert.equal(again.has({ type: 'movie', tmdbId: 597 }), false); // another country's data isn't shown
  assert.equal(again.leavingFor({ type: 'movie', tmdbId: 597 }, [{ name: 'Netflix', yours: true }]), null);
  assert.equal((await again.refresh()).state, 'ok');
  assert.equal(k.fetchImpl.calls.length, 4);
  // Saved for Netflix only; ticking Hulu means looking again.
  const few = leavingKit({ pages: { '': page([]) }, prefs: { region: 'US', brands: ['netflix'], services: [8] } });
  await few.leaving.setKey('good-key');
  await few.leaving.refresh();
  assert.equal((await few.leaving.refresh()).state, 'fresh');
  few.prefs.brands = ['netflix', 'hulu'];
  assert.equal((await few.leaving.refresh()).state, 'ok');
  assert.match(few.fetchImpl.calls.at(-1).url.searchParams.get('catalogs'), /hulu\.subscription/);
  // No key, no request.
  const off = leavingKit({ pages: {} });
  assert.equal((await off.leaving.refresh()).state, 'off');
  assert.equal(off.fetchImpl.calls.length, 0);
});

test('LEAVING: at most 15 pages a refresh', async () => {
  const pages = {};
  for (let i = 0; i < 40; i++) pages[i ? `c${i}` : ''] = page([change(11, 'netflix', 'subscription', 5)], `c${i + 1}`);
  const k = leavingKit({ pages });
  await k.leaving.setKey('good-key');
  k.fetchImpl.calls.length = 0;
  assert.equal((await k.leaving.refresh()).state, 'ok');
  assert.equal(k.fetchImpl.calls.length, MAX_PAGES);
  assert.equal(MAX_PAGES, 15);
});

test('LEAVING: 900 lookups a month, then nothing until next month', async () => {
  const month = dateOf(NOW).slice(0, 7);
  const ls = memLs();
  ls.setItem('wtw.local.leaving.budget', JSON.stringify({ month, used: MAX_PER_MONTH - 2, out: false }));
  const pages = { '': page([change(11, 'netflix', 'subscription', 5)], 'c2'), c2: page([change(12, 'netflix', 'subscription', 5, 'series')], 'c3'), c3: page([change(13, 'netflix', 'subscription', 5)]) };
  const k = leavingKit({ pages, ls });
  assert.equal((await k.leaving.setKey('good-key')).state, 'ok'); // lookup 899
  const part = await k.leaving.refresh(); // lookup 900, then stops with what it had
  assert.deepEqual([part.state, part.changed], ['quota', true]);
  assert.equal(k.fetchImpl.calls.length, 2);
  assert.equal(k.leaving.lookupsLeft(), 0);
  // The page it never got isn't in the map, but the one it did is kept.
  assert.deepEqual(Object.keys(k.store.loadLocal('leaving.data').map).length, 1);
  k.clock.t = NOW + 4 * DAYMS;
  assert.equal((await k.leaving.refresh()).state, 'quota');
  assert.equal(k.fetchImpl.calls.length, 2);
  assert.equal(k.leaving.status().state, 'quota');
  assert.deepEqual(await k.leaving.setKey('good-key'), { state: 'quota' });
  // Next calendar month: lookups are back.
  k.clock.t = new Date(2027, 0, 3, 12).getTime();
  assert.equal(k.leaving.lookupsLeft(), MAX_PER_MONTH);
  assert.equal((await k.leaving.refresh()).state, 'ok');
  assert.equal(k.fetchImpl.calls.length, 5);
});

test('LEAVING: a 429 stops lookups until next month, and removing the key keeps the count', async () => {
  const k = leavingKit({ pages: { '': page([change(11, 'netflix', 'subscription', 5)]) } });
  await k.leaving.setKey('good-key');
  k.fetchImpl.calls.length = 0;
  k.fetchImpl.limited = true;
  const orig = k.fetchImpl;
  const limited = createLeaving({ store: k.store, now: () => k.clock.t, prefs: () => k.prefs, fetchImpl: async (u, o) => { orig.calls.push({}); return jsonRes(429, { message: 'Too many requests' }); } });
  assert.equal((await limited.refresh()).state, 'quota');
  assert.equal(orig.calls.length, 1);
  assert.equal((await limited.refresh({ force: true })).state, 'quota');
  assert.equal(orig.calls.length, 1); // nothing more this month
  k.clock.t = new Date(2027, 0, 2, 12).getTime();
  assert.equal(limited.lookupsLeft(), MAX_PER_MONTH);
  // Remove: key and data go; the month's count stays.
  const before = k.leaving.lookupsLeft();
  k.leaving.removeKey();
  assert.equal(k.again().hasKey(), false);
  assert.equal(k.store.loadLocal('leaving.data'), null);
  assert.equal(k.leaving.lookupsLeft(), before);
});

test('LEAVING: a key that stops working, or a lost connection, never throws and keeps old tags', async () => {
  const k = leavingKit({ pages: { '': page([change(11, 'netflix', 'subscription', 10)]) } });
  await k.leaving.setKey('good-key');
  await k.leaving.refresh();
  k.clock.t = NOW + 4 * DAYMS;
  k.fetchImpl.down = true;
  assert.equal((await k.leaving.refresh()).state, 'offline');
  assert.equal(k.leaving.has({ type: 'movie', tmdbId: 597 }), true);
  const calls = k.fetchImpl.calls.length;
  assert.equal((await k.leaving.refresh()).state, 'offline'); // waits an hour before trying again
  assert.equal(k.fetchImpl.calls.length, calls);
  k.clock.t += 2 * 60 * 60 * 1000;
  k.fetchImpl.down = false;
  const stale = createLeaving({ store: k.store, now: () => k.clock.t, prefs: () => k.prefs, fetchImpl: async () => jsonRes(401, { message: 'x' }) });
  assert.equal((await stale.refresh()).state, 'bad');
  assert.equal(stale.status().state, 'bad');
});

test('LEAVING: the device store keeps its own things apart from the list', () => {
  const ls = memLs();
  const store = browserStore(ls);
  store.saveLocal('a', { n: 1 });
  assert.deepEqual(browserStore(ls).loadLocal('a'), { n: 1 });
  assert.equal(store.loadProfile(), null);
  store.removeLocal('a');
  assert.equal(store.loadLocal('a'), null);
  assert.equal(browserStore(memLs(), 'wtw.demo.').loadLocal('a'), null);
});

// --- more categories, several at once, coming soon, leaving soon, poster label ------------
test('more categories: genres by name or checked keywords, shows-only ones skip movies', async () => {
  const keys = CATEGORIES.map((c) => c.key);
  for (const k of ['western', 'music', 'sports', 'biopic', 'superhero', 'anime', 'food', 'nature', 'teen', 'medical', 'politics', 'talk', 'gameshow', 'holiday']) assert.ok(keys.includes(k), k);
  assert.equal(new Set(keys).size, keys.length, 'no key twice');
  // Every one has something to query by.
  for (const c of CATEGORIES) assert.ok(c.keywords?.length || c.movie || c.tv, c.key);
  const { api, close } = await setup();
  try {
    calls.length = 0;
    await api.browse({ category: 'music' });
    const d = calls.filter((x) => x.pathname.startsWith('/discover/'));
    assert.deepEqual(d.map((x) => x.pathname).sort(), ['/discover/movie', '/discover/tv']);
    assert.ok(d.every((x) => x.searchParams.get('with_keywords') === '4344|4048'), 'keywords are any-of');
    calls.length = 0;
    await api.browse({ category: 'gameshow' });
    assert.deepEqual(calls.filter((x) => x.pathname.startsWith('/discover/')).map((x) => x.pathname), ['/discover/tv'], 'game shows have no movie side');
    assert.ok(matchCategories('biopic').some((x) => x.category === 'biopic'));
    assert.ok(!matchCategories('biopic').some((x) => x.category === 'true-story' && !x.sub), 'the biopic word moved to Biopics');
  } finally { close(); }
});

test('several categories: the union, each title once, in the chosen order, paged together', async () => {
  const mk = (id, type, extra) => ({ type, tmdbId: id, ...extra });
  const a = [mk(1, 'movie', { popularity: 50, voteAverage: 6, releaseDate: '2020-01-01' }), mk(3, 'tv', { popularity: 80, voteAverage: 9, releaseDate: '2021-01-01' })];
  const b = [mk(1, 'movie', { popularity: 50, voteAverage: 6, releaseDate: '2020-01-01', because: 'b' }), mk(2, 'movie', { popularity: 10, voteAverage: 8, releaseDate: '2019-01-01' })];
  assert.deepEqual(unionItems([a, b], 'popular').map((i) => i.tmdbId), [3, 1, 2]);
  assert.deepEqual(unionItems([a, b], 'top').map((i) => i.tmdbId), [3, 2, 1]);
  assert.deepEqual(unionItems([a, b], 'newest').map((i) => i.tmdbId), [3, 1, 2]);
  assert.deepEqual(unionItems([a, b], 'oldest').map((i) => i.tmdbId), [2, 1, 3]);
  assert.equal(unionItems([b, a], 'popular').find((i) => i.tmdbId === 1).because, 'b', 'the first copy of a title wins');
  assert.deepEqual(unionItems([], 'top'), []);

  const { api, close } = await setup();
  try {
    calls.length = 0;
    const r = await api.browseMany({ categories: ['crime', 'thriller', 'crime'], page: 2 });
    assert.deepEqual(r.items.map((i) => i.title), ['Cold Trail', 'Vault Job', 'Con Man'], 'three titles, though both categories listed them');
    assert.equal(r.totalPages, 3);
    assert.ok(calls.filter((x) => x.pathname === '/discover/movie').every((x) => x.searchParams.get('page') === '2'), 'the same page of each');
    // Picked for you joins page 1 only, and its copy wins.
    await api.mark({ list: 'ratings', type: 'movie', tmdbId: 4, reaction: 'love' });
    calls.length = 0;
    const withPicks = await api.browseMany({ categories: ['foryou', 'crime'], page: 2 });
    assert.ok(!calls.some((x) => x.pathname.startsWith('/search') || x.pathname === '/movie/4'), 'no picks work past page 1');
    assert.equal(withPicks.items.length, 3);
    await assert.rejects(api.browseMany({ categories: ['crime', 'nope'] }), /Unknown category/);
  } finally { close(); }
});

test('Coming soon: the next 90 days, from tomorrow, no service or availability filter', async () => {
  const now = new Date(2026, 11, 8, 12, 0, 0);
  const profile = { region: 'GB' };
  const m = comingSoonParams('movie', profile, now);
  assert.deepEqual([m['primary_release_date.gte'], m['primary_release_date.lte']], ['2026-12-09', '2027-03-08']);
  assert.equal(COMING_DAYS, 90);
  assert.equal(m.region, 'GB');
  assert.equal(m.sort_by, 'popularity.desc');
  const t = comingSoonParams('tv', profile, now);
  assert.deepEqual([t['first_air_date.gte'], t['first_air_date.lte']], ['2026-12-09', '2027-03-08']);
  for (const p of [m, t]) {
    for (const k of ['with_watch_providers', 'with_watch_monetization_types', 'watch_region', 'vote_count.gte']) assert.equal(p[k], undefined, `${k} would empty it`);
  }
  // The Released filter still never lists the future.
  assert.ok(discoverParams(cleanView({ released: 'any' }), 'movie', { region: 'US', services: [] }, now)['primary_release_date.lte'] <= '2026-12-08');

  const { api, close } = await setup();
  try {
    api.settings({ view: { where: 'mine', released: 'year', rating: 8 }, services: [8] }); // filters on, and they must not apply
    await api.mark({ list: 'ratings', type: 'movie', tmdbId: 2, reaction: 'love' });
    calls.length = 0;
    const r = await api.comingSoon({ page: 1 });
    const d = calls.filter((x) => x.pathname.startsWith('/discover/'));
    assert.equal(d.length, 2);
    for (const u of d) assert.equal(u.searchParams.get('with_watch_providers'), null);
    assert.deepEqual(r.items.map((i) => i.title).sort(), ['Cold Trail', 'Vault Job'], 'what you marked seen stays out');
    assert.equal(r.category, 'Coming soon');
  } finally { close(); }
});

test('Leaving soon: lists what leaves your services, soonest first, from the saved data', async () => {
  const k = leavingKit({ pages: { '': page([
    change(11, 'netflix', 'subscription', 12), change(13, 'netflix', 'subscription', 3), change(11, 'hulu', 'subscription', 7),
    change(12, 'netflix', 'subscription', 45, 'series'), change(14, 'netflix', 'free', 20),
  ]) } });
  assert.deepEqual(k.leaving.soon(), [], 'no key, no list');
  await k.leaving.setKey('good-key');
  assert.deepEqual(k.leaving.soon(), [], 'a key but nothing pulled yet');
  await k.leaving.refresh();
  assert.deepEqual(k.leaving.soon().map((e) => [e.type, e.id, e.service]), [['movie', 603, 'netflix'], ['movie', 597, 'hulu'], ['movie', 27205, 'netflix']]);
  assert.equal(k.leaving.soon()[1].on, dateOf(lastDay(7) * 1000), 'the soonest date for a title');
  k.leaving.removeKey();
  assert.deepEqual(k.leaving.soon(), []);

  const { api, close } = await setup();
  try {
    await api.mark({ list: 'ratings', type: 'movie', tmdbId: 2, reaction: 'love' });
    const r = await api.listed([{ type: 'movie', id: 1 }, { type: 'movie', id: 2 }, { type: 'tv', id: 3 }], { page: 1 });
    assert.deepEqual(r.items.map((i) => i.title), ['Vault Job', 'Cold Trail'], 'seen titles are left out, order kept');
    assert.equal(r.totalPages, 1);
    assert.equal((await api.listed(Array.from({ length: 50 }, (_, i) => ({ type: 'movie', id: 1 })), { page: 3 })).totalPages, 3);
  } finally { close(); }
});

test('poster label: Movie, Series or Limited series', () => {
  assert.equal(kindLabel({ type: 'movie' }), 'Movie');
  assert.equal(kindLabel({ type: 'tv', tvType: 'Scripted' }), 'Series');
  assert.equal(kindLabel({ type: 'tv', tvType: 'Miniseries' }), 'Limited series');
  assert.equal(kindLabel({ type: 'tv' }), 'Series', 'type not known yet: a plain series');
  assert.equal(kindLabel({ type: 'tv', tvType: 'Documentary' }), 'Series');
});

// --- tap to open: exact links ------------------------------------------------------
const opt = (id, type, link) => ({ service: { id }, type, link, audios: [], subtitles: [], expiresSoon: false, availableSince: 1 });
function linkKit({ withKey = true, region = 'US', respond } = {}) {
  const ls = memLs();
  const store = browserStore(ls);
  if (withKey) store.saveLocal('leaving.key', 'good-key');
  const calls = [];
  const fetchImpl = async (url, o = {}) => {
    calls.push({ url: new URL(url), key: o.headers?.['X-API-Key'] });
    if (fetchImpl.down) throw new TypeError('Failed to fetch');
    return respond ? respond(new URL(url)) : jsonRes(200, { streamingOptions: { us: [opt('netflix', 'subscription', 'https://www.netflix.com/title/80057281')] } });
  };
  const clock = { t: NOW };
  const leaving = createLeaving({ store, fetchImpl, now: () => clock.t, prefs: () => ({ region, brands: [], services: [] }) });
  return { leaving, store, calls, fetchImpl, clock, ls, prefs: { region } };
}
const NF = { type: 'movie', tmdbId: 80057281 };

test('LINKS: only included or free links; add-on, rent and buy are dropped', () => {
  const got = pickLinks([
    opt('netflix', 'buy', 'https://www.netflix.com/title/1'),
    opt('netflix', 'subscription', 'https://www.netflix.com/title/2'),
    opt('hulu', 'rent', 'https://www.hulu.com/watch/9'),
    opt('prime', 'addon', 'https://www.amazon.com/dp/B0'),
    opt('prime', 'free', 'https://www.primevideo.com/detail/B0'),
  ]);
  assert.deepEqual(got, {
    netflix: 'https://www.netflix.com/title/2',
    prime: 'https://www.primevideo.com/detail/B0',
  });
  assert.deepEqual(pickLinks([opt('prime', 'addon', 'https://www.amazon.com/dp/B0')]), {});
  assert.deepEqual(pickLinks(undefined), {});
});

test('KIND: ended docuseries of a few seasons count as limited series', async () => {
  const { matchesKind } = await import('../public/lib/browse.js');
  const tv = (tvType, ended, seasons) => ({ type: 'tv', tvType, ended, seasons });
  assert.equal(matchesKind(tv('Miniseries', true, 1), 'limited'), true);
  assert.equal(matchesKind(tv('Documentary', true, 2), 'limited'), true, 'Tiger King');
  assert.equal(matchesKind(tv('Documentary', false, 2), 'limited'), false, 'still running');
  assert.equal(matchesKind(tv('Documentary', true, 14), 'limited'), false, 'Forensic Files');
  assert.equal(matchesKind(tv('Documentary', true, 2), 'show'), false);
  assert.equal(matchesKind(tv('Documentary', true, 14), 'show'), true);
  assert.equal(matchesKind(tv('Scripted', false, 5), 'show'), true);
});

test('LINKS: https only and the host must belong to the service', () => {
  assert.equal(safeLink('netflix', 'http://www.netflix.com/title/1'), null);
  assert.equal(safeLink('netflix', 'https://evil.com/netflix.com'), null);
  assert.equal(safeLink('netflix', 'https://netflix.com.evil.com/x'), null);
  assert.equal(safeLink('netflix', 'https://user:pw@www.netflix.com/x'), null);
  assert.equal(safeLink('netflix', 'javascript:alert(1)'), null);
  assert.equal(safeLink('netflix', 'https://www.hulu.com/x'), null); // another service's host
  assert.equal(safeLink('mystery', 'https://www.netflix.com/x'), null);
  assert.equal(safeLink('apple', 'https://tv.apple.com/us/movie/x/umc.cmc.1'), 'https://tv.apple.com/us/movie/x/umc.cmc.1');
  assert.equal(safeLink('hbo', 'https://play.max.com/movie/1'), 'https://play.max.com/movie/1');
  assert.deepEqual(pickLinks([opt('netflix', 'subscription', 'https://evil.com/x')]), {});
});

test('LINKS: a tile finds its link through the app brand name', () => {
  const links = { netflix: 'https://www.netflix.com/title/1', prime: 'https://www.primevideo.com/x' };
  assert.equal(linkForService(links, 'Netflix'), 'https://www.netflix.com/title/1');
  assert.equal(linkForService(links, 'Amazon Prime Video'), 'https://www.primevideo.com/x');
  assert.equal(linkForService(links, 'Hulu'), null);
  assert.equal(linkForService(null, 'Netflix'), null);
});

test('LINKS: one lookup per title, counted on the monthly budget, then cached for 7 days', async () => {
  const k = linkKit();
  const used = () => k.store.loadLocal('leaving.budget')?.used ?? 0;
  assert.deepEqual(await k.leaving.linksFor(NF), { netflix: 'https://www.netflix.com/title/80057281' });
  assert.equal(k.calls.length, 1);
  assert.equal(k.calls[0].url.pathname, '/v4/shows/movie%2F80057281');
  assert.equal(k.calls[0].url.searchParams.get('country'), 'us');
  assert.equal(k.calls[0].key, 'good-key');
  assert.equal(used(), 1);
  assert.deepEqual(await k.leaving.linksFor(NF), { netflix: 'https://www.netflix.com/title/80057281' }); // hit
  assert.equal(k.calls.length, 1);
  assert.equal(used(), 1);
  const again = createLeaving({ store: browserStore(k.ls), fetchImpl: k.fetchImpl, now: () => k.clock.t, prefs: () => k.prefs }); // survives a reload
  await again.linksFor(NF);
  assert.equal(k.calls.length, 1);
  k.clock.t += 6 * 24 * 3600 * 1000;
  await k.leaving.linksFor(NF);
  assert.equal(k.calls.length, 1);
  k.clock.t += 2 * 24 * 3600 * 1000; // past 7 days: miss
  await k.leaving.linksFor(NF);
  assert.equal(k.calls.length, 2);
  assert.equal(used(), 2);
  await k.leaving.linksFor({ type: 'tv', tmdbId: 5 }); // another title: miss
  assert.equal(k.calls.length, 3);
});

test('LINKS: the cache is one capped map, oldest dropped', async () => {
  const k = linkKit({ respond: () => jsonRes(200, { streamingOptions: { us: [opt('hulu', 'subscription', 'https://www.hulu.com/x')] } }) });
  for (let i = 1; i <= LINKS_MAX + 5; i++) await k.leaving.linksFor({ type: 'movie', tmdbId: i });
  const keys = Object.keys(k.store.loadLocal('leaving.links'));
  assert.equal(keys.length, LINKS_MAX);
  assert.ok(!keys.includes('us:movie:1') && keys.includes(`us:movie:${LINKS_MAX + 5}`));
});

test('LINKS: no key, wrong country, or offline gives {} and never throws', async () => {
  const none = linkKit({ withKey: false });
  assert.deepEqual(await none.leaving.linksFor(NF), {});
  assert.equal(none.calls.length, 0);
  const abroad = linkKit({ region: 'XX' });
  assert.deepEqual(await abroad.leaving.linksFor(NF), {});
  assert.equal(abroad.calls.length, 0);
  const off = linkKit();
  off.fetchImpl.down = true;
  assert.deepEqual(await off.leaving.linksFor(NF), {});
  off.fetchImpl.down = false;
  assert.equal(Object.keys(await off.leaving.linksFor(NF)).length, 1); // a failure isn't cached
  assert.deepEqual(await linkKit().leaving.linksFor(null), {});
  const broken = linkKit({ respond: () => jsonRes(200, null) });
  assert.deepEqual(await broken.leaving.linksFor(NF), {});
});

test('LINKS: out of lookups gives {} with no request, and a 429 flags the month', async () => {
  const k = linkKit();
  k.store.saveLocal('leaving.budget', { month: dateOf(NOW).slice(0, 7), used: MAX_PER_MONTH, out: false });
  const spent = createLeaving({ store: browserStore(k.ls), fetchImpl: k.fetchImpl, now: () => k.clock.t, prefs: () => k.prefs });
  assert.deepEqual(await spent.linksFor(NF), {});
  assert.equal(k.calls.length, 0);
  const lim = linkKit({ respond: () => jsonRes(429, { message: 'Too many requests' }) });
  assert.deepEqual(await lim.leaving.linksFor(NF), {});
  assert.equal(lim.calls.length, 1);
  assert.deepEqual(await lim.leaving.linksFor(NF), {});
  assert.equal(lim.calls.length, 1);
});

test('SHARE: the page behind a shared title carries the preview tags, escaped', async () => {
  const { page, shape, default: handler } = await import('../netlify/functions/title.mjs');
  const d = { id: 155, title: 'Tom & "Jerry" <b>', release_date: '2008-07-16', overview: 'A very long line. '.repeat(40), poster_path: '/p.jpg', backdrop_path: '/b.jpg', vote_average: 8.46, vote_count: 900, genres: [{ name: 'Action' }, { name: 'Crime' }] };
  const out = page(shape('movie', d), { type: 'movie', id: 155 });
  assert.match(out, /<meta property="og:title" content="A friend thinks you’ll like Tom &amp; &quot;Jerry&quot; &lt;b&gt;">/);
  assert.match(out, /<meta property="og:description" content="Tom &amp; &quot;Jerry&quot; &lt;b&gt; \(2008\)\./);
  assert.match(out, /<meta property="og:image" content="https:\/\/image\.tmdb\.org\/t\/p\/w1280\/b\.jpg">/);
  assert.match(out, /name="twitter:card" content="summary_large_image"/);
  assert.match(out, /og:url" content="https:\/\/what-to-watch\.kriskoivisto\.com\/t\/movie\/155"/);
  assert.match(out, /★ 8\.5/);
  assert.ok(!out.includes('<b>'), 'nothing from TMDB lands unescaped');
  assert.match(out, /<a class="getapp" href="https:\/\/what-to-watch\.kriskoivisto\.com\/get"><img src="[^"]*icon-192\.png" alt="">Get the app<\/a>/, 'the app logo sits in the boxed Get the app button');
  assert.equal((out.match(/icon-192\.png/g) || []).length, 2, 'the app logo shows once in the page (the button), plus the tab icon');
  assert.match(out, /viewport-fit=cover/, 'the page runs edge to edge so the safe zones are ours to respect');
  assert.match(out, /padding:calc\(env\(safe-area-inset-top,0px\) \+ 18px\)/, 'content clears the Dynamic Island / notch');
  assert.match(out, /env\(safe-area-inset-bottom,0px\)/, 'and the home bar');
  assert.ok(!/ffd400/i.test(out), 'yellow stays out of the page (it reads as IMDb)');
  assert.ok(out.indexOf('class="getapp"') < out.indexOf('<h1>'), 'Get the app sits at the top');
  assert.ok(!/Use it on the web/.test(out), 'no web option');
  assert.ok(out.match(/og:description" content="([^"]*)"/)[1].replace(/&\w+;|&#\d+;/g, 'x').length <= 210, 'the description is trimmed');
  // No backdrop: a poster, and a small card.
  const p = page(shape('tv', { ...d, backdrop_path: null }), { type: 'tv', id: 155 });
  assert.match(p, /og:image" content="https:\/\/image\.tmdb\.org\/t\/p\/w780\/p\.jpg"/);
  assert.match(p, /twitter:card" content="summary"/);
  // TMDB has nothing: still a page, with the app's own icon.
  assert.match(page(null, { type: 'movie', id: 9 }), /og:image" content="https:\/\/what-to-watch\.kriskoivisto\.com\/icon-512\.png"/);
  // The function: bad ids are 404, good ones ask TMDB once.
  assert.equal((await handler(new Request('https://x.test/t/movie/abc'))).status, 404);
  assert.equal((await handler(new Request('https://x.test/t/person/5'))).status, 404);
  const real = globalThis.fetch; const asked = [];
  globalThis.fetch = async (u) => { asked.push(String(u)); return new Response(JSON.stringify(d), { status: 200 }); };
  try {
    const r = await handler(new Request('https://x.test/t/movie/155'));
    assert.equal(r.status, 200);
    assert.ok(asked.some((u) => /api\.themoviedb\.org\/3\/movie\/155\?/.test(u)) && asked.some((u) => /movie\/155\/watch\/providers/.test(u)), 'asks for the title and where it streams');
    assert.match(await r.text(), /og:title/);
    globalThis.fetch = async () => { throw new Error('offline'); };
    assert.equal((await handler(new Request('https://x.test/t/tv/155'))).status, 200, 'TMDB down still serves the plain page');
  } finally { globalThis.fetch = real; }
});

test('SHARE: the sharer\'s name, exact links and service tiles', async () => {
  const { page, shape, cleanName, exactLinks, tilesFor } = await import('../netlify/functions/title.mjs');
  assert.equal(cleanName('  Kris\n<script> '), 'Kris script');
  assert.equal(cleanName('x'.repeat(80)).length, 30);
  const out = page(shape('movie', { id: 1, title: 'Eli', release_date: '2010-01-01' }), { type: 'movie', id: 1, from: 'Kr<is>' });
  assert.match(out, /og:title" content="Kr is thinks you’ll like Eli"/);
  assert.match(out, /<b>Kr is<\/b> thinks you’ll like…/);
  // Only a service's own host is believed; anything else is dropped.
  const q = new URLSearchParams();
  q.append('l', 'netflix|https://www.netflix.com/title/123');
  q.append('l', 'hulu|https://evil.example/x');
  q.append('l', 'netflix|http://www.netflix.com/title/9');
  q.append('l', 'nope|https://www.netflix.com/title/1');
  assert.deepEqual(exactLinks(q), { netflix: 'https://www.netflix.com/title/123' });
  // Tiles: an exact link opens the service; the rest open the every-way-to-watch page; no repeats.
  const tiles = tilesFor({ link: 'https://tmdb.test/watch', list: [
    { provider_name: 'Netflix', logo_path: '/n.jpg' }, { provider_name: 'Netflix Standard with Ads', logo_path: '/n2.jpg' }, { provider_name: 'Tubi TV', logo_path: '/t.jpg' },
  ] }, { netflix: 'https://www.netflix.com/title/123', hulu: 'https://www.hulu.com/movie/x' });
  assert.deepEqual(tiles.map((t) => [t.name, t.href, t.exact]), [
    ['Netflix', 'https://www.netflix.com/title/123', true], ['Hulu', 'https://www.hulu.com/movie/x', true], ['Tubi TV', 'https://tmdb.test/watch', false],
  ]);
  assert.match(page(null, { type: 'movie', id: 1, tiles }), /class="svc exact" href="https:\/\/www\.netflix\.com\/title\/123"/);
  assert.match(page(null, { type: 'movie', id: 1, tiles }), /<h2 class="one">▶ One tap to watch<\/h2>/);
  assert.match(page(null, { type: 'movie', id: 1, tiles }), /<i class="play"><\/i>/);
  assert.ok(!/rent or buy|rent\/buy/i.test(page(null, { type: 'movie', id: 1, tiles, more: 'https://x.test' })), 'never rent or buy');
  assert.ok(!/One tap to watch/.test(page(null, { type: 'movie', id: 1, tiles: tiles.filter((t) => !t.exact) })), 'the banner only shows when a tile really opens the service');
  // Popular services first, one-tap ones ahead of the rest, live-TV bundles dropped, missing logos filled in.
  const list = ['fuboTV', 'Tubi TV', 'Peacock Premium', 'Hulu', 'YouTube TV', 'Netflix', 'Disney Plus', 'Amazon Prime Video'].map((n) => ({ provider_name: n, logo_path: `/${n}.jpg` }));
  assert.deepEqual(tilesFor({ link: 'x', list }, {}).map((t) => t.name), ['Netflix', 'Prime Video', 'Disney+', 'Hulu', 'Peacock', 'Tubi TV']);
  assert.deepEqual(tilesFor({ link: 'x', list }, { peacock: 'https://www.peacocktv.com/watch/asset/x' }).map((t) => t.name).slice(0, 3), ['Peacock', 'Netflix', 'Prime Video']);
  const hulu = tilesFor({ link: 'x', list: [] }, { hulu: 'https://www.hulu.com/movie/x' }, { hulu: '/hulu.jpg' });
  assert.equal(hulu[0].logo, '/hulu.jpg');
  assert.deepEqual(tilesFor({ link: 'x', list: [{ provider_name: 'fuboTV', logo_path: '/f.jpg' }] }, {}), [], 'live TV alone gets no tile');
  assert.match(page(null, { type: 'movie', id: 1, more: 'https://tmdb.test/watch' }), /More ways to watch<svg viewBox="0 0 12 12"/);
  assert.ok(!/Every way|›/.test(page(null, { type: 'movie', id: 1, more: 'https://tmdb.test/watch' })), 'the old wording and sideways arrow are gone');
});

test('SHARE: the site\'s own key gives one-tap links when the sender had none, and stays quiet otherwise', async () => {
  const { fetchLinks, page, default: handler } = await import('../netlify/functions/title.mjs');
  const body = { streamingOptions: { us: [
    { service: { id: 'hulu' }, type: 'subscription', link: 'https://www.hulu.com/movie/abc' },
    { service: { id: 'netflix' }, type: 'rent', link: 'https://www.netflix.com/title/1' },
    { service: { id: 'prime' }, type: 'subscription', link: 'https://evil.example/x' },
  ] } };
  const seen = [];
  const ok = async (u, o) => { seen.push([String(u), o.headers['X-API-Key']]); return { ok: true, status: 200, json: async () => body }; };
  let t = 1000;
  const now = () => t;
  assert.deepEqual(await fetchLinks('KEY', 'movie', 7001, 'US', { fetchImpl: ok, now }), { hulu: 'https://www.hulu.com/movie/abc' }, 'only the plan\'s own links, only a service\'s own host');
  assert.match(seen[0][0], /api\.movieofthenight\.com\/v4\/shows\/movie\/7001\?country=us$/);
  assert.equal(seen[0][1], 'KEY');
  await fetchLinks('KEY', 'movie', 7001, 'US', { fetchImpl: ok, now });
  assert.equal(seen.length, 1, 'the same title is remembered, not looked up again');
  t += 7 * 60 * 60 * 1000;
  await fetchLinks('KEY', 'movie', 7001, 'US', { fetchImpl: ok, now });
  assert.equal(seen.length, 2, 'and asked again after a few hours');
  for (const status of [429, 403, 404, 500]) assert.deepEqual(await fetchLinks('KEY', 'tv', 7002 + status, 'US', { fetchImpl: async () => ({ ok: false, status }), now }), {}, `${status} is quiet`);
  assert.deepEqual(await fetchLinks('KEY', 'tv', 7003, 'US', { fetchImpl: async () => { throw new Error('offline'); }, now }), {});
  assert.deepEqual(await fetchLinks('', 'movie', 7004, 'US', { fetchImpl: ok, now }), {}, 'no key, no lookup');
  assert.deepEqual(await fetchLinks('KEY', 'movie', 7005, 'XX', { fetchImpl: ok, now }), {}, 'an uncovered country, no lookup');
  assert.equal(seen.length, 2);
  // The page credits them when their links are used.
  assert.match(page(null, { type: 'movie', id: 1, credit: true }), /Streaming links by <a href="https:\/\/www\.movieofthenight\.com\/about\/api"/);
  assert.ok(!/Movie of the Night/.test(page(null, { type: 'movie', id: 1 })));
  // The function: no key set -> never calls them; key set and no sender links -> uses them; sender links -> doesn't spend a lookup.
  const real = globalThis.fetch; const realKey = process.env.STREAMING_KEY; const asked = [];
  globalThis.fetch = async (u, o) => {
    asked.push(String(u));
    if (String(u).includes('movieofthenight')) return new Response(JSON.stringify(body), { status: 200 });
    if (String(u).includes('watch/providers/movie?')) return new Response(JSON.stringify({ results: [{ provider_name: 'Hulu', logo_path: '/h.jpg' }] }), { status: 200 });
    return new Response(JSON.stringify({ id: 9001, title: 'Eli', release_date: '2010-01-01' }), { status: 200 });
  };
  try {
    delete process.env.STREAMING_KEY;
    let r = await (await handler(new Request('https://x.test/t/movie/9001'))).text();
    assert.ok(!asked.some((u) => u.includes('movieofthenight')) && !/One tap to watch/.test(r), 'no key: off');
    process.env.STREAMING_KEY = 'KEY';
    r = await (await handler(new Request('https://x.test/t/movie/9001'))).text();
    assert.match(r, /One tap to watch/);
    assert.match(r, /href="https:\/\/www\.hulu\.com\/movie\/abc"/);
    assert.match(r, /Streaming links by/);
    const before = asked.filter((u) => u.includes('movieofthenight')).length;
    await handler(new Request('https://x.test/t/movie/9001?l=' + encodeURIComponent('hulu|https://www.hulu.com/movie/zzz')));
    assert.equal(asked.filter((u) => u.includes('movieofthenight')).length, before, 'the sender\'s own links win and cost nothing');
  } finally { globalThis.fetch = real; if (realKey === undefined) delete process.env.STREAMING_KEY; else process.env.STREAMING_KEY = realKey; }
});

test('SUPPORT: a contact form with no email address in the public repo, and a privacy page that covers sharing and iCloud', async () => {
  const fs = await import('node:fs');
  const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const support = read('support.html'), privacy = read('privacy.html'), thanks = read('support-thanks.html');
  assert.match(support, /<form name="support" method="POST" action="\/support-thanks\.html" data-netlify="true" netlify-honeypot="company">/);
  assert.match(support, /<input type="hidden" name="form-name" value="support">/);
  assert.match(support, /name="message" required/);
  for (const [name, html] of Object.entries({ support, privacy, thanks })) {
    assert.ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(html), `${name}: no email address in a public page`);
    assert.match(html, /viewport-fit=cover/, `${name}: runs edge to edge with safe zones`);
  }
  assert.match(privacy, /iCloud/);
  assert.match(privacy, /Sharing a title/);
  assert.match(privacy, /href="\/support\.html"/);
});

test('your name for shared links: saved, trimmed, and \'\' means skipped', () => {
  const saved = { key: 'sample', profile: { ratings: [] } };
  const api = createApi({ store: { cache: { data: {} }, loadProfile: () => saved.profile, saveProfile: (p) => { saved.profile = structuredClone(p); }, loadKey: () => saved.key, saveKey() {} }, fetchImpl: demoFetch });
  assert.equal(api.status().name, null, 'never asked');
  api.settings({ name: '  Kris <b>  ' });
  assert.equal(api.status().name, 'Kris b');
  api.settings({ name: '' });
  assert.equal(api.status().name, '', 'asked, and skipped');
  api.settings({ region: 'US' });
  assert.equal(api.status().name, '', 'other settings leave it alone');
});

test('TASTE: what you tell it up front is cleaned, kept, synced and backed up', async () => {
  const { cleanTaste, hasTaste, sinceDate, emptyTaste } = await import('../public/lib/taste.js');
  assert.deepEqual(cleanTaste(null), emptyTaste());
  const t = cleanTaste({ since: 2000, genres: ['crime', 'crime', 'x y', 5], subs: ['crime:heist', 'bad'], actors: [{ id: 902, name: '  Marcus <b>Bell ', profile: '/p.jpg' }, { id: 902, name: 'Dup' }, { id: 'x', name: 'No' }, { id: 3, name: '' }] });
  assert.deepEqual(t, { since: 2000, genres: ['crime'], subs: ['crime:heist'], actors: [{ id: 902, name: 'Marcus b Bell', profile: '/p.jpg' }] });
  assert.equal(cleanTaste({ since: 1999 }).since, 0, 'only the offered years');
  assert.equal(hasTaste({ since: 2000 }), false, 'a year alone is a filter, not a taste to start from');
  assert.equal(hasTaste(t), true);
  assert.equal(sinceDate({ since: 2000 }, 'any'), '2000-01-01');
  assert.equal(sinceDate({ since: 2000 }, 'classic'), null, 'asking for Before 2000 wins');

  const store = memStore('sample');
  const api = createApi({ store, fetchImpl: demoFetch });
  assert.deepEqual(api.status().taste, emptyTaste());
  api.settings({ taste: { since: 2010, genres: ['crime'], actors: [{ id: 902, name: 'Marcus Bell' }] } });
  assert.equal(api.status().taste.since, 2010);
  assert.equal(store.saved.profile.taste.actors[0].name, 'Marcus Bell');
  const again = createApi({ store, fetchImpl: demoFetch });
  assert.deepEqual(again.status().taste.genres, ['crime']);
  const back = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  back.importData(api.exportData());
  assert.equal(back.status().taste.since, 2010);

  assert.deepEqual((await api.people('a')).people, [], 'two letters at least');
  const found = (await api.people('Marcus')).people;
  assert.deepEqual(found.map((p) => p.name), ['Marcus Bell']);
});

test('TASTE: "nothing before 2000" is a floor on everything', () => {
  const profile = { taste: { since: 2000 }, region: 'US', services: [] };
  const open = openView();
  assert.equal(discoverParams(open, 'movie', profile)['primary_release_date.gte'], '2000-01-01');
  assert.equal(discoverParams(open, 'tv', profile)['first_air_date.gte'], '2000-01-01');
  // A narrower range already past the floor stays as it is.
  assert.ok(discoverParams({ ...open, released: 'five' }, 'movie', profile)['primary_release_date.gte'] > '2000-01-01');
  assert.equal(discoverParams({ ...open, released: 'classic' }, 'movie', profile)['primary_release_date.gte'], undefined);
  assert.equal(discoverParams(open, 'movie', { region: 'US', services: [] })['primary_release_date.gte'], undefined);
  const items = [{ title: 'Old', releaseDate: '1994-03-01' }, { title: 'New', releaseDate: '2003-01-01' }, { title: 'None' }];
  assert.deepEqual(applyView(items, open, profile, { sort: false }).map((i) => i.title), ['New']);
  assert.equal(applyView(items, open, { region: 'US', services: [] }, { sort: false }).length, 3);
});

test('TASTE: Picked for you starts from your taste, and your ratings still lead', async () => {
  const api = createApi({ store: memStore('sample'), fetchImpl: demoFetch });
  assert.equal((await api.forYou()).reason, 'no-likes');

  // Cold start: favorite actor only.
  api.settings({ taste: { actors: [{ id: 902, name: 'Marcus Bell' }] } });
  let r = await api.forYou();
  assert.equal(r.reason, undefined);
  assert.ok(r.items.length > 0);
  assert.ok(r.items.every((i) => i.because.pref === 'With Marcus Bell'));
  assert.ok(r.items.some((i) => i.title === 'The Man Who Sold the Bridge'), 'his film is in');

  // A genre kind (Crime > Heists): heist titles come first and say why.
  api.settings({ taste: { genres: ['crime'], subs: ['crime:heist'] } });
  r = await api.forYou();
  assert.ok(r.items.length > 0);
  const heists = r.items.filter((i) => i.because.pref === 'Crime › Heists').map((i) => i.title);
  assert.ok(heists.includes('Heist Week') || heists.includes('The Vault Under Fifth Street'));
  assert.ok(r.items.every((i) => i.type !== undefined && !i.mine?.reaction));

  // The year floor applies to all of it.
  api.settings({ taste: { since: 2020, genres: ['crime'] } });
  r = await api.forYou();
  assert.ok(r.items.length > 0);
  assert.ok(r.items.every((i) => i.releaseDate >= '2020-01-01'));
  assert.ok(!r.items.some((i) => i.title === 'Getaway Driver'), 'a 2019 film is out');

  // With ratings, those still lead; taste adds its own picks beside them.
  api.settings({ taste: { genres: [], subs: [], actors: [{ id: 902, name: 'Marcus Bell' }] } });
  await api.mark({ list: 'ratings', type: 'movie', tmdbId: 101, score: 9 }); // bank heist doc
  r = await api.forYou();
  assert.equal(r.items[0].because.title, 'The Vault Under Fifth Street', 'your rating still ranks first');
  assert.ok(r.items.some((i) => i.because.pref === 'With Marcus Bell'), 'and his work comes in alongside');
  assert.ok(!r.items.some((i) => i.tmdbId === 101 && i.type === 'movie'), 'nothing you already rated');
});

test('SHARE APP: one /get link, a redirect we can repoint later, and a Share the app button', async () => {
  const { readFileSync } = await import('node:fs');
  const toml = readFileSync(new URL('../netlify.toml', import.meta.url), 'utf8');
  assert.match(toml, /from = "\/get"\s+to = "https:\/\/apps\.apple\.com\/us\/app\/what-should-i-watch\/id6843531380"\s+status = 302/);
  const { APP_LINK } = await import('../public/lib/config.js');
  assert.equal(APP_LINK, 'https://what-to-watch.kriskoivisto.com/get');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /id="share-app"/);
});

test('NO THANKS: the reason is saved with the pass, survives a re-mark, syncs, and can be cleared', async () => {
  const { api, store, close } = await setup();
  try {
    let m = (await api.mark({ list: 'passed', type: 'movie', tmdbId: 4 })).mine;
    assert.deepEqual([m.passed, m.why], [true, null], 'a pass starts with no reason');
    assert.equal(api.why({ type: 'movie', tmdbId: 4, why: 'old' }).why, 'old');
    m = (await api.mark({ list: 'passed', type: 'movie', tmdbId: 4 })).mine;
    assert.equal(m.why, 'old', 'passing again keeps it');
    assert.equal(store.saved.profile.passed[0].why, 'old', 'and it is in the saved list (and so in a backup)');
    assert.throws(() => api.why({ type: 'movie', tmdbId: 4, why: 'rude' }), /Bad reason/);
    assert.throws(() => api.why({ type: 'movie', tmdbId: 99, why: 'old' }), /Pass on it first/);
    assert.equal(api.why({ type: 'movie', tmdbId: 4, why: 'bad' }).why, 'bad');
    assert.equal(api.why({ type: 'movie', tmdbId: 4, why: null }).why, null, 'cleared');
    // Unmarking the pass drops the reason with it.
    api.why({ type: 'movie', tmdbId: 4, why: 'genre' });
    api.unmark({ list: 'passed', type: 'movie', tmdbId: 4 });
    m = (await api.mark({ list: 'passed', type: 'movie', tmdbId: 4 })).mine;
    assert.equal(m.why, null);
  } finally { close(); }
});

test('NO THANKS: the reason rides in the same comment as the number on TMDB lists', () => {
  const both = encodeInterest({ interest: -4, why: 'genre' });
  assert.deepEqual(decodeInterest(both), { interest: -4, why: 'genre' });
  const only = encodeInterest({ why: 'old' });
  assert.deepEqual(decodeInterest(only), { why: 'old' }, 'a reason with no number');
  assert.equal(encodeInterest({}), undefined);
  assert.deepEqual(decodeInterest(encodeInterest({ interest: 7 })), { interest: 7 }, 'a plain number is as before');
  assert.deepEqual(decodeInterest(JSON.stringify({ i: 3, w: 'rude' })), { interest: 3 }, 'an unknown reason is dropped');
  assert.deepEqual(decodeInterest('{"i":5}'), { interest: 5 }, 'comments from older builds still read');
});

test('MARKS: thumbs down, check (seen it), thumbs up (want to see it), left to right; swipe left no thanks, right want to see it, hold seen it', async () => {
  const { readFileSync } = await import('node:fs');
  const js = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const order = [...js.matchAll(/\['(pass|seen|want)', '[^']*', '[^']*', '(down|up|check)',/g)].map((x) => `${x[1]}:${x[2]}`);
  assert.deepEqual(order, ['pass:down', 'seen:check', 'want:up'], 'the poster buttons, in order');
  assert.match(js, /t\.dataset\.swipe = dx > 0 \? 'want' : 'pass'/);
  assert.match(js, /gestureMark\(t, dx > 0 \? 'want' : 'pass'\)/);
  assert.match(js, /gestureMark\(g\.tile, 'seen', g\.finger\)/);
  // The poster offers ASAP and Rainy day only; waiting is Not sure.
  assert.match(js, /const OFFER = \['asap', 'sometime'\]/);
  assert.match(js, /whenFirst\(host, finger, again \? null : 'unsure'\)/);
  const { WHYS, WHY_LABEL } = await import('../public/lib/mine.js');
  assert.deepEqual(WHYS.map((k) => WHY_LABEL[k]), ['Too old', 'Not my genre', "Heard it's bad"]);
  // No thanks offers three: not my genre, too old, something else (no reason saved; the question fizzling out is the same).
  const { WHY_OFFER, WHY_OFFER_LABEL } = await import('../public/lib/mine.js');
  assert.deepEqual(WHY_OFFER.map((k) => WHY_OFFER_LABEL[k]), ['Not my genre', 'Too old', 'Something else']);
  assert.match(js, /resolve\(b\.dataset\.qy === 'other' \? null/);
  assert.match(js, /toast\(`Rated \$\{fmtScore\(v\)\}\.`, undo\)/, 'changing a mark offers Undo');
});

test('LIGHT AND DARK: both palettes exist, the page follows the phone, dark is true dark, no page is locked to one mode', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const css = read('style.css');
  assert.match(css, /color-scheme: light dark/);
  const dark = css.match(/@media \(prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\n  \}\n\}/)[1];
  assert.match(dark, /--bg: #0d0d0d/, 'true dark, same black as the launch screen');
  for (const v of ['--surface', '--fg', '--on-fg', '--chrome', '--toast']) assert.ok(dark.includes(v + ':'), `dark sets ${v}`);
  // No white text on a --fg fill: that goes pale-on-pale in dark.
  assert.equal(/background: var\(--fg\)[^;]*;[^}]*color: #fff/.test(css), false);
  for (const f of ['index.html', 'privacy.html', 'support.html', 'support-thanks.html']) {
    const h = read(f);
    assert.match(h, /<meta name="color-scheme" content="light dark">/, f);
    assert.match(h, /theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: light\)"/, f);
    assert.match(h, /theme-color" content="#[0-9a-f]{6}" media="\(prefers-color-scheme: dark\)"/, f);
  }
  for (const f of ['privacy.html', 'support.html', 'support-thanks.html']) assert.match(read(f), /prefers-color-scheme:light/, f);
});

test('FIXES: reason buttons are centred, the search box has an X, and a poster inside a list in the detail screen still asks for a rating', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  assert.match(read('style.css'), /\.qw-btn \{ display: flex; align-items: center; justify-content: center; text-align: center;/);
  assert.match(read('index.html'), /id="q-clear"[^>]*aria-label="Clear search"/);
  const js = read('app.js');
  // The tapped poster is found again in its wall after the mark redraws it, and is asked on even when it does not leave.
  assert.match(js, /wall\?\.querySelector\(`\.tile\[data-key="\$\{key\}"\]`\)/);
  assert.match(js, /\|\| stay;/);
  assert.match(js, /\$\('#q-clear'\)\.addEventListener\('click'/);
});

test('ONE CARD: one column on a phone, and a double tap is seen it', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  assert.match(read('style.css'), /\.wall \{ display: grid; grid-template-columns: minmax\(0, 1fr\);/);
  const js = read('app.js');
  assert.match(js, /gestureMark\(tile, 'seen'\)/);
  assert.match(js, /const DOUBLE_TAP_MS = 260/);
});

test('TAP TO PLAY: a phone with no key of its own asks the site, and only believes a service\'s own address', async () => {
  const mem = new Map();
  const ls = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const asked = [];
  const answer = { links: { hulu: 'https://www.hulu.com/series/tracker', netflix: 'https://evil.example/x', paramount: 'http://www.paramountplus.com/plain' } };
  const fetchImpl = async (u) => { asked.push(String(u)); return { ok: true, status: 200, json: async () => answer }; };
  const mk = (extra) => createLeaving({ store: browserStore(ls), fetchImpl, now: () => 5_000_000, prefs: () => ({ region: 'US', brands: [] }), ...extra });
  // no key, no site: nothing, and no request
  const bare = mk({});
  assert.equal(bare.canLink(), false);
  assert.deepEqual(await bare.linksFor({ type: 'tv', tmdbId: 211288 }), {});
  assert.equal(asked.length, 0);
  // no key, with the site
  const l = mk({ siteBase: 'https://site.test/' });
  assert.equal(l.hasKey(), false);
  assert.equal(l.canLink(), true);
  assert.deepEqual(await l.linksFor({ type: 'tv', tmdbId: 211288 }), { hulu: 'https://www.hulu.com/series/tracker' }, 'a made-up host and a plain http link are dropped');
  assert.equal(asked[0], 'https://site.test/api/links?type=tv&id=211288&region=us');
  await l.linksFor({ type: 'tv', tmdbId: 211288 });
  assert.equal(asked.length, 1, 'remembered for a week, not asked again');
  // an empty answer is not remembered
  answer.links = {};
  assert.deepEqual(await l.linksFor({ type: 'movie', tmdbId: 155 }), {});
  await l.linksFor({ type: 'movie', tmdbId: 155 });
  assert.equal(asked.length, 3, 'nothing found: ask again next time');
  // errors and a cold network are quiet
  assert.deepEqual(await mk({ siteBase: 'https://site.test', fetchImpl: async () => ({ ok: false, status: 500 }) }).linksFor({ type: 'movie', tmdbId: 1 }), {});
  assert.deepEqual(await mk({ siteBase: 'https://site.test', fetchImpl: async () => { throw new Error('offline'); } }).linksFor({ type: 'movie', tmdbId: 2 }), {});
  // an uncovered country asks nobody
  const before = asked.length;
  assert.deepEqual(await createLeaving({ store: browserStore(ls), fetchImpl, siteBase: 'https://site.test', prefs: () => ({ region: 'XX', brands: [] }) }).linksFor({ type: 'movie', tmdbId: 3 }), {});
  assert.equal(asked.length, before);
});

test('TAP TO PLAY: /api/links answers from the site key, cached at the edge, quiet when it can\'t', async () => {
  const { default: handler, config } = await import('../netlify/functions/links.mjs');
  assert.equal(config.path, '/api/links');
  const body = { streamingOptions: { us: [{ service: { id: 'hulu' }, type: 'subscription', link: 'https://www.hulu.com/series/tracker' }] } };
  const real = globalThis.fetch; const realKey = process.env.STREAMING_KEY; const asked = [];
  globalThis.fetch = async (u) => { asked.push(String(u)); return new Response(JSON.stringify(body), { status: 200 }); };
  try {
    process.env.STREAMING_KEY = 'KEY';
    const ask = (q) => handler(new Request(`https://x.test/api/links?${q}`));
    const r = await ask('type=tv&id=90210&region=us');
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { links: { hulu: 'https://www.hulu.com/series/tracker' } });
    assert.equal(r.headers.get('access-control-allow-origin'), '*', 'the app (capacitor://localhost) may read it');
    assert.match(r.headers.get('netlify-cdn-cache-control'), /s-maxage=86400/);
    for (const bad of ['type=show&id=1&region=us', 'type=tv&id=abc&region=us', 'type=tv&id=1&region=xx', 'id=1']) assert.equal((await ask(bad)).status, 400, bad);
    assert.equal((await handler(new Request('https://x.test/api/links', { method: 'POST' }))).status, 405);
    assert.equal((await handler(new Request('https://x.test/api/links', { method: 'OPTIONS' }))).status, 204);
    const n = asked.length;
    delete process.env.STREAMING_KEY;
    assert.deepEqual(await (await ask('type=tv&id=90211&region=us')).json(), { links: {} }, 'no key: empty, and no lookup');
    assert.equal(asked.length, n);
    process.env.STREAMING_KEY = 'KEY';
    globalThis.fetch = async () => new Response('{}', { status: 429 });
    const q = await ask('type=tv&id=90212&region=us');
    assert.deepEqual(await q.json(), { links: {} }, 'out of lookups: empty');
    assert.match(q.headers.get('cache-control'), /max-age=300/, 'and not kept long');
  } finally { globalThis.fetch = real; if (realKey === undefined) delete process.env.STREAMING_KEY; else process.env.STREAMING_KEY = realKey; }
});

test('UX: the top bar tucks all the way with a solid strip behind the clock, cards are smaller, marks are bigger and coloured, a swipe overlay opens with the app', async () => {
  const fs = await import('node:fs');
  const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const css = read('style.css'), js = read('app.js'), html = read('index.html'), sw = read('sw.js');
  assert.match(css, /header\.tuck \{ transform: translateY\(-100%\); \}/, 'nothing of the bar is left over the status bar');
  assert.match(css, /body::before \{[^}]*position: fixed;[^}]*height: env\(safe-area-inset-top, 0px\);[^}]*background: var\(--bg\);/, 'a solid strip behind the status bar');
  assert.match(css, /@media \(max-width: 559px\) \{ \.wall > \.tile:not\(\.lrow\) \{ width: 66%; justify-self: center; \}/, 'a card is two thirds of the screen');
  assert.match(css, /\.q \{[^}]*width: 50px; height: 50px;/, 'bigger marks');
  for (const k of ['pass', 'seen', 'want']) assert.match(css, new RegExp(`\\.q\\.${k} \\{ --c: var\\(--c-`), `${k} has its own colour`);
  assert.match(js, /listadd: '<path d="M6 3h12v18l-6-4-6 4z"\/>/, 'the save icon is a bookmark with a plus');
  assert.ok(!/M4 7h11M4 12h7/.test(js), 'the old list-plus glyph is gone');
  // the overlay: arrows left and right, hold in the middle, shown every time the app opens
  assert.match(html, /id="coach"[\s\S]*NO THANKS[\s\S]*WANT TO SEE IT[\s\S]*SEEN IT[\s\S]*Tap anywhere to start/);
  assert.match(js, /const COACH_OPENS = 3;/, 'the overlay opens three times, then stays out of the way');
  assert.match(js, /function maybeGuide\(\) \{\s*if \(new URLSearchParams\(location\.search\)\.has\('noguide'\)\) return;[\s\S]*?if \(n >= COACH_OPENS\) return;[\s\S]*?showCoach\(\);/);
  assert.match(js, /\['pass', 'down', 'No thanks'\], \['seen', 'check', 'Seen it'\], \['want', 'up', 'Want to see it'\]/, 'the overlay draws the real buttons');
  assert.match(js, /coach\.addEventListener\('click', closeCoach\)/);
  assert.match(sw, /wtw-v70/);
  assert.match(sw, /startsWith\('\/api\/'\)/, 'the service worker leaves /api/ alone');
  assert.match(js, /siteBase: DEMO \? null : NEW_HOME/);
});

test('GREY: a service you did not tick is grey and dim on posters, rows and the details screen', async () => {
  const fs = await import('node:fs');
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(css, /body\.has-services \.stamp:not\(\.yours\):not\(\.more\):not\(\.none\) \{ opacity: \.55; filter: grayscale\(1\); \}/);
  assert.match(css, /body\.has-services \.rs:not\(\.yours\):not\(\.none\) \{ opacity: \.5; filter: grayscale\(1\); \}/);
  assert.match(css, /body\.has-services \.service:not\(\.yours\) \.service-logo \{ filter: grayscale\(1\); opacity: \.5; \}/);
});

test('WATCH NOW: a service tile with a link says so, with a play badge, a solid button and a hint, and goes first', async () => {
  const fs = await import('node:fs');
  const js = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.match(js, /Tap a logo to watch now/);
  assert.match(js, /<span class="service-open">Watch now<\/span>/);
  assert.match(js, /\$\{on \? 'Watch now on' : 'Open on'\} \$\{esc\(shortName\(p\)\)\}/);
  assert.match(js, /svc-play">\$\{icon\('play', true\)\}/);
  assert.match(js, /const loud = \(p\) => !!hrefOf\(p\) && \(p\.yours \|\| !status\.services\.length\);/, 'only a service you have (or any, with none picked) is loud');
  assert.match(js, /const rank = \(p\) => \(loud\(p\) \? 0 : hrefOf\(p\) \? 1 : p\.yours \? 2 : 3\);/, 'loud ones first');
  assert.match(js, /service-open quiet">Open ›/, 'a link on a service you do not have is quiet');
  assert.match(css, /\.service-open \{[^}]*background: var\(--fg\)/, 'a plain solid button');
  assert.match(css, /\.svc-play \{[^}]*position: absolute;/);
});

test('HOME: a round button over everything, shown anywhere but the top of Find, that lands on Find at the top', async () => {
  const fs = await import('node:fs');
  const read = (f) => fs.readFileSync(new URL(`../public/${f}`, import.meta.url), 'utf8');
  const js = read('app.js'), css = read('style.css'), html = read('index.html');
  assert.match(html, /<button id="home-btn" class="home-btn" type="button" aria-label="Home" hidden><\/button>/);
  assert.match(css, /\.home-btn \{[^}]*position: fixed; z-index: 32;/, 'above a title\'s details (30), below the pickers (35)');
  assert.match(js, /function atHome\(\) \{\s*return view === 'find' && !stack\.length && scrollY < 240 && !lastQuery && !browseState\.sub/);
  for (const where of ['renderSheet', 'showView', 'openCategories', 'runSearch']) {
    const body = js.slice(js.indexOf(`function ${where}(`), js.indexOf(`function ${where}(`) + 2500);
    assert.match(body, /syncHome\(\)/, `${where} keeps the button in step`);
  }
  assert.match(js, /history\.go\(-back\)/, 'Home walks the history back to its start, so a back swipe afterwards lands nowhere stale');
  assert.match(js, /if \(homePending\) finishHome\(\);/);
  assert.match(js, /home: '<path d="M4 11\.5 12 4l8 7\.5"\/>/);
});

test('PICKED FOR YOU: no "new seasons, are you caught up?" shelf is loaded on top of the picks', async () => {
  const { readFileSync } = await import('node:fs');
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const load = app.slice(app.indexOf("const one = cats.length === 1"), app.indexOf("let list = r.items.map(pickRole)"));
  assert.ok(load.length > 200 && load.length < 4000, 'found the browse loader');
  assert.doesNotMatch(load, /newSeasons|news-grid|#news/);
});

test('search: a name plus a topic ("ann lee vault") answers from that person\'s own work, not the topic alone', async () => {
  const { api, close } = await setup();
  try {
    const r = await api.search('ann lee vault');
    assert.equal(r.topic.label, 'Ann Lee + vault');
    assert.deepEqual(r.topic.items.map((i) => i.title), ['Vault Job']);
    assert.deepEqual(r.people.map((p) => p.name), ['Ann Lee']);
    // The talk-show guest spot mentions "vault" too, but guest spots are dropped.
    const none = await api.search('ann lee zzzz');
    assert.ok(!none.topic?.label?.startsWith('Ann Lee'));
  } finally { close(); }
});

test('search: "seven" finds Se7en first (titles spell numbers with digits)', async () => {
  const { api, close } = await setup();
  try {
    const r = await api.search('seven');
    assert.equal(r.items[0].title, 'Se7en');
    assert.ok(r.items.length > 1, 'the normal matches are still there after it');
    assert.deepEqual((await api.search('se7en')).items.map((i) => i.title).slice(0, 1), ['Se7en'], 'typing the stylized spelling still works');
  } finally { close(); }
});

test('number spellings: seven -> 7, se7en, and so on; queries swap one number word at a time', async () => {
  const { stylizedSpellings, numberQueries, alnum } = await import('../public/lib/numbers.js');
  assert.ok(['7', 'se7en', '7even', 'seve7'].every((s) => stylizedSpellings('seven').includes(s)));
  assert.deepEqual(stylizedSpellings('banana'), []);
  assert.ok(numberQueries("ocean's eleven").includes("ocean's 11"));
  assert.deepEqual(numberQueries('heat'), []);
  assert.equal(alnum("Ocean's 11"), alnum('oceans 11'));
});

test('PREFERENCES: no limit on favorite genres, kinds or actors, or on service picks', async () => {
  const { cleanTaste } = await import('../public/lib/taste.js');
  const { cleanView } = await import('../public/lib/filters.js');
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const t = cleanTaste({ genres: many(30, (i) => `g${i}`), subs: many(30, (i) => `c${i}:k${i}`), actors: many(40, (i) => ({ id: i + 1, name: `Actor ${i}`, profile: null })) });
  assert.equal(t.genres.length, 30);
  assert.equal(t.subs.length, 30);
  assert.equal(t.actors.length, 40);
  assert.equal(cleanView({ where: 'pick', picks: many(35, (i) => ({ id: i + 1, name: `S${i}` })) }).picks.length, 35);
});

test('PREFERENCES: with more than six favorite actors, every one gets a turn as the days go by', async () => {
  const { tastePicks } = await import('../public/lib/tastepicks.js');
  const actors = Array.from({ length: 15 }, (_, i) => ({ id: i + 1, name: `A${i}`, profile: null }));
  const asked = new Set();
  const tmdb = { person: async (id) => { asked.add(id); return { credits: [] }; }, details: async () => null };
  const { setup: _ } = { setup: null };
  for (let day = 0; day < 5; day++) {
    await tastePicks(tmdb, { ratings: [], watchlist: [], passed: [], taste: { actors }, view: {}, kind: 'all', region: 'US', services: [] }, { now: day * 864e5 }).catch(() => {});
  }
  assert.equal(asked.size, 15);
});

test('SHARE LINKS: a shared title link opens the app (entitlement, site file header, native hand-off, page handler)', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const host = /SHARE_BASE = 'https:\/\/([^']+)'/.exec(read('public/app.js'))[1];
  assert.match(read('what-to-watch-ios/ios/App/App/App.entitlements'), new RegExp(`applinks:${host.replace(/\./g, '\\.')}`));
  assert.match(read('netlify.toml'), /for = "\/\.well-known\/apple-app-site-association"[\s\S]*?application\/json/);
  const swift = read('what-to-watch-ios/ios/App/App/ShellViewController.swift');
  assert.ok(swift.includes(`static let host = "${host}"`), 'the app only takes links from the site\'s own address');
  assert.match(swift, /\^\/t\/\(movie\|tv\)\/\[0-9\]\+\$/);
  assert.match(read('what-to-watch-ios/ios/App/App/AppDelegate.swift'), /willConnectTo[\s\S]*connectionOptions\.userActivities/);
  assert.match(read('.github/workflows/what-to-watch-ios.yml'), /asc\.py cap "\$BUNDLE_ID" ASSOCIATED_DOMAINS/);
  const app = read('public/app.js');
  assert.match(app, /window\.wtwOpenLink = \(path\) =>/);
  assert.ok(app.includes("/^\\/t\\/(movie|tv)\\/(\\d+)$/"), 'the page takes only /t/movie/123 or /t/tv/123');
});

test('RECENTS: searches and opened titles are kept newest first, de-duplicated, capped, and can be removed', async () => {
  const { createRecents } = await import('../public/lib/recents.js');
  const mem = new Map();
  const ls = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
  const r = createRecents(ls);
  assert.deepEqual(r.searches(), []);
  r.addSearch('brad pitt dog'); r.addSearch('  seven '); r.addSearch('Brad Pitt  DOG'); r.addSearch('   ');
  assert.deepEqual(r.searches(), ['Brad Pitt DOG', 'seven']);
  r.removeSearch('SEVEN');
  assert.deepEqual(r.searches(), ['Brad Pitt DOG']);
  for (let i = 0; i < 70; i++) r.addSearch(`q${i}`);
  assert.equal(r.searches().length, 50);
  assert.equal(r.searches()[0], 'q69');
  r.addTitle({ type: 'movie', tmdbId: 807, title: 'Se7en', year: 1995, poster: '/a.jpg' });
  r.addTitle({ type: 'tv', tmdbId: 1, title: 'Show', poster: null });
  r.addTitle({ type: 'movie', tmdbId: 807, title: 'Se7en', year: 1995, poster: '/a.jpg' });
  r.addTitle({ type: 'person', tmdbId: 5, title: 'Nope' });
  assert.deepEqual(r.titles().map((t) => t.key), ['movie:807', 'tv:1']);
  assert.equal(createRecents(ls, 'wtw.demo.').titles().length, 0, 'sample mode keeps its own');
  r.clear();
  assert.deepEqual([r.searches(), r.titles()], [[], []]);
  const bad = createRecents({ getItem: () => '{not json', setItem() { throw new Error('full'); } });
  assert.deepEqual(bad.searches(), []);
  assert.doesNotThrow(() => bad.addSearch('x'));
});
