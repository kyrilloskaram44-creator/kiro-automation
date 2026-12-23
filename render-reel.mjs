/**
 * zaghroota render-reel.mjs
 * Renders a 15s, 1080x1920, silent invitation clip for one order.
 *
 *   node render-reel.mjs <order.json> <out.mp4>
 *
 * order.json (single line, <= 4096 bytes):
 *   {
 *     "job_id":  "abc123",              // must equal the workflow request_id
 *     "slug":    "wedding-balcony",     // design slug (file site/d/<slug>.html)
 *     "names":   "كريم ونهى",
 *     "when":    "الجمعة ١٩ مارس ٢٠٢٧ · ٨ مساءً",
 *     "venue":   "قاعة ياسين جاردن — الإسكندرية",
 *     "date_iso":"2027-03-19T20:00:00+02:00"   // optional, used for the countdown target
 *   }
 *
 * Output: mp4 (h264, 1080x1920, 15s, no audio), watermark for the whole clip,
 * brand end card at the end. Prints one JSON line on success.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.join(HERE, 'site');
const ASSETS = path.join(HERE, 'assets');
const LOGO = path.join(ASSETS, 'logo.png');

const ORDER_PATH = process.argv[2];
const OUT = process.argv[3];
const fail = (msg, code = 2) => { console.error('ERROR: ' + msg); process.exit(code); };
if (!ORDER_PATH || !OUT) fail('usage: node render-reel.mjs <order.json> <out.mp4>');
if (!fs.existsSync(ORDER_PATH)) fail('order file not found');
if (!fs.existsSync(LOGO)) fail('assets/logo.png missing');

let order;
try { order = JSON.parse(fs.readFileSync(ORDER_PATH, 'utf8')); } catch { fail('order json is not valid JSON'); }
const str = v => (typeof v === 'string' ? v.trim() : '');
const jobId = str(order.job_id), slug = str(order.slug);
if (!/^[a-zA-Z0-9_-]{1,64}$/.test(jobId)) fail('bad job_id');
if (!/^[a-z0-9-]{2,60}$/.test(slug)) fail('bad slug');
const page = path.join(SITE, 'd', slug + '.html');
if (!fs.existsSync(page)) fail('unknown design slug: ' + slug);
const names = str(order.names).slice(0, 90);
const when = str(order.when).slice(0, 90);
const venue = str(order.venue).slice(0, 110);
const dateIso = str(order.date || order.date_iso);

const DUR = 15, FPS = 15, W = 390, H = 844, DPR = 2.7692;   // 390 CSS px (same width as a real iPhone) x DPR = ~1080x1920
const sleep = ms => new Promise(r => setTimeout(r, ms));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

const PORT = 8400 + Math.floor(Math.random() * 150);
const CDP = 9500 + Math.floor(Math.random() * 150);
const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  let base = SITE, rel = u;
  if (u === '/logo.png' || u === '/wm-badge.png' || u.startsWith('/emoji/')) { base = ASSETS; rel = u; }
  const p = path.join(base, rel);
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  const buf = fs.readFileSync(p);
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Content-Length': buf.length });
  res.end(buf);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const FR = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || '/tmp', 'zgframes-'));
const chromeBin = process.env.CHROME_BIN || 'google-chrome';
const ch = spawn(chromeBin, ['--headless=new', '--remote-debugging-port=' + CDP, '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--user-data-dir=' + FR + '/profile', 'about:blank'], { stdio: 'ignore' });
let up = false;
for (let i = 0; i < 160; i++) { try { await (await fetch('http://127.0.0.1:' + CDP + '/json/version')).json(); up = true; break; } catch { await sleep(150); } }
if (!up) fail('chrome did not start', 3);
const tabs = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json();
const pg = tabs.find(t => t.type === 'page');
const ws = new WebSocket(pg.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const { res, rej } = pend.get(m.id); pend.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } };
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.result ? r.result.value : undefined; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true });
const q = new URLSearchParams();
if (names) q.set('names', names);
if (when) q.set('when', when);
if (venue) q.set('venue', venue);
q.set('v', '1');
await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/d/' + slug + '.html?' + q.toString() });
await sleep(2600);
await ev('document.fonts.ready.then(()=>1)');
try { const f = await ev(`(() => { try { return {cairo: document.fonts.check('16px Cairo'), amiri: document.fonts.check('16px Amiri'), n: document.fonts.size}; } catch(e){ return null; } })()`); console.log('fonts:', JSON.stringify(f)); } catch (e) {}
await sleep(400);
if (dateIso) {
  const ok = await ev(`(() => { try { if (typeof window.setEventDate === 'function') { window.setEventDate(new Date('${dateIso}')); return 'setEventDate'; } } catch(e){} return 'none'; })()`);
  console.log('countdown date:', dateIso, '->', ok);
  await sleep(600);
  const cd = await ev(`(() => {
    try {
      var t = new Date('${dateIso}').getTime() - Date.now();
      if (!isFinite(t) || t < 0) return null;
      var d = Math.floor(t / 86400000); t -= d * 86400000;
      var h = Math.floor(t / 3600000); t -= h * 3600000;
      var m = Math.floor(t / 60000); t -= m * 60000;
      var s = Math.floor(t / 1000);
      var ar = function (n, pad) { var x = String(n); while (pad && x.length < pad) x = '0' + x; return x.replace(/[0-9]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'[+c]; }); };
      var vals = [ar(d), ar(h, 2), ar(m, 2), ar(s, 2)];
      var ids = ['days', 'hours', 'minutes', 'seconds'];
      var units = document.querySelectorAll('#countdown .count-unit strong, .countdown .count-unit strong');
      var n = 0;
      ids.forEach(function (id, i) { var el = document.getElementById(id); if (el) { el.textContent = vals[i]; n++; } });
      if (!n && units.length >= 4) { for (var i = 0; i < 4; i++) units[i].textContent = vals[i]; n = 4; }
      window.__zgCd = vals;
      try {
        var cdEl = document.getElementById('countdown') || document.querySelector('.countdown');
        if (cdEl && !window.__zgCdObs) {
          var fix = function () {
            ['days','hours','minutes','seconds'].forEach(function (id, i) {
              var e = document.getElementById(id);
              if (e && e.textContent !== window.__zgCd[i]) e.textContent = window.__zgCd[i];
            });
          };
          window.__zgCdObs = new MutationObserver(fix);
          window.__zgCdObs.observe(cdEl, { subtree: true, childList: true, characterData: true });
        }
      } catch (e) {}
      document.querySelectorAll('#countdown *, .countdown *').forEach(function (el) {
        el.style.animation = 'none'; el.style.transition = 'none';
        el.style.transform = 'none';
        el.style.textShadow = 'none';
        el.style.setProperty('backface-visibility', 'hidden');
        el.style.setProperty('-webkit-box-reflect', 'none');
      });
      return { vals: vals, cells: n };
    } catch (e) { return null; }
  })()`);
  console.log('countdown frozen:', JSON.stringify(cd));
}

const prepared = await ev(`(() => {
  const css = \`
    header, nav, footer, #zgbar, #zgbar-pad, #zgbar-style, #zgremind, #zgshare, #zgics, #a5dl,
    #mapBtn, #rsvpBtn, #zg-scroll-pad, #zg-video, .no-print, [class*="music"], [class*="Music"],
    [id*="music"], [class*="share"], [class*="toolbar"], [class*="zgbar"],
    .rsvp, #accept-link, #decline-link, [data-zg-demo-only], [data-lucide], .canva-button, .canva-link
    { display:none !important; visibility:hidden !important; }
    html,body{overflow:hidden !important;}
    #zgwm{position:fixed;right:22px;top:24px;z-index:2147482000;width:24%;max-width:300px;opacity:.95;pointer-events:none;
      filter:drop-shadow(0 4px 16px rgba(0,0,0,.55))}
    #zgoutro{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;
      background:radial-gradient(ellipse at 50% 42%,#241a1d 0,#161012 55%,#0d0a0b 100%);opacity:0;pointer-events:none}
    #zgoutro img{width:78%;max-width:820px;filter:drop-shadow(0 18px 60px rgba(198,161,91,.28))}
    #zgoutro .tag{margin-top:34px;font-family:'Cairo','Noto Sans Arabic',system-ui,sans-serif;font-size:40px;color:#E8CD92;opacity:.92}
    #zgoutro .rule{width:180px;height:1px;background:linear-gradient(90deg,transparent,#C6A15B,transparent);margin:30px 0 0}
  \`;
  const st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);
  /* البادج اللي في الركن اتشال بقرار كيرو — الووتر مارك هو شعار الكارت + كارت النهاية */
  const o=document.createElement('div'); o.id='zgoutro';
  o.innerHTML='<img src="/logo.png" alt=""><div class="tag">دعوة رقمية للمناسبات</div><div class="rule"></div>';
  document.body.appendChild(o);
  const a=document.getAnimations(); a.forEach(x=>{try{x.pause()}catch(e){}});
  window.__zgA=a;
  return {anims:a.length};
})()`);

// deterministic clock so the countdown ticks with the clip, not with wall time
await ev(`(() => { window.__zgBase = Date.now(); window.__zgT = 0;
  const RD = Date;
  function FakeDate(...a){ if(!a.length) return new RD(window.__zgBase + (window.__zgT||0)*1000); return new RD(...a); }
  FakeDate.prototype = RD.prototype; FakeDate.now = () => window.__zgBase + (window.__zgT||0)*1000;
  FakeDate.parse = RD.parse; FakeDate.UTC = RD.UTC;
  window.Date = FakeDate; return 1; })()`);

const total = Math.round(DUR * FPS);
const fillRatio = await ev(`(function(){ try { var d=document.documentElement; var h=Math.max(d.scrollHeight||0, document.body.scrollHeight||0); return innerHeight>0 ? Math.min(1, h/innerHeight) : 1; } catch(e){ return 1; } })()`);
const SHORT = !(fillRatio > 0.9);
const MOTION_END = DUR * (SHORT ? 0.5 : 0.73);
console.log('page fill:', fillRatio, 'short:', SHORT, 'outro starts at', MOTION_END.toFixed(2) + 's');
for (let f = 0; f < total; f++) {
  const t = f / FPS;
  const seekMs = Math.min(t, MOTION_END) * 1000;
  const z = 1 + 0.05 * Math.min(1, t / MOTION_END);
  const outro = Math.max(0, Math.min(1, (t - MOTION_END) / 1.5));
  await ev(`(()=>{window.__zgT=${t};(window.__zgA||[]).forEach(x=>{try{x.currentTime=${seekMs}}catch(e){}});
    const app=document.querySelector('.app')||document.body;
    app.style.transformOrigin='50% 18%'; app.style.transform='scale(${z})';
    if(window.__zgCd){var ids=['days','hours','minutes','seconds'];for(var i=0;i<4;i++){var e=document.getElementById(ids[i]);if(e&&e.textContent!==window.__zgCd[i])e.textContent=window.__zgCd[i];}}
    const o=document.getElementById('zgoutro'); if(o) o.style.opacity='${outro}';
    const w=document.getElementById('zgwm'); if(w) w.style.opacity=String(0.95*(1-${outro}));
    return 1;})()`);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88, captureBeyondViewport: false });
  fs.writeFileSync(FR + '/f' + String(f).padStart(4, '0') + '.jpg', Buffer.from(shot.data, 'base64'));
}
ws.close(); try { ch.kill('SIGKILL'); } catch {}
server.close();

fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
const args = ['-v', 'error', '-y', '-framerate', String(FPS), '-i', FR + '/f%04d.jpg',
  '-vf', 'scale=1080:-2:flags=lanczos,crop=1080:1920:0:0,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23',
  '-movflags', '+faststart', '-an', OUT];
await new Promise(r => spawn('ffmpeg', args, { stdio: 'inherit' }).on('exit', r));
// cover image: the very first frame of the clean clip (no player chrome, no site UI)
const OUTDIR = path.dirname(path.resolve(OUT));
const POSTER = path.join(OUTDIR, 'reel-poster.jpg');
const firstFrame = FR + '/f0000.jpg';
if (!fs.existsSync(firstFrame)) fail('first frame missing', 4);
fs.copyFileSync(firstFrame, POSTER);

// light mobile version for slow connections (720x1280, same 15s, no audio)
const MOBILE = path.join(OUTDIR, 'reel-720.mp4');
await new Promise(r => spawn('ffmpeg', ['-v', 'error', '-y', '-i', OUT,
  '-vf', 'scale=720:1280:flags=lanczos', '-c:v', 'libx264', '-preset', 'medium', '-crf', '26',
  '-movflags', '+faststart', '-an', MOBILE], { stdio: 'inherit' }).on('exit', r));
if (!fs.existsSync(MOBILE) || fs.statSync(MOBILE).size < 20000) fail('mobile encode produced no usable file', 6);

fs.rmSync(FR, { recursive: true, force: true });
if (!fs.existsSync(OUT) || fs.statSync(OUT).size < 20000) fail('encode produced no usable file', 4);

// verify the output really is a 1080x1920 15s silent mp4
const probe = await new Promise(r => {
  const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,width,height,duration', '-of', 'json', OUT]);
  let out = ''; p.stdout.on('data', d => out += d); p.on('exit', () => { try { r(JSON.parse(out)); } catch { r(null); } });
});
const v = probe && probe.streams && probe.streams[0];
if (!v || v.codec_name !== 'h264' || v.width !== 1080 || v.height !== 1920) fail('output is not a 1080x1920 h264 mp4', 5);
console.log(JSON.stringify({ ok: true, job_id: jobId, slug, out: OUT, bytes: fs.statSync(OUT).size, poster: POSTER, mobile: MOBILE, mobile_bytes: fs.statSync(MOBILE).size, duration: Number(v.duration), width: v.width, height: v.height, anims: prepared && prepared.anims }));
process.exit(0);
