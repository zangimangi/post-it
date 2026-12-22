/* Post !t - content script: renders sticky notes in a Shadow DOM layer */
(function () {
  'use strict';
  if (window.__postitInit) return;
  window.__postitInit = true;
  const C = window.PostItCommon;
  const S = window.PostItStore;
  const A = window.PostItAnchor;
  if (!C || !S || !A) return;

  const pageUrl = location.href;
  let notes = [];
  let host = null, shadow = null, layer = null;
  const saveTimers = {};
  let hoverNote = false;
  let focusInNote = false;

  const ICONS = {
    minus: '<svg viewBox="0 0 12 12" fill="none"><path d="M2.5 6h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    plus: '<svg viewBox="0 0 12 12" fill="none"><path d="M6 2.5v7M2.5 6h7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    archive: '<svg viewBox="0 0 12 12" fill="none"><path d="M2 3h8M3 3v6a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1V3M4.8 5.8h2.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    x: '<svg viewBox="0 0 12 12" fill="none"><path d="M3.2 3.2l5.6 5.6M8.8 3.2L3.2 8.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
    copy: '<svg viewBox="0 0 12 12" fill="none"><rect x="4" y="4" width="6.5" height="6.5" rx="1.2" stroke="currentColor" stroke-width="1.2"/><path d="M8 4V3a1.5 1.5 0 0 0-1.5-1.5H3A1.5 1.5 0 0 0 1.5 3v3.5A1.5 1.5 0 0 0 3 8h1" stroke="currentColor" stroke-width="1.2"/></svg>',
  };

  /* ---------- styles ---------- */
  function buildStyle() {
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      .layer { position:absolute; left:0; top:0; width:100%; pointer-events:none;
        font-family:"Zen Kurenaido","Hiragino Maru Gothic ProN",sans-serif; }
      .note { position:absolute; pointer-events:auto; color:#2f2c24; display:flex; flex-direction:column;
        border-radius:1px;
        box-shadow:0 1px 2px rgba(74,60,20,.16), 3px 14px 24px rgba(74,60,20,.22), 0 4px 6px rgba(74,60,20,.10);
        transform:rotate(var(--rot,0deg)); }
      .note.editing { transform:rotate(0deg); }
      .note::before { content:""; position:absolute; top:0; left:0; right:0; height:22px;
        background:linear-gradient(180deg, rgba(0,0,0,.10), rgba(0,0,0,.045));
        border-bottom:1px solid rgba(255,255,255,.35); pointer-events:none; }
      .note::after { content:""; position:absolute; inset:0; pointer-events:none; opacity:.32; mix-blend-mode:multiply;
        background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='140' height='140'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3CfeColorMatrix values='0 0 0 0 0.55 0 0 0 0 0.5 0 0 0 0 0.42 0 0 0 0.05 0'/%3E%3C/filter%3E%3Crect width='140' height='140' filter='url(%23n)'/%3E%3C/svg%3E"); }
      .note .curl { position:absolute; right:0; bottom:0; width:30px; height:30px; z-index:3; pointer-events:none;
        background:linear-gradient(315deg, transparent 0%, transparent 46%, rgba(0,0,0,.14) 50%, rgba(255,255,255,.5) 56%, rgba(0,0,0,.04) 100%); }
      .c-yellow { background:linear-gradient(178deg,#f9e98a 0%,#f5da5f 58%,#eecf42 100%); }
      .c-pink   { background:linear-gradient(178deg,#ffd9e4 0%,#ffb7cd 58%,#f79fbc 100%); }
      .c-blue   { background:linear-gradient(178deg,#d6f0fd 0%,#b2e2fa 58%,#93d2f5 100%); }
      .c-green  { background:linear-gradient(178deg,#e8f9cf 0%,#cdf0a6 58%,#aede85 100%); }
      .c-orange { background:linear-gradient(178deg,#ffe7bd 0%,#ffd08d 58%,#ffb968 100%); }
      .head { display:flex; align-items:center; gap:6px; padding:5px 10px 1px; min-height:24px; cursor:grab; user-select:none; position:relative; z-index:2; }
      .head:active { cursor:grabbing; }
      .head .spacer { flex:1; }
      .head .mini-label { flex:1; font-size:14px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; letter-spacing:.01em; }
      .head .prog { font-size:12px; opacity:.65; flex:none; }
      .lights { display:flex; gap:7px; align-items:center; flex:none; }
      .tl { width:13px; height:13px; border-radius:50%; border:1px solid rgba(0,0,0,.20); padding:0; cursor:pointer; flex:none;
        box-shadow:inset 0 -2px 3px rgba(0,0,0,.16), inset 0 1px 1px rgba(255,255,255,.55), 0 1px 1px rgba(255,255,255,.35); }
      .tl-close { background:radial-gradient(circle at 36% 30%, #ff8a80, rgba(255,255,255,0) 58%), #ff5f57; }
      .tl-min { background:radial-gradient(circle at 36% 30%, #ffdf8e, rgba(255,255,255,0) 58%), #febc2e; }
      .tl-arc { background:radial-gradient(circle at 36% 30%, #8bf09a, rgba(255,255,255,0) 58%), #28c840; }
      .tl svg { width:8px; height:8px; display:block; margin:auto; color:rgba(60,20,0,.62); opacity:0; transition:opacity .12s; pointer-events:none; }
      .note:hover .tl svg, .note:focus-within .tl svg, .note.editing .tl svg { opacity:1; }
      .tl:active { filter:brightness(.92); }
      .body { padding:4px 14px 10px; overflow-y:auto; flex:1; font-size:var(--fs,15px); line-height:1.8; position:relative; z-index:2; }
      .body textarea { width:100%; box-sizing:border-box; border:none; background:transparent; resize:none;
        font:inherit; color:inherit; outline:none; min-height:70px; }
      .body textarea::placeholder, .additem::placeholder { color:rgba(47,44,36,.42); }
      .body blockquote { margin:4px 0 6px; padding:7px 11px; background:rgba(255,255,255,.38);
        border-left:3px solid rgba(47,44,36,.35); font-size:calc(var(--fs,15px) - 1px); line-height:1.7; white-space:pre-wrap; border-radius:0 3px 3px 0; }
      .body .src { font-size:11px; opacity:.6; word-break:break-all; line-height:1.5; margin-bottom:6px; }
      .items { list-style:none; margin:0; padding:0; }
      .items li { display:flex; align-items:center; gap:6px; margin:3px 0; }
      .items li .grip { flex:none; width:8px; height:17px; cursor:grab; opacity:.35;
        background-image:radial-gradient(circle, rgba(47,44,36,.55) 1.2px, transparent 1.4px); background-size:4px 4px; }
      .items li input[type="checkbox"] { width:15px; height:15px; accent-color:#6b6242; flex:none; cursor:pointer; }
      .items li input[type="text"] { flex:1; border:none; background:transparent; font:inherit; color:inherit;
        outline:none; border-bottom:1px dashed rgba(47,44,36,.16); min-width:0; }
      .items li input[type="text"]:focus { border-bottom-color:rgba(47,44,36,.4); }
      .items li.done input[type="text"] { text-decoration:line-through; opacity:.5; }
      .items li .del { border:none; background:transparent; cursor:pointer; color:rgba(47,44,36,.7); flex:none;
        width:19px; height:19px; border-radius:5px; padding:0; opacity:0; transition:opacity .15s, background .15s; }
      .items li:hover .del, .items li:focus-within .del { opacity:1; }
      .items li .del:hover { background:rgba(0,0,0,.09); }
      .items li .del svg { width:10px; height:10px; display:block; margin:auto; }
      .additem { width:100%; box-sizing:border-box; border:none; background:transparent; font:inherit; color:inherit;
        outline:none; opacity:.8; margin-top:5px; }
      .foot { display:flex; align-items:center; gap:5px; padding:4px 11px 11px; flex-wrap:wrap; position:relative; z-index:2;
        opacity:0; transition:opacity .18s; }
      .note:hover .foot, .note:focus-within .foot, .note.editing .foot { opacity:1; }
      .dot { width:15px !important; height:15px !important; border-radius:50% !important; border:1px solid rgba(0,0,0,.18) !important; padding:0; cursor:pointer; }
      .dot.sel { outline:2px solid rgba(47,44,36,.55); outline-offset:1px; }
      .fsbtn { border:1px solid rgba(47,44,36,.2); background:rgba(255,255,255,.4); color:#2f2c24; border-radius:5px;
        font-family:-apple-system,"Hiragino Kaku Gothic ProN",sans-serif; cursor:pointer; padding:2px 6px; line-height:1.3; }
      .fsbtn.small { font-size:10px; }
      .fsbtn.large { font-size:14px; }
      .fsbtn:disabled { opacity:.35; cursor:default; }
      .foot select { font-family:-apple-system,"Hiragino Kaku Gothic ProN",sans-serif; font-size:11px; max-width:88px;
        border:1px solid rgba(47,44,36,.2); border-radius:5px; background:rgba(255,255,255,.4); color:#2f2c24; padding:2px 3px; }
      .foot .tags { flex:1; min-width:70px; border:1px solid rgba(47,44,36,.12); background:rgba(255,255,255,.35);
        font-family:-apple-system,"Hiragino Kaku Gothic ProN",sans-serif; font-size:11px; padding:3px 6px; border-radius:5px; outline:none; }
      .badge { font-size:10px; background:rgba(178,60,40,.88); color:#fff; border-radius:3px; padding:1px 5px; flex:none; }
      .suggest { display:inline-flex; align-items:center; gap:5px; font-family:-apple-system,"Hiragino Kaku Gothic ProN",sans-serif;
        font-size:12px; background:rgba(255,255,255,.55); border-radius:999px; padding:4px 11px; cursor:pointer;
        border:1px solid rgba(47,44,36,.16); color:#2f2c24; margin-top:6px; transition:background .15s; }
      .suggest:hover { background:rgba(255,255,255,.85); }
      .suggest svg { width:11px; height:11px; }
      .resize { position:absolute; right:0; bottom:0; width:18px; height:18px; cursor:nwse-resize; z-index:4; }
      .flash { outline:3px solid rgba(230,80,50,.9); outline-offset:2px; }
    `;
    return style;
  }

  function init() {
    try {
      host = document.createElement('div');
      host.id = 'postit-host';
      host.style.cssText = 'position:absolute;left:0;top:0;width:100%;z-index:2147483000;pointer-events:none;';
      shadow = host.attachShadow({ mode: 'open' });
      try {
        const fontLink = document.createElement('link');
        fontLink.rel = 'stylesheet';
        fontLink.href = chrome.runtime.getURL('fonts/zen-kurenaido.css');
        shadow.appendChild(fontLink);
      } catch (e) { /* font is cosmetic; notes must render without it */ }
      shadow.appendChild(buildStyle());
      layer = document.createElement('div');
      layer.className = 'layer';
      shadow.appendChild(layer);
      document.documentElement.appendChild(host);
      sizeHost();
      window.addEventListener('resize', sizeHost);
      if (typeof ResizeObserver !== 'undefined' && document.body) {
        try { new ResizeObserver(() => sizeHost()).observe(document.body); } catch (e) {}
      }
    } catch (e) {
      // Never let a cosmetic/setup failure kill message handling below.
      console.warn('Post !t: layer setup failed', e);
    }
    try { installEventShield(); } catch (e) { /* shield is best-effort */ }
    refresh();
    checkPendingJump();
  }

  /* ---------- event shield: keep note input away from the host page ---------- */
  function installEventShield() {
    if (!shadow || !layer || !host) return;
    // Events born inside a note stay inside: stopPropagation (never
    // preventDefault, so in-note editing keys keep working) keeps them
    // from reaching the page's bubble-phase listeners ("/" search-focus
    // shortcuts, page search boxes, etc.).
    for (const type of ['keydown', 'keypress', 'keyup', 'wheel']) {
      layer.addEventListener(type, (e) => { e.stopPropagation(); }, false);
    }
    shadow.addEventListener('focusin', () => { focusInNote = true; });
    shadow.addEventListener('focusout', () => {
      setTimeout(() => { focusInNote = !!(shadow && shadow.activeElement); }, 0);
    });
    // Track "pointer is over a note" via composedPath (retargeting makes
    // the host the visible target for anything inside the shadow tree).
    document.addEventListener('pointermove', (e) => {
      try { hoverNote = !!(e.composedPath && e.composedPath().includes(host)); } catch (err) {}
    }, true);
    const fromNote = (e) => {
      try { return !!(e.composedPath && e.composedPath().includes(host)); } catch (err) { return false; }
    };
    // While the pointer hovers a note (or a note is being edited), keys
    // aimed at the page itself are stopped at window capture, before any
    // page handler can see them. Ctrl/Cmd combos are never swallowed.
    const blockKey = (e) => {
      if (C.shouldShieldKey({ hover: hoverNote, editing: focusInNote, fromNote: fromNote(e), ctrlKey: e.ctrlKey, metaKey: e.metaKey })) {
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    for (const type of ['keydown', 'keypress', 'keyup']) window.addEventListener(type, blockKey, true);
    window.addEventListener('wheel', (e) => {
      if (hoverNote && !fromNote(e)) e.stopPropagation();
    }, { capture: true, passive: true });
  }

  function sizeHost() {
    if (!host || !layer) return;
    try {
      const h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      host.style.height = h + 'px';
      layer.style.height = h + 'px';
    } catch (e) {}
  }

  function normalize(list) {
    // Stored notes are raw JSON; re-running them through createNote fills
    // defaults so a missing/older field can never crash rendering.
    return (Array.isArray(list) ? list : []).map((n) => C.createNote(n));
  }

  async function refresh() {
    try {
      notes = normalize(await S.loadNotes());
    } catch (e) {
      console.warn('Post !t: load failed', e);
    }
    render();
    restoreAnchors();
  }

  function visibleNotes() {
    return notes.filter((n) => !n.archived && C.scopeMatches(n, pageUrl));
  }

  function render(keepFocusId) {
    if (!layer || !shadow) return;
    try {
      const focusedId = keepFocusId || (shadow.activeElement && shadow.activeElement.closest('.note')?.dataset.id);
      layer.innerHTML = '';
      for (const note of visibleNotes()) layer.appendChild(noteEl(note));
      if (focusedId) {
        const elx = layer.querySelector(`.note[data-id="${CSS.escape(focusedId)}"]`);
        if (elx) elx.classList.add('editing');
      }
      sizeHost();
    } catch (e) {
      console.warn('Post !t: render failed', e);
    }
  }

  function save(note, immediate) {
    const apply = async () => {
      try {
        notes = normalize(await S.mutate((list) => S.upsertNote(list, note)));
      } catch (e) {
        console.warn('Post !t: save failed', e);
      }
    };
    if (immediate) return apply();
    clearTimeout(saveTimers[note.id]);
    saveTimers[note.id] = setTimeout(apply, 350);
  }

  async function persistNew(note) {
    // The note is already in the local list and rendered; storage is a
    // follow-up so a storage failure can never make a new note invisible.
    try {
      notes = normalize(await S.mutate((list) => S.upsertNote(list, note)));
    } catch (e) {
      console.warn('Post !t: persist failed', e);
    }
    render(note.id);
  }

  async function deleteNote(note) {
    try { A.clearHighlight(note.id); } catch (e) {}
    try {
      notes = normalize(await S.mutate((list) => S.removeNote(list, note.id)));
    } catch (e) {
      notes = notes.filter((n) => n.id !== note.id);
    }
    render();
  }

  async function archiveNote(note, flag) {
    note.archived = flag;
    if (flag) { try { A.clearHighlight(note.id); } catch (e) {} }
    await save(note, true);
    render();
    if (!flag) restoreAnchors();
  }

  /* ---------- note element ---------- */
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function iconBtn(icon, title) {
    const b = document.createElement('button');
    b.innerHTML = ICONS[icon];
    b.title = title;
    return b;
  }

  function noteEl(note) {
    const root = el('div', `note c-${note.color}`);
    root.dataset.id = note.id;
    root.style.left = note.x + 'px';
    root.style.top = note.y + 'px';
    root.style.width = note.w + 'px';
    if (!note.minimized) root.style.height = note.h + 'px';
    root.style.setProperty('--rot', (Number(note.rotation) || 0).toFixed(2) + 'deg');

    root.style.setProperty('--fs', C.normalizeFontSize(note.fontSize) + 'px');

    const head = el('div', 'head');
    // macOS-style traffic lights: red = close (delete), yellow = minimize
    // (doubles as restore while minimized), green = archive.
    const lights = el('div', 'lights');
    const btnDel = iconBtn('x', '閉じる（削除）');
    btnDel.className = 'tl tl-close';
    btnDel.addEventListener('click', (e) => { e.stopPropagation(); if (confirm('この付箋を削除しますか？')) deleteNote(note); });
    const btnMin = iconBtn(note.minimized ? 'plus' : 'minus', note.minimized ? '展開する' : '最小化');
    btnMin.className = 'tl tl-min';
    btnMin.addEventListener('click', (e) => { e.stopPropagation(); note.minimized = !note.minimized; save(note, true).then(() => render()); });
    const btnArc = iconBtn('archive', 'アーカイブ');
    btnArc.className = 'tl tl-arc';
    btnArc.addEventListener('click', (e) => { e.stopPropagation(); archiveNote(note, true); });
    lights.append(btnDel, btnMin, btnArc);
    head.appendChild(lights);
    if (note.minimized) {
      const lbl = el('span', 'mini-label', C.displayTitle(note));
      lbl.title = C.displayTitle(note);
      head.appendChild(lbl);
    } else {
      head.appendChild(el('span', 'spacer'));
    }
    if (note.type === 'todo') {
      const p = C.todoProgress(note);
      head.appendChild(el('span', 'prog', `${p.done}/${p.total}`));
    }
    if (note.anchorBroken) head.appendChild(el('span', 'badge', 'アンカー切れ'));
    head.addEventListener('pointerdown', (e) => startDrag(e, note, root));
    head.addEventListener('click', () => {
      if (note.anchor && !note.anchorBroken) { try { A.scrollToHighlight(note.id); } catch (err) {} }
    });
    root.appendChild(head);

    if (!note.minimized) {
      root.appendChild(bodyEl(note, root));
      root.appendChild(footEl(note, root));
      const rz = el('div', 'resize');
      rz.addEventListener('pointerdown', (e) => startResize(e, note, root));
      root.appendChild(rz);
    }
    root.appendChild(el('div', 'curl'));
    root.addEventListener('focusin', () => root.classList.add('editing'));
    root.addEventListener('focusout', () => root.classList.remove('editing'));
    return root;
  }

  function bodyEl(note, root) {
    const body = el('div', 'body');
    if (note.type === 'memo') {
      const ta = document.createElement('textarea');
      ta.value = note.body;
      ta.placeholder = 'メモを書く…';
      ta.style.height = Math.max(60, note.h - 130) + 'px';
      ta.addEventListener('input', () => { note.body = ta.value; save(note); });
      body.appendChild(ta);
    } else if (note.type === 'list' || note.type === 'todo') {
      const ul = el('ul', 'items');
      note.items.forEach((item, idx) => ul.appendChild(itemRow(note, item, idx, root)));
      const add = document.createElement('input');
      add.className = 'additem';
      add.placeholder = '項目を追加（Enter）';
      add.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && add.value.trim()) {
          note.items.push({ id: C.uid(), text: add.value.trim(), done: false });
          save(note, true).then(() => render(note.id));
        }
      });
      body.append(ul, add);
      const p = C.todoProgress(note);
      if (note.type === 'todo' && p.complete) {
        const sug = el('button', 'suggest', '全部完了！アーカイブする');
        sug.addEventListener('click', () => archiveNote(note, true));
        body.appendChild(sug);
      }
    } else if (note.type === 'quote') {
      const bq = el('blockquote', '', note.quoteText);
      body.appendChild(bq);
      const src = el('div', 'src', `${note.sourceTitle || ''} ${note.sourceUrl || ''}`);
      body.appendChild(src);
      const copy = el('button', 'suggest');
      copy.innerHTML = ICONS.copy + '<span>引用をコピー</span>';
      copy.addEventListener('click', async () => {
        const text = `「${note.quoteText}」\n出典：${note.sourceTitle || ''} ${note.sourceUrl || ''}`;
        try { await navigator.clipboard.writeText(text); copy.querySelector('span').textContent = 'コピーしました'; setTimeout(() => (copy.querySelector('span').textContent = '引用をコピー'), 1200); } catch (e) {}
      });
      body.appendChild(copy);
      const ta = document.createElement('textarea');
      ta.value = note.body;
      ta.placeholder = 'コメント…';
      ta.addEventListener('input', () => { note.body = ta.value; save(note); });
      body.appendChild(ta);
    }
    return body;
  }

  function itemRow(note, item, idx, root) {
    const li = el('li', item.done ? 'done' : '');
    li.draggable = true;
    li.appendChild(el('span', 'grip'));
    if (note.type === 'todo') {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!item.done;
      cb.addEventListener('change', () => { item.done = cb.checked; save(note, true).then(() => render(note.id)); });
      li.appendChild(cb);
    }
    const input = document.createElement('input');
    input.type = 'text';
    input.value = item.text;
    input.addEventListener('input', () => { item.text = input.value; save(note); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const add = root.querySelector('.additem'); if (add) add.focus(); }
    });
    li.appendChild(input);
    const del = iconBtn('x', '項目を削除');
    del.className = 'del';
    del.addEventListener('click', () => { note.items.splice(idx, 1); save(note, true).then(() => render(note.id)); });
    li.appendChild(del);
    li.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/plain', String(idx)); });
    li.addEventListener('dragover', (e) => e.preventDefault());
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      const from = Number(e.dataTransfer.getData('text/plain'));
      if (Number.isNaN(from) || from === idx) return;
      const [moved] = note.items.splice(from, 1);
      note.items.splice(idx, 0, moved);
      save(note, true).then(() => render(note.id));
    });
    return li;
  }

  function footEl(note) {
    const foot = el('div', 'foot');
    const fs = C.normalizeFontSize(note.fontSize);
    const btnSmaller = el('button', 'fsbtn small', 'A');
    btnSmaller.title = '文字を小さく';
    btnSmaller.disabled = fs <= C.FONT_SIZE_STEPS[0];
    btnSmaller.addEventListener('click', () => {
      note.fontSize = C.stepFontSize(note.fontSize, -1);
      save(note, true).then(() => render(note.id));
    });
    const btnLarger = el('button', 'fsbtn large', 'A');
    btnLarger.title = '文字を大きく';
    btnLarger.disabled = fs >= C.FONT_SIZE_STEPS[C.FONT_SIZE_STEPS.length - 1];
    btnLarger.addEventListener('click', () => {
      note.fontSize = C.stepFontSize(note.fontSize, 1);
      save(note, true).then(() => render(note.id));
    });
    foot.append(btnSmaller, btnLarger);
    for (const color of C.COLORS) {
      const d = el('button', 'dot' + (note.color === color ? ' sel' : ''));
      d.style.background = C.COLOR_HEX[color];
      d.title = color;
      d.addEventListener('click', () => {
        note.color = color;
        save(note, true).then(() => { render(note.id); restoreAnchors(); });
      });
      foot.appendChild(d);
    }
    const scope = document.createElement('select');
    for (const [v, label] of [['url', 'このURL'], ['domain', 'ドメイン'], ['global', '全ページ']]) {
      const o = document.createElement('option');
      o.value = v; o.textContent = label;
      scope.appendChild(o);
    }
    scope.value = note.scope;
    scope.addEventListener('change', () => { note.scope = scope.value; save(note, true).then(() => render()); });
    foot.appendChild(scope);
    const tags = document.createElement('input');
    tags.className = 'tags';
    tags.placeholder = 'タグ（カンマ区切り）';
    tags.value = (note.tags || []).join(', ');
    tags.addEventListener('change', () => {
      note.tags = tags.value.split(',').map((t) => t.trim()).filter(Boolean);
      save(note, true);
    });
    foot.appendChild(tags);
    return foot;
  }

  /* ---------- drag / resize ---------- */
  function startDrag(e, note, root) {
    if (e.target.tagName === 'BUTTON' || e.target.closest('button')) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, ox = note.x, oy = note.y;
    const move = (ev) => {
      note.x = Math.max(0, ox + ev.clientX - sx);
      note.y = Math.max(0, oy + ev.clientY - sy);
      root.style.left = note.x + 'px';
      root.style.top = note.y + 'px';
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      save(note, true);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startResize(e, note, root) {
    e.preventDefault();
    e.stopPropagation();
    const sx = e.clientX, sy = e.clientY, ow = note.w, oh = note.h;
    const move = (ev) => {
      note.w = Math.max(170, ow + ev.clientX - sx);
      note.h = Math.max(120, oh + ev.clientY - sy);
      root.style.width = note.w + 'px';
      root.style.height = note.h + 'px';
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      save(note, true).then(() => render(note.id));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /* ---------- anchors ---------- */
  function restoreAnchors() {
    for (const note of visibleNotes()) {
      if (!note.anchor) continue;
      try {
        const ok = A.highlight(note.anchor, C.COLOR_HEX[note.color], note.id);
        if (!ok && !note.anchorBroken) {
          note.anchorBroken = true;
          save(note, true).then(() => render());
        } else if (ok && note.anchorBroken) {
          note.anchorBroken = false;
          save(note, true).then(() => render());
        }
      } catch (e) {
        // A failed highlight must not stop other notes from rendering.
      }
    }
  }

  function jumpTo(noteId) {
    const note = notes.find((n) => n.id === noteId);
    if (!note || !layer) return;
    try {
      if (note.anchor && !note.anchorBroken && A.scrollToHighlight(noteId)) return;
    } catch (e) {}
    const elx = layer.querySelector(`.note[data-id="${CSS.escape(noteId)}"]`);
    if (elx) {
      elx.scrollIntoView({ behavior: 'smooth', block: 'center' });
      elx.classList.add('flash');
      setTimeout(() => elx.classList.remove('flash'), 1600);
    }
  }

  async function checkPendingJump() {
    try {
      const data = await chrome.storage.local.get('postit.pendingJump');
      const pj = data['postit.pendingJump'];
      if (pj && pj.url === pageUrl.split('#')[0]) {
        await chrome.storage.local.remove('postit.pendingJump');
        setTimeout(() => jumpTo(pj.noteId), 400);
      }
    } catch (e) {}
  }

  /* ---------- creation ---------- */
  async function createPlain(noteType) {
    const y = window.scrollY + Math.round(window.innerHeight * 0.25);
    const x = window.scrollX + Math.round(window.innerWidth * 0.35);
    const note = C.createNote({
      type: noteType, url: C.normalizeUrl(pageUrl), domain: C.domainOf(pageUrl),
      scope: 'url', x, y,
      items: noteType === 'list' || noteType === 'todo' ? [{ id: C.uid(), text: '', done: false }] : [],
    });
    notes = notes.concat(note);
    render(note.id); // draw first, persist second
    await persistNew(note);
  }

  async function createAnchored(noteType) {
    let cap = null;
    try { cap = A.captureSelection(); } catch (e) {}
    if (!cap) return createPlain(noteType);
    const note = C.createNote({
      type: noteType,
      url: C.normalizeUrl(pageUrl), domain: C.domainOf(pageUrl), scope: 'url',
      x: Math.max(0, Math.round(cap.rect.left + window.scrollX)),
      y: Math.round(cap.rect.bottom + window.scrollY + 10),
      anchor: cap.anchor,
      quoteText: noteType === 'quote' ? cap.anchor.text : '',
      sourceTitle: noteType === 'quote' ? document.title : '',
      sourceUrl: noteType === 'quote' ? pageUrl : '',
      body: noteType === 'memo' ? cap.anchor.text : '',
      items: noteType === 'list' || noteType === 'todo' ? [{ id: C.uid(), text: cap.anchor.text, done: false }] : [],
    });
    notes = notes.concat(note);
    render(note.id); // draw first, persist second
    try { A.highlight(note.anchor, C.COLOR_HEX[note.color], note.id); } catch (e) {}
    await persistNew(note);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return;
    if (msg.type === 'postit:create-plain') createPlain(msg.noteType || 'memo');
    else if (msg.type === 'postit:create-anchored') createAnchored(msg.noteType || 'memo');
    else if (msg.type === 'postit:jump-to') jumpTo(msg.noteId);
  });

  S.onNotesChanged((newNotes) => {
    notes = normalize(newNotes || []);
    if (!shadow) return;
    const ae = shadow.activeElement;
    if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT')) return; // don't clobber editing
    render();
  });

  if (document.body) init();
  else window.addEventListener('DOMContentLoaded', init);
})();
