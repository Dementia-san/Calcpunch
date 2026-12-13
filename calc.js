/* 計算引擎：以 BigInt 分數做精確四則運算（0.1+0.2=0.3、8974÷9×9=8974） */
(function (root) {
  'use strict';
  const abs = x => x < 0n ? -x : x;
  const gcd = (a, b) => { a = abs(a); b = abs(b); while (b) [a, b] = [b, a % b]; return a; };
  const pow10 = k => 10n ** BigInt(k);
  const LIMIT = pow10(100);
  class CalcError extends Error {}

  function rat(n, d = 1n, approx = false) {
    if (d === 0n) throw new CalcError('無法除以零');
    if (d < 0n) { n = -n; d = -d; }
    const g = gcd(n, d) || 1n;
    n /= g; d /= g;
    if (abs(n) / d >= LIMIT) throw new CalcError('數值過大');
    if (d.toString().length > 300) {            // 避免分數無限膨脹
      const k = 150;
      return rat(roundDiv(n * pow10(k), d), pow10(k), true);
    }
    return { n, d, approx };
  }
  const roundDiv = (n, d) => { const q = (abs(n) * 2n + d) / (2n * d); return n < 0n ? -q : q; };
  const add = (a, b) => rat(a.n * b.d + b.n * a.d, a.d * b.d, a.approx || b.approx);
  const neg = a => ({ n: -a.n, d: a.d, approx: a.approx });
  const mul = (a, b) => rat(a.n * b.n, a.d * b.d, a.approx || b.approx);
  const div = (a, b) => rat(a.n * b.d, a.d * clean(b).n, a.approx || b.approx);
  /* 含根號的近似值，取到小數 30 位，讓 √2×√2−2 等於 0 */
  function clean(a) {
    if (!a.approx) return a;
    return rat(roundDiv(a.n * pow10(30), a.d), pow10(30), true);
  }

  function isqrt(x) {
    if (x < 2n) return x;
    let r = 1n << BigInt((x.toString(2).length >> 1) + 1);
    for (;;) { const next = (r + x / r) >> 1n; if (next >= r) return r; r = next; }
  }
  function sqrt(a) {
    a = clean(a);
    if (a.n < 0n) throw new CalcError('負數無法開根號');
    const rn = isqrt(a.n), rd = isqrt(a.d);
    if (rn * rn === a.n && rd * rd === a.d) return rat(rn, rd, a.approx);
    const k = 40 + Math.ceil(a.d.toString().length / 2);
    return rat(isqrt(a.n * pow10(2 * k) / a.d), pow10(k), true);
  }

  const isDigit = t => typeof t === 'string' && /^[0-9.]$/.test(t);
  const isValue = t => typeof t === 'object' && t !== null;
  const endsOperand = t => t !== undefined && (isValue(t) || isDigit(t) || t === ')' || t === '²' || t === '%');

  /* 輸入到一半時，去掉尾端未完成的符號並自動補右括號 */
  function complete(tokens) {
    const a = tokens.slice();
    while (a.length && !endsOperand(a[a.length - 1])) a.pop();
    let open = 0;
    for (const t of a) { if (t === '(') open++; else if (t === ')') open--; }
    while (open-- > 0) a.push(')');
    return a;
  }

  function parse(a) {
    let i = 0;
    const startsPrimary = t => isValue(t) || isDigit(t) || t === '(' || t === '√';
    function expr() {
      let v = term().v;
      while (a[i] === '+' || a[i] === '-') {
        const op = a[i++];
        const r = term();
        const rv = r.percent ? mul(v, r.v) : r.v;      // 200+10% = 220
        v = add(v, op === '+' ? rv : neg(rv));
      }
      return v;
    }
    function term() {
      let f = unary(), v = f.v, percent = f.percent;
      for (;;) {
        if (a[i] === '×') { i++; v = mul(v, unary().v); }
        else if (a[i] === '÷') { i++; v = div(v, unary().v); }
        else if (a[i] === '(' || a[i] === '√') v = mul(v, unary().v);
        else if (startsPrimary(a[i])) throw new CalcError('請補上運算符號');   // 不默默相乘
        else return { v, percent };
        percent = false;
      }
    }
    function unary() {
      if (a[i] === '-') { i++; const u = unary(); return { v: neg(u.v), percent: u.percent }; }
      let v = primary(), percent = false;
      while (a[i] === '²' || a[i] === '%') {
        if (a[i++] === '²') { v = mul(v, v); percent = false; }
        else { v = mul(v, rat(1n, 100n)); percent = true; }
      }
      return { v, percent };
    }
    function primary() {
      const t = a[i];
      if (isValue(t)) { i++; return rat(BigInt(t.n), BigInt(t.d), !!t.a); }
      if (isDigit(t)) {
        let s = '';
        while (isDigit(a[i])) s += a[i++];
        const [int, frac = '', extra] = s.split('.');
        if (extra !== undefined) throw new CalcError('小數點重複');
        return rat(BigInt((int || '0') + frac), pow10(frac.length));
      }
      if (t === '(') { i++; const v = expr(); if (a[i++] !== ')') throw new CalcError('算式未完成'); return v; }
      if (t === '√') { i++; return sqrt(primary()); }
      throw new CalcError('算式未完成');
    }
    const v = expr();
    if (i !== a.length) throw new CalcError('算式未完成');
    return v;
  }

  /* 顯示：最多 10 位小數、千分位；過大或過小改用科學記號 */
  function format(value, grouping = true) {
    const v = clean(value);
    if (v.n === 0n) return '0';
    const sign = v.n < 0n ? '-' : '';
    const n = abs(v.n), d = v.d;
    const s = roundDiv(n * pow10(10), d);
    const int = (s / pow10(10)).toString();
    if (s === 0n || int.length > 15) {
      let e = n.toString().length - d.toString().length;
      const atLeast = k => k >= 0 ? n >= d * pow10(k) : n * pow10(-k) >= d;
      if (!atLeast(e)) e--;
      const shift = 9 - e;
      let m = shift >= 0 ? roundDiv(n * pow10(shift), d) : roundDiv(n, d * pow10(-shift));
      if (m >= pow10(10)) { m /= 10n; e++; }
      const ms = m.toString();
      const frac = ms.slice(1).replace(/0+$/, '');
      return sign + ms[0] + (frac ? '.' + frac : '') + 'e' + e;
    }
    const frac = (s % pow10(10)).toString().padStart(10, '0').replace(/0+$/, '');
    const head = grouping ? int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : int;
    return sign + head + (frac ? '.' + frac : '');
  }

  /* 帶入結果時：能完整寫出的數字拆成一位一位（可逐字修改）；除不盡的保留整個數值以免失去精度 */
  function toParts(v, token) {
    const exact = !v.approx && (v.n * pow10(10)) % v.d === 0n && !token.t.includes('e');
    if (!exact) return [token];
    return token.t[0] === '-' ? ['(', ...token.t, ')'] : [...token.t];
  }

  /* 回傳 null（尚無結果）、{error} 或 {text, negative, token} */
  function evaluate(tokens, dp) {
    const a = complete(tokens);
    if (!a.length) return null;
    try {
      let v = parse(a);
      /* 指定小數位數：四捨五入（5 進位，負數取絕對值後進位），結果末尾的 0 一律不補 */
      if (dp >= 1 && dp <= 4) v = rat(roundDiv(v.n * pow10(dp), v.d), pow10(dp), false);
      const c = clean(v);
      const token = { n: v.n.toString(), d: v.d.toString(), a: v.approx ? 1 : 0, t: format(v, false) };
      return { text: format(v), negative: c.n < 0n, token, parts: toParts(v, token) };
    } catch (e) {
      if (e instanceof CalcError) return { error: e.message };
      if (e instanceof RangeError) return { error: '算式過長' };
      throw e;
    }
  }

  /* ---- 按鍵輸入規則：回傳新的 tokens；不允許的輸入回傳 null ---- */
  function currentNumber(a) { let i = a.length; while (i > 0 && isDigit(a[i - 1])) i--; return a.slice(i).join(''); }
  /* 最後一個完整運算元的起點（給 √ 使用） */
  function operandStart(a) {
    let i = a.length - 1;
    while (i >= 0 && (a[i] === '²' || a[i] === '%')) i--;
    if (isValue(a[i])) { /* i */ }
    else if (isDigit(a[i])) { while (i > 0 && isDigit(a[i - 1])) i--; }
    else if (a[i] === ')') {
      let depth = 0;
      for (; i >= 0; i--) { if (a[i] === ')') depth++; else if (a[i] === '(' && --depth === 0) break; }
    }
    if (a[i - 1] === '√') i--;
    return i;
  }
  function press(tokens, key) {
    if (tokens.length >= 120) return null;
    const a = tokens.slice(), last = a[a.length - 1];
    if (/^[0-9]$/.test(key)) {
      const num = currentNumber(a);
      if (num.replace('.', '').length >= 20) return null;
      if (num === '0') a.pop();
      else if (!isDigit(last) && endsOperand(last)) a.push('×');
      a.push(key);
    } else if (key === '.') {
      const num = currentNumber(a);
      if (num.includes('.')) return null;
      if (!num) { if (endsOperand(last)) a.push('×'); a.push('0'); }
      a.push('.');
    } else if ('+-×÷'.includes(key)) {
      if (endsOperand(last)) a.push(key);
      else if (key === '-' && (last === undefined || last === '(' || last === '×' || last === '÷' || last === '√')) a.push(key);
      else if (last === '+' || last === '-' || last === '×' || last === '÷') {
        while (a.length && '+-×÷'.includes(a[a.length - 1])) a.pop();
        if (endsOperand(a[a.length - 1]) || key === '-') a.push(key); else return null;
      } else return null;
    } else if (key === '()') {
      let open = 0;
      for (const t of a) { if (t === '(') open++; else if (t === ')') open--; }
      a.push(open > 0 && endsOperand(last) ? ')' : '(');
    } else if (key === '%' || key === '²') {
      if (!endsOperand(last)) return null;
      a.push(key);
    } else if (key === '√') {
      if (endsOperand(last)) { const s = operandStart(a); a.splice(s, 0, '√', '('); a.push(')'); }
      else a.push('√', '(');
    } else return null;
    return a;
  }
  const startsOperand = t => t !== undefined && (isValue(t) || isDigit(t) || t === '(' || t === '√');

  /* 在游標位置輸入，回傳 {tokens, cursor}；不允許時回傳 null */
  function edit(tokens, cursor, key) {
    if (tokens.length >= 120) return null;
    // 游標在數字中間時，√ x² % 套用到整個數字
    if ((key === '√' || key === '²' || key === '%') && isDigit(tokens[cursor - 1])) while (isDigit(tokens[cursor])) cursor++;
    const left = tokens.slice(0, cursor);
    let right = tokens.slice(cursor), digits = 0;
    for (let i = cursor; isDigit(tokens[i]); i++) {
      if (key === '.' && tokens[i] === '.') return null;
      if (tokens[i] !== '.') digits++;
    }
    if (/^[0-9]$/.test(key) && digits + currentNumber(left).replace('.', '').length >= 20) return null;
    const out = key === '√' && !endsOperand(left[left.length - 1]) && startsOperand(right[0])
      ? left.concat('√') : press(left, key);
    if (!out) return null;
    // 插在運算符號前面時，取代原本的符號
    if (['+', '-', '×', '÷'].includes(key) &&
        (['+', '×', '÷'].includes(right[0]) || (right[0] === '-' && (key === '+' || key === '-')))) right = right.slice(1);
    const last = out[out.length - 1], next = right[0];
    const glue = endsOperand(last) && (isValue(next) || (isDigit(next) && !isDigit(last)));
    return { tokens: glue ? out.concat('×', right) : out.concat(right), cursor: out.length };
  }
  /* 刪除游標前一個輸入 */
  function erase(tokens, cursor) {
    if (cursor <= 0) return null;
    let start = cursor - 1;
    if (tokens[start] === '(' && tokens[start - 1] === '√') start--;
    return { tokens: tokens.slice(0, start).concat(tokens.slice(cursor)), cursor: start };
  }
  /* 游標位置能不能放入另一筆的結果 */
  function canTake(a, cursor) { return !endsOperand(a[cursor - 1]) && !startsOperand(a[cursor]); }
  function insert(a, cursor, parts) {
    return { tokens: a.slice(0, cursor).concat(parts, a.slice(cursor)), cursor: cursor + parts.length };
  }
  /* 有實際運算才記入歷史（單一數字不記） */
  function isCalculation(a) { return a.some((t, i) => ['+', '×', '÷', '√', '²', '%'].includes(t) || (t === '-' && i > 0)); }
  function label(t) { return isValue(t) ? (t.t[0] === '-' ? '(' + t.t + ')' : t.t) : t; }
  function display(a) { return a.map(label).join(''); }

  const api = { evaluate, edit, erase, canTake, insert, isCalculation, label, display };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(this);
