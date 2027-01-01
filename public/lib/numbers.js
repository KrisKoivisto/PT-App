// Titles spell numbers with digits, sometimes inside the word: "Se7en", "Ocean's 11", "2 Fast 2 Furious".
// TMDB's search matches text, so "seven" never finds Se7en. These are the spellings to try as well.
export const NUMBER_WORDS = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };

// "seven" -> "7", "7even", "s7ven", "se7en", "sev7n", "seve7": the digit alone, or in place of one letter.
export function stylizedSpellings(word) {
  const d = NUMBER_WORDS[String(word).toLowerCase()];
  if (d == null) return [];
  const w = String(word).toLowerCase();
  const out = new Set([String(d)]);
  for (let i = 0; i < w.length; i++) out.add(w.slice(0, i) + d + w.slice(i + 1));
  return [...out];
}

export const alnum = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Other queries worth searching for one the person typed: each number word swapped for each spelling above.
// At most 12, so a long sentence doesn't fire a search per word.
export function numberQueries(query) {
  const words = String(query ?? '').trim().split(/\s+/).filter(Boolean);
  const out = [];
  words.forEach((w, i) => {
    for (const s of stylizedSpellings(w.replace(/[^a-z]/gi, ''))) out.push(words.map((x, j) => (j === i ? s : x)).join(' '));
  });
  return [...new Set(out)].slice(0, 12);
}
