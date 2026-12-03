// Runs the *.browser.js suites headlessly against a running app.
//   PORT=4310 node server.js &        (start the app first)
//   node tests/run-browser.mjs [http://localhost:4310/]
// Needs Chrome/Chromium (set CHROME=/path/to/chrome if it is not on PATH).
import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const appUrl = process.argv[2] || `http://localhost:${process.env.PORT || 4310}/`;
const here = dirname(fileURLToPath(import.meta.url));
const suites = ['pagination.browser.js', 'sizing.browser.js', 'buttons.browser.js'];

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable']) {
    try { return execFileSync('which', [name]).toString().trim(); } catch { /* try next */ }
  }
  throw new Error('Chrome/Chromium tidak ditemukan. Set CHROME=/path/ke/chrome');
}

const profile = mkdtempSync(join(tmpdir(), 'fpdf-test-'));
const chrome = spawn(findChrome(), ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((resolve, reject) => {
  let log = '';
  chrome.stderr.on('data', (d) => {
    log += d;
    const m = log.match(/ws:\/\/[^\s]+/);
    if (m) resolve(m[0]);
  });
  chrome.on('exit', () => reject(new Error('Chrome exited: ' + log)));
});

const browser = new WebSocket(wsUrl);
await new Promise((r) => browser.addEventListener('open', r, { once: true }));
let nextId = 0;
const pending = new Map();
browser.addEventListener('message', (e) => {
  const msg = JSON.parse(e.data);
  if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
});
const send = (method, params = {}, sessionId) => new Promise((resolve) => {
  const id = ++nextId;
  pending.set(id, resolve);
  browser.send(JSON.stringify({ id, method, params, sessionId }));
});

let failed = 0;
try {
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Page.navigate', { url: appUrl }, sessionId);
  const evaluate = async (expression) => {
    const res = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (res.result?.exceptionDetails) throw new Error(res.result.exceptionDetails.exception?.description || res.result.exceptionDetails.text);
    return res.result?.result?.value;
  };
  for (let i = 0; i < 100 && !(await evaluate("document.readyState === 'complete' && document.querySelectorAll('.page-sheet').length > 0")); i++) {
    await new Promise((r) => setTimeout(r, 100));
  }
  await evaluate('document.fonts.ready.then(() => true)');
  for (const suite of suites) {
    try {
      const result = await evaluate(readFileSync(join(here, suite), 'utf8'));
      console.log(`✔ ${suite}`, JSON.stringify(result));
    } catch (err) {
      failed++;
      console.error(`✘ ${suite}\n  ${err.message}`);
    }
  }
} finally {
  browser.close();
  const exited = new Promise((r) => chrome.once('exit', r));
  chrome.kill();
  await exited;
  // Chrome helper processes may still be flushing caches; a leftover temp
  // profile is harmless, so cleanup failures never fail the run.
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* ignore */ }
}
process.exit(failed ? 1 : 0);
