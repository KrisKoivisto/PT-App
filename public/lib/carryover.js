// The iPhone app used to open the website, so the list, ratings and settings
// lived in the web view's storage for https://what-to-watch-kk.netlify.app.
// The app now ships the screens inside it (origin capacitor://localhost), and
// storage is per origin, so that data is invisible to the new pages. On launch
// the app's native side reads the old origin's storage (read only: the old copy
// is never touched) and this file copies it across, once.
//
// Rules, because a lost list is worse than anything:
//  - never overwrite a list that has titles on it;
//  - only mark it done after the copy was read back and checked;
//  - a failed or empty read does not mark anything, so it tries again next launch
//    (empty reads stop after TRIES launches, so a brand new user isn't slowed down).

export const MARK = 'wtw.carried';
export const TRIES = 'wtw.carryTries';
export const MAX_EMPTY_TRIES = 3;
const LISTS = ['ratings', 'watchlist', 'maybe', 'passed'];
const SKIP = new Set([MARK, TRIES, 'wtw.cache']);

// The Android app serves its bundled pages from https://localhost (no port) and adds its tag to the
// user agent. Both are needed, so neither the website nor a dev server on localhost counts.
export const inAndroidApp = (loc = globalThis.location, ua = globalThis.navigator?.userAgent ?? '') =>
  loc?.protocol === 'https:' && loc.hostname === 'localhost' && !loc.port && /WhatToWatchApp\//.test(ua);

// Running inside a bundled app, iPhone or Android (not the website, not the old remote shell).
export const inBundledApp = (loc = globalThis.location, ua = globalThis.navigator?.userAgent ?? '') =>
  loc?.protocol === 'capacitor:' || inAndroidApp(loc, ua);

export function hasTitles(profileJson) {
  try {
    const p = JSON.parse(profileJson);
    return !!p && typeof p === 'object' && LISTS.some((l) => Array.isArray(p[l]) && p[l].length > 0);
  } catch {
    return false;
  }
}
const isObject = (json) => {
  try { const p = JSON.parse(json); return !!p && typeof p === 'object' && !Array.isArray(p); } catch { return false; }
};
const signedIn = (json) => { try { return !!JSON.parse(json)?.accessToken; } catch { return false; } };

// Asks the native side for the old origin's storage. Resolves to
// { ok, data: { key: string } } or null when it can't be had.
export async function readLegacy(g = globalThis, timeoutMs = 15000) {
  const h = g.webkit?.messageHandlers?.wtwLegacy;
  if (!h) return null;
  try {
    const r = await Promise.race([h.postMessage('read'), new Promise((_, no) => setTimeout(no, timeoutMs))]);
    const out = typeof r === 'string' ? JSON.parse(r) : r;
    return out && out.ok && out.data && typeof out.data === 'object' ? out : null;
  } catch {
    return null;
  }
}

// ls: localStorage-like. read: () => Promise<{ ok, data } | null>.
// Returns { status, copied? }: done | has-data | unavailable | empty | failed | imported
export async function carryOver({ ls, read }) {
  if (ls.getItem(MARK)) return { status: 'done' };
  if (hasTitles(ls.getItem('wtw.profile'))) { ls.setItem(MARK, 'had-data'); return { status: 'has-data' }; }

  const got = await read();
  if (!got) return { status: 'unavailable' };

  const keys = Object.keys(got.data).filter((k) => k.startsWith('wtw.') && !k.startsWith('wtw.demo.') && !SKIP.has(k) && typeof got.data[k] === 'string');
  const profile = got.data['wtw.profile'];
  const worth = (profile && isObject(profile)) || (got.data['wtw.sync'] && signedIn(got.data['wtw.sync'])) || got.data['wtw.key'];
  if (!worth) {
    const n = Number(ls.getItem(TRIES) || 0) + 1;
    try { ls.setItem(TRIES, String(n)); if (n >= MAX_EMPTY_TRIES) ls.setItem(MARK, 'empty'); } catch {}
    return { status: 'empty' };
  }

  try {
    for (const k of keys) {
      const v = got.data[k];
      if (k === 'wtw.profile') { if (!isObject(v)) continue; }
      else if (k === 'wtw.sync') { if (!isObject(v) || signedIn(ls.getItem(k) ?? '')) continue; }
      else if (ls.getItem(k) !== null) continue; // anything already here stays
      ls.setItem(k, v);
      if (ls.getItem(k) !== v) throw new Error('read-back mismatch');
    }
  } catch {
    return { status: 'failed' };
  }
  if (profile && isObject(profile) && ls.getItem('wtw.profile') !== profile) return { status: 'failed' };
  ls.setItem(MARK, '1');
  return { status: 'imported', copied: keys.length, titles: hasTitles(profile ?? '') };
}
