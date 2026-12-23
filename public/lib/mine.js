import { newSeason } from './seasons.js';

// "Seen it" is one tap; how you felt about it is optional on top.
export const REACTIONS = { seen: 'Seen it', love: 'Loved it', like: 'Liked it', dislike: 'Not for me' };

// Your rating, -10 (worst thing ever) to +10 (perfection), 0 in the middle.
// Ratings from before the scale (Loved / Liked / Not for me) count as these
// until you move the slider.
export const LEGACY_SCORE = { love: 8, like: 5, dislike: -5 };
export const reactionOfScore = (s) => (s == null ? 'seen' : s >= 7 ? 'love' : s >= 1 ? 'like' : s <= -1 ? 'dislike' : 'seen');
export const scoreOf = (r) => (Number.isInteger(r?.score) ? r.score : LEGACY_SCORE[r?.reaction ?? reactionOf(r?.rating)] ?? null);

// Lists saved by earlier versions stored a 1-10 rating instead of a reaction.
export const reactionOf = (rating) =>
  rating >= 9 ? 'love' : rating >= 7 ? 'like' : rating && rating <= 5 ? 'dislike' : null;

// Gotta watch has two speeds, ASAP and Sometime, kept in `interest` so sync
// needs nothing new: ASAP saves 10, Sometime saves 3. Reading it back (older
// bookmarks hold any number): 6 and up is ASAP, any other whole number is
// Sometime, and no number is no pick.
export const WHEN = { asap: 10, sometime: 3 };
export const WHEN_LABEL = { asap: 'ASAP', sometime: 'Rainy day', unsure: 'Not sure' };
// Why you said no thanks: one tap, saved with the pass (and synced with it).
export const WHYS = ['old', 'genre', 'bad'];
export const WHY_LABEL = { old: 'Too old', genre: 'Not my genre', bad: "Heard it's bad" };
// What the no thanks question offers. The third is no reason at all: tap it, or let the question fizzle out.
export const WHY_OFFER = ['genre', 'old', 'other'];
export const WHY_OFFER_LABEL = { ...WHY_LABEL, other: 'Something else' };

export const whenOf = (interest) => (!Number.isInteger(interest) ? null : interest >= 6 ? 'asap' : 'sometime');

const keys = (i) => [i.imdbId, i.tmdbId && `${i.type}:${i.tmdbId}`].filter(Boolean);

function index(list) {
  const m = new Map();
  for (const i of list) for (const k of keys(i)) m.set(k, i);
  return m;
}

const interestOf = (k, ...lists) => {
  for (const l of lists) {
    const e = k.map((x) => l.get(x)).find(Boolean);
    if (e) return Number.isInteger(e.interest) ? e.interest : null;
  }
  return null;
};

const whyOf = (k, passed) => {
  const e = k.map((x) => passed.get(x)).find(Boolean);
  return WHYS.includes(e?.why) ? e.why : null;
};

// Attach what the user has said about each title, for the buttons on cards.
export function annotate(profile, items) {
  const rated = index(profile.ratings);
  const want = index(profile.watchlist);
  const maybe = index(profile.maybe ?? []);
  const passed = index(profile.passed ?? []);
  return items.map((it) => {
    const k = keys(it);
    const r = k.map((x) => rated.get(x)).find(Boolean);
    return {
      ...it,
      mine: {
        reaction: r ? r.reaction ?? reactionOf(r.rating) ?? 'seen' : null,
        score: r ? scoreOf(r) : null,
        scored: Number.isInteger(r?.score), // false for a carried-over Loved/Liked/Not for me
        reasons: r?.reasons ?? [],
        note: r?.note ?? '',
        // Shows: the season you're caught up through, and a newer one if it's out.
        through: Number.isInteger(r?.through) ? r.through : null,
        skipped: Number.isInteger(r?.skipped) ? r.skipped : null,
        newSeason: r && it.type === 'tv' && it.seasonList ? newSeason(r, it.seasonList) : null,
        want: k.some((x) => want.has(x)),
        maybe: k.some((x) => maybe.has(x)),
        passed: k.some((x) => passed.has(x)),
        // -10 to 10, set when you bookmark or pass. On Gotta watch it reads as ASAP or
        // Sometime (whenOf); on Passed it sorts the list and low ones steer For You.
        interest: interestOf(k, want, passed),
        why: whyOf(k, passed),
      },
    };
  });
}
