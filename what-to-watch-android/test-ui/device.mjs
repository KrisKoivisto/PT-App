// Talking to the emulator: adb, and the app's web view over its DevTools socket (debug builds only).
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

export const PKG = 'com.kriskoivisto.whattowatch';
export const SHOTS = new URL('../ui-shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 120000 });
export const sh = (cmd) => adb('shell', cmd);
export const tryShell = (cmd) => { try { return sh(cmd); } catch (e) { return `${e.stdout ?? ''}${e.stderr ?? ''}`; } };

export function shot(name) {
  writeFileSync(`${SHOTS}${name}.png`, execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26, timeout: 60000 }));
}

export const topActivity = () => (sh('dumpsys activity activities').match(/(?:topResumedActivity|mResumedActivity)[=:].*?\s([\w.]+\/[\w.$]+)/) ?? [])[1] ?? '';
export const inApp = () => topActivity().startsWith(`${PKG}/`);
export const keyboardShown = () => /mInputShown=true/.test(tryShell('dumpsys input_method'));
export const back = async () => { sh('input keyevent KEYCODE_BACK'); await sleep(1200); };

export async function launch({ fresh = false } = {}) {
  sh(`am force-stop ${PKG}`);
  if (fresh) sh(`pm clear ${PKG}`);
  sh(`am start -W -n ${PKG}/.MainActivity`);
}

let forwarded = 9300;
export async function page() {
  for (let i = 0; i < 60; i++) {
    const pid = tryShell(`pidof ${PKG}`).trim().split(/\s+/)[0];
    if (pid) {
      try {
        const port = ++forwarded;
        adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        const t = list.find((x) => x.type === 'page' && x.url.startsWith('https://localhost'));
        if (t) return connect(t.webSocketDebuggerUrl);
      } catch { /* not up yet */ }
    }
    await sleep(1000);
  }
  throw new Error('no web view to talk to');
}

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('DevTools socket failed')); });
  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    if (waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); }
  };
  const send = (method, params = {}) => new Promise((ok, no) => {
    const n = ++id;
    const timer = setTimeout(() => no(new Error(`${method} timed out`)), 30000);
    waiting.set(n, (d) => { clearTimeout(timer); d.error ? no(new Error(d.error.message)) : ok(d.result); });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  await send('Runtime.enable');

  const js = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (expr, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(400)) if (await js(expr).catch(() => false)) return true;
    return false;
  };
  const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
  const visible = (sel) => js(`(() => { const e = ${q(sel)}; return !!e && !e.closest('[hidden]'); })()`);
  // A real finger on the screen: where the element is in the page, plus where the web view is on the screen.
  const tap = async (sel) => {
    const r = await js(`(() => { const e = ${q(sel)}; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, d: devicePixelRatio }; })()`);
    if (!r) throw new Error(`nothing to tap: ${sel}`);
    await sleep(500);
    const again = await js(`(() => { const r = ${q(sel)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    const o = webViewOrigin();
    sh(`input tap ${Math.round(o.x + again.x * r.d)} ${Math.round(o.y + again.y * r.d)}`);
    await sleep(900);
  };
  return { js, until, tap, visible, errors, close: () => ws.close() };
}

let origin = null;
export const forgetOrigin = () => { origin = null; };
export function webViewOrigin() {
  if (origin) return origin;
  tryShell('uiautomator dump /sdcard/ui.xml');
  const xml = tryShell('cat /sdcard/ui.xml');
  const m = xml.match(/class="android\.webkit\.WebView"[^>]*?bounds="\[(\d+),(\d+)\]/);
  if (!m) throw new Error('web view not found on screen');
  return (origin = { x: Number(m[1]), y: Number(m[2]) });
}
