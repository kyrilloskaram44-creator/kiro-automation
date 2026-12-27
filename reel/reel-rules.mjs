/**
 * reel-rules.mjs — قواعد ريل الدعوة، مصدر واحد للحقيقة.
 *
 * كل حاجة هنا بتتحسب من الأوردر نفسه:
 *   • اليوم (الجمعة/السبت/…) من التاريخ الحقيقي، مش مكتوب في أي تصميم.
 *   • الميعاد من وقت المناسبة.
 *   • العدّاد من لحظة الريندر لميعاد المناسبة.
 *   • توزيع السرعة: بلوكات بيانات العميل ٢ ثانية، البلوكات النصية ١–١٫١،
 *     والمجموع مقفول على ١٠٫٠٠٠ ثانية بالظبط.
 *
 * مفيش أي قيمة ثابتة لتصميم معيّن هنا. أي مدخل غلط بيرمي خطأ بالكود
 * (REEL_INVALID_DATE / REEL_PAST_DATE) عشان الريندر يوقف قبل ما يطلع فيديو غلط.
 */

export const DURATION = 10;          // ثواني الفيديو، مقفولة
export const FPS = 30;
export const TZ = 'Africa/Cairo';

/* ---------- أرقام وحروف عربية ---------- */
const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
export const arNum = (v) => String(v).replace(/[0-9]/g, (d) => AR[+d]);

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/* أجزاء التاريخ في توقيت القاهرة — Intl بيتولى التوقيت الصيفي لوحده */
const fmt = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23',
  weekday: 'short', year: 'numeric', month: 'numeric', day: 'numeric',
  hour: 'numeric', minute: 'numeric', second: 'numeric'
});
const WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function cairoParts(d) {
  const o = {};
  for (const p of fmt.formatToParts(d)) if (p.type !== 'literal') o[p.type] = p.value;
  return {
    weekday: WD[o.weekday], year: +o.year, month: +o.month, day: +o.day,
    hour: +o.hour % 24, minute: +o.minute, second: +o.second
  };
}

export const weekdayAr = (d) => WEEKDAYS[cairoParts(d).weekday];

/* «٧:٣٠ م» أو «٨ مساءً» — من وقت المناسبة نفسه */
export function timeAr(d) {
  const p = cairoParts(d);
  const h12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const mm = p.minute ? ':' + arNum(String(p.minute).padStart(2, '0')) : '';
  return arNum(h12) + mm + ' ' + (p.hour < 12 ? 'ص' : 'م');
}

/* «الجمعة ١٩ مارس ٢٠٢٧ · ٧:٣٠ م» — السطر اللي بيتكتب في كل التصميمات */
export function whenLine(d) {
  const p = cairoParts(d);
  return weekdayAr(d) + ' ' + arNum(p.day) + ' ' + MONTHS[p.month - 1] + ' ' + arNum(p.year) + ' · ' + timeAr(d);
}

/* سطر التاريخ لوحده «الجمعة ١٩ مارس ٢٠٢٧» */
export function dateLine(d) {
  const p = cairoParts(d);
  return weekdayAr(d) + ' ' + arNum(p.day) + ' ' + MONTHS[p.month - 1] + ' ' + arNum(p.year);
}

/* ---------- قراءة تاريخ الأوردر ---------- */
const AR_MAP = { '٠': 0, '١': 1, '٢': 2, '٣': 3, '٤': 4, '٥': 5, '٦': 6, '٧': 7, '٨': 8, '٩': 9 };
const toLatin = (s) => String(s || '').replace(/[٠-٩]/g, (c) => AR_MAP[c]);

/* الميعاد اللي العميل كتبه في الفورم (لو موجود) — بنقراه عشان الوقت لو الـISO ناقص وقت */
function timeFromText(txt) {
  const t = toLatin(txt).replace(/[–—]/g, '-');
  /* بندوّر على الوقت مش على أول رقم في السطر (التاريخ فيه أرقام قبله) */
  const m = t.match(/(\d{1,2}):(\d{2})\s*(ص|م|صباحا|صباحًا|مساء|مساءً|am|pm)?/i)
         || t.match(/(\d{1,2})\s*(ص|م|صباحا|صباحًا|مساء|مساءً|am|pm)\b/i);
  if (!m) return null;
  let h = +m[1];
  const mi = m[2] && /^\d{2}$/.test(m[2]) ? +m[2] : 0;
  const ap = (m[2] && /^\d{2}$/.test(m[2]) ? m[3] : m[2]) || '';
  if (h > 23 || mi > 59) return null;
  if (/م|pm|مساء/.test(ap) && h < 12) h += 12;
  if (/ص|am|صباح/.test(ap) && h === 12) h = 0;
  return { hour: h, minute: mi };
}

/**
 * تاريخ المناسبة كـDate، من الأوردر.
 * order.date / order.date_iso لازم يبقى YYYY-MM-DD أو ISO كامل.
 * لو الـISO ناقص وقت، بناخد الوقت من order.when.
 */
export function parseEvent(order) {
  const raw = String((order && (order.date || order.date_iso)) || '').trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!m) { const e = new Error('REEL_INVALID_DATE: تاريخ المناسبة مش مقروء: "' + raw + '"'); e.code = 'REEL_INVALID_DATE'; throw e; }
  const [, y, mo, d, hh, mi, ss, off] = m;
  const Y = +y, M = +mo, D = +d;
  if (M < 1 || M > 12 || D < 1 || D > 31) { const e = new Error('REEL_INVALID_DATE: تاريخ غير موجود: ' + raw); e.code = 'REEL_INVALID_DATE'; throw e; }

  let hour = hh === undefined ? null : +hh;
  let minute = mi === undefined ? 0 : +mi;
  let second = ss === undefined ? 0 : +ss;
  if (hour === null) {
    const t = timeFromText(order.when || order.time || '');
    hour = t ? t.hour : 20;          /* لو مفيش وقت خالص: ٨ مساءً */
    minute = t ? t.minute : 0;
    second = 0;
  }
  /* القاهرة = +02:00 شتاءً و+03:00 صيفًا. لو الـISO فيه offset بنحترمه،
     وإلا بنبني بتوقيت القاهرة عن طريق مطابقة الجدار الزمني. */
  let dt;
  if (off && off !== 'Z') {
    const s = off.replace(':', '');
    dt = new Date(`${y}-${mo}-${d}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}${s}`);
  } else if (off === 'Z') {
    dt = new Date(`${y}-${mo}-${d}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(second).padStart(2, '0')}Z`);
  } else {
    dt = wallClockToDate(Y, M, D, hour, minute, second);
  }
  if (!dt || isNaN(dt.getTime())) { const e = new Error('REEL_INVALID_DATE: تاريخ غير صالح: ' + raw); e.code = 'REEL_INVALID_DATE'; throw e; }
  /* تحقق إن اليوم اللي طلع مطابق للتاريخ اللي اتكتب (مش ٣١ فبراير مثلًا) */
  const back = cairoParts(dt);
  if (back.year !== Y || back.month !== M || back.day !== D) {
    const e = new Error('REEL_INVALID_DATE: التاريخ مش موجود في التقويم: ' + raw); e.code = 'REEL_INVALID_DATE'; throw e;
  }
  return dt;
}

/* جدار زمني في القاهرة → Date حقيقي (بيجرب الاحتمالين ويختار اللي يطابق) */
function wallClockToDate(Y, M, D, h, mi, s) {
  for (const guess of [2, 3]) {
    const t = Date.UTC(Y, M - 1, D, h - guess, mi, s);
    const p = cairoParts(new Date(t));
    if (p.year === Y && p.month === M && p.day === D && p.hour === h && p.minute === mi) return new Date(t);
  }
  return new Date(Date.UTC(Y, M - 1, D, h - 2, mi, s));
}

export function assertRenderable(event, now = new Date()) {
  if (event.getTime() <= now.getTime()) {
    const e = new Error('REEL_PAST_DATE: ميعاد المناسبة فات (' + dateLine(event) + ') — مش بنعمل ريل لتاريخ قديم');
    e.code = 'REEL_PAST_DATE';
    throw e;
  }
  return true;
}

export function countdown(now, event) {
  let rem = Math.max(0, Math.floor((event.getTime() - now.getTime()) / 1000));
  const days = Math.floor(rem / 86400); rem -= days * 86400;
  const hours = Math.floor(rem / 3600); rem -= hours * 3600;
  const minutes = Math.floor(rem / 60);
  const seconds = rem - minutes * 60;
  return { days, hours, minutes, seconds };
}

/* ---------- توزيع السرعة ---------- */
export const DATA_DWELL = 2.0;        /* بلوك فيه بيانات العميل */
export const STATIC_DWELL = 1.05;     /* بلوك نصي ثابت (وسط ١–١٫١) */
export const STATIC_MIN = 0.7;       /* أقل وقفة مقروءة للبلوك النصي */
export const STATIC_MAX = 1.1;       /* أقصى وقفة للبلوك النصي */
export const TRANSITION = 0.22;       /* الحركة بين بلوكين */
export const INTRO_MIN = 0.45;        /* وقفة على التصميم كامل في الأول */
export const OUTRO_MIN = 0.55;        /* الرجوع قطع واحد + وقفة أخيرة */

/**
 * planSchedule(blocks) → { holds, intro, outro, transition, total, scaled }
 * blocks: [{ data: true|false }] بترتيب الظهور.
 * النتيجة: كل بلوك بياخد وقفته، والمجموع = 10.000 بالظبط.
 */
export function planSchedule(blocks, opt = {}) {
  const dur = opt.duration || DURATION;
  const trans = opt.transition ?? TRANSITION;
  const introMin = opt.intro ?? INTRO_MIN;
  const outroMin = opt.outro ?? OUTRO_MIN;
  const n = Math.max(1, blocks.length);
  const dataCount = blocks.filter((b) => b.data).length;
  const staticCount = n - dataCount;

  /* القاعدة الصارمة: بلوك البيانات ٢٫٠٠ بالظبط، البلوك النصي بين ٠٫٧ و١٫١.
     لو المجموع مش داخل في ١٠ ثواني، اللي بيتقلّص الأول هو الحركة بين البلوكات (أقل حاجة مرئية)،
     وبعدها الوقفة على التصميم — مش مدة البلوكات. */
  let dataD = DATA_DWELL, staticD = STATIC_MAX, transD = trans;
  let scaled = false;

  const fit = (dD, sD, tD) => introMin + outroMin + dD * dataCount + sD * staticCount + tD * (n + 1);

  if (fit(dataD, STATIC_MIN, transD) > dur) {
    /* مش داخل حتى بأقل وقفة نصية: نقلّل الحركة لحد أرضية ٠٫١٠ */
    const roomForTrans = dur - introMin - outroMin - dataD * dataCount - STATIC_MIN * staticCount;
    transD = Math.max(0.1, +(roomForTrans / (n + 1)).toFixed(3));
    staticD = STATIC_MIN;
    if (fit(dataD, staticD, transD) > dur) {
      /* مدة بيانات العميل قاعدة مش بتتقلّص: لو الحساب مش داخل، ده خطأ في التخطيط
         (بلوكات كتير) ولازم يبان بدل ما الفيديو يطلع مخالف. */
      const need = +(introMin + outroMin + dataD * dataCount + STATIC_MIN * staticCount + transD * (n + 1)).toFixed(3);
      const e = new Error('REEL_PLAN_OVERFLOW: ' + n + ' blocks (' + dataCount + ' data) need ' + need + 's but the video is ' + dur + 's — merge blocks, do not shorten data');
      e.code = 'REEL_PLAN_OVERFLOW';
      throw e;
    }
  } else if (fit(dataD, STATIC_MAX, transD) <= dur) {
    staticD = STATIC_MAX;
  } else {
    /* الفرق بيتوزع على البلوكات النصية بين ٠٫٧ و١٫١ */
    const room = dur - introMin - outroMin - dataD * dataCount - transD * (n + 1);
    staticD = staticCount ? +(Math.min(STATIC_MAX, Math.max(STATIC_MIN, room / staticCount))).toFixed(3) : STATIC_MIN;
  }

  const overhead = introMin + outroMin + transD * (n + 1);
  let holds = blocks.map((b) => +((b.data ? dataD : staticD)).toFixed(3));
  const used = +(holds.reduce((a, b) => a + b, 0)).toFixed(3);

  /* الفايض كله للوقفة على التصميم كامل (بداية ونهاية) — البلوكات ما بتتلمسش */
  let intro = introMin, outro = outroMin;
  const spare = +(dur - overhead - used).toFixed(3);
  if (spare > 0) {
    intro = +(introMin + spare / 2).toFixed(3);
    outro = +(outroMin + spare / 2).toFixed(3);
  }

  /* ضبط التقريب الأخير على outro */
  const sum = () => intro + outro + holds.reduce((a, b) => a + b, 0) + transD * (n + 1);
  const fix = +(dur - sum()).toFixed(3);
  if (fix !== 0) outro = +(outro + fix).toFixed(3);

  const total = +(intro + outro + holds.reduce((a, b) => a + b, 0) + transD * (n + 1)).toFixed(3);
  return { holds, intro, outro, transition: transD, total, scaled, dataCount, staticCount };
}

export default { DURATION, FPS, arNum, cairoParts, weekdayAr, timeAr, whenLine, dateLine, parseEvent, assertRenderable, countdown, planSchedule };
