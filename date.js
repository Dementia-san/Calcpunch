/* 日期計算（一律用 UTC 做曆法運算，不受時區與日光節約影響） */
(function (root) {
  'use strict';
  function toMs({ y, mo, d, h, mi, s }) {
    const t = new Date(0);
    t.setUTCFullYear(y, mo - 1, d);          // Date.UTC 會把 0～99 年當成 19xx，所以不用
    t.setUTCHours(h, mi, s, 0);
    return t.getTime();
  }
  function fromMs(ms) {
    const t = new Date(ms);
    return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds() };
  }
  function daysInMonth(y, mo) { return fromMs(toMs({ y, mo: mo + 1, d: 0, h: 0, mi: 0, s: 0 })).d; }
  const inRange = y => y >= 1 && y <= 9999;

  /* 加 n 個月；目標月份沒有這一天時取月底（1/31 加 1 個月 → 2/28） */
  function addMonths(p, n) {
    const total = p.y * 12 + p.mo - 1 + n, y = Math.floor(total / 12), mo = total - y * 12 + 1;
    return inRange(y) ? Object.assign({}, p, { y, mo, d: Math.min(p.d, daysInMonth(y, mo)) }) : null;
  }
  /* 加減一段時間：先算年、月，再算天、時、分、秒。超出西元 1～9999 年回傳 null */
  function shift(base, dur, sign) {
    const p = addMonths(base, sign * (dur.y * 12 + dur.mo));
    if (!p) return null;
    const r = fromMs(toMs(p) + sign * (dur.d * 86400 + dur.h * 3600 + dur.mi * 60 + dur.s) * 1000);
    return inRange(r.y) ? r : null;
  }
  /* 兩個時間的間隔（與順序無關，reversed 表示第二個比較早） */
  function diff(first, second) {
    const reversed = toMs(first) > toMs(second);
    const a = reversed ? second : first, b = reversed ? first : second, end = toMs(b);
    let months = (b.y - a.y) * 12 + b.mo - a.mo;
    if (toMs(addMonths(a, months)) > end) months--;
    const rest = (end - toMs(addMonths(a, months))) / 1000;
    return {
      reversed, total: (end - toMs(a)) / 1000,
      y: Math.floor(months / 12), mo: months % 12,
      d: Math.floor(rest / 86400), h: Math.floor(rest / 3600) % 24, mi: Math.floor(rest / 60) % 60, s: rest % 60
    };
  }

  const pad = (v, n = 2) => String(v).padStart(n, '0');
  const comma = v => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  /* 最多 4 位小數並加千分位 */
  function decimal(total, unit) {
    const [int, frac] = (Math.round(total * 10000 / unit) / 10000).toFixed(4).split('.');
    const f = frac.replace(/0+$/, '');
    return comma(int) + (f ? '.' + f : '');
  }
  function breakdown(total) {
    const days = Math.floor(total / 86400), hours = Math.floor(total / 3600), minutes = Math.floor(total / 60);
    const h = hours % 24, mi = minutes % 60, s = total % 60;
    return [
      `${decimal(total, 365 * 86400)} 年（年以 365 天計算）`,
      `${decimal(total, 30 * 86400)} 個月（月以 30 天計算）`,
      `${decimal(total, 86400)} 天（${comma(days)} 天又 ${h} 小時 ${mi} 分 ${s} 秒）`,
      `${decimal(total, 3600)} 小時（${comma(hours)} 小時 ${mi} 分 ${s} 秒）`,
      `${decimal(total, 60)} 分鐘（${comma(minutes)} 分 ${s} 秒）`,
      `${comma(total)} 秒鐘`
    ];
  }
  const weekday = p => '星期' + '日一二三四五六'[new Date(toMs(p)).getUTCDay()];
  const dateText = p => `${pad(p.y, 4)}-${pad(p.mo)}-${pad(p.d)}`;
  const timeText = p => `${pad(p.h)}:${pad(p.mi)}:${pad(p.s)}`;

  const api = { toMs, daysInMonth, shift, diff, breakdown, weekday, dateText, timeText };
  if (typeof module !== 'undefined') module.exports = api; else root.Dates = api;
})(this);
