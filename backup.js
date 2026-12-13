/* 僅 PWA 版使用：資料備份（匯出）與還原（匯入）。不影響 Android 版。 */
(function () {
  'use strict';
  const APP = 'calcpunch-backup', KEEP = k => ['calc', 'events', 'history'].includes(k) || k.startsWith('punch.');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

  function collect() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (KEEP(k)) data[k] = localStorage.getItem(k); }
    return { app: APP, version: 1, exported: new Date().toISOString(), data };
  }
  const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()); };
  const count = (data, k) => { try { const v = JSON.parse(data[k]); return Array.isArray(v) ? v.length : 0; } catch (e) { return 0; } };

  /* 解析並檢查備份內容；回傳 {data} 或 {error} */
  function parse(text) {
    let o;
    try { o = JSON.parse(text.trim()); } catch (e) { return { error: '內容不是有效的備份（格式錯誤）' }; }
    if (!o || o.app !== APP || typeof o.data !== 'object' || o.data === null) return { error: '這不是本 App 的備份檔' };
    const data = {};
    for (const k of Object.keys(o.data)) {
      if (!KEEP(k) || typeof o.data[k] !== 'string') continue;
      try { JSON.parse(o.data[k]); } catch (e) { return { error: '備份內容已損毀' }; }
      data[k] = o.data[k];
    }
    if (!Object.keys(data).length) return { error: '備份裡沒有可還原的資料' };
    return { data };
  }

  let layer;
  function close() { if (layer) { layer.remove(); layer = null; } }
  function open() {
    close();
    layer = el('div', 'bk-layer');
    const box = el('div', 'bk-box'); layer.append(box);
    layer.addEventListener('click', e => { if (e.target === layer) close(); });
    document.body.append(layer);
    main(box);
  }
  function head(box, title) {
    box.textContent = '';
    const bar = el('div', 'bk-bar'); bar.append(el('b', '', title));
    const x = el('button', 'bk-x', '關閉'); x.onclick = close; bar.append(x); box.append(bar);
  }
  function main(box) {
    head(box, '備份與還原');
    const out = el('section'); out.append(el('h3', '', '匯出備份'));
    out.append(el('p', '', '包含計算機、歷史紀錄、刷卡設定與倒數日。建議定期備份，並傳到 LINE 或雲端保存。'));
    const msg = el('p', 'bk-msg');
    const share = el('button', 'bk-btn dark', '分享 / 儲存成檔案');
    share.onclick = async () => {
      const text = JSON.stringify(collect()), name = 'calcpunch-backup-' + stamp() + '.json';
      try {
        const file = new File([text], name, { type: 'application/json' });
        if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: '計算機備份' }); msg.textContent = '已開啟分享選單'; return; }
      } catch (e) { if (e && e.name === 'AbortError') return; }
      try {                                   // 不支援分享檔案時：下載
        const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
        const a = el('a'); a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000); msg.textContent = '已下載 ' + name;
      } catch (e) { msg.textContent = '無法儲存檔案，請改用「複製文字」'; }
    };
    const copy = el('button', 'bk-btn', '複製成文字');
    copy.onclick = async () => {
      const text = JSON.stringify(collect());
      try { await navigator.clipboard.writeText(text); msg.textContent = '已複製，可貼到備忘錄或 LINE 保存'; }
      catch (e) {
        const ta = el('textarea', 'bk-text'); ta.value = text; ta.readOnly = true; out.append(ta); ta.focus(); ta.select();
        msg.textContent = '請長按上方文字，選「全選」後拷貝';
      }
    };
    out.append(share, copy, msg);

    const inn = el('section'); inn.append(el('h3', '', '匯入還原'));
    inn.append(el('p', '', '還原會取代目前所有資料。'));
    const msg2 = el('p', 'bk-msg err');
    const file = el('input'); file.type = 'file'; file.accept = '.json,application/json,text/plain'; file.hidden = true;
    const pick = el('button', 'bk-btn dark', '選擇備份檔');
    pick.onclick = () => file.click();
    file.onchange = async () => { const f = file.files[0]; if (!f) return; try { review(box, await f.text()); } catch (e) { msg2.textContent = '無法讀取檔案'; } };
    const ta = el('textarea', 'bk-text'); ta.placeholder = '或把備份文字貼在這裡';
    const paste = el('button', 'bk-btn', '用貼上的文字還原');
    paste.onclick = () => { if (!ta.value.trim()) { msg2.textContent = '請先貼上備份文字'; return; } review(box, ta.value); };
    inn.append(pick, file, ta, paste, msg2);
    box.append(out, inn);
  }
  function review(box, text) {
    const r = parse(text);
    if (r.error) { main(box); box.querySelector('.bk-msg.err').textContent = r.error; return; }
    head(box, '確定還原？');
    const p = el('p', '', '備份內含：倒數日 ' + count(r.data, 'events') + ' 筆、歷史紀錄 ' + count(r.data, 'history') + ' 筆。還原後會取代目前所有資料，無法復原。');
    const ok = el('button', 'bk-btn danger', '還原');
    ok.onclick = () => {
      try {
        const old = []; for (let i = 0; i < localStorage.length; i++) if (KEEP(localStorage.key(i))) old.push(localStorage.key(i));
        old.forEach(k => localStorage.removeItem(k));
        Object.keys(r.data).forEach(k => localStorage.setItem(k, r.data[k]));
      } catch (e) { alert('還原失敗：' + e.message); return; }
      location.reload();
    };
    const no = el('button', 'bk-btn', '取消'); no.onclick = () => main(box);
    box.append(p, ok, no);
  }

  /* 標題列右側的備份按鈕 */
  const header = document.querySelector('header');
  const btn = el('button', 'bk-open'); btn.setAttribute('aria-label', '備份與還原');
  btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 4v10M8 10l4 4 4-4M5 15v4h14v-4"/></svg>';
  btn.onclick = open; header.append(btn);
  window.__backup = { collect, parse };
})();
