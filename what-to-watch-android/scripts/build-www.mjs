// public/ becomes www/, the pages that ship inside the app (the iPhone workflow does the same).
import { cpSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const www = at('../www/');
rmSync(www, { recursive: true, force: true });
cpSync(at('../../public/'), www, { recursive: true });
rmSync(at('../www/sw.js')); // no service worker inside the app: the files are already on the phone
for (const f of ['index.html', 'app.js', 'lib/android.js']) if (!existsSync(at(`../www/${f}`))) throw new Error(`www/${f} is missing`);
