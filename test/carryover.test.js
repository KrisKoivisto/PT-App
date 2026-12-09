import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOver, hasTitles, inBundledApp, readLegacy, MARK, TRIES, MAX_EMPTY_TRIES } from '../public/lib/carryover.js';

const mem = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const profile = (extra = {}) => JSON.stringify({ region: 'US', ratings: [{ tmdbId: 1, type: 'movie', score: 5 }], watchlist: [], maybe: [], passed: [], ...extra });
const legacy = (data) => async () => ({ ok: true, data });

test('copies the old list across, marks it done, and leaves nothing out', async () => {
  const ls = mem();
  const old = { 'wtw.profile': profile(), 'wtw.key': 'abc', 'wtw.sync': JSON.stringify({ accessToken: 't' }), 'wtw.moved': '1', 'wtw.cache': '{"big":1}', 'wtw.demo.profile': '{}' };
  const r = await carryOver({ ls, read: legacy(old) });
  assert.equal(r.status, 'imported');
  assert.equal(ls.getItem('wtw.profile'), old['wtw.profile']);
  assert.equal(ls.getItem('wtw.sync'), old['wtw.sync']);
  assert.equal(ls.getItem('wtw.key'), 'abc');
  assert.equal(ls.getItem('wtw.cache'), null);
  assert.equal(ls.getItem('wtw.demo.profile'), null);
  assert.equal(ls.getItem(MARK), '1');
});

test('only runs once', async () => {
  const ls = mem();
  await carryOver({ ls, read: legacy({ 'wtw.profile': profile() }) });
  let asked = 0;
  const r = await carryOver({ ls, read: async () => { asked++; return null; } });
  assert.equal(r.status, 'done');
  assert.equal(asked, 0);
});

test('never overwrites a list that already has titles', async () => {
  const mine = profile({ ratings: [{ tmdbId: 9, type: 'tv' }] });
  const ls = mem({ 'wtw.profile': mine });
  let asked = 0;
  const r = await carryOver({ ls, read: async () => { asked++; return { ok: true, data: { 'wtw.profile': profile() } }; } });
  assert.equal(r.status, 'has-data');
  assert.equal(ls.getItem('wtw.profile'), mine);
  assert.equal(asked, 0);
});

test('a blank profile (nothing marked yet) is replaced by the old list', async () => {
  const ls = mem({ 'wtw.profile': JSON.stringify({ region: 'US', ratings: [], watchlist: [], maybe: [], passed: [] }) });
  const r = await carryOver({ ls, read: legacy({ 'wtw.profile': profile() }) });
  assert.equal(r.status, 'imported');
  assert.equal(hasTitles(ls.getItem('wtw.profile')), true);
});

test('keeps a TMDB sign-in already on this device', async () => {
  const here = JSON.stringify({ accessToken: 'new' });
  const ls = mem({ 'wtw.sync': here });
  await carryOver({ ls, read: legacy({ 'wtw.profile': profile(), 'wtw.sync': JSON.stringify({ accessToken: 'old' }) }) });
  assert.equal(ls.getItem('wtw.sync'), here);
});

test('no native side, or a failed read: nothing marked, tries again next launch', async () => {
  const ls = mem();
  assert.equal((await carryOver({ ls, read: async () => null })).status, 'unavailable');
  assert.equal(ls.getItem(MARK), null);
});

test('an empty old store is retried a few launches, then stops', async () => {
  const ls = mem();
  for (let i = 1; i < MAX_EMPTY_TRIES; i++) {
    assert.equal((await carryOver({ ls, read: legacy({}) })).status, 'empty');
    assert.equal(ls.getItem(MARK), null);
  }
  assert.equal((await carryOver({ ls, read: legacy({}) })).status, 'empty');
  assert.equal(ls.getItem(MARK), 'empty');
  assert.equal(ls.getItem(TRIES), String(MAX_EMPTY_TRIES));
});

test('a write that does not stick is reported and not marked done', async () => {
  const ls = mem();
  ls.setItem = () => { throw new Error('quota'); };
  const r = await carryOver({ ls, read: legacy({ 'wtw.profile': profile() }) });
  assert.equal(r.status, 'failed');
  assert.equal(ls.getItem(MARK), null);
});

test('a corrupt old profile is not copied', async () => {
  const ls = mem();
  const r = await carryOver({ ls, read: legacy({ 'wtw.profile': 'not json', 'wtw.key': 'k' }) });
  assert.equal(ls.getItem('wtw.profile'), null);
  assert.equal(r.status, 'imported');
});

test('readLegacy talks to the native handler and tolerates its absence', async () => {
  assert.equal(await readLegacy({}), null);
  const g = { webkit: { messageHandlers: { wtwLegacy: { postMessage: async (m) => { assert.equal(m, 'read'); return JSON.stringify({ ok: true, data: { 'wtw.key': 'k' } }); } } } } };
  assert.deepEqual(await readLegacy(g), { ok: true, data: { 'wtw.key': 'k' } });
  const bad = { webkit: { messageHandlers: { wtwLegacy: { postMessage: async () => 'garbage' } } } };
  assert.equal(await readLegacy(bad), null);
  const hang = { webkit: { messageHandlers: { wtwLegacy: { postMessage: () => new Promise(() => {}) } } } };
  assert.equal(await readLegacy(hang, 20), null);
});

test('inBundledApp is only true on the capacitor scheme', () => {
  assert.equal(inBundledApp({ protocol: 'capacitor:' }), true);
  assert.equal(inBundledApp({ protocol: 'https:' }), false);
  assert.equal(inBundledApp({ protocol: 'http:' }), false);
});
