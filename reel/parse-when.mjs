/* زغرودة — تفكيك نص الموعد اللي جاي من الفورم
   "الأحد، ٢٠ يونيو ٢٠٢٧ في ٨:٠٠ م" → {date:'2027-06-20', time:'20:00'}
   مبدأ: لو حاجة مش مفهومة، بنرجّعها فاضية بدل ما نخترعها. */

const AR_DIGITS = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9' };
const MONTHS = {
  'يناير': 1, 'فبراير': 2, 'مارس': 3, 'أبريل': 4, 'ابريل': 4, 'مايو': 5, 'يونيو': 6, 'يونيه': 6,
  'يوليو': 7, 'يوليه': 7, 'أغسطس': 8, 'اغسطس': 8, 'سبتمبر': 9, 'أكتوبر': 10, 'اكتوبر': 10,
  'نوفمبر': 11, 'ديسمبر': 12
};

export const digits = s => String(s == null ? '' : s).replace(/[٠-٩۰-۹]/g, d => AR_DIGITS[d] || d);

/* بيرجّع {date:'YYYY-MM-DD'|'', time:'HH:MM'|''} */
export function parseWhen(when, fallbackIso) {
  const raw = digits(when).replace(/\u00a0/g, ' ').trim();
  let date = '';
  let time = '';

  const iso = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(raw);
  if (iso) {
    const y = +iso[1], m = +iso[2], d = +iso[3];
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  if (!date) {
    const dm = /(\d{1,2})\s+([\u0600-\u06FF]+)\s+(\d{4})/.exec(raw);
    if (dm) {
      const d = +dm[1], mo = MONTHS[dm[2]], y = +dm[3];
      if (mo && d >= 1 && d <= 31) date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  if (!date && fallbackIso && /^\d{4}-\d{2}-\d{2}/.test(String(fallbackIso))) date = String(fallbackIso).slice(0, 10);

  const tm = /(\d{1,2})\s*[:.]\s*(\d{2})/.exec(raw);
  if (tm) {
    let h = +tm[1]; const mi = +tm[2];
    if (h >= 0 && h <= 23 && mi >= 0 && mi <= 59) {
      const pm = /مساء/.test(raw) || /(^|[\s،,])(م|pm)([\s،,]|$)/i.test(raw);
      const am = /صباح/.test(raw) || /(^|[\s،,])(ص|am)([\s،,]|$)/i.test(raw);
      if (pm && h < 12) h += 12;
      if (am && h === 12) h = 0;
      time = `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
    }
  }
  return { date, time };
}

/* "قاعة الأندلس — سموحة" → {venue:'قاعة الأندلس', area:'سموحة'} */
export function splitVenue(venue) {
  const s = String(venue == null ? '' : venue).trim();
  const m = /^(.*?)\s*[—–-]\s*(.+)$/.exec(s);
  if (m && m[1] && m[2]) return { venue: m[1].trim(), area: m[2].trim() };
  return { venue: s, area: '' };
}
