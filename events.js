/* 倒數日：日期、民國、農曆、天數與進度條計算（日期字串一律為 YYYY-MM-DD） */
(function (root) {
  'use strict';
  const D = typeof module !== 'undefined' && module.exports ? require('./date.js') : root.Dates;
  const L = typeof module !== 'undefined' && module.exports ? require('./lunar.js') : root.Lunar;
  const pad = (v, n = 2) => String(v).padStart(n, '0');

  function parse(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    const p = { y: +m[1], mo: +m[2], d: +m[3], h: 0, mi: 0, s: 0 };
    return p.y >= 1 && p.mo >= 1 && p.mo <= 12 && p.d >= 1 && p.d <= D.daysInMonth(p.y, p.mo) ? p : null;
  }
  const dayNumber = p => Math.round(D.toMs(p) / 86400000);
  const weekday = p => '週' + '日一二三四五六'[new Date(D.toMs(p)).getUTCDay()];
  const withWeek = s => { const p = parse(s); return p ? `${s} (${weekday(p)})` : ''; };
  /* 民國：114-04-07；民國前：前1-12-31 */
  const roc = p => (p.y >= 1912 ? String(p.y - 1911) : '前' + (1912 - p.y)) + `-${pad(p.mo)}-${pad(p.d)}`;

  const lunar = p => L.format(p);

  /* 事件與今天的關係：future / today / past，天數與「x年x個月x天」 */
  function status(ev, today) {
    const e = parse(ev.date), t = parse(today), n = dayNumber(e) - dayNumber(t);
    const g = n >= 0 ? D.diff(t, e) : D.diff(e, t);
    return { state: n > 0 ? 'future' : n === 0 ? 'today' : 'past', days: Math.abs(n), y: g.y, mo: g.mo, d: g.d };
  }
  /* 不足一個月時與「天」重複，不顯示；其餘省略為 0 的單位 */
  const spanText = s => (!s.y && !s.mo) ? '' : (s.y ? s.y + '年' : '') + (s.mo ? s.mo + '個月' : '') + (s.d ? s.d + '天' : '');

  /* 進度條：起始日到事件日；沒有起始日回傳 null，起始日晚於事件日回傳 {invalid} */
  function progress(ev, today) {
    const s = parse(ev.start), e = parse(ev.date), t = parse(today);
    if (!s) return null;
    const total = dayNumber(e) - dayNumber(s), done = dayNumber(t) - dayNumber(s);
    if (total < 0) return { invalid: true };
    const pct = dayNumber(t) >= dayNumber(e) ? 100 : done <= 0 || total <= 0 ? 0 : Math.floor(done * 100 / total);
    return { pct, total, done: Math.max(0, done) };
  }

  /* 日期新的在上；同一天的以新增順序（新的在上） */
  const sort = list => list.slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.created || 0) - (a.created || 0));

  const api = { parse, weekday: p => weekday(p), withWeek, roc, lunar, status, spanText, progress, sort };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Events = api;
})(this);
