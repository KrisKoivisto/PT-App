// What you searched and opened lately, kept on this device only (not synced, not part of your list). The Find screen
// shows it under the search box when you tap into an empty search, so getting back to something is one tap.
const KEEP = 50; // stored; the screen shows the first few

export function createRecents(ls, prefix = 'wtw.') {
  const key = `${prefix}recents`;
  const load = () => {
    try {
      const v = JSON.parse(ls.getItem(key));
      return { searches: Array.isArray(v?.searches) ? v.searches : [], titles: Array.isArray(v?.titles) ? v.titles : [] };
    } catch { return { searches: [], titles: [] }; }
  };
  const save = (v) => { try { ls.setItem(key, JSON.stringify(v)); } catch { /* storage full or blocked: skip */ } };

  return {
    searches: () => load().searches.map((s) => s.q),
    titles: () => load().titles,
    addSearch(q) {
      const text = String(q ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!text) return;
      const v = load();
      v.searches = [{ q: text }, ...v.searches.filter((s) => s.q.toLowerCase() !== text.toLowerCase())].slice(0, KEEP);
      save(v);
    },
    removeSearch(q) {
      const v = load();
      v.searches = v.searches.filter((s) => s.q.toLowerCase() !== String(q).toLowerCase());
      save(v);
    },
    // A title you opened: { type, tmdbId, title, year, poster }.
    addTitle(it) {
      if (!it?.tmdbId || !it.title || (it.type !== 'movie' && it.type !== 'tv')) return;
      const v = load();
      const entry = { key: `${it.type}:${it.tmdbId}`, type: it.type, tmdbId: it.tmdbId, title: String(it.title).slice(0, 120), year: it.year ?? null, poster: typeof it.poster === 'string' ? it.poster : null };
      v.titles = [entry, ...v.titles.filter((t) => t.key !== entry.key)].slice(0, KEEP);
      save(v);
    },
    clear() { save({ searches: [], titles: [] }); },
  };
}
