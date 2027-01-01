import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inAndroidApp, inBundledApp } from '../public/lib/carryover.js';
import { cloudReady, cloudGet, cloudSet, pullCloud } from '../public/lib/cloud.js';
import { backAction, readState, installAndroid, WORDS, HIDE } from '../public/lib/android.js';

const UA = 'Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile WhatToWatchApp/1';
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the Android app is https://localhost with the app tag, and nothing else is', () => {
  const app = { protocol: 'https:', hostname: 'localhost', port: '' };
  assert.equal(inAndroidApp(app, UA), true);
  assert.equal(inBundledApp(app, UA), true);
  assert.equal(inAndroidApp(app, 'Mozilla/5.0 Chrome/140'), false);
  for (const loc of [
    { protocol: 'http:', hostname: 'localhost', port: '8123' },
    { protocol: 'http:', hostname: 'localhost', port: '' },
    { protocol: 'https:', hostname: 'localhost', port: '8443' },
    { protocol: 'https:', hostname: 'what-to-watch.kriskoivisto.com', port: '' },
    { protocol: 'capacitor:', hostname: 'localhost', port: '' },
  ]) assert.equal(inAndroidApp(loc, UA), false, JSON.stringify(loc));
  assert.equal(inBundledApp({ protocol: 'https:', hostname: 'what-to-watch.kriskoivisto.com', port: '' }, UA), false);
});

const fakeStore = () => {
  let saved = '';
  return { get: () => saved, set: (v) => { saved = v; return true; }, shared: [], share(...a) { this.shared.push(a); } };
};
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const profileStore = (p = null) => ({ loadProfile: () => p, saveProfile: (x) => { p = x; } });

test('the list goes to the Android file and comes back on a fresh install', async () => {
  const g = { wtwStore: fakeStore() };
  assert.equal(cloudReady(g), true);
  assert.equal(await cloudGet(g), null);
  const profile = { watchlist: [{ type: 'movie', tmdbId: 807 }] };
  assert.equal(await cloudSet({ at: 5, profile }, g), true);
  const fresh = profileStore();
  assert.equal(await pullCloud(fresh, mem(), g), true);
  assert.deepEqual(fresh.loadProfile(), profile);
});

test('a list too big for iCloud still fits the Android file', async () => {
  const big = { at: 1, profile: { note: 'x'.repeat(1_000_000) } };
  assert.equal(await cloudSet(big, { wtwStore: fakeStore() }), true);
  assert.equal(await cloudSet(big, { webkit: { messageHandlers: { wtwCloud: { postMessage: async () => true } } } }), false);
});

test('Back closes what is on top, then the search, then returns to Find, then leaves', () => {
  const s = { ask: true, namePanel: true, catSheet: true, catSheetDrilled: true, panel: true, guide: true, coach: true, sheet: true, view: 'settings', search: true, demo: true };
  const order = [];
  const off = { ask: 'ask', name: 'namePanel', 'cat-back': 'catSheetDrilled', 'cat-done': 'catSheet', panel: 'panel', guide: 'guide', coach: 'coach', sheet: 'sheet', search: 'search', demo: 'demo' };
  for (let a = backAction(s); a !== 'leave'; a = backAction(s)) {
    order.push(a);
    if (a === 'settings' || a === 'list') s.view = 'find'; else s[off[a]] = false;
  }
  assert.deepEqual(order, ['ask', 'name', 'cat-back', 'cat-done', 'panel', 'guide', 'coach', 'sheet', 'settings', 'search', 'demo']);
  assert.equal(backAction({ view: 'list' }), 'list');
});

test('every element the Android code reaches for is in the page', () => {
  const html = read('public/index.html');
  const ids = [];
  readState({ getElementById: (id) => { ids.push(id); return null; } });
  for (const id of [...ids, 'close-settings', 'sheet-close', 'q-clear', 'catsheet-done', 'icloud-note', 'backup-card', 'home-screen-card']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
});

test('Android wording never says iCloud, App Store, iPhone or Apple', () => {
  for (const [, text] of WORDS) assert.doesNotMatch(text, /iCloud|App Store|iPhone|iPad|Apple/);
  assert.ok(HIDE.includes('#home-screen-card'));
});

test('installing gives the page a Back handler and a share sheet', async () => {
  const store = fakeStore();
  const el = { hidden: true, value: '' };
  const g = { wtwStore: store, navigator: {}, location: { search: '' }, document: { getElementById: () => el, querySelector: () => ({}), createElement: () => ({}), head: { append() {} } } };
  installAndroid({ closeGuide() {} }, g);
  assert.equal(g.wtwBack(), false);
  await g.navigator.share({ title: 'T', text: 'hi', url: 'https://example.com' });
  assert.deepEqual(store.shared, [['T', 'hi', 'https://example.com']]);
});
