// Your taste: what you tell the app up front, so Picked for you has something
// to go on before (and alongside) your ratings. Kept pure, no imports, so the
// filters can use it too.
//
//   since   no titles older than this year (0 = any)
//   genres  favorite category keys ("crime", "scifi")
//   subs    favorite kinds, "category:kind" ("crime:heist")
//   actors  favorite people, { id, name, profile }
export const SINCE = [0, 1970, 1980, 1990, 2000, 2010, 2020];
export const TASTE_MAX = { genres: 12, subs: 12, actors: 12 };
const KEY = /^[a-z0-9-]{1,24}$/;

export const emptyTaste = () => ({ since: 0, genres: [], subs: [], actors: [] });

export function cleanTaste(t) {
  const out = emptyTaste();
  if (!t || typeof t !== 'object') return out;
  if (SINCE.includes(t.since)) out.since = t.since;
  const uniq = (list, ok, max) => [...new Set((Array.isArray(list) ? list : []).filter(ok))].slice(0, max);
  out.genres = uniq(t.genres, (k) => typeof k === 'string' && KEY.test(k), TASTE_MAX.genres);
  out.subs = uniq(t.subs, (k) => typeof k === 'string' && /^[a-z0-9-]{1,24}:[a-z0-9-]{1,24}$/.test(k), TASTE_MAX.subs);
  const seen = new Set();
  for (const a of Array.isArray(t.actors) ? t.actors : []) {
    if (!Number.isInteger(a?.id) || seen.has(a.id)) continue;
    seen.add(a.id);
    const name = String(a.name ?? '').replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!name) continue;
    out.actors.push({ id: a.id, name, profile: typeof a.profile === 'string' && a.profile.startsWith('/') ? a.profile.slice(0, 80) : null });
    if (out.actors.length >= TASTE_MAX.actors) break;
  }
  return out;
}

export const hasTaste = (t) => {
  const c = cleanTaste(t);
  return c.genres.length + c.subs.length + c.actors.length > 0;
};
export const hasAnyTaste = (t) => hasTaste(t) || cleanTaste(t).since > 0;

// The earliest date allowed, as "YYYY-01-01", or null. A view that asks for
// "Before 2000" is an explicit ask and wins over it.
export function sinceDate(taste, released) {
  const s = cleanTaste(taste).since;
  return s && released !== 'classic' ? `${s}-01-01` : null;
}
