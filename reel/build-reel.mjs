/* زغرودة — بناء ريل الأوردر: أوردر JSON → mp4 + 720 + poster
   node reel/build-reel.mjs <order.json> <outdir>
   order.json: {job_id, slug, names, when, venue} */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseWhen, splitVenue } from './parse-when.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FPS = 30, DUR = 10;
const [orderPath, outDir] = process.argv.slice(2);
const fail = (code, msg) => { console.error('ERROR: ' + code + (msg ? ' — ' + msg : '')); process.exit(2); };
if (!orderPath || !outDir) fail('usage', 'node build-reel.mjs <order.json> <outdir>');

let order;
try { order = JSON.parse(fs.readFileSync(orderPath, 'utf8')); } catch { fail('bad_order_json'); }
const clean = v => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
const jobId = clean(order.job_id), slug = clean(order.slug);
const names = clean(order.names), when = clean(order.when), venue = clean(order.venue);
if (!/^[A-Za-z0-9_-]{1,64}$/.test(jobId)) fail('bad_job_id');
if (!names || names.length > 60) fail('bad_names');
if (!when || when.length > 60) fail('bad_when');
if (!venue || venue.length > 90) fail('bad_venue');

const SLUG_ALIAS = { 'engagement-research': 'engagement-rosearch' };
/* ===== قالب القسم =====
   لو التصميم تابع لقسم عنده قالب جاهز، بنرندر من القالب. غير كده (زي الفرح لحد ما
   قالبه يوصل) بنرجع للقالب القديم عشان مفيش أوردر يتعطّل. */
const mapPath = process.env.SECTION_MAP_FILE || path.join(HERE, 'section-map.json');
let map = null;
try { map = JSON.parse(fs.readFileSync(mapPath, 'utf8')); } catch (e) { map = null; }
/* المناسبة اللي العميل اختارها هي الأولى؛ لو مش موجودة، قسم التصميم */
const occasion = clean(order.occasion || '');
let section = '';
let pickedBy = '';
if (map && map.occasion_to_section && occasion) {
  const hit = map.occasion_to_section[occasion];
  if (hit) { section = hit; pickedBy = 'occasion'; }
}
if (!section && map && map.designs) {
  const d = map.designs[slug] || map.designs[SLUG_ALIAS[slug]];
  if (d && d.section) { section = d.section; pickedBy = 'design'; }
}
if (!section) { section = String(slug).split('-')[0]; pickedBy = 'slug'; }
const tplPath = path.join(HERE, 'section-templates', section + '.html');
const useSection = fs.existsSync(tplPath);

/* بيانات التصميمات مش في الريبو: الوركفلو بيجيبها وقت التشغيل ويحط مسارها في PALETTES_FILE.
   لو المتغير مش موجود (تشغيل محلي) بنقرا نسخة محلية جانب الريندرر. */
const palettesPath = process.env.PALETTES_FILE || path.join(HERE, 'palettes.json');
if (!useSection && !fs.existsSync(palettesPath)) fail('missing_palettes', palettesPath);
const palettes = fs.existsSync(palettesPath) ? JSON.parse(fs.readFileSync(palettesPath, 'utf8')) : {};
/* السلاج ده اتصحّح اسمه على الموقع والشيت (engagement-rosearch → engagement-research).
   بنقبل الاسمين عشان الأوردرات القديمة بالاسم الغلط متتكسرش. */
const pal = useSection ? null : (palettes[slug] || palettes[SLUG_ALIAS[slug]]);
if (!useSection && !pal) fail('unknown_slug', slug);
if (!useSection && (!pal.orn || !pal.kicker || !pal.line1)) fail('incomplete_palette', slug);
/* تصميم متعلّم «محتاج مراجعة بصرية» (خلفية فاتحة على قالب غامق) ميتعملوش ريل
   للعميل غير بموافقة صريحة: ALLOW_REVIEW=1 */
if (!useSection && pal.needs_review && process.env.ALLOW_REVIEW !== '1') {
  fail('needs_visual_review', slug + ' — ' + (pal.review_reason || ''));
}

const whenParts = parseWhen(when, order.date_iso);
const place = splitVenue(venue);
const sectionData = {
  name: names,
  date: whenParts.date,
  time: whenParts.time,
  venue: place.venue,
  area: place.area,
  note: clean(order.notes || ''),
  demo: false,
};

const data = useSection ? null : {
  names, kicker: pal.kicker, line1: pal.line1,
  names, kicker: pal.kicker, line1: pal.line1,
  line2: when, line3: venue,
  c1: pal.c1, c2: pal.c2, orn: pal.orn, detOffset: 0,
  light: !!pal.light_theme, lightEnd: (pal.measured && pal.measured.bottom) || '#b79e9a',
};
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zg-reel-'));
const dataPath = path.join(tmp, 'data.json');
fs.writeFileSync(dataPath, JSON.stringify(data), { mode: 0o600 });

const run = (cmd, args, label) => new Promise((res, rej) => {
  const p = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
  p.on('exit', c => c === 0 ? res() : rej(new Error(label + ' exit ' + c)));
  p.on('error', e => rej(new Error(label + ' ' + e.message)));
});

const framesDir = path.join(tmp, 'frames');
if (useSection) {
  fs.writeFileSync(path.join(tmp, 'section.json'), JSON.stringify(sectionData), { mode: 0o600 });
  await run(process.execPath, [path.join(HERE, 'render-section.mjs'), path.join(tmp, 'section.json'), framesDir, String(FPS), 'auto', tplPath], 'render_section');
} else {
  await run(process.execPath, [path.join(HERE, 'render-motion.mjs'), dataPath, framesDir, String(FPS), String(DUR)], 'render');
}
const nFrames = fs.readdirSync(framesDir).filter(f => f.endsWith('.jpg')).length;
if (!useSection && nFrames !== FPS * DUR) fail('frame_count', String(nFrames));
if (useSection && !(nFrames > 0)) fail('frame_count', String(nFrames));

const main = path.join(outDir, 'reel.mp4');
const small = path.join(outDir, 'reel-720.mp4');
const poster = path.join(outDir, 'reel-poster.jpg');
await run('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(framesDir, 'f%04d.jpg'),
  '-c:v', 'libx264', '-crf', '23', '-preset', 'medium', '-pix_fmt', 'yuv420p',
  '-vf', 'scale=1080:1920', '-movflags', '+faststart', '-an', main], 'encode_main');
await run('ffmpeg', ['-y', '-v', 'error', '-framerate', String(FPS), '-i', path.join(framesDir, 'f%04d.jpg'),
  '-c:v', 'libx264', '-crf', '26', '-preset', 'medium', '-pix_fmt', 'yuv420p',
  '-vf', 'scale=720:1280', '-movflags', '+faststart', '-an', small], 'encode_720');
fs.copyFileSync(path.join(framesDir, 'f' + String(Math.min(nFrames - 1, Math.round(FPS * (useSection ? 6 : 6)))).padStart(4, '0') + '.jpg'), poster);
fs.rmSync(tmp, { recursive: true, force: true });

console.log(JSON.stringify({
  ok: true, job_id: jobId, slug, section: useSection ? section : ('motion:' + section), picked_by: pickedBy, occasion, frames: nFrames, dur: DUR, fps: FPS,
  when: whenParts, place,
  main_bytes: fs.statSync(main).size, small_bytes: fs.statSync(small).size, poster_bytes: fs.statSync(poster).size,
  palette_needs_review: !!(pal && pal.needs_review), review_reason: (pal && pal.review_reason) || '',
}));
