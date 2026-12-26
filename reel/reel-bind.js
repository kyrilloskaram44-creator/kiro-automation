function (order) {
  var out = { ok:false, before:{}, after:{}, leftovers:[] };
  var LIGHT = !!order.__light;
  var CHROME_SEL = '#zgorder,#zgprev,#zgbar,#zgbar-pad,#zgbar-style,#zga-b,#zga-panel,#zgassist,#zgics,#zgremind,#zgshare,#zg-pv-bar,#zgtoast,.zg-toast,[class*="toast"],[id*="toast"],[class*="assist"],[id*="assist"]';
  try {
    var ogt = (document.querySelector('meta[property="og:title"]')||{}).content || '';
    var ogd = (document.querySelector('meta[property="og:description"]')||{}).content || '';
    var defNames = ogt.replace(/^\s*دعوة\s*(فرح)?\s*/, '').trim();
    var parts = ogd.split('·').map(function(s){return s.trim()}).filter(Boolean);
    var defDate = parts[0] || '';
    var defVenue = parts.length > 1 ? parts[parts.length-1] : '';
    out.before = { names: defNames, date: defDate, venue: defVenue };

    var wp = String(order.when||'').split('·').map(function(s){return s.trim()}).filter(Boolean);
    var whenDate = wp[0] || '';
    var whenTime = wp[1] || '';

    window.__zgNames = order.names || window.__zgNames;
    window.__zgWhen  = order.when  || window.__zgWhen;
    window.__zgWhere = order.venue || window.__zgWhere;

    function setAll(sel, val){ if(!val) return 0; var n=0; var els=document.querySelectorAll(sel);
      for (var i=0;i<els.length;i++){ if((els[i].textContent||'').trim()!==val){ els[i].textContent = val; n++; } } return n; }
    out.forced = {
      names: setAll('[data-f="names"],[data-f="name"],[data-f="couple"]', order.names),
      when:  setAll('[data-f="when"],[data-f="date"]', whenDate),
      time:  setAll('[data-f="time"]', whenTime),
      venue: setAll('[data-f="venue"],[data-f="place"],[data-f="where"]', order.venue),
      chips: setAll('#dateChip', whenDate) + setAll('#placeChip', order.venue)
    };

    var MONTHS = '(يناير|فبراير|مارس|أبريل|إبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر)';
    var dateSrc = '(?:ال[\\u0621-\\u064A]+\\s+)?[\\u0660-\\u0669\\d]{1,2}\\s+' + MONTHS + '\\s+[\\u0660-\\u0669\\d]{4}';
    var dateRe = new RegExp(dateSrc);
    var dateReG = new RegExp(dateSrc, 'g');
    var norm = function(s){ return String(s||'').replace(/\s+/g,' ').trim(); };

    var mDay = whenDate.match(/[\u0660-\u0669\d]{1,2}/);
    var day = mDay ? mDay[0] : '';
    var mMon = whenDate.match(new RegExp(MONTHS + '\\s*[\\u0660-\u0669\\d]{4}'));
    var monthYear = mMon ? mMon[0] : '';
    var mWd = whenDate.match(/^(ال[\u0621-\u064A]+)\s/);
    var weekday = mWd ? mWd[1] : '';

    if (!LIGHT) {
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function(node){
      var t = node.nodeValue; if (!t || !t.trim()) return;
      var s = t;
      if (defNames && defNames.length > 3) s = s.split(defNames).join(order.names || '');
      if (defVenue && defVenue.length > 3) s = s.split(defVenue).join(order.venue || '');
      if (whenDate) s = s.replace(dateReG, whenDate);
      if (s !== t) node.nodeValue = s;
    });

    }
    /* تاريخ مقسوم على عناصر (اليوم في سبان لوحده) */
    if (!LIGHT) {
    var monthRe = new RegExp(MONTHS);
    var deepest = [];
    var all = document.body.querySelectorAll('*');
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (!dateRe.test(norm(el.textContent))) continue;
      var kids = el.children, deeper = false;
      for (var j = 0; j < kids.length; j++) { if (dateRe.test(norm(kids[j].textContent))) { deeper = true; break; } }
      if (!deeper) deepest.push(el);
    }
    out.dateElements = deepest.length;
    deepest.forEach(function(el){
      var tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), tn;
      while ((tn = tw.nextNode())) {
        var raw = tn.nodeValue; if (!raw || !raw.trim()) continue;
        var v = raw.trim();
        if (dateRe.test(v)) { tn.nodeValue = raw.replace(dateRe, whenDate); continue; }
        if (/^[\u0660-\u0669\d]{1,2}$/.test(v) && day) { tn.nodeValue = raw.replace(v, day); continue; }
        if (monthYear && new RegExp('^' + MONTHS + '\\s*[\u0660-\u0669\d]{4}$').test(v)) { tn.nodeValue = raw.replace(v, monthYear); continue; }
        if (weekday && /^ال[\u0621-\u064A]+$/.test(v) && v !== weekday) { tn.nodeValue = raw.replace(v, weekday); }
      }
    });

    }
    /* عناصر التاريخ/الوقت الثابتة في التصاميم */
    var enforce = function(sel, val, test){
      if (!val) return;
      var els = document.querySelectorAll(sel);
      for (var k = 0; k < els.length; k++) { var e = els[k], cur = (e.textContent || '').trim();
        if (test && !test(cur)) continue;
        if (cur !== val) e.textContent = val; }
    };
    enforce('.date-big', day);
    enforce('.date-day', weekday);
    enforce('[data-f="when-month"]', monthYear);
    enforce('[data-f="when"]', whenDate);
    enforce('.lead', 'الساعة ' + whenTime, function(c){ return /الساعة/.test(c) && whenTime; });
    enforce('.date-time, .zg-time', whenTime);
    out.identity = { path: location.pathname, slug_ok: !order.slug || location.pathname.indexOf('/d/' + order.slug) === 0 };
    var chrome = [];
    var chEls = document.querySelectorAll(CHROME_SEL);
    for (var ci = 0; ci < chEls.length; ci++) {
      var ce = chEls[ci], cr = ce.getBoundingClientRect(), cs2 = getComputedStyle(ce);
      if (cs2.display !== 'none' && cs2.visibility !== 'hidden' && cr.width > 4 && cr.height > 4) {
        chrome.push((ce.id || ce.className || 'el') + ':' + Math.round(cr.width) + 'x' + Math.round(cr.height));
        try { ce.style.setProperty('display', 'none', 'important'); } catch (e) {}
      }
    }
    out.chrome = chrome;
    if (LIGHT) { out.ok = true; return out; }
    var txt = document.body.textContent || '';
    var txN = norm(txt);
    if (defDate && txN.indexOf(norm(defDate)) >= 0) out.leftovers.push('default-date');
    if (defNames && defNames.length > 3 && txN.indexOf(norm(defNames)) >= 0) out.leftovers.push('default-names');
    if (defVenue && defVenue.length > 3 && txN.indexOf(norm(defVenue)) >= 0) out.leftovers.push('default-venue');

    var found = (txt.match(dateReG) || []).map(norm).filter(function(v,i,a){ return a.indexOf(v) === i; });
    out.after = {
      hasNames: !!(order.names && txN.indexOf(norm(order.names)) >= 0),
      hasDate:  !!(whenDate && txN.indexOf(norm(whenDate)) >= 0),
      hasVenue: !!(order.venue && txN.indexOf(norm(order.venue)) >= 0),
      dates: found
    };
    out.ok = out.leftovers.length === 0 && out.after.hasDate && out.after.hasNames &&
             found.every(function(d){ return (!day || d.indexOf(day) >= 0) && (!monthYear || d.indexOf(monthYear) >= 0); });
    if (out.ok !== true) out.sample = txN.slice(0, 260);
  } catch (e) { out.error = String((e && e.message) || e); }
  return out;
}
