import { lastAired } from './seasons.js';

// A TMDB title in the shape the app uses, with where to watch it in `region`.
export function shape(type, d, region) {
  const p = d['watch/providers']?.results?.[region] ?? {};
  const pick = (list) => (list ?? []).map((x) => ({ id: x.provider_id, name: x.provider_name, logo: x.logo_path }));
  return {
    tmdbId: d.id,
    imdbId: d.external_ids?.imdb_id ?? null,
    type,
    title: d.title ?? d.name,
    year: Number((d.release_date ?? d.first_air_date ?? '').slice(0, 4)) || null,
    releaseDate: d.release_date || d.first_air_date || null,
    lastAirDate: d.last_air_date || null, // shows: the latest episode so far
    popularity: d.popularity ?? 0,
    overview: d.overview,
    poster: d.poster_path,
    backdrop: d.backdrop_path ?? null,
    genres: (d.genres ?? []).map((g) => g.name),
    runtime: d.runtime ?? d.episode_run_time?.[0] ?? null,
    seasons: d.number_of_seasons ?? null,
    seasonList: d.seasons ?? null,
    lastSeason: lastAired(d.seasons), // newest season that's out: { n, date }
    // TMDB's TV type: Scripted, Miniseries, Documentary, Reality...
    tvType: type === 'tv' ? d.type ?? null : null,
    ended: type === 'tv' ? d.in_production === false : null,
    keywords: d.keywords ?? [],
    voteAverage: d.vote_average,
    voteCount: d.vote_count,
    stream: pick(p.flatrate),
    free: pick([...(p.free ?? []), ...(p.ads ?? [])]),
    rentBuy: pick([...(p.rent ?? []), ...(p.buy ?? [])]),
    link: p.link ?? null,
  };
}

const DAY = 24 * 60 * 60 * 1000;
// "2026-12-01" as a day count, read as a plain calendar date so no time zone
// can move it. Null when it isn't a real date.
function dayOf(date) {
  const m = typeof date === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(date) : null;
  if (!m) return null;
  const [y, mo, d] = m.slice(1).map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.getTime() / DAY : null;
}
// Out within the last `days` days on this device's calendar. Not out yet doesn't count.
function outWithin(date, days, now) {
  const then = dayOf(date);
  const n = new Date(now);
  if (then == null || Number.isNaN(n.getTime())) return false;
  const ago = Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) / DAY - then;
  return ago >= 0 && ago <= days;
}

// What kind of title it is, in the words the poster label uses. TV is a
// plain "Series" unless TMDB's tv type (carried in `tvType` from the details
// call every tile already gets) says it's a miniseries.
export function kindLabel(item) {
  if (item?.type === 'movie') return 'Movie';
  return item?.tvType === 'Miniseries' ? 'Limited series' : 'Series';
}

// The tag on a poster. NEW: a movie out in the last 90 days, or a show that
// started in the last 60. NEW SEASON: an older show with a season that started
// in the last 30. Null for the rest. Reads only what the item already has.
const NEW_DAYS = { movie: 90, tv: 60 };
const NEW_SEASON_DAYS = 30;
export function newTag(item, now = Date.now()) {
  const days = NEW_DAYS[item?.type];
  if (!days) return null;
  if (outWithin(item.releaseDate, days, now)) return 'NEW';
  // Season 0 is specials.
  const seasons = item.type === 'tv' && Array.isArray(item.seasonList) ? item.seasonList : [];
  return seasons.some((s) => s?.n > 0 && outWithin(s.date, NEW_SEASON_DAYS, now)) ? 'NEW SEASON' : null;
}

// TMDB lists ad tiers and add-on channels as separate services ("Netflix
// Standard with Ads", "HBO Max Amazon Channel"). This folds them into one
// brand so Netflix shows once and counts as yours either way.
export function brand(name = '') {
  return name.toLowerCase()
    .replace(/\+/g, ' plus')
    .replace(/\s+(amazon channel|apple tv channel|roku premium channel)$/, '')
    .replace(/\s+(standard )?with ads$/, '')
    .replace(/\s+(premium plus|premium|essential|basic)$/, '')
    .replace(/^hbo max$/, 'max')
    .replace(/\s+/g, ' ')
    .trim();
}

const yours = (p, profile) => profile.services.includes(p.id) || (profile.serviceBrands ?? []).includes(brand(p.name));

// Services the user has that stream this title, one per brand.
export function matchServices(item, profile) {
  const seen = new Set();
  return [...item.stream, ...item.free].filter((p) => yours(p, profile) && !seen.has(brand(p.name)) && seen.add(brand(p.name)));
}

export function seenSet(items) {
  const s = new Set();
  for (const r of items) {
    if (r.imdbId) s.add(r.imdbId);
    if (r.tmdbId) s.add(`${r.type}:${r.tmdbId}`);
  }
  return s;
}

export const isSeen = (seen, item) =>
  (item.imdbId && seen.has(item.imdbId)) || (item.tmdbId && seen.has(`${item.type}:${item.tmdbId}`));
