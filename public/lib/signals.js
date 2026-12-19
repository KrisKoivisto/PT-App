// What a swipe tells the recommender, without a rating. Right on a poster (Watch later) is a like, left (No thanks) a dislike,
// and the reason on a no says what kind of dislike. A rating is still the strongest word, so these sit under it.
// Numbers are on the same -10 to +10 scale as a rating (see scoreOf in mine.js).
import { whenOf } from './mine.js';

export const WANT_SIGNAL = { asap: 5, sometime: 3 };
export const PASS_SIGNAL = { none: -2.5, old: -2, genre: -5, bad: -4 };
// How many of each list count (the newest ones), so the work per Picked for you stays small.
export const SIGNAL_CAP = { watchlist: 10, passed: 12 };

export function implicitSignals(profile) {
  const want = (profile.watchlist ?? []).filter((r) => r.tmdbId).slice(-SIGNAL_CAP.watchlist)
    .map((r) => ({ r, s: WANT_SIGNAL[whenOf(r.interest)] ?? WANT_SIGNAL.sometime, kind: 'want', why: null }));
  // A pass that was scored (the old way: -10 to -1) keeps meaning what its score says.
  const pass = (profile.passed ?? []).filter((r) => r.tmdbId).slice(-SIGNAL_CAP.passed)
    .map((r) => ({ r, s: Number.isInteger(r.interest) && r.interest <= -1 ? r.interest / 2 : PASS_SIGNAL[r.why] ?? PASS_SIGNAL.none, kind: 'pass', why: r.why ?? null }));
  return [...want, ...pass];
}
