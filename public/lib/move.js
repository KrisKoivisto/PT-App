// What to Watch moved from GitHub Pages to Netlify. Every address keeps its own
// list, and on iPhone every home screen icon keeps its own copy too, so the
// list comes over by copy and paste: Copy on the old one, Paste on the new one.
export const OLD_HOST = 'kriskoivisto.github.io';
export const NEW_HOME = 'https://what-to-watch-kk.netlify.app/';

export const isOldHome = (host) => host === OLD_HOST;
// Nothing on any list yet: the new address offers to paste one in.
export const isEmpty = (counts) => !(counts.want || counts.maybe || counts.seen || counts.passed);
