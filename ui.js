(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  /* App 內用 Android SharedPreferences 儲存；在瀏覽器測試時退回 localStorage */
  const store = {
    get(key, fallback) {
      try {
        const s = window.NativeStore ? window.NativeStore.get(key) : localStorage.getItem(key);
        return s ? JSON.parse(s) : fallback;
      } catch (e) { return fallback; }
    },
    set(key, value) {
      const s = JSON.stringify(value);
      try { if (window.NativeStore) window.NativeStore.set(key, s); else localStorage.setItem(key, s); } catch (e) { /* 儲存失敗不影響使用 */ }
    }
  };

  /* ---------- 共用元件 ---------- */
  let toastTimer;
  function toast(msg) {
    $('#toast').textContent = msg; $('#toast').hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').hidden = true, 1600);
  }
  let onConfirm = null, openedAt = 0;
  function dialog(text, hint, okText, fn) {
    $('#dialogText').textContent = text; $('#dialogHint').textContent = hint;
    $('#dialogOk').textContent = okText; $('#dialogCancel').hidden = !fn;
    onConfirm = fn; openedAt = fn ? performance.now() : 0; $('#dialog').hidden = false;
  }
  const alertBox = (text, hint) => dialog(text, hint || '', '確定', null);
  const confirmBox = (text, okText, fn) => dialog(text, '', okText, fn);
  /* 長按放開的瞬間可能點到剛跳出的按鈕，開啟後短暫忽略 */
  const tooSoon = () => performance.now() - openedAt < 350;
  $('#dialogOk').onclick = () => { if (tooSoon()) return; $('#dialog').hidden = true; if (onConfirm) onConfirm(); };
  $('#dialogCancel').onclick = () => { if (!tooSoon()) $('#dialog').hidden = true; };

  /* 同一個元件支援點一下與長按 */
  function pressable(node, onTap, onLong) {
    let timer, long = false, x = 0, y = 0;
    const cancel = () => clearTimeout(timer);
    node.addEventListener('pointerdown', e => {
      long = false; x = e.clientX; y = e.clientY; cancel();
      timer = setTimeout(() => { long = true; onLong(); }, 450);
    });
    node.addEventListener('pointermove', e => { if (Math.hypot(e.clientX - x, e.clientY - y) > 10) cancel(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => node.addEventListener(n, cancel));
    node.addEventListener('click', e => { if (!long) onTap(e); });
  }

  let onSheetClose = null;
  function openSheet(title, leftText, leftFn, rightText, rightFn, body) {
    const bar = el('div', 'bar'), l = el('button', '', leftText), r = el('button', 'main', rightText);
    l.onclick = leftFn || null; r.onclick = rightFn || null;
    bar.append(l, el('h3', '', title), r);
    $('#sheet').textContent = '';
    $('#sheet').append(bar, body);
    $('#shade').hidden = false; $('#sheet').hidden = false;
  }
  function closeSheet() {
    $('#shade').hidden = true; $('#sheet').hidden = true;
    if (onSheetClose) { onSheetClose(); onSheetClose = null; }
  }
  $('#shade').onclick = closeSheet;

  /* Android 返回鍵：有彈出視窗時先關閉視窗 */
  window.handleBack = () => {
    if ($('#decMenu')) { closeDecimalMenu(); return true; }
    if (!$('#dialog').hidden) { $('#dialog').hidden = true; return true; }
    if (!$('#sheet').hidden) { closeSheet(); return true; }
    if (!$('#overlay').hidden) { closeOverlay(); return true; }
    return false;
  };

  /* ---------- 左右滑動 ---------- */
  const pager = $('#pager'), tabs = [...document.querySelectorAll('.tabs button')];
  let page = 0;
  pager.addEventListener('scroll', () => {
    page = Math.round(pager.scrollLeft / pager.clientWidth);
    tabs.forEach((t, i) => t.classList.toggle('on', i === page));
  }, { passive: true });
  tabs.forEach((t, i) => t.onclick = () => pager.scrollTo({ left: i * pager.clientWidth, behavior: 'smooth' }));
  window.addEventListener('resize', () => { pager.scrollLeft = page * pager.clientWidth; renderCalc(); });

  /* ---------- 計算機 ---------- */
  const ROWS = 5, HISTORY_MAX = 50, FULL = '請清除任一筆計算後再繼續', FULL_HINT = '點一下欄位選取該筆，再按 « 清除';
  const makeRow = (tokens = [], saved = '', dp = 0) => ({ tokens, saved, dp, cursor: tokens.length, undo: null });
  const kept = store.get('calc', null);
  const rows = Array.from({ length: ROWS }, (_, i) => {
    const k = kept && kept.rows[i];
    return k ? makeRow(k.tokens, k.saved, k.dp || 0) : makeRow();
  });
  let active = kept ? kept.active : 0;
  let history = store.get('history', []);

  const isEmpty = i => rows[i].tokens.length === 0;
  /* 優先找 after 之後的空白欄位，沒有再從頭找 */
  const emptyRow = after => rows.map((_, k) => (after + k + 1) % ROWS).find(i => isEmpty(i));

  function commit(i) {
    const row = rows[i], key = JSON.stringify(row.tokens) + '|' + row.dp;
    const r = Calc.evaluate(row.tokens, row.dp);
    if (!r || r.error || !Calc.isCalculation(row.tokens) || key === row.saved) return;
    row.saved = key;
    history.unshift({ tokens: row.tokens.slice(), dp: row.dp, text: r.text, negative: r.negative });
    history.length = Math.min(history.length, HISTORY_MAX);
    store.set('history', history);
  }
  function select(i) {
    if (i === active) return;
    commit(active); rows[active].undo = null; active = i; rows[i].cursor = rows[i].tokens.length;
  }
  function apply(next) {
    if (next) Object.assign(rows[active], next, { undo: null });
  }
  function clearRow(i) { commit(i); rows[i] = makeRow(); }

  function type(key) {
    const row = rows[active], before = { tokens: row.tokens, cursor: row.cursor };
    const next = Calc.edit(row.tokens, row.cursor, key);
    apply(next);
    // √ 套用到前面的數字時，緊接著按 < 可整個撤銷
    if (next && key === '√' && next.tokens.length === before.tokens.length + 3) row.undo = before;
  }

  const actions = {
    trash() { rows.forEach((_, i) => clearRow(i)); active = 0; },
    clearRow() { clearRow(active); },
    back() {
      const row = rows[active];
      if (row.undo) apply(row.undo);
      else if (row.tokens.length) apply(Calc.erase(row.tokens, row.cursor));
      else if (active > 0 && !isEmpty(active - 1)) select(active - 1);   // 空白欄位按 < 可退回上一筆
    },
    decimals() { openDecimalMenu(); },
    history: showHistory
  };

  /* 長按欄位：把該筆結果帶到目前（或下一個空白）欄位 */
  function reuse(i) {
    const r = Calc.evaluate(rows[i].tokens, rows[i].dp);
    if (!r || r.error) { select(i); return; }
    let target = active;
    if (i === active || !Calc.canTake(rows[active].tokens, rows[active].cursor)) {
      target = emptyRow(i);
      if (target === undefined) {
        if (i === active) alertBox(FULL, FULL_HINT); else toast('請先輸入運算符號');
        return;
      }
    }
    select(target);
    apply(Calc.insert(rows[active].tokens, rows[active].cursor, r.parts));
  }

  /* 點一下欄位：選取該筆，游標移到點的位置 */
  function placeCursor(i, e) {
    const expr = rowNodes[i].expr, marks = [...expr.querySelectorAll('.tk')];
    let cursor = rows[i].tokens.length;
    if (e.clientY <= expr.getBoundingClientRect().bottom + 4) {       // 點在結果那一行則移到最後
      let best = Infinity;
      marks.forEach((m, k) => {
        const box = m.getBoundingClientRect();
        [[box.left, k], [box.right, k + 1]].forEach(([x, pos]) => {
          const distance = Math.abs(e.clientX - x);
          if (distance < best) { best = distance; cursor = pos; }
        });
      });
    }
    select(i);
    rows[i].cursor = cursor; rows[i].undo = null;
  }

  function fit(node, max, min) {
    let size = max;
    node.style.fontSize = size + 'px';
    while (node.scrollWidth > node.clientWidth && size > min) node.style.fontSize = --size + 'px';
  }
  const rowNodes = rows.map((_, i) => {
    const node = el('div', 'row'), expr = el('div', 'expr'), wrap = el('div', 'answer'), line = el('div', 'res'), eq = el('span', 'eq', '=');
    wrap.append(eq, line); node.append(expr, wrap); $('#rows').append(node);
    pressable(node, e => { placeCursor(i, e); renderCalc(); }, () => { reuse(i); renderCalc(); });
    return { node, expr, line, eq };
  });
  document.addEventListener('contextmenu', e => e.preventDefault());

  function renderCalc() {
    /* 字級依欄位高度調整，小螢幕也放得下 5 筆 */
    const height = rowNodes[0].node.clientHeight;
    const exprSize = Math.min(24, Math.max(15, Math.floor(height * .33)));
    const resSize = Math.min(27, Math.max(17, Math.floor(height * .36)));
    rows.forEach((row, i) => {
      const n = rowNodes[i], r = Calc.evaluate(row.tokens, row.dp), scrolled = n.expr.scrollLeft;
      n.node.classList.toggle('active', i === active);
      const marks = row.tokens.map(t => el('span', 'tk', Calc.label(t).replace(/-/g, '−')));
      let caret = null;
      if (i === active) { caret = el('span', 'caret'); marks.splice(row.cursor, 0, caret); }
      n.expr.textContent = ''; n.expr.append(...marks); n.expr.classList.remove('long');
      n.line.textContent = r ? (r.error || r.text.replace(/^-/, '−')) : '';
      n.line.className = 'res' + (r && r.error ? ' err' : r && r.negative ? ' neg' : '');
      n.eq.style.visibility = r && !r.error ? 'visible' : 'hidden';
      n.eq.style.fontSize = resSize - 3 + 'px';
      fit(n.expr, exprSize, 15);
      n.expr.classList.toggle('long', n.expr.scrollWidth > n.expr.clientWidth);
      if (r && !r.error) fit(n.line, resSize, 15); else n.line.style.fontSize = resSize - 8 + 'px';
      /* 算式太長時可左右捲動，並讓游標保持看得到 */
      if (!caret) n.expr.scrollLeft = n.expr.scrollWidth;
      else {
        n.expr.scrollLeft = scrolled;
        const x = caret.getBoundingClientRect().left - n.expr.getBoundingClientRect().left;
        if (x < 24) n.expr.scrollLeft += x - 24;
        else if (x > n.expr.clientWidth - 24) n.expr.scrollLeft += x - n.expr.clientWidth + 24;
      }
    });
    $('#decBtn').textContent = rows[active].dp ? '小數' + rows[active].dp + '位' : '小數點';
    store.set('calc', { active, rows: rows.map(r => ({ tokens: r.tokens, saved: r.saved, dp: r.dp })) });
  }

  /* 小數點：下拉選單，設定目前這一欄的四捨五入位數（每欄各自記住） */
  const DEC_LABELS = ['預設', '小數1位', '小數2位', '小數3位', '小數4位'];
  function closeDecimalMenu() { const m = $('#decMenu'); if (m) m.remove(); const c = $('#decCatch'); if (c) c.remove(); }
  function openDecimalMenu() {
    if ($('#decMenu')) { closeDecimalMenu(); return; }
    const btn = $('#decBtn').getBoundingClientRect();
    const catcher = el('div'); catcher.id = 'decCatch';
    catcher.onclick = closeDecimalMenu;
    const menu = el('div'); menu.id = 'decMenu';
    DEC_LABELS.forEach((t, k) => {
      const b = el('button', k === rows[active].dp ? 'on' : '', t);
      b.onclick = e => {
        e.stopPropagation();
        rows[active].dp = k; rows[active].undo = null;
        closeDecimalMenu(); renderCalc();
      };
      menu.append(b);
    });
    document.body.append(catcher, menu);
    menu.style.right = Math.max(8, innerWidth - btn.right) + 'px';
    const below = btn.bottom + 4, h = menu.offsetHeight;
    menu.style.top = (below + h > innerHeight - 8 ? Math.max(8, btn.top - h - 4) : below) + 'px';
  }

  $('#calcPage').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.key) type(b.dataset.key); else actions[b.dataset.act]();
    renderCalc();
  });

  function showHistory() {
    const list = el('div', 'list');
    const saveHistory = () => { store.set('history', history); fill(); };
    function fill() {
      const top = list.scrollTop;
      list.textContent = '';
      $('#sheet .bar button').disabled = !history.length;
      if (!history.length) list.append(el('p', 'none', '尚無歷史紀錄'));
      else list.append(el('p', 'tip', '點一下帶入，長按刪除'));
      history.forEach(h => {
        const item = el('button', 'item');
        item.append(el('span', '', Calc.display(h.tokens).replace(/-/g, '−')), el('b', h.negative ? 'neg' : '', '= ' + h.text.replace(/^-/, '−')));
        pressable(item, () => {
          const target = isEmpty(active) ? active : emptyRow(active);
          if (target === undefined) { alertBox(FULL, FULL_HINT); return; }
          select(target);
          rows[active] = makeRow(h.tokens.slice(), JSON.stringify(h.tokens) + '|' + (h.dp || 0), h.dp || 0);
          closeSheet(); renderCalc();
        }, () => confirmBox('刪除這筆紀錄？', '刪除', () => { history.splice(history.indexOf(h), 1); saveHistory(); }));
        list.append(item);
      });
      list.scrollTop = top;               // 刪除後停在原本的位置
    }
    openSheet('歷史紀錄', '全部刪除', () => confirmBox('刪除全部歷史紀錄？', '全部刪除', () => { history = []; saveHistory(); }), '完成', closeSheet, list);
    fill();
  }

  /* 單欄滾輪（刷卡、日期共用）：選取的項目停在中間那一格 */
  function makeWheel(values, fmt, current, onChange) {
    const node = el('div', 'wheel');
    let vals = values, items = [], sel = 0, marked = null;
    const mark = () => { if (marked) marked.classList.remove('sel'); marked = items[sel] || null; if (marked) marked.classList.add('sel'); };
    function rebuild(next, cur) {
      vals = next; node.textContent = '';
      items = vals.map((v, i) => {
        const it = el('button', '', fmt(v));
        it.onclick = () => node.scrollTo({ top: i * 44, behavior: 'smooth' });
        node.append(it); return it;
      });
      sel = Math.max(0, vals.indexOf(cur)); marked = null; mark(); node.scrollTop = sel * 44;
    }
    node.addEventListener('scroll', () => {
      const s = Math.min(items.length - 1, Math.max(0, Math.round(node.scrollTop / 44)));
      if (s !== sel) { sel = s; mark(); if (onChange) onChange(vals[sel]); }
    }, { passive: true });
    rebuild(values, current);
    return { node, rebuild, value: () => vals[sel], place() { node.scrollTop = sel * 44; } };
  }
  /* 下方彈出的單欄滾輪選單 */
  function openWheel({ button, title, values, fmt, current, leftText, onLeft, onDone }) {
    const wheel = makeWheel(values, fmt, current), wrap = el('div', 'wheelbox');
    wrap.append(wheel.node);
    button.classList.add('editing');
    onSheetClose = () => button.classList.remove('editing');
    openSheet(title, leftText, () => { onLeft(); closeSheet(); }, '完成', () => { onDone(wheel.value()); closeSheet(); }, wrap);
    wheel.place();
  }

  /* ---------- 刷卡計算 ---------- */
  const pad2 = v => String(v).padStart(2, '0');
  const range = (n, step = 1) => Array.from({ length: n }, (_, i) => i * step);
  const KINDS = {
    h: { title: '時（00～23）', values: range(24), start: 8, fmt: pad2 },
    m: { title: '分（00～59）', values: range(60), start: 0, fmt: pad2 },
    lh: { title: '請假時數（0～8 時）', values: range(9), start: 0, fmt: String },
    lm: { title: '請假分鐘（0～55 分）', values: range(12, 5), start: 0, fmt: String }
  };
  const CARDS = [
    { id: 'out', title: '下班刷卡計算機', punch: '上班刷卡時間', answer: '下班刷卡時間' },
    { id: 'in', title: '上班刷卡計算機', punch: '下班刷卡時間', answer: '上班刷卡時間' }
  ];
  const SIZE = { flex: 4, time: 2, leave: 2 };

  CARDS.forEach(def => {
    const kept = store.get('punch.' + def.id, { remember: {}, values: {} });
    const state = { remember: {}, values: {} };
    Object.keys(SIZE).forEach(k => {
      state.remember[k] = !!kept.remember[k];
      state.values[k] = state.remember[k] && kept.values[k] ? kept.values[k] : Array(SIZE[k]).fill(null);
    });
    /* 只寫入有勾「記住」的欄位 */
    const save = () => {
      const values = {};
      Object.keys(SIZE).forEach(k => { if (state.remember[k]) values[k] = state.values[k]; });
      store.set('punch.' + def.id, { remember: state.remember, values });
    };
    const boxes = [];
    const card = el('div', 'card'); card.id = 'card-' + def.id;
    card.append(el('h2', '', def.title));

    function box(field, index, kind) {
      const b = el('button', 'box'); b.dataset.field = field; b.dataset.index = index;
      b.setAttribute('aria-label', KINDS[kind].title);
      b.onclick = () => pick(b, field, index, kind);
      boxes.push({ b, field, index, kind });
      return b;
    }
    function field(name, label, parts) {
      const f = el('div', 'field'), inputs = el('div', 'inputs'), keep = el('label', 'keep'), c = el('input');
      parts.forEach(p => inputs.append(typeof p === 'string' ? el('span', 'sep', p) : p));
      c.type = 'checkbox'; c.checked = state.remember[name]; c.dataset.keep = name;
      c.onchange = () => { state.remember[name] = c.checked; save(); };
      keep.append(c, document.createTextNode('記住'));
      f.append(el('label', '', label), inputs, keep); card.append(f);
    }
    field('flex', '彈性上班時間', [box('flex', 0, 'h'), ':', box('flex', 1, 'm'), '～', box('flex', 2, 'h'), ':', box('flex', 3, 'm')]);
    field('time', def.punch, [box('time', 0, 'h'), ':', box('time', 1, 'm')]);
    field('leave', '請假時數', [box('leave', 0, 'lh'), '時', box('leave', 1, 'lm'), '分']);
    const warn = el('p', 'warn'); warn.hidden = true; card.append(warn);
    const res = el('div', 'field result'), out = el('output');
    res.append(el('label', '', def.answer), out); card.append(res);
    $('#punchPage').append(card);

    function show(main, note, word) {
      out.textContent = main; out.className = word ? 'word' : '';
      if (note) out.append(el('small', '', note));
    }
    function render() {
      boxes.forEach(({ b, field, index, kind }) => {
        const v = state.values[field][index];
        b.textContent = v === null ? '--' : KINDS[kind].fmt(v);
        b.classList.toggle('empty', v === null);
      });
      const { flex, time, leave } = state.values;
      warn.hidden = true;
      if (flex.includes(null) || time.includes(null)) return show('--:--');
      const input = { flexStart: flex[0] * 60 + flex[1], flexEnd: flex[2] * 60 + flex[3], leave: (leave[0] || 0) * 60 + (leave[1] || 0) };
      const t = time[0] * 60 + time[1];
      const r = def.id === 'out' ? Punch.clockOut(Object.assign(input, { clockIn: t })) : Punch.clockIn(Object.assign(input, { clockOut: t }));
      const hm = m => pad2(Math.floor(m / 60) % 24) + ':' + pad2(m % 60);
      if (r.shortage !== undefined) {
        warn.textContent = '請假時數不足，最少需' + Math.floor(r.shortage / 60) + '時' + r.shortage % 60 + '分';
        warn.hidden = false;
      }
      if (r.invalid) show('--:--', '彈性時間的結束早於開始');
      else if (r.fullLeave) show('全天請假', '', true);
      else if (r.tooEarly) show('--:--', '最早只能 ' + hm(r.earliest) + ' 下班');
      else show(hm(r.time), r.time >= 1440 ? '隔日' : '');
    }

    function pick(button, name, index, kind) {
      const k = KINDS[kind], current = state.values[name][index];
      const update = values => { state.values[name] = values; save(); render(); };
      openWheel({
        button, title: k.title, values: k.values, fmt: k.fmt, current: current === null ? k.start : current,
        leftText: '清除',
        onLeft() {
          const values = state.values[name].slice(), first = index & ~1;
          values[first] = values[first + 1] = null;
          update(values);
        },
        onDone(v) {
          const values = state.values[name].slice();
          values[index] = v;
          if (values[index ^ 1] === null) values[index ^ 1] = 0;     // 同一組時/分尚未選時補 00
          update(values);
        }
      });
    }
    render();
  });

  /* ---------- 日期計算 ---------- */
  const now = () => { const t = new Date(); return { y: t.getFullYear(), mo: t.getMonth() + 1, d: t.getDate(), h: t.getHours(), mi: t.getMinutes(), s: t.getSeconds() }; };
  const UNITS = ['y', 'mo', 'd', 'h', 'mi', 's'];
  const POINT_LABELS = ['年', '月', '日', '時', '分', '秒'];
  const SPAN_LABELS = ['年', '個月', '天', '小時', '分', '秒'];
  const span = (from, to) => range(to - from + 1).map(v => v + from);
  const opened = now();
  const points = { base: Object.assign({}, opened), from: Object.assign({}, opened), to: Object.assign({}, opened) };
  const duration = { y: 0, mo: 0, d: 0, h: 0, mi: 0, s: 0 };
  let sign = 1;
  const dateBoxes = [];

  /* 一排六格：上方標籤、下方可點的數值 */
  function cells(id, labels, onTap) {
    const grid = el('div', 'dgrid'); grid.id = 'row-' + id;
    UNITS.forEach((unit, i) => {
      const cell = el('div', 'cell'), b = el('button', 'box');
      b.dataset.unit = unit; b.setAttribute('aria-label', labels[i]);
      b.onclick = () => onTap(b, unit, labels[i]);
      dateBoxes.push({ b, id, unit });
      cell.append(el('span', '', labels[i]), b); grid.append(cell);
    });
    return grid;
  }
  function pointRow(id) {
    const grid = cells(id, POINT_LABELS, (button, unit, label) => {
      const p = points[id];
      const values = {
        y: span(Math.min(1900, p.y), Math.max(2100, p.y)), mo: span(1, 12), d: span(1, Dates.daysInMonth(p.y, p.mo)),
        h: span(0, 23), mi: span(0, 59), s: span(0, 59)
      }[unit];
      openWheel({
        button, title: label, values, fmt: String, current: p[unit],
        leftText: '取消', onLeft() {},
        onDone(v) {
          p[unit] = v;
          p.d = Math.min(p.d, Dates.daysInMonth(p.y, p.mo));   // 換年、月後日期不超過月底
          renderDate();
        }
      });
    });
    const btn = el('button', 'now', '現在'); btn.dataset.now = id;
    btn.onclick = () => { points[id] = now(); renderDate(); };
    grid.append(btn);
    return grid;
  }

  /* 時間長度可能很大（例如 1000 天），用數字鍵輸入 */
  function openNumber(button, unit, label) {
    let text = '';
    const body = el('div', 'numpad'), view = el('output', '', String(duration[unit])), keys = el('div', 'keys');
    view.className = 'old';
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].forEach(k => {
      if (!k) { keys.append(el('span')); return; }
      const key = el('button', '', k);
      key.onclick = () => {
        if (k === '⌫') text = (view.className ? String(duration[unit]) : text).slice(0, -1);
        else if (text.length < 7) text = text === '0' ? k : text + k;      // 第一個數字直接取代原值
        view.textContent = text || '0'; view.className = '';
      };
      keys.append(key);
    });
    body.append(view, keys);
    button.classList.add('editing');
    onSheetClose = () => button.classList.remove('editing');
    openSheet(label, '清除', () => { duration[unit] = 0; renderDate(); closeSheet(); }, '完成', () => {
      if (!view.className) duration[unit] = Number(text);
      renderDate(); closeSheet();
    }, body);
  }

  const addCard = el('div', 'card dcard'), gapCard = el('div', 'card dcard');
  const baseText = el('p', 'when'), shifted = el('output', 'answerline');
  const toggle = el('div', 'tabs toggle');
  [['加', 1], ['減', -1]].forEach(([name, value]) => {
    const b = el('button', '', name); b.dataset.sign = value;
    b.onclick = () => { sign = value; renderDate(); };
    toggle.append(b);
  });
  addCard.id = 'card-shift';
  addCard.append(el('h2', '', '加減一段時間'), pointRow('base'), baseText, toggle, cells('span', SPAN_LABELS, openNumber), shifted);

  const gap = el('output', 'answerline'), note = el('p', 'note', '第二個時間早於第一個時間'), totals = el('ul', 'totals');
  gapCard.id = 'card-gap';
  gapCard.append(el('h2', '', '兩個時間間隔'), pointRow('from'), pointRow('to'), gap, note, totals);
  $('#datePage').append(addCard, gapCard);

  function renderDate() {
    dateBoxes.forEach(({ b, id, unit }) => {
      b.textContent = id === 'span' ? duration[unit] : points[id][unit];
      b.classList.toggle('long', b.textContent.length > 4);
    });
    const base = points.base;
    baseText.textContent = [Dates.dateText(base), Dates.timeText(base), Dates.weekday(base)].join('　');
    [...toggle.children].forEach(b => b.classList.toggle('on', Number(b.dataset.sign) === sign));
    const r = Dates.shift(base, duration, sign);
    shifted.textContent = r ? `${Dates.dateText(r)} ${Dates.timeText(r)} ${Dates.weekday(r)}` : '超出可計算範圍';

    const g = Dates.diff(points.from, points.to);
    gap.textContent = `${g.y} 年 ${g.mo} 個月 ${g.d} 天 ${g.h} 小時 ${g.mi} 分 ${g.s} 秒`;
    note.hidden = !g.reversed;
    totals.textContent = '';
    totals.append(...Dates.breakdown(g.total).map(line => el('li', '', line)));
  }
  renderDate();

  /* ---------- 倒數日 ---------- */
  const todayText = () => { const t = new Date(); return String(t.getFullYear()).padStart(4, '0') + '-' + pad2(t.getMonth() + 1) + '-' + pad2(t.getDate()); };
  const comma = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const overlay = $('#overlay');
  let events = store.get('events', []);
  events = Array.isArray(events) ? events.filter(e => e && e.id && Events.parse(e.date)) : [];
  const saveEvents = () => store.set('events', events);
  let selecting = false, currentOverlay = null;
  const picked = new Set();

  /* 年月日三欄滾輪 */
  function openDateSheet({ button, title, current, leftText, onLeft, onDone }) {
    const p = Events.parse(current) || Events.parse(todayText());
    const dim = (y, m) => Dates.daysInMonth(y, m);
    let days = dim(p.y, p.mo);
    const yearW = makeWheel(span(Math.min(1900, p.y), Math.max(2100, p.y)), v => v + '年', p.y, sync);
    const monthW = makeWheel(span(1, 12), v => v + '月', p.mo, sync);
    const dayW = makeWheel(span(1, days), v => v + '日', p.d);
    function sync() {                                   // 換年、月時，日期欄跟著變成 28～31 天
      const n = dim(yearW.value(), monthW.value());
      if (n !== days) { days = n; dayW.rebuild(span(1, n), Math.min(dayW.value(), n)); }
    }
    const wrap = el('div', 'wheelbox triple');
    wrap.append(yearW.node, monthW.node, dayW.node);
    button.classList.add('editing');
    onSheetClose = () => button.classList.remove('editing');
    openSheet(title, leftText, () => { onLeft(); closeSheet(); }, '完成', () => {
      onDone(String(yearW.value()).padStart(4, '0') + '-' + pad2(monthW.value()) + '-' + pad2(dayW.value()));
      closeSheet();
    }, wrap);
    [yearW, monthW, dayW].forEach(w => w.place());
  }

  /* 灰底的日期欄位：點一下開啟日期滾輪 */
  function dateField(key, get, set, title, clearable, empty) {
    const b = el('button', 'einput dbtn'); b.id = 'ev-' + key;
    b.paint = () => { const v = get(); b.textContent = v ? Events.withWeek(v) : empty; b.classList.toggle('empty', !v); };
    b.onclick = () => openDateSheet({
      button: b, title, current: get(), leftText: clearable ? '清除' : '取消',
      onLeft() { if (clearable) { set(''); b.paint(); } },
      onDone(v) { set(v); b.paint(); }
    });
    b.paint();
    return b;
  }
  const efield = (label, control, cls = '') => { const r = el('div', 'efield ' + cls); r.append(el('label', '', label), control); return r; };
  const irow = (label, value) => { const r = el('div', 'irow'); r.append(el('span', 'il', label + '：'), typeof value === 'string' ? el('span', 'iv', value) : value); return r; };

  /* ---- 全螢幕頁面（新增、完整頁面共用）---- */
  function showOverlay(title, build) {
    overlay.textContent = '';
    const bar = el('div', 'obar'), body = el('div', 'obody'), close = el('button', 'oclose');
    close.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>關閉';
    close.onclick = () => closeOverlay();
    bar.append(el('h2', '', title), close);
    overlay.append(bar, body);
    currentOverlay = build(body) || {};
    overlay.hidden = false;
  }
  /* 關閉＝自動儲存；save() 回傳 false 表示先不關閉 */
  function closeOverlay(force) {
    if (!currentOverlay) return;
    if (!force && currentOverlay.save && currentOverlay.save() === false) return;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    overlay.hidden = true; overlay.textContent = ''; currentOverlay = null;
    renderEvents();
  }
  overlay.addEventListener('focusin', e => {            // 鍵盤跳出時，把輸入欄捲到看得到的位置
    const t = e.target;
    if (t.matches && t.matches('input,textarea')) setTimeout(() => { if (t.isConnected) t.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 350);
  });

  function openAdd() {
    const draft = { name: '', date: '', start: '', note: '' };
    showOverlay('新增事件', body => {
      const name = el('input', 'einput'); name.id = 'ev-name'; name.placeholder = '例如：入職週年'; name.maxLength = 40; name.autocomplete = 'off';
      const date = dateField('date', () => draft.date, v => { draft.date = v; }, '事件日期', false, '請選擇');
      const start = dateField('start', () => draft.start, v => { draft.start = v; }, '進度起始日', true, '請選擇（選填）');
      const note = el('textarea', 'enote'); note.id = 'ev-note'; note.placeholder = '點一下即可輸入備註';
      body.append(efield('事件名稱', name), efield('事件日期', date), efield('進度起始日', start),
        el('p', 'ehint', '設定進度起始日後，會顯示從起始日到事件日的進度條'), efield('備註', note, 'grow'));
      return {
        save() {
          const nm = name.value.trim();
          if (!nm && !draft.date && !draft.start && !note.value.trim()) return true;       // 什麼都沒填就不建立
          if (!draft.date) {
            dialog('尚未設定事件日期', '要放棄這個事件嗎？', '放棄', () => closeOverlay(true));
            return false;
          }
          events.push({ id: newId(), name: nm || '未命名事件', date: draft.date, start: draft.start, note: note.value, created: Date.now() });
          saveEvents();
          return true;
        }
      };
    });
  }

  function progressBar(pr, state) {
    const bar = el('div', 'pbar ' + state), label = pct => { const s = el('span', 'lb', pct + '%'); return s; };
    bar.dataset.pct = pr.pct;
    bar.append(label(pr.pct));
    if (pr.pct > 0) {                                    // 填色區裡放一份白字，讓文字剛好在交界處變色
      const fill = el('div', 'fill');
      fill.style.width = pr.pct + '%'; fill.style.setProperty('--p', pr.pct);
      fill.append(label(pr.pct)); bar.append(fill);
    }
    return bar;
  }

  function openDetail(id) {
    const ev = events.find(e => e.id === id);
    if (!ev) return;
    let editing = false;
    showOverlay('', body => {
      const info = el('div', 'card einfo'), prog = el('div', 'card eprog'), top = el('div', 'ptop');
      const dateBtn = dateField('date', () => ev.date, v => { ev.date = v; saveEvents(); paint(); }, '事件日期', false, '請選擇');
      const startBtn = dateField('start', () => ev.start, v => { ev.start = v; saveEvents(); paint(); }, '進度起始日', true, '未設定');
      const note = el('textarea', 'enote'); note.id = 'ev-note'; note.value = ev.note || ''; note.placeholder = '點一下即可輸入備註';
      note.oninput = () => { ev.note = note.value; saveEvents(); };
      prog.append(top, el('hr'), el('label', 'plabel', '備註：'), note);
      body.append(info, prog);
      info.onclick = e => { if (!editing && !e.target.closest('button,input')) { editing = true; paint(); } };

      function paint() {
        const today = todayText(), p = Events.parse(ev.date);
        info.textContent = ''; info.classList.toggle('editing', editing);
        dateBtn.paint(); startBtn.paint();
        if (editing) {
          const input = el('input', 'einput bold'); input.id = 'ev-name'; input.value = ev.name; input.maxLength = 40; input.autocomplete = 'off';
          input.oninput = () => { ev.name = input.value; saveEvents(); };
          info.append(input);
        } else info.append(el('h3', 'etitle', ev.name));
        info.append(
          irow('日期', editing ? dateBtn : Events.withWeek(ev.date)),
          irow('民國', Events.roc(p)),
          irow('農曆', Events.lunar(p) || '—'),
          irow('進度起始日', editing ? startBtn : ev.start ? Events.withWeek(ev.start) : '未設定')
        );
        if (!editing) info.append(el('p', 'tip', '點一下卡片即可修改'));

        const st = Events.status(ev, today), pr = Events.progress(ev, today), sub = Events.spanText(st);
        top.textContent = '';
        top.append(el('p', 'psentence', st.state === 'today' ? '就是今天'
          : '距今' + (st.state === 'future' ? '還有 ' : '已經過了 ') + comma(st.days) + '天' + (sub ? '，共' + sub : '')));
        if (pr && pr.invalid) top.append(el('p', 'pnote', '進度起始日晚於事件日期，無法顯示進度條'));
        else if (pr) top.append(progressBar(pr, st.state));
      }
      paint();
      return {
        refresh: paint,
        save() { ev.name = (ev.name || '').trim() || '未命名事件'; ev.note = note.value; saveEvents(); return true; }
      };
    });
  }

  /* ---- 主頁：清單 ---- */
  const eventsPage = $('#eventsPage');
  const leftBtn = el('button', 'textbtn'), rightBtn = el('button', 'textbtn'), evList = el('div', 'evlist');
  leftBtn.id = 'ev-left'; rightBtn.id = 'ev-right';
  const evBar = el('div', 'evbar'); evBar.append(leftBtn, rightBtn);
  eventsPage.append(evBar, evList);
  leftBtn.onclick = () => { selecting = !selecting; picked.clear(); renderEvents(); };
  rightBtn.onclick = () => { if (selecting) askDelete([...picked]); else openAdd(); };

  function askDelete(ids) {
    const one = ids.length === 1 ? events.find(e => e.id === ids[0]) : null;
    dialog(one ? '刪除「' + one.name + '」？' : '刪除所選的 ' + ids.length + ' 個事件？', '刪除後無法復原', '刪除', () => {
      events = events.filter(e => !ids.includes(e.id));
      picked.clear(); selecting = false; saveEvents(); renderEvents();
    });
  }

  function eventCard(ev, today) {
    const st = Events.status(ev, today), node = el('button', 'event ' + st.state);
    node.dataset.id = ev.id;
    node.classList.toggle('picked', picked.has(ev.id));
    if (selecting) node.append(el('span', 'tick'));
    const left = el('div', 'evleft'), right = el('div', 'evright'), top = el('div', 'evtop');
    left.append(el('b', 'evname', ev.name), el('span', 'evdate', Events.withWeek(ev.date)));
    if (st.state === 'today') top.append(el('b', 'evnum', '今天'));
    else top.append(el('span', 'evlabel', st.state === 'future' ? '還有' : '已經過'), el('b', 'evnum', comma(st.days)), el('span', 'evunit', '天'));
    right.append(top);
    const sub = Events.spanText(st);
    if (sub) right.append(el('div', 'evsub', sub));
    node.append(left, right);
    const toggle = () => { if (picked.has(ev.id)) picked.delete(ev.id); else picked.add(ev.id); renderEvents(); };
    pressable(node, () => selecting ? toggle() : openDetail(ev.id), () => selecting ? toggle() : askDelete([ev.id]));
    return node;
  }

  function renderEvents() {
    const today = todayText();
    if (!events.length) selecting = false;
    leftBtn.textContent = selecting ? '取消' : '－ 刪除';
    leftBtn.disabled = !selecting && !events.length;
    rightBtn.textContent = selecting ? '刪除' + (picked.size ? '（' + picked.size + '）' : '') : '＋ 新增';
    rightBtn.disabled = selecting && !picked.size;
    rightBtn.classList.toggle('danger', selecting);
    evList.textContent = '';
    if (!events.length) evList.append(el('p', 'none', '還沒有事件\n點右上角「＋ 新增」開始'));
    Events.sort(events).forEach(ev => evList.append(eventCard(ev, today)));
  }
  renderEvents();

  /* 跨日或從背景回到 App 時，重新計算天數 */
  let shownDay = todayText();
  const tick = () => {
    const t = todayText();
    if (t === shownDay) return;
    shownDay = t; renderEvents();
    if (currentOverlay && currentOverlay.refresh) currentOverlay.refresh();
  };
  setInterval(tick, 30000);
  document.addEventListener('visibilitychange', tick);

  pager.scrollLeft = 0;          // 開啟 App 預設為計算機
  renderCalc();
})();
