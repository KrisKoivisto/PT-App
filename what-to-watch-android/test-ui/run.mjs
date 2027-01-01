// The Android app on a real emulator. Needs adb, a booted device and the debug APK's path in APK.
// Screenshots go to ui-shots/. Every check is reported; any failure fails the run.
import { writeFileSync } from 'node:fs';
import { PKG, SHOTS, sleep, adb, sh, tryShell, shot, topActivity, inApp, keyboardShown, back, launch, page, forgetOrigin, webViewOrigin } from './device.mjs';

const APK = process.env.APK;
const results = [];
const check = (name, ok, note = '') => { results.push({ name, ok: !!ok, note: String(note) }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`); };
const step = async (name, fn) => {
  try { await fn(); } catch (e) { check(`${name}: ran to the end`, false, e.message); shot(`error-${name.replace(/\W+/g, '-')}`); }
};

const SIZES = { small: ['720x1280', 320], normal: ['1080x2400', 420], tablet: ['1600x2560', 320] };
async function size(name) {
  sh(`wm size ${SIZES[name][0]}`);
  sh(`wm density ${SIZES[name][1]}`);
  forgetOrigin();
  await sleep(2500);
}
const night = async (on) => { sh(`cmd uimode night ${on ? 'yes' : 'no'}`); await sleep(2000); };

let p;
const dismissIntro = async () => {
  await p.until(`!document.querySelector('#tvon')`);
  if (await p.visible('#coach')) await p.tap('#coach');
};
const loaded = () => p.until(`document.querySelectorAll('#browse-grid .tile').length > 0`, 40000);
const open = async (opts) => { await launch(opts); forgetOrigin(); p = await page(); };
// My list opens on Watch later; a title marked seen is under Seen.
const onSeenList = async (title) => {
  await p.until(`!!document.querySelector('#list-tabs [data-show="seen"]')`);
  await p.tap('#list-tabs [data-show="seen"]');
  return p.until(`document.querySelector('#list').innerText.includes(${JSON.stringify(title)})`, 15000);
};

adb('install', '-r', APK);
sh('settings put system accelerometer_rotation 0');
// A slow emulator's own apps (the launcher) can stop responding and cover the screen. Crashes and freezes of ours
// are read from the log at the end instead.
sh('settings put global hide_error_dialogs 1');
sh('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS');
sh('logcat -c');
sh('settings put secure show_ime_with_hard_keyboard 1');
await size('normal');
await night(false);

await step('first open', async () => {
  await launch({ fresh: true });
  shot('00-start');
  p = await page();
  await p.until(`document.readyState === 'complete'`);
  console.log(await p.js('navigator.userAgent'));
  check('pages come from inside the app', (await p.js('location.href')) === 'https://localhost/');
  check('no service worker in the app', await p.js('navigator.serviceWorker.getRegistrations().then((r) => r.length === 0)'));
  await p.until(`!document.querySelector('#tvon')`);
  check('guide card shows on first open', await p.visible('#coach'));
  shot('01-first-open-guide');
  await p.js('window.stayed = 1');
  await back();
  check('Back closes the guide, app stays', inApp() && !(await p.visible('#coach')));
  const state = () => p.js(`(() => { const c = document.querySelector('#coach'); const t = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return JSON.stringify({ stayed: window.stayed, hidden: c.hidden, display: getComputedStyle(c).display, atCentre: t && (t.closest('#coach') ? 'guide' : t.tagName + '.' + t.className), visibility: document.visibilityState }); })()`);
  console.log('after Back', await state());
  shot('01b-after-back');
  await sleep(6000);
  console.log('6s later', await state());
  shot('01c-after-back-6s');
  check('browse shows posters', await loaded());
  check('no paste-your-old-list banner', !(await p.visible('#paste-banner')));
  await sleep(2000);
  shot('02-find-light');
  const inset = await p.js(`(() => { const d = document.body.appendChild(document.createElement('div')); d.style.height = 'env(safe-area-inset-top, 0px)'; const h = d.getBoundingClientRect().height; d.remove(); return h * devicePixelRatio; })()`);
  const o = webViewOrigin();
  check('the page clears the status bar', o.y + inset >= 60, `web view starts at ${o.y}px, page inset ${Math.round(inset)}px`);
});

await step('pick services', async () => {
  await p.tap('#open-settings');
  await p.until(`document.querySelectorAll('#providers label').length > 5`);
  for (const name of ['Netflix', 'Amazon Prime Video', 'Hulu']) {
    const sel = `#providers label[title="${name}"]`;
    if (await p.js(`!!document.querySelector('${sel}')`)) await p.tap(sel);
  }
  const picked = await p.js(`document.querySelectorAll('#providers input:checked').length`);
  check('services can be picked', picked >= 2, `${picked} ticked`);
  check('no iCloud / App Store / iPhone wording in view', !(await p.js(`/iCloud|App Store|iPhone|iPad|Apple ID/.test(document.querySelector('#settings').innerText)`)));
  shot('03-settings-services');
  await back();
  check('Back leaves Settings for Find', inApp() && (await p.visible('#find')));
});

await step('search with the keyboard', async () => {
  await p.js('window.scrollTo(0, 0)');
  await p.tap('#q');
  await sleep(1500);
  check('keyboard opens on the search field', keyboardShown());
  sh('input text seven');
  await sleep(800);
  const fits = await p.js(`(() => { const r = document.querySelector('#q').getBoundingClientRect(); return r.top >= 0 && r.bottom <= visualViewport.height; })()`);
  check('search field stays above the keyboard', fits);
  shot('04-search-keyboard');
  sh('input keyevent KEYCODE_ENTER');
  check('search "seven" finds Se7en', await p.until(`!!document.querySelector('#search-grid .tile[data-key="movie:807"]')`));
  await sleep(2000);
  shot('05-search-results');
});

await step('title, list, rate, seen', async () => {
  await p.tap('#search-grid .tile[data-key="movie:807"] [data-open]');
  check('a title opens', await p.until(`!!document.querySelector('#sheet-body [data-act="want"]')`));
  await sleep(2500);
  shot('06-title');
  await p.js(`document.querySelector('.sheet-panel').scrollTop = 600`);
  await sleep(1000);
  shot('06b-title-scrolled');
  await p.tap('#sheet-body [data-act="want"]');
  await sleep(1500);
  check('added to the list', await p.js(`document.querySelector('#sheet-body [data-act="want"]').getAttribute('aria-pressed') === 'true'`));
  await p.tap('#sheet-body [data-act="seen"]');
  check('marked seen', await p.until(`document.querySelector('#sheet-body [data-act="seen"]')?.getAttribute('aria-pressed') === 'true'`, 8000));
  check('rating slider shows', await p.until(`!!document.querySelector('#rate')`, 8000));
  await p.js(`(() => { const r = document.querySelector('#rate'); r.value = 8; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await sleep(1500);
  check('rated +8', await p.js(`document.querySelector('#rate-val').textContent.includes('8')`));
  await p.js(`document.querySelector('#rate').scrollIntoView({ block: 'center' })`);
  shot('07-rated');
});

await step('external link and share', async () => {
  await p.tap('#sheet-body a.all-ways');
  await sleep(4000);
  check('"Every way to watch" opens outside the app', !inApp(), topActivity());
  shot('08-external-link');
  await back();
  if (!inApp()) { sh(`am start -n ${PKG}/.MainActivity`); await sleep(2000); }
  check('the title is still open on return', await p.visible('#sheet'));
  await p.tap('#sheet-body [data-share]');
  if (await p.visible('#name-panel')) {
    await sleep(3000); // its name field brings the keyboard up, which moves the buttons
    await p.tap('#name-skip');
  }
  await sleep(2500);
  check('Share opens Android’s share sheet', /Chooser|Resolver|intentresolver/i.test(topActivity()), topActivity());
  shot('09-share-sheet');
  await back();
  check('Back closes the share sheet', inApp());
  await back();
  check('Back closes the title, search results stay', inApp() && !(await p.visible('#sheet')) && (await p.visible('#search-results')));
  await back();
  check('Back then closes the search', inApp() && !(await p.visible('#search-results')));
});

await step('categories, filters, list and leaving', async () => {
  await p.js('window.scrollTo(0, 0)');
  await p.tap('#cat-btn');
  check('category picker opens', await p.visible('#catsheet'));
  shot('10-categories');
  await back();
  check('Back closes the category picker', inApp() && !(await p.visible('#catsheet')));
  await p.tap('#open-filters');
  check('filters open', await p.visible('#panel'));
  await back();
  check('Back closes filters', inApp() && !(await p.visible('#panel')));
  await p.tap('.switch [data-view="list"]');
  check('Se7en is on My list under Seen', await onSeenList('Se7en'));
  await sleep(1500);
  shot('11-my-list-light');
  await back();
  check('Back goes from My list to Find', inApp() && (await p.visible('#find')));
  await back();
  check('Back on Find leaves the app', !inApp(), topActivity());
});

await step('relaunch', async () => {
  await open();
  await dismissIntro();
  await p.tap('.switch [data-view="list"]');
  check('list is still there after a relaunch', await onSeenList('Se7en'));
  await back();
});

await step('shared link', async () => {
  const link = (path) => sh(`am start -W -a android.intent.action.VIEW -d https://what-to-watch.kriskoivisto.com${path} -p ${PKG}`);
  const titled = () => p.until(`!document.querySelector('#sheet').hidden && document.querySelector('#sheet-body h2')?.textContent === 'Se7en'`, 30000);
  sh(`am force-stop ${PKG}`);
  link('/t/movie/807');
  forgetOrigin();
  p = await page();
  check('a shared link opens the title from a closed app', await titled());
  await p.until(`!document.querySelector('#tvon')`);
  if (await p.visible('#coach')) await p.tap('#coach');
  await back();
  check('Back closes the linked title', inApp() && !(await p.visible('#sheet')));
  link('/t/movie/807');
  await sleep(1500);
  check('a shared link opens the title while the app is running', await titled());
  await back();
});

await step('rotate', async () => {
  await loaded();
  await p.tap('#browse-grid .tile [data-open]');
  await p.until(`!document.querySelector('#sheet').hidden`);
  const before = await p.js(`document.querySelector('#sheet-body h2')?.textContent`);
  sh('settings put system accelerometer_rotation 0');
  sh('settings put system user_rotation 1');
  const turned = await p.until('innerWidth > innerHeight', 20000);
  await sleep(2000);
  forgetOrigin();
  const after = await p.js(`document.querySelector('#sheet-body h2')?.textContent`);
  check('rotation keeps the open title', turned && after === before, `turned ${turned}, "${before}" then "${after}"`);
  shot('12-landscape-title');
  sh('settings put system user_rotation 0');
  await sleep(3000);
  forgetOrigin();
  await back();
});

await step('dark', async () => {
  await night(true);
  check('dark follows the phone', await p.js(`matchMedia('(prefers-color-scheme: dark)').matches`));
  await p.js('window.scrollTo(0, 0)');
  await sleep(1500);
  shot('20-find-dark');
  await p.tap('#browse-grid .tile [data-open]');
  await sleep(3000);
  shot('21-title-dark');
  await back();
  await p.tap('.switch [data-view="list"]');
  await sleep(2000);
  shot('22-my-list-dark');
  await back();
  await night(false);
  check('light follows the phone', !(await p.js(`matchMedia('(prefers-color-scheme: dark)').matches`)));
});

for (const name of ['small', 'tablet']) {
  await step(`${name} screen`, async () => {
    await size(name);
    await open();
    await dismissIntro();
    await loaded();
    await sleep(2500);
    const wide = await p.js('document.documentElement.scrollWidth <= innerWidth + 1');
    check(`${name}: nothing spills sideways`, wide, await p.js('`${innerWidth}x${innerHeight}`'));
    shot(`30-${name}-find`);
    await p.tap('#browse-grid .tile [data-open]');
    await sleep(3000);
    shot(`31-${name}-title`);
    await back();
    await p.tap('#open-settings');
    await sleep(2000);
    shot(`32-${name}-settings`);
    await back();
    await night(true);
    await p.js('window.scrollTo(0, 0)');
    shot(`33-${name}-find-dark`);
    await night(false);
  });
}
await size('normal');

await step('no network', async () => {
  sh('cmd connectivity airplane-mode enable');
  await sleep(3000);
  await open();
  await dismissIntro();
  await sleep(8000);
  const text = await p.js('document.body.innerText');
  check('no network: the app still opens with its screens', await p.visible('.topbar'), text.slice(0, 120).replace(/\n/g, ' | '));
  shot('40-no-network');
  await p.tap('.switch [data-view="list"]');
  await sleep(3000);
  check('no network: the list is readable', await onSeenList('Se7en'));
  shot('41-no-network-list');
});
tryShell('cmd connectivity airplane-mode disable');
await sleep(5000);

await step('backup and restore', async () => {
  sh('bmgr enable true');
  console.log(sh('bmgr transport com.android.localtransport/.LocalTransport'));
  // Not force-stop: Android refuses to back up a force-stopped app. Home is what a person does.
  sh('input keyevent KEYCODE_HOME');
  await sleep(4000);
  const out = sh(`bmgr backupnow ${PKG}`);
  console.log(out);
  check('Android backup of the app succeeds', new RegExp(`${PKG} with result: Success`).test(out));
  adb('uninstall', PKG);
  adb('install', APK);
  await sleep(5000);
  let files = tryShell(`run-as ${PKG} ls files`);
  if (!files.includes('wtw-list.json')) {
    // Not restored on install by itself: ask for it.
    const sets = sh('bmgr list sets');
    const token = (sets.match(/^\s*([0-9a-f]+)\s*:/m) ?? [])[1] ?? '1';
    console.log(sets, sh(`bmgr restore ${token} ${PKG}`));
    await sleep(5000);
    files = tryShell(`run-as ${PKG} ls files`);
  }
  check('the list file comes back after uninstall and reinstall', files.includes('wtw-list.json'), files.trim());
  const web = tryShell(`run-as ${PKG} ls "app_webview/Default/Local Storage"`);
  check('nothing else was restored (no web storage)', !web.includes('leveldb'), web.trim());
  await open();
  await dismissIntro();
  await p.tap('.switch [data-view="list"]');
  check('the restored list shows Se7en', await onSeenList('Se7en'));
  check('the restored list keeps the +8', await p.js(`JSON.parse(localStorage.getItem('wtw.profile')).ratings.some((r) => r.tmdbId === 807 && r.score === 8)`));
  check('the restored list keeps the services', await p.js(`JSON.parse(localStorage.getItem('wtw.profile')).serviceBrands.length >= 2`));
  shot('50-restored-list');
});

await step('save a backup file', async () => {
  await back();
  await p.tap('#open-settings');
  await p.tap('#backup');
  await sleep(3000);
  check('Save backup asks Android where to put it', /documentsui/i.test(topActivity()), topActivity());
  shot('51-save-backup');
  await back();
});

const crashes = tryShell('logcat -d').split('\n').filter((l) => l.includes(`ANR in ${PKG}`) || l.includes(`Process: ${PKG}`));
check('the app never crashed or froze', crashes.length === 0, crashes.slice(0, 2).join(' | '));
check('no script errors in the page', p.errors.length === 0, p.errors.slice(0, 3).join(' | '));
p.close();
writeFileSync(`${SHOTS}results.json`, JSON.stringify(results, null, 1));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
