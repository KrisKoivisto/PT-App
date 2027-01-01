// The list in iCloud (iPhone and iPad app only): saved under the Apple ID the
// device is signed in with, so a new phone, a reinstall or an iPad gets it
// back with no account to make. The native side is CloudStore in
// what-to-watch-ios/ios/App/App/ShellViewController.swift.
//
// What's saved: { at, profile }, `at` being when the profile last changed.
// The newer side wins: opening the app takes iCloud's copy only when it is
// newer than this device's. Key-value storage holds 1 MB per app, so a list
// bigger than that stays on the device only.

//
// The Android app saves the same { at, profile } in a file of its own (ListStore in
// what-to-watch-android), which Android's backup takes along to a new phone.

const MAX = 900_000; // iCloud's limit; the Android file has none that matters
function handler(g) {
  const ios = g.webkit?.messageHandlers?.wtwCloud;
  if (ios) return ios;
  const a = g.wtwStore;
  if (!a) return undefined;
  return { max: 20_000_000, postMessage: async ({ op, value }) => (op === 'get' ? a.get() || null : a.set(value)) };
}
export const cloudReady = (g = globalThis) => !!handler(g);

export async function cloudGet(g = globalThis) {
  try {
    const s = await handler(g)?.postMessage({ op: 'get' });
    const v = s ? JSON.parse(s) : null;
    return v && Number.isFinite(v.at) && v.profile && typeof v.profile === 'object' ? v : null;
  } catch { return null; }
}

export async function cloudSet(value, g = globalThis) {
  const s = JSON.stringify(value);
  if (s.length > (handler(g)?.max ?? MAX)) return false;
  try { return !!(await handler(g)?.postMessage({ op: 'set', value: s })); } catch { return false; }
}

// Which copy to use: iCloud's, when it is newer than this device's.
export const takeCloud = (cloud, localAt) => !!cloud && cloud.at > (Number(localAt) || 0);

// Wraps a store so every saved profile also goes to iCloud (a second after the
// last change, so a run of taps is one write), stamped with when it changed.
export function withCloud(store, ls, g = globalThis, wait = 1000) {
  let timer = null;
  let pending = null;
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    if (pending) cloudSet(pending, g);
    pending = null;
  };
  return {
    ...store,
    saveProfile(p) {
      store.saveProfile(p);
      const at = Date.now();
      try { ls.setItem('wtw.savedAt', String(at)); } catch {}
      pending = { at, profile: p };
      clearTimeout(timer);
      timer = setTimeout(flush, wait);
    },
    flushCloud: flush,
  };
}

// A list saved before iCloud came in has no time on it, so neither side can
// be called newer: keep everything from both. A title on a list in iCloud
// keeps iCloud's mark; the device adds the titles iCloud doesn't have.
const LISTS = ['ratings', 'watchlist', 'maybe', 'passed'];
const idOf = (i) => `${i.type}:${i.tmdbId ?? i.imdbId}`;
export function mergeProfiles(cloud, local) {
  const out = { ...local, ...cloud };
  const inCloud = new Set(LISTS.flatMap((l) => (cloud[l] ?? []).map(idOf)));
  for (const l of LISTS) out[l] = [...(cloud[l] ?? []), ...(local[l] ?? []).filter((i) => !inCloud.has(idOf(i)))];
  return out;
}
const count = (p) => LISTS.reduce((n, l) => n + (p?.[l]?.length ?? 0), 0);

// On open (and when the app comes back to the front): take iCloud's copy if
// it's newer. Returns true when the device's copy was replaced.
export async function pullCloud(store, ls, g = globalThis) {
  const cloud = await cloudGet(g);
  let localAt = 0;
  try { localAt = Number(ls.getItem('wtw.savedAt')) || 0; } catch {}
  const local = store.loadProfile();
  if (cloud && !localAt && count(local)) {
    const at = Date.now();
    const merged = mergeProfiles(cloud.profile, local);
    store.saveProfile(merged);
    try { ls.setItem('wtw.savedAt', String(at)); } catch {}
    await cloudSet({ at, profile: merged }, g);
    return true;
  }
  if (!takeCloud(cloud, localAt)) {
    // This device has something iCloud doesn't (first run with iCloud, or iCloud is behind): send it up.
    const p = local;
    if (p && (!cloud || cloud.at < localAt || !localAt)) await cloudSet({ at: localAt || Date.now(), profile: p }, g);
    if (p && !localAt) try { ls.setItem('wtw.savedAt', String(Date.now())); } catch {}
    return false;
  }
  store.saveProfile(cloud.profile);
  try { ls.setItem('wtw.savedAt', String(cloud.at)); } catch {}
  return true;
}
