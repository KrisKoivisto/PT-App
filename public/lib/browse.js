import { pool } from './tmdb.js';
import { stylizedSpellings, alnum } from './numbers.js';
import { shape, matchServices, seenSet, isSeen } from './titles.js';
import { cleanView, discoverParams, comingSoonParams, unionItems, rankOf } from './filters.js';

// Keyword ids below were checked on themoviedb.org/search/keyword. The newer
// ones were also looked up one by one on TMDB (GET /keyword/{id}) and each
// returned titles on the right topic through discover.
const KW = {
  trueCrime: 33722, trueStory: 9672,
  musical: 4344, musician: 4048, sports: 6075, sport: 333328, sportsDrama: 294708, sportsDoc: 159290, biography: 5565, superhero: 9715,
  anime: 210024, cooking: 1918, food: 10637, cookingCompetition: 222083, nature: 18330, wildlife: 9902, teenDrama: 193400, highSchool: 6270,
  medicalDrama: 208788, hospital: 11612, politics: 6078, gameShow: 4325, christmas: 207317, holiday: 65,
};
const GENRE = { crime: 80, documentary: 99 };

// Genres are looked up by name because movie and TV ids differ. TMDB has no
// genre for things like true crime, so those use keywords.
export const CATEGORIES = [
  { key: 'true-crime', name: 'True crime', keywords: [KW.trueCrime], aliases: ['true crime', 'truecrime'] },
  { key: 'crime', name: 'Crime', movie: ['Crime'], tv: ['Crime'] },
  { key: 'documentary', name: 'Documentary', movie: ['Documentary'], tv: ['Documentary'], aliases: ['documentary', 'documentaries', 'docuseries', 'doc'] },
  { key: 'comedy', name: 'Comedy', movie: ['Comedy'], tv: ['Comedy'], aliases: ['comedy', 'comedies', 'funny'] },
  { key: 'standup', name: 'Stand-up', keywords: [9716], aliases: ['stand-up', 'standup', 'stand up', 'comedian'] },
  { key: 'drama', name: 'Drama', movie: ['Drama'], tv: ['Drama'] },
  { key: 'thriller', name: 'Thriller & mystery', movie: ['Thriller', 'Mystery'], tv: ['Mystery'], aliases: ['thriller', 'thrillers', 'mystery', 'mysteries', 'suspense'] },
  { key: 'action', name: 'Action & adventure', movie: ['Action', 'Adventure'], tv: ['Action & Adventure'], aliases: ['action', 'adventure'] },
  { key: 'scifi', name: 'Sci-fi & fantasy', movie: ['Science Fiction', 'Fantasy'], tv: ['Sci-Fi & Fantasy'], aliases: ['sci-fi', 'scifi', 'science fiction', 'fantasy'] },
  { key: 'horror', name: 'Horror', movie: ['Horror'], aliases: ['horror', 'scary'] },
  { key: 'romance', name: 'Romance', movie: ['Romance'], aliases: ['romance', 'romantic', 'rom-com', 'romcom'] },
  { key: 'true-story', name: 'Based on a true story', keywords: [KW.trueStory], aliases: ['true story', 'based on a true story', 'real story'] },
  { key: 'history', name: 'History & war', movie: ['History', 'War'], tv: ['War & Politics'], aliases: ['history', 'historical', 'war'] },
  { key: 'animation', name: 'Animation', movie: ['Animation'], tv: ['Animation'], aliases: ['animation', 'animated', 'cartoon'] },
  { key: 'family', name: 'Family & kids', movie: ['Family'], tv: ['Family', 'Kids'], aliases: ['family', 'kids', 'children'] },
  { key: 'reality', name: 'Reality', tv: ['Reality'], aliases: ['reality', 'reality tv'] },
  // More mainstream ones. Genres where TMDB has one (matched by name, like the
  // rest); otherwise keywords. `only: 'tv'` is for shows with no movie side.
  { key: 'western', name: 'Western', movie: ['Western'], tv: ['Western'], aliases: ['western', 'westerns', 'cowboy', 'cowboys'] },
  { key: 'music', name: 'Music & musicals', keywords: [KW.musical, KW.musician], aliases: ['music', 'musical', 'musicals', 'concert', 'band'] },
  { key: 'sports', name: 'Sports', keywords: [KW.sports, KW.sport, KW.sportsDrama, KW.sportsDoc], aliases: ['sports', 'sport', 'football', 'basketball', 'baseball', 'soccer', 'boxing'] },
  { key: 'biopic', name: 'Biopics', keywords: [KW.biography], aliases: ['biopic', 'biopics', 'biography', 'biographies'] },
  { key: 'superhero', name: 'Superheroes', keywords: [KW.superhero], aliases: ['superhero', 'superheroes', 'super hero', 'marvel', 'comic book'] },
  { key: 'anime', name: 'Anime', keywords: [KW.anime], aliases: ['anime', 'manga'] },
  { key: 'food', name: 'Food & cooking', keywords: [KW.cooking, KW.food, KW.cookingCompetition], aliases: ['food', 'cooking', 'chef', 'chefs', 'baking', 'restaurant'] },
  { key: 'nature', name: 'Nature & animals', keywords: [KW.nature, KW.wildlife], aliases: ['nature', 'wildlife', 'animals', 'ocean', 'planet'] },
  { key: 'teen', name: 'Teen', keywords: [KW.teenDrama, KW.highSchool], aliases: ['teen', 'teens', 'teenager', 'high school', 'coming of age'] },
  { key: 'medical', name: 'Medical', only: 'tv', keywords: [KW.medicalDrama, KW.hospital], aliases: ['medical', 'hospital', 'doctor', 'doctors', 'nurse', 'nurses'] },
  { key: 'politics', name: 'Politics', keywords: [KW.politics], aliases: ['politics', 'political', 'election', 'president'] },
  { key: 'talk', name: 'Talk & late night', only: 'tv', tv: ['Talk'], aliases: ['talk show', 'talk shows', 'late night', 'host'] },
  { key: 'gameshow', name: 'Game shows', only: 'tv', keywords: [KW.gameShow], aliases: ['game show', 'game shows', 'quiz', 'trivia'] },
  { key: 'holiday', name: 'Holiday', keywords: [KW.christmas, KW.holiday], aliases: ['holiday', 'holidays', 'christmas', 'xmas'] },
];

// True crime, split by what the case is about.
export const TRUE_CRIME_SUBS = [
  { key: 'love', name: 'Love gone wrong', keywords: [199645, 365990, 164494, 931, 1326, 11925, 241804, 323684, 159278], aliases: ['lover', 'lovers', 'quarrel', 'passion', 'jealous', 'jealousy', 'affair', 'cheating', 'husband', 'wife', 'spouse', 'marriage'] },
  { key: 'heist', name: 'Heists & robberies', keywords: [10051, 191845, 15363, 642], aliases: ['heist', 'heists', 'robbery', 'robberies', 'bank', 'robber', 'theft', 'steal', 'stole', 'jewel'] },
  { key: 'con', name: 'Con artists & scams', keywords: [3202, 10453, 4373, 159325], aliases: ['con', 'conman', 'con man', 'con artist', 'scam', 'scammer', 'fraud', 'grifter', 'grift', 'swindle', 'impostor', 'imposter', 'ponzi'] },
  { key: 'serial', name: 'Serial killers', keywords: [10714, 234906, 17987], aliases: ['serial', 'serial killer', 'killer', 'killers', 'spree'] },
  { key: 'cult', name: 'Cults', keywords: [6158, 162766], aliases: ['cult', 'cults', 'sect'] },
  { key: 'cold', name: 'Cold cases', keywords: [210662], aliases: ['cold case', 'unsolved'] },
  { key: 'wrongful', name: 'Wrongfully convicted', keywords: [171989, 12662], aliases: ['wrongful', 'wrongly', 'innocent', 'exonerated', 'convicted'] },
  { key: 'missing', name: 'Missing & kidnapped', keywords: [156091, 1930, 10941], aliases: ['missing', 'kidnapped', 'kidnapping', 'abduction', 'disappeared', 'disappearance', 'vanished'] },
  { key: 'mob', name: 'Mob & cartels', keywords: [10391, 10291, 10175], aliases: ['mob', 'mafia', 'mobster', 'gangster', 'cartel', 'cartels', 'organized crime'] },
  { key: 'cops', name: 'Crooked cops', keywords: [11734], aliases: ['cop', 'cops', 'police', 'corrupt', 'corruption'] },
  { key: 'court', name: 'In the courtroom', keywords: [207240, 33519, 11038], aliases: ['trial', 'court', 'courtroom', 'lawyer', 'jury'] },
  { key: 'whitecollar', name: 'White-collar crime', keywords: [174075, 163072, 226550], aliases: ['white collar', 'white-collar', 'embezzlement', 'corporate', 'wall street'] },
  { key: 'hackers', name: 'Hackers', keywords: [2157, 157239], aliases: ['hacker', 'hackers', 'hacking', 'cyber'] },
  { key: 'prison', name: 'Prison breaks', keywords: [9777, 191047, 169271, 329486, 267333], aliases: ['prison', 'escape', 'jailbreak', 'prison break'] },
  { key: 'stalkers', name: 'Stalkers', keywords: [6844], aliases: ['stalker', 'stalking', 'obsession'] },
  { key: 'hitmen', name: 'Hitmen & murder for hire', keywords: [2708], aliases: ['hitman', 'hit man', 'murder for hire', 'contract killer'] },
  { key: 'poison', name: 'Poisonings', keywords: [351, 238192, 254185], aliases: ['poison', 'poisoned', 'poisoning'] },
];

// Subcategories for every other category. Each one is the category AND any of
// the listed TMDB keywords (or, under "Based on a true story", a genre).
// Keyword ids were looked up on TMDB and checked to return titles you can
// watch in the US; a few are movie-only because TMDB's TV list has no such
// genre (horror, romance).
const topic = (key, name, keywords) => ({ key, name, keywords });
export const SUBS = {
  crime: [
    topic('heist', 'Heists', [10051, 15363]), topic('mob', 'Mob & mafia', [10391, 10291, 3149]), topic('drugs', 'Drugs & cartels', [10175, 2231]),
    topic('detective', 'Detectives', [703, 15167]), topic('serial', 'Serial killers', [10714]), topic('court', 'Courtroom', [33519, 11038]),
    topic('con', 'Con artists', [10453, 3202]), topic('hitmen', 'Hitmen', [2708]), topic('prison', 'Prison', [378]),
    topic('cops', 'Dirty cops', [11734, 381803, 267608, 11719, 367736, 166491, 223165, 11723, 10978, 11730, 292178]), topic('noir', 'Noir', [207268, 9807]),
  ],
  documentary: [
    topic('truecrime', 'True crime', [33722]), topic('nature', 'Nature & animals', [18330, 9902, 18165]), topic('music', 'Music', [283297, 4048, 11700]),
    topic('sports', 'Sports', [159290, 333328]), topic('history', 'History & war', [282633, 1956]), topic('science', 'Science & space', [287067, 9882, 252634]),
    topic('food', 'Food', [10637, 1918]), topic('politics', 'Politics', [6078]), topic('bio', 'Biographies', [5565]), topic('cults', 'Cults', [6158]),
    topic('investigations', 'Investigations', [195240, 10410]),
  ],
  comedy: [
    topic('sitcom', 'Sitcoms', [193171]), topic('romcom', 'Rom-coms', [9799]), topic('dark', 'Dark comedy', [10123]), topic('satire', 'Satire & parody', [8201, 9755]),
    topic('mock', 'Mockumentary', [11800]), topic('work', 'Workplace', [210605, 1438]), topic('buddy', 'Buddy comedy', [167541]),
    topic('school', 'High school', [6270]), topic('sketch', 'Sketch', [156203]),
  ],
  drama: [
    topic('family', 'Family drama', [12279]), topic('period', 'Period', [15060, 192772]), topic('legal', 'Legal', [222517, 33519]),
    topic('medical', 'Medical', [208788, 11612]), topic('political', 'Political', [298528, 6078]), topic('coming', 'Coming of age', [10683]),
    topic('teen', 'Teen', [193400]), topic('addiction', 'Addiction', [6782]), topic('sports', 'Sports', [294708, 333328]), topic('truestory', 'True stories', [9672]),
  ],
  thriller: [
    topic('psych', 'Psychological', [12565]), topic('whodunit', 'Whodunits', [12570, 207046]), topic('spy', 'Spies', [470, 5265]),
    topic('conspiracy', 'Conspiracies', [10410, 298530]), topic('survival', 'Survival', [10349]), topic('kidnap', 'Kidnapping', [1930]),
    topic('revenge', 'Revenge', [9748]), topic('political', 'Political', [209817]), topic('erotic', 'Erotic', [207767]),
  ],
  action: [
    topic('superhero', 'Superheroes', [9715]), topic('martial', 'Martial arts', [779]), topic('spy', 'Spies', [470, 5265]), topic('military', 'Military', [162365]),
    topic('disaster', 'Disaster', [10617]), topic('heist', 'Heists', [10051]), topic('treasure', 'Treasure hunts', [6956]), topic('revenge', 'Revenge', [9748]),
    topic('mercenary', 'Mercenaries', [3070]),
  ],
  scifi: [
    topic('space', 'Space', [9882, 161176]), topic('time', 'Time travel', [4379]), topic('dystopia', 'Dystopia', [4565]), topic('postapoc', 'Post-apocalyptic', [4458]),
    topic('aliens', 'Aliens', [9951]), topic('ai', 'AI & robots', [310, 14544]), topic('cyberpunk', 'Cyberpunk', [12190]), topic('magic', 'Magic', [2343]),
    topic('dragons', 'Dragons', [12554]), topic('superhero', 'Superheroes', [9715]), topic('vampires', 'Vampires', [3133]),
  ],
  horror: [
    topic('slasher', 'Slashers', [12339]), topic('supernatural', 'Supernatural', [6152]), topic('haunted', 'Haunted houses', [3358]), topic('ghosts', 'Ghosts', [162846]),
    topic('zombies', 'Zombies', [12377]), topic('possession', 'Possession', [161261]), topic('found', 'Found footage', [163053]),
    topic('psych', 'Psychological', [295907]), topic('monsters', 'Monsters', [1299]), topic('folk', 'Folk horror', [209568]),
    topic('body', 'Body horror', [283085]), topic('vampires', 'Vampires', [3133]),
  ],
  romance: [
    topic('romcom', 'Rom-coms', [9799]), topic('triangle', 'Love triangles', [128]), topic('enemies', 'Enemies to lovers', [282986]),
    topic('friends', 'Friends to lovers', [282988]), topic('forbidden', 'Forbidden love', [3691]), topic('first', 'First love', [157303, 188237]),
    topic('holiday', 'Holiday', [207317, 65]), topic('wedding', 'Weddings', [13027]), topic('second', 'Second chances', [34004]), topic('lgbt', 'LGBTQ+', [158718]),
  ],
  'true-story': [
    { key: 'crime', name: 'Crime', genres: { movie: ['Crime'], tv: ['Crime'] } }, topic('bio', 'Biopics', [5565]),
    { key: 'war', name: 'War', genres: { movie: ['War'], tv: ['War & Politics'] } }, topic('sports', 'Sports', [159290, 333328]),
    topic('disaster', 'Disasters', [10617]), topic('music', 'Music', [4048, 283297]), topic('politics', 'Politics', [6078]),
  ],
  history: [
    topic('ww2', 'World War II', [1956]), topic('ww1', 'World War I', [2504]), topic('vietnam', 'Vietnam', [2957]), topic('civilwar', 'Civil War', [179585]),
    topic('coldwar', 'Cold War', [2106]), topic('ancient', 'Ancient world', [5049, 162861]), topic('royals', 'Royals', [9920, 220649, 2471]),
    topic('c19', '1800s', [207928]), topic('c18', '1700s', [160279]),
  ],
  animation: [
    topic('anime', 'Anime', [210024]), topic('adult', 'Adult animation', [161919]), topic('stop', 'Stop motion', [10121]), topic('superhero', 'Superheroes', [9715]),
    topic('fairy', 'Fairy tales', [3205]), topic('musical', 'Musicals', [4344]), topic('talking', 'Talking animals', [267848]),
  ],
  family: [
    topic('holiday', 'Holiday', [207317, 65]), topic('animals', 'Animals', [15162, 18165, 267848]), topic('fairy', 'Fairy tales', [3205]),
    topic('princess', 'Princesses', [7376]), topic('musical', 'Musicals', [4344]), topic('superhero', 'Superheroes', [9715]), topic('magic', 'Magic', [2343]),
  ],
  reality: [
    topic('dating', 'Dating', [215119, 13043]), topic('competition', 'Competitions', [250845, 271]), topic('cooking', 'Cooking', [222083, 1918]),
    topic('home', 'Home & real estate', [182804, 179867]), topic('makeover', 'Makeovers', [34130]), topic('game', 'Game shows', [4325]),
  ],
};
SUBS['true-crime'] = TRUE_CRIME_SUBS;

export const subsOf = (category) => SUBS[category] ?? [];

const CONCURRENCY = 8;

// Discover param sets for one media type. Several sets get merged, which is
// how a true crime subcategory works: TMDB can AND or OR keywords but not
// both at once, so "true crime AND (heist OR robbery)" is one call per pair.
async function querySets(tmdb, cat, sub, type) {
  if (sub && cat.key === 'true-crime') {
    const sets = [];
    for (const k of sub.keywords) {
      sets.push({ with_keywords: `${KW.trueCrime},${k}` });
      sets.push({ with_keywords: `${KW.trueStory},${k}`, with_genres: GENRE.crime });
    }
    sets.push({ with_keywords: sub.keywords.join('|'), with_genres: GENRE.documentary });
    return sets;
  }
  if (cat.only && cat.only !== type) return [];
  const genreIds = async (names) => {
    if (!names) return [];
    const all = await tmdb.genres(type);
    return all.filter((g) => names.includes(g.name)).map((g) => g.id);
  };
  if (cat.keywords) {
    if (!sub) return [{ with_keywords: cat.keywords.join('|') }];
    // Keyword categories ("Based on a true story"): AND a genre in one call,
    // or AND each keyword in its own call (TMDB can't mix AND and OR).
    if (sub.genres) {
      const ids = await genreIds(sub.genres[type]);
      return ids.length ? [{ with_keywords: cat.keywords.join('|'), with_genres: ids.join('|') }] : [];
    }
    return sub.keywords.map((k) => ({ with_keywords: `${cat.keywords[0]},${k}` }));
  }
  const ids = await genreIds(cat[type]);
  if (!ids.length) return [];
  // Genre categories: the genre AND any of the subcategory's keywords.
  return [{ with_genres: ids.join('|'), ...(sub ? { with_keywords: sub.keywords.join('|') } : {}) }];
}

// Turn bare TMDB ids into full items with where-to-watch.
export async function detail(tmdb, profile, list) {
  const rows = await pool(list, CONCURRENCY, async ({ type, id }) => {
    const d = await tmdb.details(type, id, profile.region);
    if (!d) return null;
    const item = shape(type, d, profile.region);
    return { ...item, services: matchServices(item, profile) };
  });
  return rows.filter(Boolean);
}

// The quick toggle: everything, movies, ongoing shows, or limited series.
// TMDB types TV as Scripted, Miniseries, Documentary, Reality and so on;
// discover takes them as numbers (2 is Miniseries).
export const KINDS = ['all', 'movie', 'show', 'limited'];
const KIND_QUERY = {
  all: [['movie', {}], ['tv', {}]],
  movie: [['movie', {}]],
  show: [['tv', { with_type: '0|1|3|4|5|6' }]],
  // TMDB files many docuseries (Tiger King, Making a Murderer, The Jinx) as
  // Documentary, not Miniseries, so ended documentaries are asked for too.
  limited: [['tv', { with_type: '2' }], ['tv', { with_type: '0', with_status: '3|4' }]],
};
// A limited series: a Miniseries, or a documentary series that has ended
// after a few seasons (Forensic Files, 14 seasons, is a show).
export const isLimited = (item) => item.tvType === 'Miniseries'
  || (item.tvType === 'Documentary' && item.ended === true && (item.seasons ?? 99) <= 3);
export function matchesKind(item, kind = 'all') {
  if (kind === 'movie') return item.type === 'movie';
  if (kind === 'show') return item.type === 'tv' && !isLimited(item);
  if (kind === 'limited') return item.type === 'tv' && isLimited(item);
  return true;
}

export async function browse(tmdb, profile, { category, sub = null, page = 1 }) {
  const cat = CATEGORIES.find((c) => c.key === category);
  if (!cat) throw Object.assign(new Error('Unknown category.'), { status: 400 });
  const subcat = sub ? subsOf(category).find((s) => s.key === sub) : null;
  if (sub && !subcat) throw Object.assign(new Error('Unknown subcategory.'), { status: 400 });

  // Sort and filters (Sort & filter panel) become discover parameters.
  const view = cleanView(profile.view);
  const calls = [];
  for (const [t, kindParams] of KIND_QUERY[profile.kind] ?? KIND_QUERY.all) {
    const viewParams = discoverParams(view, t, profile);
    for (const params of await querySets(tmdb, cat, subcat, t)) {
      calls.push({ t, params: { ...params, ...kindParams, ...viewParams, page } });
    }
  }
  const rank = rankOf(view.sort);

  let totalPages = 0;
  const byKey = new Map();
  await pool(calls, CONCURRENCY, async ({ t, params }) => {
    const r = await tmdb.discover(t, params);
    totalPages = Math.max(totalPages, Math.min(r?.total_pages ?? 0, 500));
    for (const x of r?.results ?? []) byKey.set(`${t}:${x.id}`, { type: t, id: x.id, rank: rank(x) });
  });

  // Movies and shows mixed in the chosen order, minus anything you've
  // already marked (seen, bookmarked or passed). Later titles stay in: the
  // app moves them to the bottom.
  const found = [...byKey.values()].sort((a, b) => b.rank - a.rank);
  const seen = seenSet([...profile.ratings, ...profile.watchlist, ...(profile.passed ?? [])]);
  const items = (await detail(tmdb, profile, found)).filter((i) => !isSeen(seen, i) && matchesKind(i, profile.kind));
  return { items, page, totalPages, category: cat.name, sub: subcat?.name ?? null };
}

// Titles you've marked seen or passed stay out of the lists below; bookmarks
// stay in, since a bookmarked title about to leave (or arrive) is worth seeing.
const hidden = (profile) => seenSet([...profile.ratings, ...(profile.passed ?? [])]);

// Coming soon: movies and shows first releasing in the next 90 days (see
// comingSoonParams for what it does and doesn't filter). Each item carries
// `comesOn`, the date TMDB listed (your region's, for movies).
export async function comingSoon(tmdb, profile, { page = 1, now = new Date() } = {}) {
  const calls = (KIND_QUERY[profile.kind] ?? KIND_QUERY.all).map(([t, kindParams]) => ({ t, params: { ...kindParams, ...comingSoonParams(t, profile, now), page } }));
  let totalPages = 0;
  const byKey = new Map();
  await pool(calls, CONCURRENCY, async ({ t, params }) => {
    const r = await tmdb.discover(t, params);
    totalPages = Math.max(totalPages, Math.min(r?.total_pages ?? 0, 500));
    for (const x of r?.results ?? []) byKey.set(`${t}:${x.id}`, { type: t, id: x.id, rank: x.popularity ?? 0, on: x.release_date || x.first_air_date || null });
  });
  const found = [...byKey.values()].sort((a, b) => b.rank - a.rank);
  const on = new Map(found.map((f) => [`${f.type}:${f.id}`, f.on]));
  const skip = hidden(profile);
  // No poster usually means a placeholder entry, not something to look forward to.
  const items = (await detail(tmdb, profile, found)).filter((i) => i.poster && !isSeen(skip, i))
    .map((i) => ({ ...i, comesOn: on.get(`${i.type}:${i.tmdbId}`) }));
  return { items, page, totalPages, category: 'Coming soon', sub: null };
}

// A page of titles you already have ids for, e.g. what's leaving soon (see
// leaving.js `soon`). Paged here because there's no TMDB query behind it.
export const LISTED_PER_PAGE = 24;
export async function listed(tmdb, profile, entries, { page = 1 } = {}) {
  const skip = hidden(profile);
  const pageOf = entries.slice((page - 1) * LISTED_PER_PAGE, page * LISTED_PER_PAGE);
  const items = (await detail(tmdb, profile, pageOf.map((e) => ({ type: e.type, id: e.id }))))
    .filter((i) => matchesKind(i, profile.kind) && !isSeen(skip, i));
  return { items, page, totalPages: Math.ceil(entries.length / LISTED_PER_PAGE) };
}

// Each service's own top 10, already merged (see leaving.js mergeTops):
// entries are { type, id, rank, service } in the order to show. Unlike the
// lists above this keeps titles you've marked, with their normal state; it
// only respects Type. Each item carries `top: { rank, service }`.
export async function topPicks(tmdb, profile, entries) {
  const items = await detail(tmdb, profile, entries.map((e) => ({ type: e.type, id: e.id })));
  const by = new Map(entries.map((e) => [`${e.type}:${e.id}`, e]));
  return {
    items: items.filter((i) => matchesKind(i, profile.kind)).map((i) => {
      const e = by.get(`${i.type}:${i.tmdbId}`);
      return { ...i, top: { rank: e.rank, service: e.service } };
    }),
    page: 1, totalPages: 1,
  };
}

// --- search ------------------------------------------------------------------
// Filler words, plus generic people-words ("woman", "guy") that match huge,
// unrelated tags and drown out the specific ones.
const STOP = new Set(('a an and are about at be by for from has have he her his how i in is it its me movie movies my of on or one show shows series she that the their them there they this to was were what when where which who with about '
  + 'guy guys man men woman women girl girls boy boys lady person people someone somebody').split(' '));

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim();
const hasPhrase = (q, phrase) => ` ${q} `.includes(` ${phrase} `);

// Categories and subcategories whose name or aliases appear in the query.
export function matchCategories(q) {
  const n = norm(q);
  const out = [];
  for (const c of CATEGORIES) {
    if ([c.name.toLowerCase(), ...(c.aliases ?? [])].some((a) => hasPhrase(n, a))) out.push({ category: c.key, label: c.name });
  }
  for (const s of TRUE_CRIME_SUBS) {
    if ([s.name.toLowerCase(), ...s.aliases].some((a) => hasPhrase(n, a))) {
      out.push({ category: 'true-crime', sub: s.key, label: `True crime › ${s.name}` });
    }
  }
  // Other subcategories by name ("haunted houses", "time travel"), once per
  // name: "Heists" under Crime, not again under Action.
  const names = new Set();
  for (const c of CATEGORIES) {
    if (c.key === 'true-crime') continue;
    for (const s of subsOf(c.key)) {
      const name = s.name.toLowerCase();
      if (names.has(name) || name.length < 5) continue;
      if (hasPhrase(n, name) || hasPhrase(n, name.replace(/s$/, ''))) {
        names.add(name);
        out.push({ category: c.key, sub: s.key, label: `${c.name} › ${s.name}` });
      }
    }
  }
  return out.slice(0, 4);
}

// How people describe a crime vs. how TMDB tags it ("killed" -> murder).
const SYNONYMS = {
  kill: 'murder', killed: 'murder', kills: 'murder', killing: 'murder', killings: 'murder',
  murdered: 'murder', murders: 'murder', murdering: 'murder', murderer: 'murder',
  robbed: 'robbery', rob: 'robbery', robs: 'robbery', stole: 'theft', stolen: 'theft', steal: 'theft',
  scam: 'fraud', scammed: 'fraud', scams: 'fraud', conned: 'con man',
  kidnapped: 'kidnapping', abducted: 'kidnapping', poisoned: 'poison', poisoning: 'poison',
  disappeared: 'disappearance', vanished: 'disappearance', cheating: 'infidelity', cheated: 'infidelity',
};

// Words from a half-remembered description -> TMDB keywords, matched
// exactly so "nurse" finds the nurse tag and not "nursery". Singular forms
// are tried first: TMDB has "patient" on far more titles than "patients".
async function topicKeywords(tmdb, q) {
  const exact = async (word) => {
    const forms = [...new Set([SYNONYMS[word], word.replace(/ies$/, 'y'), word.replace(/s$/, ''), word].filter(Boolean))];
    for (const f of forms) {
      const hit = (await tmdb.keywords(f)).find((k) => k.name.toLowerCase() === f);
      if (hit) return hit;
    }
    return null;
  };
  const n = norm(q);
  const whole = n.split(' ').length > 1 ? await exact(n) : null;
  if (whole) return [whole];
  const words = [...new Set(n.split(' ').filter((w) => w.length >= 3 && !STOP.has(w)))].slice(0, 4);
  const found = (await Promise.all(words.map(exact))).filter(Boolean);
  return [...new Map(found.map((k) => [k.id, k])).values()];
}

// Pick-n-of combinations, largest first.
const combos = (list, size) => (size === 0 ? [[]] : list.flatMap((x, i) => combos(list.slice(i + 1), size - 1).map((c) => [x, ...c])));

// Titles tagged with all of the keywords; if that finds nothing, drop one
// keyword at a time (never below two, unless there was only one).
async function topicTitles(tmdb, kws) {
  for (let size = kws.length; size >= Math.min(2, kws.length); size--) {
    const found = new Map();
    let used = [];
    for (const set of combos(kws, size)) {
      const params = { with_keywords: set.map((k) => k.id).join(','), sort_by: 'popularity.desc' };
      const before = found.size;
      await Promise.all(['movie', 'tv'].map(async (t) => {
        const r = await tmdb.discover(t, params);
        for (const x of (r?.results ?? []).slice(0, 10)) found.set(`${t}:${x.id}`, { type: t, id: x.id, rank: x.popularity ?? 0 });
      }));
      if (found.size > before) used = [...new Set([...used, ...set])];
    }
    if (found.size) return { kws: used, list: [...found.values()].sort((a, b) => b.rank - a.rank) };
  }
  return null;
}

// A name and a topic together ("Brad Pitt dog"): find the person, then keep what they've acted in that
// is about the topic, by TMDB's keyword tags or by the words in the plot. Null when the query isn't that.
async function personTopic(tmdb, q, people) {
  const said = norm(q);
  const words = said.split(' ');
  if (words.length < 3 || people.some((p) => said.includes(norm(p.name)))) return null;
  const splits = [];
  for (const k of [3, 2]) {
    if (words.length > k) { splits.push([words.slice(0, k), words.slice(k)]); splits.push([words.slice(-k), words.slice(0, -k)]); }
  }
  for (const [nameWords, rest] of splits) {
    if (nameWords.some((w) => STOP.has(w) || w.length < 2)) continue;
    const topicWords = [...new Set(rest.filter((w) => w.length >= 3 && !STOP.has(w)))];
    if (!topicWords.length) continue;
    const name = nameWords.join(' ');
    const person = ((await tmdb.searchPeople(name).catch(() => [])) ?? []).find((p) => norm(p.name) === name);
    if (!person) continue;
    const cast = (await tmdb.personCast(person.id).catch(() => null)) ?? [];
    if (!cast.length) continue;
    // Tagged with the topic in TMDB (movies): the strongest signal.
    const tagged = new Set();
    const kws = (await topicKeywords(tmdb, topicWords.join(' ')).catch(() => [])).slice(0, 3);
    await Promise.all(kws.map(async (k) => {
      const r = await tmdb.discover('movie', { with_cast: String(person.id), with_keywords: String(k.id) });
      for (const x of r?.results ?? []) tagged.add(`movie:${x.id}`);
    }));
    const spelled = new Set(topicWords.flatMap(stylizedSpellings));
    const res = topicWords.map((w) => new RegExp(`\\b${w.replace(/[^a-z0-9]/g, '')}(s|es)?\\b`, 'i'));
    const scored = cast.map((c) => {
      const text = `${c.title} ${c.overview}`;
      return { c, score: (tagged.has(`${c.type}:${c.id}`) ? 3 : 0) + (spelled.has(alnum(c.title)) ? 3 : 0) + res.filter((re) => re.test(text)).length };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.c.votes - a.c.votes).slice(0, 12);
    if (scored.length) return { person, words: topicWords, list: scored.map((x) => ({ type: x.c.type, id: x.c.id })) };
  }
  return null;
}

export async function search(tmdb, profile, q) {
  const suggestions = matchCategories(q);
  const { titles, people } = await tmdb.search(q);
  // Typing a name means you want that title: name matches keep TMDB's
  // best-match order and skip every filter but the Movies/Shows toggle. A
  // title outside your services still shows; the poster flags it. The same
  // goes for topic matches.
  const all = await detail(tmdb, profile, titles.map((h) => ({ type: h.type, id: h.tmdbId })));
  const items = all.filter((i) => matchesKind(i, profile.kind));

  // Plot-ish searches ("nurse who killed patients") rarely match a title, so
  // also try them as topics. Skip when the query is clearly a title.
  let topic = null;
  const meaningful = norm(q).split(' ').filter((w) => w.length >= 3 && !STOP.has(w));
  // "Brad Pitt dog" means his dog movie, not every dog show: a name plus a topic is answered from that person's own work.
  const byPerson = await personTopic(tmdb, q, people).catch(() => null);
  if (byPerson) {
    const found = (await detail(tmdb, profile, byPerson.list)).filter((i) => matchesKind(i, profile.kind));
    if (found.length) {
      topic = { label: `${byPerson.person.name} + ${byPerson.words.join(' ')}`, items: found };
      if (!people.some((p) => p.id === byPerson.person.id)) people.unshift({ id: byPerson.person.id, name: byPerson.person.name, profile: byPerson.person.profile ?? null, dept: 'Acting' });
    }
  }
  if (!topic && (items.length < 6 || meaningful.length >= 2)) {
    const kws = await topicKeywords(tmdb, q);
    const hit = kws.length ? await topicTitles(tmdb, kws) : null;
    if (hit) {
      const have = new Set(items.map((i) => `${i.type}:${i.tmdbId}`));
      const list = hit.list.filter((f) => !have.has(`${f.type}:${f.id}`)).slice(0, 12);
      const topicItems = (await detail(tmdb, profile, list)).filter((i) => matchesKind(i, profile.kind));
      if (topicItems.length) topic = { label: hit.kws.map((k) => k.name).join(' + '), items: topicItems };
    }
  }
  // How many title matches the toggle and filters hid, so the app can say so.
  return { suggestions, people, items, topic, hiddenByKind: all.length - items.length };
}
