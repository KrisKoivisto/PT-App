import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pullCloud, withCloud, mergeProfiles, takeCloud } from '../public/lib/cloud.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), m }; };
// A fake iCloud: what the native CloudStore would hold.
const fakeCloud = (start = null) => {
  const box = { value: start == null ? null : JSON.stringify(start), writes: 0 };
  const g = { webkit: { messageHandlers: { wtwCloud: { postMessage: async (msg) => {
    if (msg.op === 'get') return box.value;
    box.value = msg.value; box.writes++; return true;
  } } } } };
  return { g, box, read: () => JSON.parse(box.value) };
};
const store = (profile = null) => ({ p: profile, loadProfile() { return this.p; }, saveProfile(p) { this.p = p; } });
const t = (id, extra = {}) => ({ type: 'movie', tmdbId: id, title: `T${id}`, ...extra });

test('CLOUD: a new phone or a reinstall gets the list back from iCloud', async () => {
  const c = fakeCloud({ at: 500, profile: { ratings: [t(1)], watchlist: [t(2)], maybe: [], passed: [] } });
  const s = store(null);
  const ls = mem();
  assert.equal(await pullCloud(s, ls, c.g), true);
  assert.deepEqual(s.p.watchlist.map((i) => i.tmdbId), [2]);
  assert.equal(ls.getItem('wtw.savedAt'), '500');
});

test('CLOUD: a phone with a list from before iCloud keeps it and merges, never wiped by a thinner copy', async () => {
  const c = fakeCloud({ at: 900, profile: { ratings: [], watchlist: [t(5)], maybe: [], passed: [] } });
  const s = store({ ratings: [t(1), t(2)], watchlist: [t(3)], maybe: [], passed: [t(5)] });
  assert.equal(await pullCloud(s, mem(), c.g), true);
  assert.deepEqual(s.p.ratings.map((i) => i.tmdbId), [1, 2]);
  assert.deepEqual(s.p.watchlist.map((i) => i.tmdbId).sort(), [3, 5]);
  assert.deepEqual(s.p.passed, [], "iCloud's mark wins for a title both have");
  assert.deepEqual(c.read().profile.ratings.map((i) => i.tmdbId), [1, 2], 'and the merge goes up to iCloud');
});

test('CLOUD: newer side wins after that, and a first run sends the list up', async () => {
  const c = fakeCloud(null);
  const s = store({ ratings: [t(1)], watchlist: [], maybe: [], passed: [] });
  const ls = mem();
  assert.equal(await pullCloud(s, ls, c.g), false);
  assert.deepEqual(c.read().profile.ratings.map((i) => i.tmdbId), [1]);
  // another device saves later: this one takes it
  c.box.value = JSON.stringify({ at: Number(ls.getItem('wtw.savedAt')) + 10, profile: { ratings: [], watchlist: [t(9)], maybe: [], passed: [] } });
  assert.equal(await pullCloud(s, ls, c.g), true);
  assert.deepEqual(s.p.watchlist.map((i) => i.tmdbId), [9]);
  // this device is newer: nothing comes down
  ls.setItem('wtw.savedAt', String(Date.now() + 1e6));
  assert.equal(await pullCloud(s, ls, c.g), false);
});

test('CLOUD: saves go up a beat after the last change, as one write', async () => {
  const c = fakeCloud(null);
  const base = store(null);
  const ls = mem();
  const s = withCloud(base, ls, c.g, 20);
  s.saveProfile({ ratings: [t(1)] });
  s.saveProfile({ ratings: [t(1), t(2)] });
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(c.box.writes, 1);
  assert.equal(c.read().profile.ratings.length, 2);
  assert.ok(Number(ls.getItem('wtw.savedAt')) > 0);
  assert.equal(takeCloud(null, 0), false);
  assert.deepEqual(mergeProfiles({ ratings: [] }, { ratings: [t(4)] }).ratings.map((i) => i.tmdbId), [4]);
});
