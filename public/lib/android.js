// The Android app only (what-to-watch-android). app.js loads this file when it finds itself inside it;
// the website and the iPhone app never do. The native side is MainActivity.java: window.wtwStore has
// get/set (the list, see lib/cloud.js), share and saveFile, and the back button calls window.wtwBack().

// Wording that has to say something else on Android. [selector, text]
export const WORDS = [
  ['#icloud-note', 'Your list is also part of this phone’s Android backup. With backup turned on, a new phone or a reinstall gets it back. A TMDB account below is only for seeing it on a computer too.'],
  ['#backup-card p', 'Your list is kept on this phone and goes into its Android backup, if that is turned on. Save a file as well now and then if you want your own copy.'],
];
// Cards that are only about other ways of getting the app.
export const HIDE = ['#home-screen-card'];

// What one press of Back does: close what's on top, then leave a search, then go to Find.
// 'leave' means there is nothing left to close, and the app goes to the background.
export function backAction(s) {
  if (s.ask) return 'ask';
  if (s.namePanel) return 'name';
  if (s.catSheet) return s.catSheetDrilled ? 'cat-back' : 'cat-done';
  if (s.panel) return 'panel';
  if (s.guide) return 'guide';
  if (s.coach) return 'coach';
  if (s.sheet) return 'sheet';
  if (s.view === 'settings') return 'settings';
  if (s.view === 'list') return 'list';
  if (s.search) return 'search';
  if (s.demo) return 'demo';
  return 'leave';
}

export function readState(doc, search = '') {
  const open = (id) => { const el = doc.getElementById(id); return !!el && !el.hidden; };
  return {
    ask: open('ask'), namePanel: open('name-panel'), catSheet: open('catsheet'), catSheetDrilled: open('catsheet-back'),
    panel: open('panel'), guide: open('guide'), coach: open('coach'), sheet: open('sheet'),
    view: open('settings') ? 'settings' : open('list') ? 'list' : 'find',
    search: open('search-results') || !!doc.getElementById('q')?.value,
    demo: new URLSearchParams(search).has('demo'),
  };
}

export function installAndroid({ closeGuide }, g = globalThis) {
  const doc = g.document;
  const $ = (s) => doc.querySelector(s);
  const steps = {
    ask: () => $('#ask [data-ask-cancel]').click(),
    name: () => $('#name-panel').click(), // a tap beside the card closes it
    'cat-back': () => $('#catsheet-back').click(),
    'cat-done': () => $('#catsheet-done').click(),
    panel: () => $('#panel').click(),
    guide: () => closeGuide(),
    coach: () => $('#coach').click(),
    sheet: () => $('#sheet-close').click(),
    settings: () => $('#close-settings').click(),
    list: () => $('.switch [data-view="find"]').click(),
    search: () => { $('#q-clear').hidden = false; $('#q-clear').click(); $('#q').blur(); }, // blur: no keyboard
    demo: () => g.location.replace('./'),
  };
  // true: the press was used here.
  g.wtwBack = () => {
    const action = backAction(readState(doc, g.location.search));
    steps[action]?.();
    return action !== 'leave';
  };

  // Pages draw under the status bar here, so a scrolled title needs something solid behind the clock.
  const style = doc.createElement('style');
  style.textContent = '.sheet:not([hidden])::before { content: ""; position: fixed; top: 0; left: 0; right: 0; height: env(safe-area-inset-top, 0px); background: var(--bg); z-index: 5; pointer-events: none; }';
  doc.head.append(style);

  for (const [sel, text] of WORDS) { const el = $(sel); if (el) el.textContent = text; }
  for (const sel of HIDE) { const el = $(sel); if (el) el.hidden = true; }

  // A web view has no share sheet of its own; hand it to Android's.
  const store = g.wtwStore;
  if (store && !g.navigator.share) {
    Object.defineProperty(g.navigator, 'share', {
      configurable: true,
      value: async ({ title = '', text = '', url = '' } = {}) => store.share(title, text, url),
    });
  }
}
