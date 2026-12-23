// Makes the App Store screenshots in store/screenshots from the live web layer: real titles, real posters, a phone frame and a headline.
// Run from the repo root with the site served locally:
//   python3 -m http.server 8123 -d public &   NODE_PATH=$(npm root -g) node what-to-watch-ios/tools/shots.js
// Needs Playwright with Chromium. TMDB must be reachable (the app reads real titles).
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE = process.env.BASE || 'http://localhost:8123/';
const OUT = path.join(__dirname, '..', 'store', 'screenshots');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'wtw-shots-'));
const SERVICES = ['Netflix', 'Amazon Prime Video', 'Disney Plus', 'Apple TV', 'Hulu', 'HBO Max', 'Peacock Premium', 'Paramount Plus Premium'];

const FRAME = (o) => `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hanken+Grotesk:wght@500;800;900&display=swap">
<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: ${o.w}px; height: ${o.h}px; overflow: hidden; background: #0a0a0b; color: #fff; font-family: "Hanken Grotesk", system-ui, sans-serif; position: relative; }
  .bg { position: absolute; inset: 0; background: radial-gradient(900px 700px at 85% 8%, rgba(20,200,215,.28), transparent 70%), radial-gradient(800px 800px at -10% 60%, rgba(180,40,200,.16), transparent 70%); }
  .bar { position: absolute; left: 0; right: 0; top: 0; height: ${o.bar}px; background: linear-gradient(90deg, #f4f3ef 0 14.28%, #f7d917 0 28.57%, #14cfd9 0 42.85%, #2bc46d 0 57.14%, #e445d8 0 71.42%, #ee4338 0 85.71%, #3a63f0 0); }
  h1 { position: absolute; left: ${o.pad}px; top: ${o.ht}px; font-weight: 900; font-size: ${o.hs}px; line-height: .94; letter-spacing: -.02em; text-transform: uppercase; }
  h1 em { font-style: normal; color: #14cfd9; }
  p { position: absolute; left: ${o.pad}px; top: ${o.pt}px; width: ${o.w - o.pad * 2}px; font-weight: 500; font-size: ${o.ps}px; line-height: 1.2; color: #c4c4c8; }
  .phone { position: absolute; left: ${o.px}px; top: ${o.py}px; width: ${o.pw}px; height: ${o.ph}px; background: #000; border-radius: ${o.pr}px; padding: ${o.bz}px; box-shadow: 0 0 0 4px #2a2a2d, 0 40px 120px rgba(0,0,0,.7); }
  .screen { position: relative; width: 100%; height: 100%; border-radius: ${o.pr - o.bz}px; overflow: hidden; background: #fff; }
  .screen img { width: 100%; display: block; }
  .island { position: absolute; left: 50%; top: ${o.isT}px; width: ${o.isW}px; height: ${o.isH}px; margin-left: ${-o.isW / 2}px; background: #000; border-radius: 999px; }
  .time { position: absolute; left: ${o.tl}px; top: ${o.tt}px; font-weight: 800; font-size: ${o.ts}px; color: #fff; mix-blend-mode: difference; }
  .batt { position: absolute; right: ${o.tl}px; top: ${o.tt + 6}px; width: ${o.ts * 1.5}px; height: ${o.ts * .62}px; border: 3px solid #fff; mix-blend-mode: difference; border-radius: ${o.ts * .2}px; padding: 2px; }
  .batt i { display: block; width: 88%; height: 100%; background: #fff; border-radius: ${o.ts * .12}px; }
</style>
<div class="bg"></div><div class="bar"></div>
<h1>${o.head}</h1><p>${o.sub}</p>
<div class="phone"><div class="screen"><img src="file://${o.img}"><div class="island"></div><div class="time">9:41</div><div class="batt"><i></i></div></div></div>`;

const IPHONE = { w: 1320, h: 2868, bar: 20, pad: 86, ht: 140, hs: 150, pt: 470, ps: 46, px: 117, py: 650, pw: 1086, ph: 2400, pr: 150, bz: 24, isT: 24, isW: 270, isH: 78, tl: 96, tt: 54, ts: 44 };
const IPAD = { w: 2064, h: 2752, bar: 22, pad: 130, ht: 150, hs: 190, pt: 520, ps: 64, px: 232, py: 760, pw: 1600, ph: 2300, pr: 90, bz: 30, isT: 40, isW: 0, isH: 0, tl: 70, tt: 34, ts: 40 };

async function tickServices(p) {
  await p.locator('#open-settings').tap(); await p.waitForTimeout(1200);
  for (const t of SERVICES) {
    await p.evaluate((name) => { const l = [...document.querySelectorAll('#providers label.prov')].find((x) => x.title === name); const i = l?.querySelector('input'); if (i && !i.checked) i.click(); }, t);
    await p.waitForTimeout(150);
  }
  await p.waitForTimeout(800);
  await p.locator('#open-settings').tap(); await p.waitForTimeout(800);
}
async function pickCategory(p, name) {
  await p.locator('#cat-btn').tap(); await p.waitForTimeout(700);
  // the list is multi-select: switch the starting pick off, switch the one we want on, then Done
  await p.evaluate((n) => {
    const rows = () => [...document.querySelectorAll('#catsheet button, #catsheet label')];
    const find = (t) => rows().find((b) => b.textContent.trim().startsWith(t));
    find('True crime')?.click();
    find(n)?.click();
    [...document.querySelectorAll('#catsheet button')].find((b) => b.textContent.trim() === 'Done')?.click();
  }, name);
  await p.waitForTimeout(3500);
}

async function run(kind) {
  const phone = kind === 'iphone';
  const vp = phone ? { width: 393, height: 852 } : { width: 1032, height: 1376 };
  const scale = phone ? 3 : 1.5;
  const O = phone ? IPHONE : IPAD;
  const b = await chromium.launch();
  const c = await b.newContext({ viewport: vp, deviceScaleFactor: scale, hasTouch: true, isMobile: phone, colorScheme: 'light' });
  // a notch's worth of room at the top, where the frame draws the clock
  await c.route('**/style.css*', async (r) => { const res = await r.fetch(); let t = await res.text(); t = t.split('env(safe-area-inset-top, 0px)').join(phone ? '59px' : '60px'); r.fulfill({ response: res, body: t }); });
  // The marketing frame is drawn at 1x so the file comes out at exactly the size Apple wants (O.w x O.h).
  const fc = await b.newContext({ viewport: { width: O.w, height: O.h }, deviceScaleFactor: 1 });
  const p = await c.newPage();
  // nothing that only belongs to a test device: no move banners, no Home button
  await c.addInitScript(() => { addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#paste-banner,#move-banner,#demo-banner,#home-btn,#toast,#sync-nudge{display:none!important}'; document.head.append(st); }); });
  const shot = async (name, head, sub) => {
    const img = path.join(TMP, name + '.png');
    await p.screenshot({ path: img });
    const f = await fc.newPage();
    const html = path.join(TMP, name + '.html');
    fs.writeFileSync(html, FRAME({ ...O, head, sub, img }));
    await f.goto('file://' + html); await f.waitForTimeout(1500);
    await f.screenshot({ path: path.join(OUT, `${phone ? 'iphone-6.9' : 'ipad-13'}-${name}.png`) });
    await f.close();
    console.log('made', name);
  };
  await p.goto(BASE + '?noguide'); await p.waitForTimeout(4000);
  await tickServices(p);
  await pickCategory(p, 'Sci-fi');
  await p.evaluate(() => window.scrollTo(0, 0));
  await shot('1-find', "WHAT'S ON<br><em>YOUR</em> SERVICES", 'Tick the services you have. See only what you can watch.');

  if (phone) {
    // the swipe tutorial, as it opens the first three times
    const q = await c.newPage(); await q.setViewportSize(vp);
    await q.goto(BASE); await q.waitForTimeout(4000);
    const img = path.join(TMP, '2-swipe.png'); await q.screenshot({ path: img });
    const f = await fc.newPage();
    const html = path.join(TMP, '2-swipe.html');
    fs.writeFileSync(html, FRAME({ ...O, head: '<em>SWIPE</em> IT.<br>DONE.', sub: 'Left for no thanks. Right for want to see it. Double tap if you have seen it.', img }));
    await f.goto('file://' + html); await f.waitForTimeout(1500);
    await f.screenshot({ path: path.join(OUT, 'iphone-6.9-2-swipe.png') }); await f.close(); await q.close();
    console.log('made 2-swipe');
  }

  // a title: where it streams, with a one-tap Watch now
  await p.locator('.tile .poster').first().tap(); await p.waitForTimeout(5000);
  await shot(phone ? '3-sheet' : '2-sheet', 'SEE WHERE<br>IT <em>STREAMS</em>', 'Tap a logo to watch now. Every service that has it, and one tap to share.');
  await p.evaluate(() => document.querySelector('#sheet-close')?.click()); await p.waitForTimeout(800);

  await p.locator('#open-filters').tap(); await p.waitForTimeout(1200);
  await shot(phone ? '4-filters' : '3-filters', 'SORT.<br><em>FILTER.</em> FIND IT.', 'Newest, best rated, by length, by service.');
  await p.locator('#panel-done').tap(); await p.waitForTimeout(1200);

  // fill the list a little: watch later on three titles
  for (let i = 0; i < 3; i++) {
    await p.evaluate(() => document.querySelectorAll('.wall > .tile:not(.lrow) .q.want')[0]?.click()); await p.waitForTimeout(4600);
  }
  await p.locator('[data-view="list"]').tap(); await p.waitForTimeout(1500);
  await shot(phone ? '5-list' : '4-list', 'YOUR LIST,<br><em>YOUR PHONE</em>', 'Watch later, seen it, passed. Kept in your own iCloud. No account.');
  await b.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const which = process.argv[2];
  if (!which || which === 'iphone') await run('iphone');
  if (!which || which === 'ipad') await run('ipad');
  console.log('temp files in', TMP);
})();
