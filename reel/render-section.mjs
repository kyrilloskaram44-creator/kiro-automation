/* زغرودة — ريندر ريل من قالب القسم
   node reel/render-section.mjs <data.json> <outdir> <fps> <dur> [templatePath]

   data.json: {name, date:'YYYY-MM-DD', time:'HH:MM', venue, area, note, demo:false}
   القالب بيتقرا من query string (نفس اللي القوالب بتفهمه)، والزمن بيتحرّك بـwindow.__seek.
   لو القالب مدته غير المطلوب، بنوزّع الزمن عليه بالتساوي (fit) — مفيش تسريع عشوائي. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CDP = 9473;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const W = 1080, H = 1920;

const [dataPath, outDir, fpsArg, durArg, tplArg] = process.argv.slice(2);
if (!dataPath || !outDir) { console.error('usage: node render-section.mjs <data.json> <outdir> <fps> <dur> [template]'); process.exit(2); }
const FPS = +(fpsArg || 30);
const DUR_ARG = String(durArg || 'auto');
const DATA = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const TPL = path.resolve(tplArg || path.join(HERE, 'section-templates', 'katb.html'));
if (!fs.existsSync(TPL)) { console.error('ERROR: no_template ' + TPL); process.exit(2); }

const q = new URLSearchParams();
for (const k of ['name', 'date', 'time', 'venue', 'area', 'note']) {
  if (DATA[k] != null && String(DATA[k]).trim() !== '') q.set(k, String(DATA[k]).trim());
}
q.set('demo', DATA.demo ? '1' : '0');
const url = 'file://' + TPL + '?' + q.toString();

fs.mkdirSync(outDir, { recursive: true });
const CHROME = process.env.CHROME_BIN || 'google-chrome';
const ch = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + CDP, '--no-sandbox', '--disable-gpu',
  '--hide-scrollbars', '--force-device-scale-factor=1', '--user-data-dir=/tmp/mprof' + Date.now(), 'about:blank'], { stdio: 'ignore' });

let up = false;
for (let i = 0; i < 200; i++) { try { await (await fetch('http://127.0.0.1:' + CDP + '/json/version')).json(); up = true; break; } catch { await sleep(150); } }
if (!up) { console.error('ERROR: chrome'); process.exit(1); }

const tabs = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json();
const pg = tabs.find(t => t.type === 'page');
const ws = new WebSocket(pg.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.result ? r.result.value : undefined; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url });
await sleep(1800);
await ev('document.fonts && document.fonts.ready ? document.fonts.ready.then(()=>1) : 1');

/* القالب لازم يكون قال جاهز، ومدة القالب بتتقرا منه مش من راسنا */
/* القوالب الجديدة بتاخد البيانات من window.__setData؛ القديمة من query string */
const usedSetData = await ev('typeof window.__setData === "function"');
if (usedSetData) {
  const payload = { name: DATA.name || '', date: DATA.date || '', time: DATA.time || '', venue: DATA.venue || '', area: DATA.area || '', note: DATA.note || '' };
  await ev('window.__setData(' + JSON.stringify(payload) + ')');
  await sleep(120);
}
const tplDur = +(await ev('window.__duration || 0')) || 0;
const ready = await ev('document.documentElement.getAttribute("data-ready")');
if (!ready) { console.error('ERROR: template_not_ready'); process.exit(2); }
/* المدة: القالب هو المرجع. 'auto' = مدته الأصلية بالكامل، ومفيش أي تسريع. */
const DUR = DUR_ARG === 'auto' || !(+DUR_ARG > 0) ? tplDur : +DUR_ARG;
if (!(DUR > 0)) { console.error('ERROR: no_duration'); process.exit(2); }
const fit = DUR === tplDur ? 1 : tplDur / DUR;

const total = Math.round(FPS * DUR);
for (let f = 0; f < total; f++) {
  const t = (f / FPS) * fit;
  await ev('window.__seek(' + t.toFixed(4) + ')');
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 92, captureBeyondViewport: false });
  fs.writeFileSync(path.join(outDir, 'f' + String(f).padStart(4, '0') + '.jpg'), Buffer.from(shot.data, 'base64'));
  if (f % 60 === 0) console.log('frame', f);
}
ws.close(); ch.kill('SIGKILL');
console.log(JSON.stringify({ ok: true, set_data: !!usedSetData, template: path.basename(TPL), template_seconds: tplDur, out_seconds: DUR, fit: +fit.toFixed(3), frames: total, fps: FPS }));
process.exit(0);
