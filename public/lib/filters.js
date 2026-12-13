import { brand } from './titles.js';
import { sinceDate } from './taste.js';

// Sort and filter choices for Find. Categories turn them into TMDB discover
// parameters; search and More like this apply them to results already loaded.
export const SORTS = { all: 'All', popular: 'Popular now', top: 'Top rated', newest: 'Newest', oldest: 'Oldest' };
export const RATINGS = [0, 6, 7, 8];
export const RELEASED = { any: 'Any time', year: 'Past year', five: 'Last 5 years', ten: 'Last 10 years', classic: 'Before 2000' };

// where: 'any' (no streaming filter), 'mine' (your services), or 'pick'
// (the services in `picks`, each { id, name, brand }).
// The default: top rated, from the past year, on the big streaming services.
export const DEFAULT_PICKS = [
  { id: 8, name: 'Netflix' }, { id: 9, name: 'Amazon Prime Video' }, { id: 1899, name: 'HBO Max' }, { id: 15, name: 'Hulu' },
  { id: 337, name: 'Disney Plus' }, { id: 350, name: 'Apple TV' }, { id: 386, name: 'Peacock Premium' }, { id: 2303, name: 'Paramount Plus Premium' },
];
const cleanPicks = (picks) => picks.filter((p) => Number.isInteger(p?.id)).slice(0, 20)
  .map((p) => ({ id: p.id, name: String(p.name ?? p.brand ?? '').slice(0, 40), brand: brand(String(p.name ?? p.brand ?? '')) }));
export const defaultView = () => ({ sort: 'top', where: 'pick', picks: cleanPicks(DEFAULT_PICKS), rating: 0, released: 'year' });
// No sorting or filtering at all: sort All (TMDB's own order), any service, any rating, any year.
export const openView = () => ({ sort: 'all', where: 'any', picks: [], rating: 0, released: 'any' });

export function cleanView(v = {}) {
  const d = defaultView();
  let where = ['any', 'mine', 'pick'].includes(v.where) ? v.where : d.where;
  const picks = Array.isArray(v.picks) ? cleanPicks(v.picks) : where === 'pick' ? d.picks : [];
  if (where === 'pick' && !picks.length) where = 'any'; // "these services", with none picked, is anywhere
  return {
    sort: SORTS[v.sort] ? v.sort : d.sort,
    where,
    picks,
    rating: RATINGS.includes(v.rating) ? v.rating : d.rating,
    released: RELEASED[v.released] ? v.released : d.released,
  };
}

const iso = (d) => d.toISOString().slice(0, 10);
const yearsAgo = (n, now) => { const d = new Date(now); d.setFullYear(d.getFullYear() - n); return d; };

export function dateRange(released, now = new Date()) {
  if (released === 'year') return { gte: iso(yearsAgo(1, now)), lte: iso(now) };
  if (released === 'five') return { gte: iso(yearsAgo(5, now)), lte: iso(now) };
  if (released === 'ten') return { gte: iso(yearsAgo(10, now)), lte: iso(now) };
  if (released === 'classic') return { lte: '1999-12-31' };
  return { lte: iso(now) }; // never list things that aren't out yet
}

// Coming soon: what first releases in the next 90 days, from tomorrow on
// (today's is already out). The Released filter above forbids the future, so
// this entry builds its own query. Nothing here filters by streaming service
// or by "can watch here": providers are usually not known until a title is
// close to release, so that would empty the list. Sorted by popularity, since
// votes mean nothing before release. Movies go by their first release
// anywhere (so a re-release or a digital date for an old film doesn't count)
// but must have some release in your region, and `region` makes TMDB report
// your region's date. Shows go by their first air date.
export const COMING_DAYS = 90;
export function comingSoonParams(type, profile, now = new Date()) {
  const from = new Date(now); from.setDate(from.getDate() + 1);
  const to = new Date(now); to.setDate(to.getDate() + COMING_DAYS);
  const date = type === 'movie' ? 'primary_release_date' : 'first_air_date';
  const p = { sort_by: 'popularity.desc', [`${date}.gte`]: iso(from), [`${date}.lte`]: iso(to) };
  if (type === 'movie') Object.assign(p, { region: profile.region, with_release_type: '1|2|3|4|6' });
  return p;
}

// Several categories at once: every list merged, each title once (the first
// copy wins, so put the one with extra info, like "picked for you", first),
// ordered by the chosen sort.
export function unionItems(lists, sort) {
  const rank = rankOf(sort);
  const seen = new Map();
  for (const list of lists) for (const it of list) {
    const k = `${it.type}:${it.tmdbId}`;
    if (!seen.has(k)) seen.set(k, it);
  }
  return [...seen.values()].sort((a, b) => rank(b) - rank(a));
}

// Streaming services the view asks for, as ids (for TMDB) and brands (to match
// ad tiers and add-on channels of the same service).
export function wantedServices(view, profile) {
  if (view.where === 'mine') return { ids: profile.services ?? [], brands: profile.serviceBrands ?? [] };
  if (view.where === 'pick') return { ids: view.picks.map((p) => p.id), brands: view.picks.map((p) => p.brand) };
  return null;
}

// Vote floors keep a 10/10 from three votes off the top of "Top rated".
const MIN_VOTES = { movie: { top: 200, recent: 40, rated: 50, oldest: 30, newest: 5 }, tv: { top: 50, recent: 15, rated: 20, oldest: 15, newest: 5 } };

export function discoverParams(view, type, profile, now = new Date()) {
  const date = type === 'movie' ? 'primary_release_date' : 'first_air_date';
  const floor = MIN_VOTES[type];
  const p = {};
  // Stuff from the past year hasn't had time to pile up votes; a lower bar
  // still keeps out a 10/10 from three people.
  if (view.sort === 'top') Object.assign(p, { sort_by: 'vote_average.desc', 'vote_count.gte': view.released === 'year' ? floor.recent : floor.top });
  else if (view.sort === 'newest') Object.assign(p, { sort_by: `${date}.desc`, 'vote_count.gte': floor.newest });
  else if (view.sort === 'oldest') Object.assign(p, { sort_by: `${date}.asc`, 'vote_count.gte': floor.oldest });
  else p.sort_by = 'popularity.desc';

  if (view.rating) {
    p['vote_average.gte'] = view.rating;
    p['vote_count.gte'] = Math.max(p['vote_count.gte'] ?? 0, floor.rated);
  }
  const range = dateRange(view.released, now);
  if (type === 'tv' && range.gte) {
    // A show counts as recent if it aired an episode in the range, so
    // Dateline (since 1992) is in "Past year" when it has new episodes.
    p['air_date.gte'] = range.gte;
    p['air_date.lte'] = range.lte;
    p[`${date}.lte`] = range.lte;
  } else {
    if (range.gte) p[`${date}.gte`] = range.gte;
    if (range.lte) p[`${date}.lte`] = range.lte;
  }
  // "Nothing before 2000" (Settings > Your taste): a floor on when it first came out.
  const since = sinceDate(profile?.taste, view.released);
  if (since && !(p[`${date}.gte`] >= since)) p[`${date}.gte`] = since;

  const svc = wantedServices(view, profile);
  if (svc?.ids.length) {
    Object.assign(p, { watch_region: profile.region, with_watch_providers: svc.ids.join('|'), with_watch_monetization_types: 'flatrate|free|ads' });
  } else {
    // Categories only list things you can watch in your country somehow
    // (streaming, free, or rent/buy): no foreign shows with nowhere to see them.
    Object.assign(p, { watch_region: profile.region, with_watch_monetization_types: 'flatrate|free|ads|rent|buy' });
  }
  return p;
}

// For merging movies and shows from separate discover calls, and for sorting
// search results: the value each sort orders by (higher first).
const dateOf = (x) => Date.parse(x.release_date ?? x.first_air_date ?? x.releaseDate ?? '') || 0;
export function rankOf(sort) {
  if (sort === 'top') return (x) => x.vote_average ?? x.voteAverage ?? 0;
  if (sort === 'newest') return dateOf;
  if (sort === 'oldest') return (x) => -(dateOf(x) || Infinity);
  return (x) => x.popularity ?? 0;
}

// Filter (and optionally sort) app items client-side.
export function applyView(items, view, profile, { sort = true, now = new Date() } = {}) {
  const svc = wantedServices(view, profile);
  const range = dateRange(view.released, now);
  const since = sinceDate(profile?.taste, view.released);
  const out = items.filter((i) => {
    if (since && !((i.releaseDate ?? '') >= since)) return false;
    if (svc) {
      const on = [...(i.stream ?? []), ...(i.free ?? [])];
      if (!on.some((p) => svc.ids.includes(p.id) || svc.brands.includes(brand(p.name)))) return false;
    }
    if (view.rating && !((i.voteAverage ?? 0) >= view.rating && (i.voteCount ?? 0) >= 20)) return false;
    if (view.released !== 'any') {
      // Shows go by their latest episode for the recent ranges, as above.
      const d = (i.type === 'tv' && range.gte ? i.lastAirDate ?? i.releaseDate : i.releaseDate) ?? '';
      if (!d || (range.gte && d < range.gte) || (range.lte && d > range.lte)) return false;
    }
    return true;
  });
  if (!sort) return out;
  const rank = rankOf(view.sort);
  return out.sort((a, b) => rank(b) - rank(a));
}

// One line summing up what's on, e.g. "Top rated · Netflix, Hulu · 7+".
export function describeView(view, serviceName = (p) => p.name || p.brand) {
  const bits = view.sort === 'all' ? [] : [SORTS[view.sort]];
  if (view.where === 'mine') bits.push('My services');
  if (view.where === 'pick' && view.picks.length) bits.push(view.picks.map(serviceName).join(', '));
  if (view.rating) bits.push(`${view.rating}+ rating`);
  if (view.released !== 'any') bits.push(RELEASED[view.released]);
  return bits.join(' · ');
}

export const activeFilters = (view) =>
  (view.sort !== 'all') + (view.where !== 'any') + (view.rating > 0) + (view.released !== 'any');
