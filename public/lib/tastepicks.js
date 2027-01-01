import { CATEGORIES, subsOf, browse, detail, matchesKind } from './browse.js';
import { pool } from './tmdb.js';
import { seenSet, isSeen } from './titles.js';
import { applyView, cleanView } from './filters.js';
import { cleanTaste } from './taste.js';

// Does a title belong to this category (and kind of it, e.g. Crime > Heists)?
export function fits(item, catKey, subKey = null) {
  const cat = CATEGORIES.find((c) => c.key === catKey);
  if (!cat) return false;
  const kws = new Set((item.keywords ?? []).map((k) => k.id));
  const inCat = cat.keywords ? cat.keywords.some((k) => kws.has(k)) : (item.genres ?? []).some((g) => (cat[item.type] ?? []).includes(g));
  if (!inCat) return false;
  if (!subKey) return true;
  const sub = subsOf(catKey).find((s) => s.key === subKey);
  if (!sub) return false;
  if (sub.genres) return (item.genres ?? []).some((g) => (sub.genres[item.type] ?? []).includes(g));
  return (sub.keywords ?? []).some((k) => kws.has(k));
}

const nameOf = (catKey, subKey) => {
  const c = CATEGORIES.find((x) => x.key === catKey);
  const s = subKey && subsOf(catKey).find((x) => x.key === subKey);
  return s ? `${c.name} › ${s.name}` : c?.name ?? '';
};

// How much a title is what you said you like: a favorite actor, a favorite
// kind (Crime > Heists), a favorite genre. 0 to 0.9, with the reason to show.
// `cast` maps "type:id" to the favorite actor whose best-known work it is.
export function tasteFit(item, taste, cast = new Map()) {
  let score = 0;
  let pref = null;
  const take = (add, label) => { if (add > 0) { score += add; pref ??= label; } };
  const actor = cast.get(`${item.type}:${item.tmdbId}`);
  if (actor) take(0.3, `With ${actor}`);
  for (const s of taste.subs) {
    const [c, k] = s.split(':');
    if (fits(item, c, k)) { take(0.35, nameOf(c, k)); break; }
  }
  for (const g of taste.genres) if (fits(item, g)) { take(0.2, nameOf(g)); break; }
  return { score: Math.min(0.9, score), pref };
}

const DAY = 24 * 60 * 60 * 1000;

// Titles for what you said you like, ready to mix into Picked for you: the
// best-known work of your favorite actors, and a page of each favorite genre
// or kind (a few per visit, rotating, so it isn't the same list each day).
// Anything you've marked is left out; your filters (and the year floor) apply.
export async function tastePicks(tmdb, profile, { now = Date.now() } = {}) {
  const taste = cleanTaste(profile.taste);
  const view = cleanView(profile.view);
  const skip = seenSet([...profile.ratings, ...profile.watchlist, ...(profile.passed ?? [])]);

  const cast = new Map();
  const entries = [];
  // Six favorite actors a visit so it stays quick; with more than six, the six rotate daily so every one gets its turn.
  const dayNo = Math.floor(now / DAY);
  const people = taste.actors.length <= 6 ? taste.actors
    : Array.from({ length: 6 }, (_, n) => taste.actors[(dayNo * 6 + n) % taste.actors.length]);
  const found = await pool(people, 6, (a) => tmdb.person(a.id).catch(() => null));
  found.forEach((p, i) => {
    for (const c of (p?.credits ?? []).slice(0, 12)) {
      const k = `${c.type}:${c.id}`;
      if (!cast.has(k)) { cast.set(k, people[i].name); entries.push({ type: c.type, id: c.id }); }
    }
  });

  const kinds = [
    ...taste.subs.map((s) => s.split(':')),
    ...taste.genres.map((g) => [g, null]),
  ];
  const day = Math.floor(now / DAY);
  const take = Math.min(4, kinds.length);
  const chosen = Array.from({ length: take }, (_, n) => kinds[(day + n) % kinds.length]);

  const [lists, actorItems] = await Promise.all([
    pool(chosen, 4, ([category, sub]) => browse(tmdb, profile, { category, sub }).then((r) => r.items).catch(() => [])),
    detail(tmdb, profile, entries),
  ]);

  const byKey = new Map();
  const all = [...lists.flat(), ...actorItems].filter((i) => !isSeen(skip, i) && matchesKind(i, profile.kind));
  for (const i of applyView(all, view, profile, { sort: false })) {
    const k = `${i.type}:${i.tmdbId}`;
    if (byKey.has(k)) continue;
    byKey.set(k, { ...i, taste: tasteFit(i, taste, cast) });
  }
  return { items: [...byKey.values()], cast, taste };
}
