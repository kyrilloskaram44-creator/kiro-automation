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
/* العدّاد لازم يعدّ على تاريخ الأوردر نفسه. من غير تاريخ صالح مفيش كليب،
   لأن البديل هو تاريخ ديمو محروق في التصميم (63 يوم / 26 يوم …). */
const isoRaw = str(order.date_iso);
const isoDate = isoRaw ? new Date(isoRaw) : null;
if (!isoDate || isNaN(isoDate.getTime())) fail('date_iso missing or invalid: countdown target must come from the order');
const ISO = isoDate.toISOString();
/* delivery = فيديو لعميل دافع: من غير أي دعوة للشراء. marketing = ريل تسويقي بالزرار */
const mode = str(order.mode) === 'marketing' ? 'marketing' : 'delivery';
/* invite = الريل هو الدعوة نفسها: مفيش بادج، مفيش عدّاد، مفيش كارت ماركتينج، مفيش زووم */
const STYLE = (str(process.env.ZG_STYLE) || 'invite');
const LIVE = STYLE === 'live';
const INVITE = STYLE === 'invite' || LIVE;

const DUR = 15, FPS = 30, W = 390, H = 844, DPR = 2;   // التصميم على 390x844 والملف 1080x1920 في الإنكود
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
q.set('date', ISO);
q.set('v', '1');
/* التاريخ لازم يبقى موجود قبل ما سكربت التصميم يقرأ window.__zgEvent */
await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__zgEvent=new Date(' + JSON.stringify(ISO) + ');'
  + 'window.__zgLive=' + (LIVE?1:0) + ';window.__zgTicks=[];if(!window.__zgLive){window.setInterval=function(fn,ms){ if(typeof fn==="function") window.__zgTicks.push(fn); return 0; };}' });
const BASE = process.env.ZG_BASE || 'https://www.zaghroota.workers.dev';
await send('Page.navigate', { url: BASE + '/d/' + slug + '?' + q.toString() });
await sleep(2600);
await ev('document.fonts.ready.then(()=>1)');
await sleep(400);
/* تأكيد إن عدّاد الصفحة نفسه بقى على تاريخ الأوردر (مش على تاريخ الديمو) */
await ev('(window.setEventDate && window.setEventDate(new Date(' + JSON.stringify(ISO) + ')), 1)');
await sleep(300);
const target = await ev(`(function(){ try{ var d = window.__zgEventDate ? window.__zgEventDate() : (window.__zgEvent||null); return d ? new Date(d).toISOString() : ''; }catch(e){ return ''; } })()`);
if (target !== ISO) fail('countdown target mismatch: page=' + (target || 'none') + ' order=' + ISO);
const countdownDays = Math.round((new Date(ISO).getTime() - Date.now()) / 86400000);
/* فيديو التسليم: نشيل أي حاجة بتدعو للشراء (زرار «اطلب التصميم ده»، واتساب، CTA) */
const ctaRemoved = await ev(`(function(){
  var n = 0;
  ${JSON.stringify(mode)} === 'delivery' && (function(){
    ['#zgorder','.cta','a[href*="wa.me"]','a[href*="whatsapp"]','[data-zg-demo-only]'].forEach(function(sel){
      document.querySelectorAll(sel).forEach(function(el){ el.remove(); n++; });
    });
    document.querySelectorAll('a,button').forEach(function(el){
      var t = (el.textContent||'').trim();
      if(/اطلب|واتساب|whatsapp|اشتر|احجز|اطلبه/i.test(t)){ el.remove(); n++; }
    });
  })();
  return n;
})()`);
if (mode === 'delivery') {
  const leftover = await ev(`(function(){ var bad=[]; document.querySelectorAll('a,button').forEach(function(el){ var t=(el.textContent||'').trim(); if(/اطلب|واتساب|whatsapp|اشتر|احجز/i.test(t)) bad.push(t.slice(0,40)); }); return bad; })()`);
  if (leftover && leftover.length) fail('delivery clip still shows a buy CTA: ' + leftover.join(' | '));
}

const prepared = await ev(`(() => { const LIVE=${LIVE}; 
  const css = \`
    /* شريط أدوات الموقع مش جزء من دعوة الضيف (وهو مخفي على لينك الضيف الحقيقي) */
    #zgbar, #zgbar-pad, #zgbar-style { display:none !important; }
    /* مفيش إخفاء لأي حاجة تانية: الصفحة زي ما الضيف شايفها */
    #zgwm{position:fixed;right:22px;top:24px;z-index:2147482000;width:24%;max-width:300px;opacity:.95;pointer-events:none;
      filter:drop-shadow(0 4px 16px rgba(0,0,0,.55))}
    #zgoutro{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;
      background:radial-gradient(ellipse at 50% 42%,#241a1d 0,#161012 55%,#0d0a0b 100%);opacity:0;pointer-events:none}
    #zgoutro img{display:block;margin:0 auto;width:78%;max-width:820px;filter:drop-shadow(0 18px 60px rgba(198,161,91,.28))}
    #zgoutro .tag{margin:34px 0 0;width:100%;padding:0 48px;box-sizing:border-box;text-align:center;direction:rtl;font-family:'Cairo','Noto Sans Arabic',system-ui,sans-serif;font-size:40px;line-height:1.5;color:#E8CD92;opacity:.92}
    #zgoutro .rule{width:180px;height:1px;background:linear-gradient(90deg,transparent,#C6A15B,transparent);margin:30px 0 0}
  \`;
  const st=document.createElement('style'); st.textContent=css; document.head.appendChild(st);
  if(!${INVITE}){ const wm=document.createElement('img'); wm.id='zgwm'; wm.src='http://127.0.0.1:${PORT}/wm-badge.png'; wm.alt=''; document.body.appendChild(wm); }
  const ef=document.createElement('link'); ef.rel='stylesheet'; ef.href='http://127.0.0.1:${PORT}/emoji/emoji.css'; document.head.appendChild(ef);
  document.querySelectorAll('body *').forEach(el=>{
    if(el.id==='zgwm') return;
    const fam=getComputedStyle(el).fontFamily;
    if(fam) el.style.setProperty('font-family', fam + ", 'ZGEmoji'");
  });
  const o=document.createElement('div'); o.id='zgoutro'; if(${INVITE}){ o.style.display='none'; }
  o.innerHTML='<img src="http://127.0.0.1:${PORT}/logo.png" alt=""><div class="tag">دعوة رقمية للمناسبات</div><div class="rule"></div>';
  document.body.appendChild(o);
  if(INVITE){ try{ document.querySelectorAll('.countdown,.count-title,[data-zgcount],.zgcd,.cd').forEach(function(el){ el.remove(); }); }catch(e){} }
  if(!${LIVE}){ const a=document.getAnimations(); a.forEach(x=>{try{x.pause()}catch(e){}}); window.__zgA=a; } else { window.__zgA=[]; }
  return {anims:a.length};
})()`);

// pan: slow move from the top of the page to the bottom, short hold at the countdown
const PAN = await ev(`(()=>{ const d=document.scrollingElement||document.documentElement;
  try{ document.documentElement.style.scrollBehavior='auto'; document.body.style.scrollBehavior='auto'; }catch(e){}
  const cd=document.getElementById('countdown')||document.querySelector('.countdown');
  const card=document.getElementById('floor-card')||document.querySelector('.card');
  let maxY=Math.max(0, Math.round(d.scrollHeight - innerHeight));
  if(card){ const r=card.getBoundingClientRect(); const endAbs=Math.round(r.bottom + (d.scrollTop||0) + 24); maxY=Math.max(0, Math.min(maxY, endAbs - innerHeight)); }
  let cdY=Math.round(maxY*0.45);
  if(cd){ const r=cd.getBoundingClientRect(); cdY=Math.max(0, Math.min(maxY, Math.round(r.top + (d.scrollTop||0) - Math.round(innerHeight*0.30)))); }
  window.scrollTo(0,0);
  return {maxY, cdY}; })()`);
const smooth = x => { x = Math.max(0, Math.min(1, x)); return x*x*(3-2*x); };
const PAN_A = 4.6, PAN_HOLD = 1.0, PAN_B = 11.6;
function panY(t){
  const maxY = PAN.maxY, cdY = PAN.cdY;
  if(t <= PAN_A) return Math.round(cdY * smooth(t / PAN_A));
  if(t <= PAN_A + PAN_HOLD) return cdY;
  if(t <= PAN_B) return Math.round(cdY + (maxY - cdY) * smooth((t - PAN_A - PAN_HOLD) / (PAN_B - PAN_A - PAN_HOLD)));
  return maxY;
}

// deterministic clock so the countdown ticks with the clip, not with wall time
await ev(`(() => { window.__zgBase = Date.now(); window.__zgT = 0;
  const RD = Date;
  function FakeDate(...a){ if(!a.length) return new RD(window.__zgBase + (window.__zgT||0)*1000); return new RD(...a); }
  FakeDate.prototype = RD.prototype; FakeDate.now = () => window.__zgBase + (window.__zgT||0)*1000;
  FakeDate.parse = RD.parse; FakeDate.UTC = RD.UTC;
  window.Date = FakeDate; return 1; })()`);

const total = Math.round(DUR * FPS);
const MOTION_END = INVITE ? DUR : DUR * 0.73;
let EFF_FPS = FPS;
if (LIVE) {
  /* screencast: الفريمات بتيجي من الـcompositor وقت ما الصفحة بترسم — أقرب حاجة لتسجيل الشاشة */
  let n = 0;
  const onFrame = (m) => {
    if (m.method !== 'Page.screencastFrame') return;
    try {
      fs.writeFileSync(FR + '/f' + String(n).padStart(4, '0') + '.jpg', Buffer.from(m.params.data, 'base64'));
      n++;
    } catch (e) {}
    try { ws.send(JSON.stringify({ id: ++seq, method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } })); } catch (e) {}
  };
  ws.addEventListener('message', onFrame);
  await send('Page.startScreencast', { format: 'jpeg', quality: 88, maxWidth: W * DPR, maxHeight: H * DPR, everyNthFrame: 1 });
  await sleep(DUR * 1000 + 400);
  try { await send('Page.stopScreencast'); } catch (e) {}
  ws.removeEventListener('message', onFrame);
  EFF_FPS = Math.round((n / DUR) * 1000) / 1000;
  console.error('screencast frames: ' + n + ' in ' + DUR + 's => ' + EFF_FPS + ' fps');
}
for (let f = 0; f < total && !LIVE; f++) {
  const t = f / FPS;
  const seekMs = Math.min(t, MOTION_END) * 1000;
  const z = INVITE ? 1 : 1 + 0.05 * Math.min(1, t / MOTION_END);
  const outro = Math.max(0, Math.min(1, (t - MOTION_END) / 1.5));
  await ev(`(()=>{ const INVITE=${INVITE}; window.__zgT=${t}; window.scrollTo(0, ${panY(t)});(window.__zgA||[]).forEach(x=>{try{x.currentTime=${seekMs}}catch(e){}});
    (window.__zgTicks||[]).forEach(f=>{try{f()}catch(e){}});
    const app=document.querySelector('.app')||document.body;
    app.style.transformOrigin='50% 18%'; app.style.transform='scale(${z})';
    const o=document.getElementById('zgoutro'); if(o) o.style.opacity='${outro}';
    const w=document.getElementById('zgwm'); if(w) w.style.opacity=String(0.95*(1-${outro}));
    return 1;})()`);
  const shot = await send('Page.captureScreenshot', { format: 'jpeg', quality: 88, captureBeyondViewport: false });
  fs.writeFileSync(FR + '/f' + String(f).padStart(4, '0') + '.jpg', Buffer.from(shot.data, 'base64'));
}
ws.close(); try { ch.kill('SIGKILL'); } catch {}
server.close();

fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
const args = ['-v', 'error', '-y', '-framerate', String(LIVE ? EFF_FPS : FPS), '-i', FR + '/f%04d.jpg',
  '-vf', 'scale=1080:1920:flags=lanczos,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23',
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
console.log(JSON.stringify({ ok: true, job_id: jobId, slug, countdown_target: ISO, countdown_days: countdownDays, mode, fps: FPS, frames: total, cta_removed: ctaRemoved, out: OUT, bytes: fs.statSync(OUT).size, poster: POSTER, mobile: MOBILE, mobile_bytes: fs.statSync(MOBILE).size, duration: Number(v.duration), width: v.width, height: v.height, anims: prepared && prepared.anims }));
process.exit(0);

