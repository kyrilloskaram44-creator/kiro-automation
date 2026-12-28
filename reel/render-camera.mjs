/**
 * render-reel-camera.mjs — ريل بكاميرا مقصودة بدل تسجيل الشاشة.
 *
 *   node render-reel-camera.mjs <order.json> <out.mp4>
 *
 * التسلسل (١٠ ثواني):
 *   1) المنظر الكامل زي ما العميل يشوفه.
 *   2) الجزء المميز (النجفة) يبان في أول ثانية + حركته التفاعلية (٣ هزّات = كشف ٣ كروت بيانات).
 *   3) سوايب مُصمَّم واحد (translateY مموَّه) يفتح البيانات: الموعد، المكان، البرنامج — حركة واحدة متصلة.
 *   4) pull-back يقف على التصميم كامل.
 * مفيش scroll خالص: الحركة transform على main#invitation، والصفحة overflow:hidden.
 *
 * env:
 *   ZG_PROBE=1   يطبع الهندسة ويخرج
 *   ZG_BASE      الافتراضي https://www.zaghroota.workers.dev
 *   ZG_FPS       الافتراضي 30
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEvent, assertRenderable, whenLine, dateLine, countdown, planSchedule, DURATION as RULES_DURATION } from './reel-rules.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ORDER_PATH = process.argv[2];
const OUT = process.argv[3];
const fail = (m, c = 2) => { console.error('ERROR: ' + m); process.exit(c); };
if (!ORDER_PATH || !fs.existsSync(ORDER_PATH)) fail('usage: node render-reel-camera.mjs <order.json> <out.mp4>');
const order = JSON.parse(fs.readFileSync(ORDER_PATH, 'utf8'));
const str = v => (typeof v === 'string' ? v.trim() : '');
const slug = str(order.slug), names = str(order.names).slice(0, 90), venue = str(order.venue).slice(0, 110);
if (!/^[a-z0-9-]{2,60}$/.test(slug)) fail('bad slug');

/* كل قيمة في الفيديو بتيجي من الأوردر، واليوم والعدّاد بيتحسبوا هنا - مش مكتوبين في أي تصميم */
let EVENT;
try { EVENT = parseEvent(order); assertRenderable(EVENT); }
catch (e) { fail(String((e && e.code) || 'REEL_INVALID_DATE') + ': ' + String((e && e.message) || e), 3); }
const WHEN_LINE = whenLine(EVENT);
const WHEN_DATE = dateLine(EVENT);
const when = WHEN_LINE;
console.log('RULES ' + JSON.stringify({ event_iso: EVENT.toISOString(), when: WHEN_LINE, date: WHEN_DATE, countdown: countdown(new Date(), EVENT) }));
const LIVE_BASE = process.env.ZG_BASE || 'https://www.zaghroota.workers.dev';
const DUR = 10, FPS = Number(process.env.ZG_FPS || 30);
const W0 = Number(process.env.ZG_W || 390), W = W0, H = Math.round(W0 * 16 / 9), DPR = 1080 / W0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PROBE = process.env.ZG_PROBE === '1';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const PORT = 8700 + Math.floor(Math.random() * 150);
const CDP = 9800 + Math.floor(Math.random() * 150);
const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  const p = path.join(HERE, 'assets', u);
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end('nf'); }
  const buf = fs.readFileSync(p);
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream', 'Content-Length': buf.length });
  res.end(buf);
});
await new Promise(r => server.listen(PORT, '127.0.0.1', r));

const PROFILE = fs.mkdtempSync('/tmp/zgcamprof-');
const chromeBin = process.env.CHROME_BIN || 'google-chrome';
const ch = spawn(chromeBin, ['--headless=new', '--remote-debugging-port=' + CDP, '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--user-data-dir=' + PROFILE, 'about:blank'], { stdio: 'ignore' });
let tabs = null;
for (let i = 0; i < 80; i++) { try { tabs = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json(); if (tabs && tabs.length) break; } catch (e) {} await sleep(200); }
if (!tabs) fail('chrome did not start');
const pg = tabs.find(t => t.type === 'page');
const ws = new WebSocket(pg.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let id = 0; const pend = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); } });
const send = (m, p) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method: m, params: p || {} })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true }); return r.result ? r.result.value : undefined; };

await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: DPR, mobile: true });

const HIDE_CSS = '#zg-pv-bar,#zga-b,#zga-panel,#zgorder,#zgprev,#zgbar,#zgbar-pad,#zgbar-style,#zgassist,#zgics,#zgremind,#zgshare,#music-toggle,.music,[id*=assist],[class*=assist],[id^=zgprev],[id^=zga-],[class*=toast],[id*=toast]{display:none!important;visibility:hidden!important}';
const LOCK_CSS = 'html,body{overflow:hidden!important;margin:0!important;padding:0!important;height:auto!important}#zg-scroll-pad{display:none!important}*{user-select:none!important;-webkit-user-select:none!important;-webkit-tap-highlight-color:transparent!important}::selection{background:transparent!important}';
const EVENT_ISO = EVENT.toISOString();
const eventMs = EVENT.getTime();
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(function(){try{ window.__zgEvent = new Date(${JSON.stringify(EVENT_ISO)}); }catch(e){}})();`
});
if (process.env.ZG_NO_INTERVAL === '1') {
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(function(){try{ window.setInterval=function(){return 0;}; }catch(e){}})();`
  });
}
/* بيانات الأوردر اللي الصفحة هتشوفها: كلها من الأوردر، واليوم والعدّاد محسوبين في reel-rules */
const REEL_ORDER = {
  ok: true, paid: true,
  names, when: WHEN_LINE, venue,
  map: '', date: EVENT_ISO,
  video: '', video_exp: '', video_state: 'pending',
  pack: 'الباقة المميزة', text: '', text_pos: 'bottom',
  design: str(order.design) || slug, design_slug: slug
};
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(function(){try{
    var O=${JSON.stringify(REEL_ORDER)};
    var body=JSON.stringify(O);
    var hit=function(u){ return String(u&&u.url?u.url:u).indexOf('/api/invite-order')>=0; };
    var of=window.fetch;
    window.fetch=function(u,o){ try{ if(hit(u)) return Promise.resolve(new Response(body,{status:200,headers:{'content-type':'application/json'}})); }catch(e){} return of.apply(this,arguments); };
    var OX=window.XMLHttpRequest;
    function Stub(){ var x=new OX(); var open=x.open; x.open=function(m,u){ this.__u=u; return open.apply(x,arguments); };
      var snd=x.send; x.send=function(){ try{ if(hit(this.__u)){ var self=this;
        Object.defineProperty(self,'responseText',{value:body,configurable:true});
        Object.defineProperty(self,'response',{value:body,configurable:true});
        Object.defineProperty(self,'readyState',{value:4,configurable:true});
        Object.defineProperty(self,'status',{value:200,configurable:true});
        setTimeout(function(){ try{ self.onreadystatechange&&self.onreadystatechange(); }catch(e){} try{ self.onload&&self.onload(); }catch(e){} },0);
        return; } }catch(e){} return snd.apply(x,arguments); };
      return x; }
    window.XMLHttpRequest=Stub;
  }catch(e){}})();`
});
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(function(){try{
    var css=${JSON.stringify(HIDE_CSS + LOCK_CSS)};
    function go(){try{if(document.getElementById('zgcam-hide'))return;var st=document.createElement('style');st.id='zgcam-hide';st.textContent=css;(document.head||document.documentElement).appendChild(st);}catch(e){}}
    go();document.addEventListener('DOMContentLoaded',go);setTimeout(go,300);setTimeout(go,1200);setTimeout(go,2500);
    function lock(){try{window.scrollTo(0,0);}catch(e){}}
    lock();setTimeout(lock,1000);
    /* الكاميرا: transform على جذر التصميم */
    window.__zgCam = function(k, cx, cy){
      var inv=document.getElementById('invitation'); if(!inv) return 0;
      inv.style.transformOrigin='0 0';
      inv.style.willChange='transform';
      inv.style.transform='translate(' + ((390/2) - cx*k).toFixed(2) + 'px,' + ((693/2) - cy*k).toFixed(2) + 'px) scale(' + k.toFixed(4) + ')';
      return 1;
    };
  }catch(e){}})();`
});

const q = new URLSearchParams();
if (names) q.set('names', names);
if (when) q.set('when', when);
if (venue) q.set('venue', venue);
q.set('v', '1');
/* التوكن الحقيقي مايتحطش في اللينك خالص: الريبو عام والتوكن سر الأوردر.
   بنفتح الصفحة بتوكن وهمي، وطلب بيانات الأوردر بيتعترض جوه المتصفح ويرجّع
   بيانات الأوردر اللي بنرندرها — فالصفحة بتشتغل في وضع «أوردر حقيقي» والزراير حيّة. */
q.set('o', 'r'.repeat(14));
const pageUrl = LIVE_BASE + '/d/' + slug + '?' + q.toString();

/* هل التصميم نفسه فيه عدّاد؟ بنقرا المصدر الخام للصفحة (مش الـDOM بعد الجافاسكريبت)
   عشان ما نعدّيش تصميم فيه عدّاد بايظ، وما نفشّلش تصميم مفيهوش عدّاد أصلاً. */
let SRC_HAS_COUNTDOWN = true;
try {
  const raw = await (await fetch(pageUrl, { headers: { 'cache-control': 'no-cache' } })).text();
  const hasIds = /id\s*=\s*["']?(days|hours|minutes|seconds)["']?/i.test(raw);
  const hasFn = /updateCountdown|countdown\s*\(/.test(raw);
  /* hasFn مش دليل: كل تصميم بيشيل دالة عدّاد جوه الصفحة حتى لو مفيش خانات معروضة،
     فكانت بتخلّي كل تصميم من غير خانات يفشل. الدليل الحقيقي هو وجود خانات العدّاد. */
  SRC_HAS_COUNTDOWN = hasIds;
  console.log('COUNTDOWN_SRC ' + JSON.stringify({ hasIds, hasFn, srcHasCountdown: SRC_HAS_COUNTDOWN }));
} catch (e) { console.log('COUNTDOWN_SRC fetch failed: ' + String((e && e.message) || e)); }

const bindSrc = fs.readFileSync(path.join(HERE, 'reel-bind.js'), 'utf8');
const runBind = async () => { try { return await ev(`(${bindSrc})(${JSON.stringify({ names, when, venue, slug })})`); } catch (e) { return { ok: false, error: String(e) }; } };

async function loadAndVerify() {
  await send('Page.navigate', { url: pageUrl });
  await sleep(2800);
  try { await ev('document.fonts.ready.then(()=>1)'); } catch (e) {}
  try { console.log('PAGE_BEFORE ' + JSON.stringify(await ev(`(() => { const g=s=>{const e=document.querySelector(s);return e?String(e.textContent||'').trim().slice(0,60):null;}; return { when: g('[data-f=\"when\"]'), day: g('.date-day'), big: g('.date-big'), title: document.title }; })()`))); } catch(e) {}
  let b = await runBind();
  if (!b || !b.after || !b.after.hasNames) { await sleep(700); b = await runBind(); }
  await ev(`(() => { try { window.__zgEvent = new Date(${JSON.stringify(EVENT_ISO)}); } catch(e){} try { window.__zgFreezeNow = Date.now(); Date.now = function(){ return window.__zgFreezeNow; }; try { if (typeof updateCountdown === 'function') updateCountdown(); } catch(e){} try { if (typeof countdown === 'function') countdown(); } catch(e){} } catch(e){} return 1; })()`);
  await sleep(1300);
  const readCd = () => ev(`(() => { const g=id=>{const e=document.getElementById(id);return e?String(e.textContent).trim():null;}; const rem=${eventMs} - Date.now(); const num=x=>Number(String(x||'').replace(/[٠-٩]/g,d=>'٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[^0-9]/g,''))||0; const t=[g('days'),g('hours'),g('minutes'),g('seconds')]; const e=[Math.floor(rem/86400000),Math.floor(rem/3600000)%24,Math.floor(rem/60000)%60,Math.floor(rem/1000)%60]; /* بعض التصميمات عندها ٣ خانات (يوم/ساعة/دقيقة) من غير ثواني — بنقارن اللي موجود بس */
    var present=t.map(function(v){return v!=null&&String(v).trim()!=='';});
    var idx=[]; for(var i=0;i<4;i++) if(present[i]) idx.push(i);
    var smallest=idx.length?idx[idx.length-1]:-1;
    /* أصغر خانة معروضة بتسمح بفارق دقيقة واحدة (التقريب)، والباقي لازم يطابق بالظبط */
    var ok=idx.length>0 && idx.every(function(i){ var d=Math.abs(num(t[i])-e[i]); return i===smallest ? d<=1 : d===0; });
    return { tiles:t, tilesNum:t.map(num), expect:e, present:present, ok:ok, remSec:Math.floor(rem/1000) }; })()`);
  let cd = await readCd();
  /* بعض التصاميم بتعرض العدّاد جوه كارت/بند مش ظاهر في أول تحميل (زي katb-scroll: بنود
     بتتبدّل، وengagement-petals: كروت). المصدر فيه الخانات (hasIds) بس الـDOM مش فيه.
     بدل ما نفشّل تصميم سليم أو نشيل الفحص: نلف على تنقّل التصميم نفسه لحد ما الخانات
     تظهر، نقرا ونقارن، وبعدين نرجّع الصفحة لحالتها الأولى عشان التصوير يفضل زي ما هو. */
  let cdWalked = 0, cdAfter = null;
  /* كل تصميم بيفتح العدّاد بحركة مختلفة: ظرف بيتفتح ويقلّب، علبة بتتفتح، بتلة بتتكشف،
     بنود بتتبدّل. الخريطة دي بتقول لكل تصميم إزاي نوصل لخانة العدّاد من غير تخمين. */
  const CD_REVEAL = {
    'wedding-envelope': ['#seal-button', '#next-button', '#next-button', '#next-button', '#next-button'],
    'engagement-ringbox': ['#open-box', '[data-index="0"]'],
    'engagement-petals': ['[data-index="0"]'],
    'katb-scroll': ['#next-clause', '#next-clause', '#next-clause'],
  };
  const revealSeq = CD_REVEAL[slug] || null;
  if (SRC_HAS_COUNTDOWN && !cd.present.some(Boolean)) {
    const maxSteps = revealSeq ? revealSeq.length : 8;
    for (let i = 0; i < maxSteps; i++) {
      let clicked = false;
      try {
        clicked = revealSeq ? await ev(`(() => { const e = document.querySelector(${JSON.stringify(revealSeq[i])}); if (!e) return false; try { const r = e.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; } catch (err) {} e.click(); return true; })()`) : await ev(`(() => {
          const cand = [];
          const sels = ['#next-clause','.next-medallion','[data-next]','.carousel-next','.nav-next','[data-f="next"]','.dots button','.ribbon'];
          for (const s of sels) { try { document.querySelectorAll(s).forEach(e => cand.push(e)); } catch (e) {} }
          try { document.querySelectorAll('button,a').forEach(e => { const t = (e.textContent || '') + ' ' + (e.getAttribute('aria-label') || ''); if (/التالي|التالى|تابع|افتح|next|›|»/i.test(t)) cand.push(e); }); } catch (e) {}
          const vis = cand.find(e => { try { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && !e.disabled; } catch (err) { return false; } });
          if (!vis) return false;
          vis.click();
          return true;
        })()`);
      } catch (e) { clicked = false; }
      if (!clicked) {
        /* العنصر ممكن يظهر بعد أنيميشن الفتح — محاولة تانية قبل ما نستسلم */
        await sleep(900);
        try {
          clicked = revealSeq ? await ev(`(() => { const e = document.querySelector(${JSON.stringify(revealSeq[i])}); if (!e) return false; try { const r = e.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; } catch (err) {} e.click(); return true; })()`) : false;
        } catch (e) { clicked = false; }
        if (!clicked) break;
      }
      cdWalked++;
      await sleep(900);
      const has = await ev(`!!document.getElementById('days')`);
      if (has) break;
    }
    if (cdWalked) {
      try { await ev(`(() => { try { window.__zgFreezeNow = Date.now(); Date.now = function(){ return window.__zgFreezeNow; }; try { if (typeof updateCountdown === 'function') updateCountdown(); } catch(e){} try { if (typeof countdown === 'function') countdown(); } catch(e){} } catch(e){} return 1; })()`); } catch (e) {}
      await sleep(900);
      cd = await readCd();
      console.log('CD_WALK ' + JSON.stringify({ steps: cdWalked, tiles: cd.tiles, ok: cd.ok }));
      /* رجّع الصفحة لحالتها الأولى قبل التصوير — مفيش تغيير في شكل الريل */
      await send('Page.navigate', { url: pageUrl });
      await sleep(2600);
      try { await ev(`(() => { try { window.__zgEvent = new Date(${JSON.stringify(EVENT_ISO)}); window.__zgFreezeNow = Date.now(); Date.now = function(){ return window.__zgFreezeNow; }; try { if (typeof updateCountdown === 'function') updateCountdown(); } catch(e){} try { if (typeof countdown === 'function') countdown(); } catch(e){} } catch(e){} return 1; })()`); } catch (e) {}
      await runBind();
      await sleep(600);
      /* الحالة اللي التصوير هيبدأ منها — المقارنة بين أول وآخر فريم تبقى عليها */
      try { cdAfter = await readCd(); } catch (e) { cdAfter = null; }
    }
  }
  /* فحص الخطوط: أي حرف/أيقونة مش بتترسم (tofu) = فشل الرندر */
  const glyphs = await ev(`(() => {
    const cv = document.createElement('canvas'); cv.width = 72; cv.height = 72;
    const cx = cv.getContext('2d');
    const draw = (ch, font) => { cx.clearRect(0,0,72,72); cx.font = font; cx.textBaseline = 'top'; cx.fillStyle = '#000'; cx.fillText(ch, 6, 6); return cv.toDataURL(); };
    const skip = cp => (cp <= 32) || (cp >= 0x200B && cp <= 0x200F) || cp === 0xFE0E || cp === 0xFE0F || cp === 0x00A0 || cp === 0x061C;
    const nd = {}; const miss = {};
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      const t = n.nodeValue; if (!t || !t.trim()) continue;
      const el = n.parentElement; if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
      const font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      if (!nd[font]) nd[font] = draw('\uFFFF', font);
      for (const ch of t) {
        const cp = ch.codePointAt(0);
        if (skip(cp)) continue;
        const isMark = /\p{Mn}/u.test(ch);
        const img = isMark ? draw('\u0628' + ch, font) : draw(ch, font);
        const base = isMark ? draw('\u0628', font) : nd[font];
        if (img === base) miss[ch + ' U+' + cp.toString(16).toUpperCase()] = (miss[ch + ' U+' + cp.toString(16).toUpperCase()] || 0) + 1;
      }
    }
    return miss;
  })()`);
  const missing = Object.keys(glyphs || {});
  console.log('GLYPHS ' + JSON.stringify(missing));
  if (missing.length) fail('missing glyphs (tofu): ' + JSON.stringify(missing));
  /* تصميمات الشرائح (٥ شاشات ورا بعض): القيم مش كلها على شاشة واحدة، والرندر بيلف عليهم
     كلهم بالترتيب — فالفحص بيتأكد إن القيم موجودة في الشرائح اللي هتتصوّر، مش في أول شاشة بس. */
  const readSeen = () => ev(`(() => { const t = (document.body.innerText||'').replace(/\\s+/g,' '); const secs = Array.from(document.querySelectorAll('section.screen, .screen')); const u = secs.map(s => String(s.textContent||'')).join(' ').replace(/\\s+/g,' '); const deck = secs.length; const txt = deck >= 2 ? u : t; const g=id=>{const e=document.getElementById(id);return e?e.textContent:null;}; const rem=(new Date(window.__zgEvent||0)).getTime()-Date.now(); return { deck: deck, names: txt.indexOf(${JSON.stringify(names)}) >= 0, venue: txt.indexOf(${JSON.stringify(venue)}) >= 0, whenLine: txt.indexOf(${JSON.stringify(WHEN_DATE)}) >= 0, when: txt.indexOf(${JSON.stringify(WHEN_LINE)}) >= 0, tiles:[g('days'),g('hours'),g('minutes'),g('seconds')], expMin: Math.floor(rem/60000)%60, expSec: Math.floor(rem/1000)%60, remSec: Math.floor(rem/1000) }; })()`);
  let seen = await readSeen();
  /* ——— تصميمات الكروت (زي الظرف): شرط صاحب المنتج ———
     لو التصميم مش شرائح وبيبدّل كروت، لازم كل قيمة من قيم الأوردر تظهر على كارت واحد
     على الأقل: الاسم على الكارت الأول تحديدًا، والتاريخ والقاعة والعدّاد كل واحد على كارت.
     الفرع ده بيشتغل بس لما الفحص العادي يفشل — التصميمات اللي بتعدّي ما بتتلمسش. */
  let cardCheck = null;
  if (!(seen && seen.deck >= 2) && (!seen.names || !(seen.venue || seen.whenLine || seen.when))) {
    /* دالة الضغط على زر التصميم بتتحقن في الصفحة كل مرة — التنقّل بيمسحها، فالاستعادة
       بعد التصوير كانت بتضغط على لا حاجة وبيفضل الغلاف المختوم هو اللي بيتصوّر. */
    const CARD_NEXT_SRC = `(() => {
      const norm = s => String(s||'').replace(/\\s+/g,' ').trim();
      const vis = (e) => { try { const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); return r.width>0 && r.height>0 && cs.visibility!=='hidden' && cs.display!=='none'; } catch(err){ return false; } };
      const NEXT = ['#seal-button','#open-box','#next-button','[data-next]','#next-clause','.next-btn','.next'];
      const TXT = /^(التالي|التالى|تابع|كمّل|كمل|افتح|افتح الظرف|افتح الختم|دوس|يلا)/;
      for (const s of NEXT) { for (const e of Array.from(document.querySelectorAll(s))) { if (vis(e)) { e.click(); return s; } } }
      for (const e of Array.from(document.querySelectorAll('button,a,[role=button]'))) { const t=norm(e.innerText); if (t && TXT.test(t) && vis(e)) { e.click(); return 'txt:'+t; } }
      return null;
    })()`;
    const walk = await ev(`(async () => {
      const norm = s => String(s||'').replace(/\\s+/g,' ').trim();
      const tiles = () => ['days','hours','minutes','seconds'].map(id => { const e=document.getElementById(id); return e? norm(e.textContent):''; });
      const snap = () => ({ t: norm(document.body.innerText), tiles: tiles() });
      const vis = (e) => { try { const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); return r.width>0 && r.height>0 && cs.visibility!=='hidden' && cs.display!=='none'; } catch(err){ return false; } };
      const NEXT = ['#seal-button','#open-box','#next-button','[data-next]','#next-clause','.next-btn','.next'];
      const TXT = /^(التالي|التالى|تابع|كمّل|كمل|افتح|افتح الظرف|افتح الختم|دوس|يلا)/;
      const clickNext = () => {
        for (const sel of NEXT) { for (const e of Array.from(document.querySelectorAll(sel))) { if (vis(e)) { e.click(); return sel; } } }
        for (const e of Array.from(document.querySelectorAll('button,a,[role=button]'))) { const t=norm(e.innerText); if (t && TXT.test(t) && vis(e)) { e.click(); return 'txt:'+t; } }
        return null;
      };
      const cards = [snap()]; const how = []; let same = 0;
      for (let i=0;i<10;i++) {
        const sel = clickNext(); if (!sel) break; how.push(sel);
        await new Promise(r=>setTimeout(r,1500));
        const s2 = snap(); const prev = cards[cards.length-1];
        if (s2.t === prev.t && JSON.stringify(s2.tiles) === JSON.stringify(prev.tiles)) { if (++same >= 2) break; continue; }
        same = 0; cards.push(s2);
      }
      return { n: cards.length, how, cards };
    })()`);
    console.log('CARD_RAW ' + JSON.stringify({ n: walk && walk.n, how: walk && walk.how }));
    if (walk && walk.n >= 2) {
      const nm = String(names||'').replace(/\s+/g,' ').trim();
      const vn = String(venue||'').replace(/\s+/g,' ').trim();
      const wd = String(WHEN_DATE||'').replace(/\s+/g,' ').trim();
      const wl = String(WHEN_LINE||'').replace(/\s+/g,' ').trim();
      const wh = String(when||'').replace(/\s+/g,' ').trim();
      const AR = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
      const dt = new Date(EVENT_ISO);
      const dayN = dt.getDate(), mon = AR[dt.getMonth()], yr = String(dt.getFullYear());
      const arDay = String(dayN).replace(/[0-9]/g, d => '٠١٢٣٤٥٦٧٨٩'[+d]);
      /* التاريخ ممكن التصميم يعيد تنسيقه — بنقبل الشكل بتاعنا أو يوم+شهر+سنة بأرقام عربية أو إنجليزية */
      const showsDate = (t) => t.indexOf(wd) >= 0 || t.indexOf(wl) >= 0 || t.indexOf(wh) >= 0 || (t.indexOf(mon) >= 0 && t.indexOf(yr) >= 0 && (t.indexOf(arDay) >= 0 || t.indexOf(String(dayN)) >= 0));
      const firstNames = !!nm && walk.cards[0].t.indexOf(nm) >= 0;
      const venueAny = !!vn && walk.cards.some(c => c.t.indexOf(vn) >= 0);
      const dateAny = walk.cards.some(c => showsDate(c.t));
      const countAny = walk.cards.some(c => c.tiles.some(v => v && String(v).trim() !== ''));
      cardCheck = { n: walk.n, how: walk.how, firstNames, venueAny, dateAny, countAny, cards: walk.cards.map(c => c.t.slice(0, 80)), tiles: walk.cards.map(c => c.tiles.join('|')) };
      console.log('CARD_WALK ' + JSON.stringify(cardCheck));
      /* نرجع لكارت الاسم عشان التصوير يبدأ منه (الظرف يترندر مفتوح) */
      /* كارت التصوير: أول كارت فيه الاسم. لو أول كارت غلاف مختوم (الظرف) بنعدّيه —
         العميل بيستلم الظرف مفتوح، فالفيديو لازم يبدأ من الكارت اللي بعده. */
      const cover = /افتحوا الختم|افتح الختم|افتح الظرف|رسالة خاصة/.test(walk.cards[0].t || '');
      let k = -1;
      for (let i = cover ? 1 : 0; i < walk.cards.length; i++) { if (nm && walk.cards[i].t.indexOf(nm) >= 0) { k = i; break; } }
      if (k < 0) k = Math.max(0, walk.cards.findIndex(c => nm && c.t.indexOf(nm) >= 0));
      if (k >= 0) {
        await send('Page.navigate', { url: pageUrl });
        await sleep(2600);
        for (let i = 0; i < k; i++) { try { const r = await ev(CARD_NEXT_SRC); if (!r) break; } catch (e) {} await sleep(1000); }
        try { await ev(`(() => { try { window.__zgEvent = new Date(${JSON.stringify(EVENT_ISO)}); window.__zgFreezeNow = Date.now(); Date.now = function(){ return window.__zgFreezeNow; }; try { if (typeof updateCountdown === 'function') updateCountdown(); } catch(e){} try { if (typeof countdown === 'function') countdown(); } catch(e){} } catch(e){} return 1; })()`); } catch (e) {}
        await runBind();
        await sleep(600);
        seen = await readSeen();
        console.log('CARD_STATE ' + JSON.stringify({ card: k, seen: { names: seen.names, venue: seen.venue, when: seen.when, tiles: seen.tiles } }));
      }
    }
  }

  await ev('window.scrollTo(0,0);document.documentElement.scrollTop=0;document.body.scrollTop=0;');
  return { bind: b, cardCheck: cardCheck, seen: Object.assign({}, seen, { countdown: cd, countdownAfter: cdAfter }) };
}

async function dragScene(dx, holdMs) {
  const box = await ev(`(() => { try {
    var el = document.querySelector('#scene') || document.body;
    var r = el.getBoundingClientRect();
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + Math.min(r.height*0.55, 420)) };
  } catch(e){ return { x: 195, y: 520 }; } })()`);
  const steps = 6;
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  for (let k = 1; k <= steps; k++) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + Math.round((dx * k) / steps), y: box.y, button: 'left' });
    await sleep(8);
  }
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + dx, y: box.y, button: 'left', clickCount: 1 });
  if (holdMs) await sleep(holdMs);
  return box;
}

const measure = async () => ev(`(() => {
  const R = e => { if(!e) return null; const r=e.getBoundingClientRect(); return { x:Math.round(r.left+scrollX), y:Math.round(r.top+scrollY), w:Math.round(r.width), h:Math.round(r.height) }; };
  const inv = document.getElementById('invitation');
  const scene = document.getElementById('scene');
  const cards = Array.from(document.querySelectorAll('#stage .card'));
  const onCards = cards.filter(c => getComputedStyle(c).display !== 'none');
  const revealed = cards.map((c,i)=>({ i: i, on: c.classList.contains('on'), r: R(c) }));
  const box = (arr) => { const rs = arr.filter(Boolean); if(!rs.length) return null;
    const x1=Math.min(...rs.map(r=>r.x)), y1=Math.min(...rs.map(r=>r.y)), x2=Math.max(...rs.map(r=>r.x+r.w)), y2=Math.max(...rs.map(r=>r.y+r.h));
    return { x:x1, y:y1, w:x2-x1, h:y2-y1 }; };
  /* البلوكات اللي الكاميرا هتمشي عليها: كروت #stage لو موجودة، وإلا أقسام التصميم */
  const vis = e => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display!=='none' && cs.visibility!=='hidden' && cs.opacity!=='0' && r.width>100 && r.height>90; };
  let blocks = [];
  const cardsOn = cards.filter(c => c.classList.contains('on') && vis(c));
  if (cardsOn.length) {
    blocks = cardsOn.map((c,i) => { const r = R(c); return { i, y: r.y, h: r.h, txt: String(c.innerText||'').slice(0,300) }; });
  } else {
    const root = inv || document.body;
    const kids = Array.from(root.querySelectorAll(':scope > *')).filter(vis);
    blocks = kids.map((e,i) => { const r = R(e); return { i, y: r.y, h: r.h, txt: String(e.innerText||'').slice(0,300) }; })
      .filter(b => b.h >= 90);
    /* لو الأقسام كتير أوي أو قليلة أوي: نقسّم الصفحة بلوكات بمقاس الشاشة */
    if (blocks.length < 2 || blocks.length > 9) {
      const step = Math.max(1, Math.round((Math.max(document.documentElement.scrollHeight||0, document.body.scrollHeight||0)) / 4));
      blocks = [];
      for (let y = 0; y < Math.max(step, 1) * 4; y += step) blocks.push({ i: blocks.length, y, h: step, txt: '' });
    }
  }
  return {
    docH: Math.round(Math.max(document.documentElement.scrollHeight||0, document.body.scrollHeight||0)),
    inv: R(inv), scene: R(scene),
    stage: R(document.getElementById('stage')),
    cards: revealed,
    blocks,
    data: box(revealed.filter(c=>c.on && c.i>=1).map(c=>c.r)),
    hint: (document.getElementById('hint')||{}).textContent || ''
  };
})()`);

/* ——— تصريح أول: نشغّل الهزّات ونقيس البيانات بعد ما تظهر ——— */
let pass = await loadAndVerify();
console.log('SEEN ' + JSON.stringify(pass.seen));
if (!SRC_HAS_COUNTDOWN) { console.log('COUNTDOWN none (design source has no countdown widget)'); }
else if (pass.seen.countdown && pass.seen.countdown.ok !== true) fail('countdown mismatch: ' + JSON.stringify(pass.seen.countdown));
/* القيم لازم تكون على الصفحة، بس التصميمات اللي مفيهاش خانة أسماء مش بتفشل */
/* أسماء العميل شرط إلزامي — مش «أي قيمة». دعوة من غير أسماء العروسين مالهاش معنى. */
if (!pass.seen.names) fail('REEL_NAMES_MISSING: names are not on the page: ' + JSON.stringify(pass.seen));
const anyValue = !!(pass.seen.venue || (pass.seen.whenLine || pass.seen.when));
if (!anyValue && !(pass.cardCheck && pass.cardCheck.n >= 2)) fail('order values not on page: ' + JSON.stringify(pass.seen));
/* تصميمات الكروت: كل قيمة على كارت واحد على الأقل، والاسم على الكارت الأول */
if (pass.cardCheck && pass.cardCheck.n >= 2) {
  const c = pass.cardCheck;
  if (!c.firstNames) fail('CARD_NAMES_NOT_ON_FIRST_CARD: ' + JSON.stringify(c));
  if (!c.venueAny) fail('CARD_VENUE_MISSING: ' + JSON.stringify(c));
  if (!c.dateAny) fail('CARD_DATE_MISSING: ' + JSON.stringify(c));
  if (!c.countAny) fail('CARD_COUNTDOWN_MISSING: ' + JSON.stringify(c));
}
console.log('BIND ' + JSON.stringify(pass.bind));
/* كشف التصميم قبل التصوير: بنلاقي زر «انطلق/افتح/ابدأ» وبنضغطه كليك ماوس حقيقي،
   عشان الفيديو يبدأ على الدعوة نفسها مش على شاشة الغلاف. مفيش زر خريطة أو تأكيد حضور بيتدوس. */
for (let round = 0; round < 3; round++) {
  const target = await ev(`(() => {
    const yes=/(انطلق|ابدأ|يلا بينا|دوس هنا|افتح الستارة|افتح الدعوة|افتح الظرف|افتح الختم|افتح الباب|ادخل)/;
    const no=/(الخريطة|حضور|اطلب|مشاركة|تذكير|نسخة|واتساب|الموسيقى|رجوع)/;
    const els=Array.from(document.querySelectorAll('button,a,[role=button],[onclick]'));
    for (const e of els) {
      const t=(e.innerText||'').replace(/\s+/g,' ').trim();
      if (!t || t.length>40 || no.test(t) || !yes.test(t)) continue;
      const r=e.getBoundingClientRect();
      if (r.width<20 || r.height<10) continue;
      return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2), text: t.slice(0,30) };
    }
    return null;
  })()`);
  if (!target) { if (round === 0) console.log('REVEAL_CLICKS 0'); break; }
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: target.x, y: target.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: target.x, y: target.y, button: 'left', clickCount: 1 });
  console.log('REVEAL_CLICK ' + JSON.stringify(target));
  await sleep(1800);
}

/* التصميمات اللي على شكل شاشات (deck): كل شاشة بتاخد وقفتها، والانتقال بزر «التالي» */
const DECK = await ev(`(() => {
  const secs = Array.from(document.querySelectorAll('section.screen, .screen'));
  return secs.map((el, i) => ({ i, text: String(el.innerText || el.textContent || '').replace(/\\s+/g,' ').slice(0,400), hidden: !!el.hidden }));
})()`);
console.log('DECK ' + JSON.stringify({ n: DECK.length, hidden: DECK.map(d => d.hidden) }));

const before = await measure();
for (let i = 0; i < 4; i++) { await dragScene(i % 2 ? -130 : 130, 650); }
await sleep(500);
const after = await measure();
console.log('GEO_BEFORE ' + JSON.stringify(before));
console.log('GEO_AFTER ' + JSON.stringify(after));
if (PROBE) { ws.close(); try { ch.kill('SIGKILL'); } catch (e) {} server.close(); process.exit(0); }

/* ——— إعداد الكاميرا من القياسات ——— */
const sceneC = after.scene ? { x: (after.scene.x + after.scene.w / 2), y: (after.scene.y + Math.min(after.scene.h, 420) / 2) } : { x: W / 2, y: H / 2 };
const data = after.data || { x: 0, y: after.docH * 0.45, w: 390, h: 600 };
/* ممنوع أي زوم: التصميم بيتصوّر بمقاسه الطبيعي (k=1) والحركة كلها translateY مصمّم */
const docH = Math.max(after.docH || 0, H + 1);
const dataBottom = (after.data ? (after.data.y + after.data.h) : docH);
/* آخر بلوك لازم يبان كامل: المدى بيتحسب من نهاية آخر بلوك، مش من الكروت بس */
const blocksBottom = Math.max(
  ...(Array.isArray(after.blocks) && after.blocks.length ? after.blocks.map(b => b.y + b.h) : [dataBottom]),
  dataBottom
);
const travelEnd = Math.max(0, Math.min(docH - H, blocksBottom - H + 24));
console.log('CAM ' + JSON.stringify({ mode: 'pan-only', k: 1, docH, dataBottom, travelEnd, sceneY: (after.scene ? after.scene.y : null), cards: after.cards.map(c => ({ i: c.i, on: c.on, y: c.r.y, h: c.r.h })) }));

/* --- البلوكات: كروت #stage .card الظاهرة، وإلا أقسام التصميم نفسه --- */
function planBlocks() {
  const wantTxt = [names, WHEN_DATE, WHEN_LINE, venue].filter(Boolean).map(v => String(v).replace(/\s+/g, ' ').trim());
  const hasOrder = (t) => wantTxt.some(v => v && t.indexOf(v) >= 0);
  const raw = (after.blocks && after.blocks.length ? after.blocks : [{ i: 0, y: 0, h: docH, txt: '' }]);
  return raw.map((b, i) => {
    const txt = String(b.txt || '').replace(/\s+/g, ' ');
    return { i, y: b.y, h: b.h, data: hasOrder(txt) };
  });
}

/* ——— إعادة تحميل للتصوير من الحالة الأولى ——— */
pass = await loadAndVerify();
if (!(pass.seen.names || pass.seen.venue || pass.seen.whenLine || pass.seen.when)) fail('reload lost order values');
if (process.env.ZG_SWAP_WHEN === '1') {
  const wd = String(when || '').trim();
  await ev(`window.__zgSwapWhen = function(want){
    try{
      var els = document.querySelectorAll('[data-f="when"]');
      for (var i=0;i<els.length;i++){
        var e = els[i];
        var c = e.cloneNode(true);
        c.removeAttribute('data-f');
        c.textContent = want;
        c.setAttribute('data-zg-when','1');
        if (e.parentNode) e.parentNode.replaceChild(c, e);
      }
      return els.length;
    }catch(err){ return -1; }
  }; 1`);
  const n0 = await ev('window.__zgSwapWhen(' + JSON.stringify(wd) + ')');
  console.log('SWAP_WHEN ' + JSON.stringify({ wd, n: n0 }));
  if (process.env.ZG_SWAP_EVERY === '1') { await ev('setInterval(function(){ try{ window.__zgSwapWhen(' + JSON.stringify(wd) + '); }catch(e){} }, 40); 1'); console.log('SWAP_EVERY on'); }
}

if (process.env.ZG_RAF_WHEN === '1') {
  const wd = String(when || '').split('·')[0].trim();
  const r = await ev(`(() => { try {
    if (!window.__zgWhenFix) {
      window.__zgWhenFix = function(want){ window.__zgWhenWant = want; };
      var WD='الجمعة|السبت|الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس';
      var MO='يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر';
      var RE=new RegExp('(?:('+WD+')\\s*)?[٠-٩0-9]{1,2}\\s*(?:'+MO+')\\s*[٠-٩0-9]{4}','g');
      var loop = function(){
        try {
          var want = window.__zgWhenWant;
          if (want) {
            var els = document.querySelectorAll('[data-f="when"]');
            for (var i=0;i<els.length;i++){ if (els[i].textContent !== want) els[i].textContent = want; }
            var roots = document.querySelectorAll('.slide.active, #floor-card');
            var scan = roots.length ? roots : [document.body];
            for (var r=0;r<scan.length;r++){
              var w = document.createTreeWalker(scan[r], NodeFilter.SHOW_TEXT, null);
              var t;
              while ((t = w.nextNode())) {
                var v = t.nodeValue || '';
                RE.lastIndex = 0;
                if (RE.test(v)) { RE.lastIndex = 0; t.nodeValue = v.replace(RE, want); }
              }
            }
          }
        } catch(e){}
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
    window.__zgWhenFix(${JSON.stringify(wd)});
    return 'ok';
  } catch(e) { return 'err:' + e.message; } })()`);
  console.log('RAF_WHEN ' + JSON.stringify({ wd, r }));
}

/* وضع الشرائح: الانتقال لازم يبقى كَت فوري (≤٠٫١٥ ث) مش fade بياكل وقت القراية */
if (process.env.ZG_KILL_TRANS === '1') {
  const css = '*,*::before,*::after{transition-duration:0s!important;transition-delay:0s!important;animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;}';
  const r = await ev(`(() => { const s=document.createElement('style'); s.id='zg-kill-trans'; s.textContent=${JSON.stringify(css)}; document.head.appendChild(s); return getComputedStyle(document.body).transitionDuration; })()`);
  console.log('KILL_TRANS ' + JSON.stringify({ injected: true, bodyTransition: r }));
}
if (process.env.ZG_FAST_ANIM === '1') {
  const r = await ev(`(() => { try {
    const st = window.setTimeout;
    window.setTimeout = function (fn, ms, ...a) { return st(fn, Math.min(Number(ms) || 0, 24), ...a); };
    if (window.Element && Element.prototype.animate) {
      const o = Element.prototype.animate;
      Element.prototype.animate = function (...args) { const an = o.apply(this, args); try { an.finish(); } catch (e) {} return an; };
    }
    return 'ok';
  } catch (e) { return 'err:' + e.message; } })()`);
  console.log('FAST_ANIM ' + JSON.stringify({ r }));
}

/* التصميم يبدأ مكشوف بالكامل: الكشف يحصل قبل أول فريم (مفيش هزّات في الفيديو) */
const PRE = JSON.parse(process.env.ZG_PRE || '[]');
if (PRE.length) {
  for (const st of PRE) {
    for (let r = 0; r < (st.times || 1); r++) {
      const res = await ev(`(() => { try {
        const t = ${JSON.stringify(String(st.text || ''))};
        const sel = ${JSON.stringify(String(st.sel || ''))};
        let el = sel ? document.querySelector(sel) : null;
        if (!el && t) { const els = Array.from(document.querySelectorAll('button,a,[role=button],div,span,li')); el = els.find(e => (e.innerText||'').trim() === t) || els.find(e => (e.innerText||'').indexOf(t) >= 0 && (e.innerText||'').length < t.length + 12); }
        if (!el) return 'miss';
        el.click(); try { window.getSelection().removeAllRanges(); } catch(e){} return 'ok';
      } catch(e) { return 'err'; } })()`);
      console.log('PRE click ' + (st.text || st.sel) + ' -> ' + res);
      await sleep(Number(st.gap || 700));
    }
  }
} else {
  for (let i = 0; i < 4; i++) { await dragScene(i % 2 ? -130 : 130, 420); }
}
await sleep(900);
if (process.env.ZG_REBIND === '1') { const b2 = await runBind(); console.log('REBIND ' + JSON.stringify(b2 && b2.after ? b2.after : b2)); }
if (process.env.ZG_FORCE_DATE === '1') {
  await ev(`window.__zgForceDate = function(want){
    try{ var els=document.querySelectorAll('[data-f="when"]'); for(var i=0;i<els.length;i++){ els[i].textContent=want; } return els.length; }catch(e){ return -1; }
  }; 1`);

  const whenDate = String(when || '').split('·')[0].trim();
  const n = await ev(`(() => {
    const WD='الجمعة|السبت|الأحد|الاثنين|الثلاثاء|الأربعاء|الخميس';
    const MO='يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر';
    const re=new RegExp('(?:('+WD+')\\s*)?[٠-٩0-9]{1,2}\\s*(?:'+MO+')\\s*[٠-٩0-9]{4}','g');
    const want=${JSON.stringify(whenDate)};
    let n=0;
    const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    let t; while((t=w.nextNode())){ const v=t.nodeValue||''; re.lastIndex=0; if(re.test(v)){ re.lastIndex=0; t.nodeValue=v.replace(re,want); n++; } }
    return n;
  })()`);
  console.log('FORCE_DATE ' + JSON.stringify({ whenDate, nodes: n }));
}
await ev('window.scrollTo(0,0);document.documentElement.scrollTop=0;document.body.scrollTop=0;');
const revealedBefore = await ev(`(() => ({ cards: document.querySelectorAll('#stage .card.on').length, hint: (document.getElementById('hint')||{}).textContent || '', lit: document.querySelectorAll('#scene .candles .flame.lit').length }))()`);
console.log('PREREVEAL ' + JSON.stringify(revealedBefore));
const R_SEL = process.env.ZG_REVEAL_SEL || '';
const R_MIN = Number(process.env.ZG_REVEAL_MIN || 0);
if (R_SEL) {
  const n = await ev(`document.querySelectorAll(${JSON.stringify(R_SEL)}).length`);
  console.log('REVEALED ' + JSON.stringify({ sel: R_SEL, n: n, min: R_MIN }));
  if (!(n >= R_MIN)) fail('design not fully revealed before capture: ' + JSON.stringify({ sel: R_SEL, n: n, min: R_MIN }));
}
if (SRC_HAS_COUNTDOWN && pass.seen.countdown && pass.seen.countdown.ok !== true) fail('countdown mismatch after reload: ' + JSON.stringify(pass.seen.countdown));


const FR = fs.mkdtempSync('/tmp/zgcamframes-');
/* حركة رأسية واحدة: كل بلوك بياخد وقته على الشاشة (بدون توقف، بدون زوم) */
const easeInOut = p => p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
const easeSoft = p => 0.22 * easeInOut(p) + 0.78 * p;   /* وسط شبه خطّي = سرعة قراية ثابتة، وأطراف ناعمة */
/* --- جدول الحركة: بلوك بلوك، وكل بلوك بياخد وقفته من reel-rules --- */
const PAN_END = process.env.ZG_NOPAN === '1' ? 0 : travelEnd;
const DECK_MODE = Array.isArray(DECK) && DECK.length >= 2;
let BLOCKS, PLAN;
if (DECK_MODE) {
  /* كل شاشة بتاخد وقفة. القاعدة: بلوك البيانات ٢٫٠٠ ثانية ومش بيتقلّص، والشاشات الزينة
     ٠٫٧–١٫١. اسم العميل بيدخل بلوك بيانات مرة واحدة (أول شاشة فيها الاسم)؛ الشاشات اللي
     بتكرّره في هيدر «٣ / ٥» زينة. من غير التفريق ده ٥ شاشات × ٢ ثانية = ١١٫٦ مش داخلة في ١٠. */
  const norm = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const nm = norm(names), vn = norm(venue), wd = norm(WHEN_DATE), wl = norm(WHEN_LINE);
  const digits = /[0-9٠-٩]/;
  /* القيمة بتتحسب مرة واحدة: الشاشة اللي بتقدّم قيمة جديدة = بلوك بيانات (٢٫٠٠ ث).
     الشاشة اللي بتكرّر قيمة اتعرّضت قبل كده (هيدر فيه الاسم، شارة القاعة) = زينة.
     كده ٥ شاشات مش بتاكل ١٠ ثواني كلها، والقيم كلها بتتصوّر مرة واحدة على الأقل. */
  const pending = new Set([nm, vn, wd, wl].filter(Boolean));
  let digitsUsed = false;
  BLOCKS = DECK.map((d, i) => {
    const t = norm(d.text);
    let data = false;
    for (const v of Array.from(pending)) { if (t.indexOf(v) >= 0) { data = true; pending.delete(v); } }
    if (!data && digits.test(t) && !digitsUsed) { data = true; digitsUsed = true; }
    return { i, y: 0, h: H, data };
  });
  console.log('DECK_BLOCKS ' + JSON.stringify(DECK.map((d, k) => ({ i: k, data: BLOCKS[k].data, t: norm(d.text).slice(0, 70) }))));
  PLAN = planSchedule(BLOCKS.map(b => ({ data: b.data })));
} else {
  BLOCKS = planBlocks();
  PLAN = planSchedule(BLOCKS.map(b => ({ data: b.data })));
}
console.log('PLAN ' + JSON.stringify({ blocks: BLOCKS.map((b, k) => ({ i: b.i, kind: b.data ? 'data' : 'static', hold: PLAN.holds[k] })), intro: PLAN.intro, outro: PLAN.outro, transition: PLAN.transition, total: PLAN.total, scaled: PLAN.scaled, rule: { data: 2.0, staticMin: 0.7, staticMax: 1.1 } }));
if (Math.abs(PLAN.total - DUR) > 0.001) fail('schedule total is not exactly ' + DUR + 's: ' + PLAN.total);

const DECK_STEPS = [];
if (DECK_MODE) {
  let t = PLAN.intro;
  /* الشاشة الأولى ممكن تكون غلاف بيتفتح بزر (انطلق / افتح الظرف / افتح العلبة) */
  DECK_STEPS.push({ t: +t.toFixed(3), sel: '#launch-button, #seal-button, #open-box', text: '', times: 1 });
  const NEXTSEL = 'section.screen:not([hidden]) [data-next], .screen:not([hidden]) [data-next], #next-button';
  for (let i = 0; i < BLOCKS.length - 1; i++) {
    t += PLAN.transition + PLAN.holds[i];
    DECK_STEPS.push({ t: +t.toFixed(3), sel: NEXTSEL, text: '', times: 1 });
  }
  console.log('DECK_STEPS ' + JSON.stringify(DECK_STEPS));
}
function blockTarget(b) {
  const want = b.y + b.h / 2 - H / 2;
  return Math.max(0, Math.min(travelEnd, want));
}
const KEYS = [];
{
  let t = 0;
  KEYS.push({ t: 0, y: 0, e: 'lin' });
  t += PLAN.intro;
  KEYS.push({ t, y: 0, e: 'lin' });
  BLOCKS.forEach((b, i) => {
    const target = blockTarget(b);
    t += PLAN.transition; KEYS.push({ t, y: target, e: 'inout' });
    t += PLAN.holds[i];   KEYS.push({ t, y: target, e: 'lin' });
  });
  t += PLAN.transition; KEYS.push({ t, y: 0, e: 'inout' });
  t += PLAN.outro;      KEYS.push({ t, y: 0, e: 'lin' });
}
console.log('KEYS ' + JSON.stringify(KEYS.map(k => ({ t: +k.t.toFixed(3), y: Math.round(k.y) }))));
function yAt(t) {
  if (t <= KEYS[0].t) return KEYS[0].y;
  for (let i = 1; i < KEYS.length; i++) {
    const a = KEYS[i - 1], b = KEYS[i];
    if (t <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const p = Math.min(1, Math.max(0, (t - a.t) / span));
      const e = b.e === 'inout' ? easeInOut(p) : p;
      return a.y + (b.y - a.y) * e;
    }
  }
  return KEYS[KEYS.length - 1].y;
}

/* قياس مدة كل بلوك على الشاشة من مسار الحركة نفسه (٣٠ عيّنة/ثانية) */
const dwell = (after.cards || []).filter(c => c.on).map(c => {
  let n = 0;
  for (let f = 0; f < Math.round(DUR * FPS); f++) {
    const y = yAt(f / FPS);
    if (y <= c.r.y + 0.5 && y + H >= c.r.y + c.r.h - 0.5) n++;
  }
  return { block: c.i, top: c.r.y, h: c.r.h, secondsOnScreen: +(n / FPS).toFixed(2) };
});
console.log('DWELL ' + JSON.stringify(dwell));

/* التقاط بالـscreencast: كروم بيبعت الفريمات بنفسه — أسرع بكتير من captureScreenshot وأخف */
const frames = [];
let screencastOn = false;
const origHandler = ws.onmessage;
ws.addEventListener('message', e => {
  const m = JSON.parse(e.data);
  if (m.method === 'Page.screencastFrame') {
    frames.push({ ts: m.params.metadata.timestamp, data: m.params.data });
    send('Page.screencastFrameAck', { sessionId: m.params.sessionId }).catch(() => {});
  }
});
await send('Page.startScreencast', { format: 'jpeg', quality: 85, maxWidth: 1080, maxHeight: 1920, everyNthFrame: 1 });
screencastOn = true;
await sleep(300);
const DRAGS = [{ t: 0.45, dx: 130 }, { t: 1.25, dx: -130 }, { t: 2.05, dx: 130 }, { t: 2.85, dx: -130 }];
let di = 0;
const STEPS = (typeof DECK_STEPS !== 'undefined' && DECK_STEPS.length) ? DECK_STEPS : JSON.parse(process.env.ZG_CLICKS || '[]');
let ci = 0;
/* بوابة ميزانية العرض في وضع الشرائح: كل حالة ثابتة ومقروءة ≥ ZG_MIN_DWELL، وآخر وقفة ≥ ZG_END_MIN */
if (process.env.ZG_DECK === '1') {
  const bounds = [0, ...Array.from(new Set(STEPS.map(s => Number(s.t)))).sort((a, b) => a - b), DUR];
  const segs = [];
  for (let i = 0; i < bounds.length - 1; i++) segs.push({ from: +bounds[i].toFixed(2), to: +bounds[i + 1].toFixed(2), sec: +(bounds[i + 1] - bounds[i]).toFixed(2) });
  const minD = Number(process.env.ZG_MIN_DWELL || 1.2), endMin = Number(process.env.ZG_END_MIN || 0.7);
  const bad = segs.filter((s, i) => (i === segs.length - 1 ? s.sec < endMin : s.sec < minD));
  console.log('DECK_DWELL ' + JSON.stringify({ segs, minD, endMin, bad }));
  if (bad.length) fail('deck dwell under budget: ' + JSON.stringify(bad));
}
const t0 = Date.now();

const total = Math.round(DUR * FPS);
for (let f = 0; f < total; f++) {
  const t = f / FPS;
  const y = yAt(t);
  await ev(`window.__zgCam(1, ${(W / 2).toFixed(1)}, ${(H / 2 + y).toFixed(1)})`);
  if (di < DRAGS.length && t >= DRAGS[di].t) { const d = DRAGS[di++]; await dragScene(d.dx, 0); }
  while (ci < STEPS.length && t >= STEPS[ci].t) {
    const st = STEPS[ci++];
    const r = await ev(`(() => { try {
      const txt = ${JSON.stringify(String(st.text || ''))};
      const sel = ${JSON.stringify(String(st.sel || ''))};
      let el = sel ? document.querySelector(sel) : null;
      if (!el && txt) { const els = Array.from(document.querySelectorAll('button,a,[role=button],div,span,li')); el = els.find(e => (e.innerText||'').trim() === txt) || els.find(e => (e.innerText||'').indexOf(txt) >= 0 && (e.innerText||'').length < txt.length + 12); }
      if (!el) return 'miss';
      const times = ${JSON.stringify(Number(st.times || 1))};
      for (let k = 0; k < times; k++) el.click();
      try { window.getSelection().removeAllRanges(); } catch(e){} return 'ok:' + times;
    } catch(e) { return 'err'; } })()`);
    console.log('STEP ' + JSON.stringify(st) + ' -> ' + r);
    if (process.env.ZG_REBIND_CLICKS === '1') { await runBind(); const wd = String(when||'').split('·')[0].trim(); const fn = await ev('window.__zgForceDate(' + JSON.stringify(wd) + ')'); console.log('CLICK_FIX ' + JSON.stringify({ t: st.t, whenNodes: fn })); }
    if (process.env.ZG_SWAP_WHEN === '1') { const wd2 = String(when||'').trim(); const k = await ev('window.__zgSwapWhen(' + JSON.stringify(wd2) + ')'); console.log('SWAP_CLICK ' + JSON.stringify({ t: st.t, n: k })); }
    if (process.env.ZG_DUMP_CARD === '1') { const h = await ev("(document.getElementById('floor-card')||{}).innerHTML||''"); console.log('CARD ' + JSON.stringify({ t: st.t, html: String(h).replace(/\\s+/g,' ').slice(0,900) })); }
  }
  const want = t0 + ((f + 1) * 1000) / FPS;
  const wait = want - Date.now();
  if (wait > 0) await sleep(wait);
}
await sleep(250);
try { await send('Page.stopScreencast', {}); } catch (e) {}
screencastOn = false;
console.log('FRAMES ' + JSON.stringify({ captured: frames.length, want: total }));
if (!frames.length) fail('no screencast frames captured');
/* كل فريم في الفيديو = أحدث فريم اتصوّر قبل وقته */
const base = frames[0].ts;
for (let f = 0; f < total; f++) {
  const tt = f / FPS;
  let pick = frames[0];
  for (let i = 0; i < frames.length; i++) { if (frames[i].ts - base <= tt + 0.0001) pick = frames[i]; else break; }
  fs.writeFileSync(FR + '/f' + String(f).padStart(4, '0') + '.jpg', Buffer.from(pick.data, 'base64'));
}

/* فحص تاني بعد كل الكشف: نص التلميح النهائي (فيه الإيموجي) لازم يترسم */
const glyphs2 = await ev(`(() => {
  const cv = document.createElement('canvas'); cv.width = 72; cv.height = 72;
  const cx = cv.getContext('2d');
  const draw = (ch, font) => { cx.clearRect(0,0,72,72); cx.font = font; cx.textBaseline = 'top'; cx.fillStyle = '#000'; cx.fillText(ch, 6, 6); return cv.toDataURL(); };
  const skip = cp => (cp <= 32) || (cp >= 0x200B && cp <= 0x200F) || cp === 0xFE0E || cp === 0xFE0F || cp === 0x00A0 || cp === 0x061C;
  const nd = {}; const miss = {};
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    const t = n.nodeValue; if (!t || !t.trim()) continue;
    const el = n.parentElement; if (!el) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') continue;
    const font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    if (!nd[font]) nd[font] = draw('\uFFFF', font);
    for (const ch of t) {
      const cp = ch.codePointAt(0);
      if (skip(cp)) continue;
      const isMark = /\p{Mn}/u.test(ch);
      const img = isMark ? draw('\u0628' + ch, font) : draw(ch, font);
      const base = isMark ? draw('\u0628', font) : nd[font];
      if (img === base) miss[ch + ' U+' + cp.toString(16).toUpperCase()] = 1;
    }
  }
  return miss;
})()`);
const missing2 = Object.keys(glyphs2 || {});
console.log('GLYPHS_FINAL ' + JSON.stringify(missing2));
if (missing2.length) fail('missing glyphs in final state (tofu): ' + JSON.stringify(missing2));

/* العدّاد لازم يكون ثابت من أول فريم لآخر فريم */
const cdEnd = await ev(`(() => { const g=id=>{const e=document.getElementById(id);return e?String(e.textContent).trim():null;}; return { tiles:[g('days'),g('hours'),g('minutes'),g('seconds')] }; })()`);
/* المقارنة بين أول وآخر فريم بتتم على الخانات اللي موجودة فعلاً */
const cdStart = (pass.seen && (pass.seen.countdownAfter || pass.seen.countdown)) ? (pass.seen.countdownAfter || pass.seen.countdown) : null;
console.log('COUNTDOWN ' + JSON.stringify({ start: cdStart && cdStart.tiles, startNum: cdStart && cdStart.tilesNum, expect: cdStart && cdStart.expect, end: cdEnd && cdEnd.tiles }));
const cdPick = (a) => (a || []).filter(v => v != null && String(v).trim() !== '');
/* في تصميمات الشرائح العدّاد على شاشة واحدة بس، فآخر فريم ممكن ميلاقيش الخانات.
   المقارنة بتتم لما الخانات تكون ظاهرة في آخر الفيديو كمان، وإلا بيبان في اللوج إنها اتقرت في مكانها. */
const cdEndHas = cdEnd && cdEnd.tiles && cdEnd.tiles.some(v => v != null && String(v).trim() !== '');
if (SRC_HAS_COUNTDOWN && cdStart && cdStart.ok === true && cdEndHas && JSON.stringify(cdPick(cdStart.tiles)) !== JSON.stringify(cdPick(cdEnd.tiles))) fail('countdown changed during capture: ' + JSON.stringify({ start: cdStart.tiles, end: cdEnd.tiles }));
if (SRC_HAS_COUNTDOWN && cdStart && cdStart.ok === true && !cdEndHas) console.log('COUNTDOWN_ON_SCREEN_ONLY ' + JSON.stringify({ start: cdStart.tiles, note: 'deck design: tiles read on their own screen, not on the final frame' }));

/* تحقق أخير: القيم ظاهرة في الفيديو (نص الصفحة في آخر لحظة) */
const finalSeen = await ev(`(() => { const t=(document.body.innerText||'').replace(/\\s+/g,' '); return { names: t.indexOf(${JSON.stringify(names)})>=0, date: t.indexOf(${JSON.stringify((when.split('·')[0]||'').trim())})>=0, venue: t.indexOf(${JSON.stringify(venue)})>=0, cards: document.querySelectorAll('#stage .card.on').length }; })()`);
console.log('FINAL_SEEN ' + JSON.stringify(finalSeen));
/* تصميمات الكروت: آخر فريم لازم يكون كارت فيه الاسم — مش كارت ختام فاضي */
if (pass.cardCheck && pass.cardCheck.n >= 2 && !finalSeen.names) fail('CARD_FILM_STATE_HAS_NO_NAMES: ' + JSON.stringify(finalSeen));

ws.close(); try { ch.kill('SIGKILL'); } catch (e) {} server.close();
fs.mkdirSync(path.dirname(path.resolve(OUT)), { recursive: true });
await new Promise((res, rej) => {
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-framerate', String(FPS), '-i', FR + '/f%04d.jpg', '-vf', 'scale=1080:1920:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', OUT], { stdio: 'inherit' });
  ff.on('exit', c => c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)));
});
const st = fs.statSync(OUT);
console.log(JSON.stringify({ ok: true, job_id: str(order.job_id), slug, out: OUT, bytes: st.size, duration: DUR, fps: FPS, width: 1080, height: 1920, mode: 'camera', frames: total, values: finalSeen }));
process.exit(0);
