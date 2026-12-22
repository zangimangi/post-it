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

  // Glyphs are drawn slightly uneven (offset endpoints, wobbling strokes)
  // so they read as ink/pencil marks printed on the paper rather than
  // crisp UI line icons.
  const ICONS = {
    minus: '<svg viewBox="0 0 12 12" fill="none"><path d="M2.6 6.1c2.3-.2 4.6-.1 6.9-.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    plus: '<svg viewBox="0 0 12 12" fill="none"><path d="M6.1 2.6c-.2 2.3-.1 4.6-.2 6.9M2.6 6.1c2.3-.2 4.6-.1 6.9-.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    archive: '<svg viewBox="0 0 12 12" fill="none"><path d="M2.1 3.1c2.6-.2 5.2-.1 7.8-.2M3.1 3c.1 2 0 3.9.1 5.9a1 1 0 0 0 1 1h3.7a1 1 0 0 0 1-1c.1-2 0-3.9.1-5.9M4.9 5.9c.8-.1 1.6 0 2.4-.1" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    x: '<svg viewBox="0 0 12 12" fill="none"><path d="M3.3 3.1c1.8 1.9 3.6 3.7 5.4 5.5M8.7 3.3C6.9 5.1 5.1 6.9 3.2 8.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
    copy: '<svg viewBox="0 0 12 12" fill="none"><path d="M4.2 4.1c2-.2 4-.1 6.1-.2.1 2.2.1 4.3.2 6.5-2.2.1-4.3.1-6.5.1C4 8.3 4.1 6.2 4.2 4.1Z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><path d="M8.1 4c0-.4 0-.7-.1-1.1a1.4 1.4 0 0 0-1.4-1.3c-1.2.1-2.4 0-3.6.1a1.4 1.4 0 0 0-1.3 1.5c.1 1.1 0 2.2.1 3.3A1.4 1.4 0 0 0 3.2 7.9c.3 0 .6 0 .9-.1" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>',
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
      /* Traffic lights restyled as matte ink dots pressed into the paper:
         no plastic specular highlight; a printed ring, a soft contact
         shadow and the same paper grain as the note itself. */
      .tl { width:13px; height:13px; border-radius:50%; border:1px solid rgba(43,26,14,.30); padding:0; cursor:pointer; flex:none; position:relative;
        box-shadow:inset 0 0 2px rgba(43,26,14,.22), inset 0 -1px 1px rgba(43,26,14,.18), inset 0 1px 1px rgba(255,255,255,.18), 0 1px 1px rgba(74,60,20,.22); }
      .tl::after { content:""; position:absolute; inset:0; border-radius:50%; pointer-events:none; opacity:.28; mix-blend-mode:multiply;
        background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2'/%3E%3CfeColorMatrix values='0 0 0 0 0.45 0 0 0 0 0.38 0 0 0 0 0.3 0 0 0 0.06 0'/%3E%3C/filter%3E%3Crect width='60' height='60' filter='url(%23n)'/%3E%3C/svg%3E"); }
      .tl-close { background:radial-gradient(circle at 50% 40%, #ee8a7c 0%, #da5847 62%, #c64536 100%); }
      .tl-min { background:radial-gradient(circle at 50% 40%, #f6d06e 0%, #eab93c 62%, #dca82b 100%); }
      .tl-arc { background:radial-gradient(circle at 50% 40%, #93d698 0%, #5cb464 62%, #4ba555 100%); }
      .tl svg { width:8px; height:8px; display:block; margin:auto; color:rgba(43,26,14,.58); opacity:0; transition:opacity .12s; pointer-events:none; position:relative; z-index:1; }
      .note:hover .tl svg, .note:focus-within .tl svg, .note.editing .tl svg { opacity:1; }
      .tl:active { transform:translateY(.5px); box-shadow:inset 0 1px 3px rgba(43,26,14,.30), 0 0 0 rgba(0,0,0,0); }
      /* Real pushpin stuck through the top of a pinned (global) note:
         translucent plastic head, steel needle, soft shadow on the paper. */
      .pin { position:absolute; top:-9px; left:50%; width:30px; height:34px; margin-left:-15px; transform:rotate(-7deg);
        background:none; border:none; padding:0; cursor:pointer; z-index:6; }
      .pin-shadow { position:absolute; left:16px; bottom:3px; width:16px; height:5px; border-radius:50%;
        background:radial-gradient(ellipse at center, rgba(60,45,10,.38), rgba(60,45,10,0) 68%); transform:rotate(-5deg); }
      .pin-needle { position:absolute; left:50%; top:13px; width:9px; height:12px; margin-left:-4.5px;
        background:linear-gradient(90deg, #878d91 0%, #dfe3e5 42%, #f4f6f7 55%, #767c80 100%);
        clip-path:polygon(0 0, 100% 0, 60% 100%, 40% 100%); }
      .pin-needle::after { content:""; position:absolute; left:0; right:0; top:0; height:2px; background:rgba(70,40,20,.28); }
      .pin-head { position:absolute; left:50%; top:0; width:18px; height:15px; margin-left:-9px;
        border-radius:48% 52% 40% 44% / 72% 74% 30% 28%;
        background:radial-gradient(circle at 34% 24%, #ffb3a6 0%, #f0684f 38%, #d63f2b 72%, #b02e1e 100%);
        box-shadow:inset 0 -3px 4px rgba(96,12,0,.38), inset 0 2px 2px rgba(255,255,255,.5), inset -2px 0 3px rgba(96,12,0,.22), 0 1px 1px rgba(74,60,20,.28); }
      .pin-head::after { content:""; position:absolute; left:50%; bottom:-3px; width:10px; height:4px; margin-left:-5px;
        border-radius:0 0 45% 45%; background:linear-gradient(180deg, #c23a28, #a02c1d);
        box-shadow:inset 0 -1px 1px rgba(96,12,0,.4); }
      .pin:active .pin-head { transform:translateY(.5px); }
      .body { padding:4px 14px 10px; overflow-y:auto; flex:1; font-size:var(--fs,15px); line-height:1.8; position:relative; z-index:2; }
      .body textarea { width:100%; box-sizing:border-box; border:none; background:transparent; resize:none;
        font:inherit; color:inherit; outline:none; min-height:70px; }
      .body textarea::placeholder, .additem::placeholder { color:rgba(47,44,36,.42); }
      .body blockquote { margin:11px 0 6px; padding:8px 11px 7px; background:rgba(255,255,255,.34); position:relative;
        border-left:3px double rgba(47,44,36,.42); font-size:calc(var(--fs,15px) - 1px); line-height:1.7; white-space:pre-wrap; border-radius:0 3px 3px 0;
        box-shadow:0 1px 2px rgba(74,60,20,.10); }
      /* a strip of translucent tape holding the quote clipping down */
      .body blockquote::before { content:""; position:absolute; top:-8px; left:50%; width:66px; height:15px;
        transform:translateX(-50%) rotate(-2.5deg);
        background:linear-gradient(100deg, rgba(255,255,255,.55) 0%, rgba(255,255,255,.30) 42%, rgba(252,250,235,.48) 78%, rgba(255,255,255,.38) 100%);
        box-shadow:0 1px 2px rgba(74,60,20,.14); opacity:.85; }
      .body .src { font-size:11px; opacity:.6; word-break:break-all; line-height:1.5; margin-bottom:6px; }
      .items { list-style:none; margin:0; padding:0; }
      .items li { display:flex; align-items:center; gap:6px; margin:3px 0; }
      .items li .grip { flex:none; width:8px; height:17px; cursor:grab; opacity:.5;
        background-image:radial-gradient(circle at 2px 2px, rgba(255,255,255,.4) 1px, transparent 1.4px), radial-gradient(circle, rgba(47,44,36,.45) 1.2px, transparent 1.5px);
        background-size:4px 4px; background-position:0 1px, 0 0; }
      /* list bullet: a slightly irregular marker-pen dot */
      .items li .marker { flex:none; width:7px; height:7px; margin:0 1px; border-radius:54% 46% 55% 45% / 48% 55% 45% 52%;
        background:radial-gradient(circle at 38% 34%, rgba(47,44,36,.9), rgba(47,44,36,.62) 72%); transform:rotate(-5deg);
        box-shadow:inset 0 0 1px rgba(0,0,0,.3); }
      /* TODO box: a hand-drawn pencil square; the check is a rough ink stroke */
      .items li input[type="checkbox"] { appearance:none; -webkit-appearance:none; width:16px; height:16px; flex:none; cursor:pointer; margin:0;
        border:1.8px solid rgba(47,44,36,.55); border-radius:3px 5px 3px 6px / 5px 3px 6px 3px;
        background:rgba(255,255,255,.22); box-shadow:inset 0 0 2px rgba(74,60,20,.12); }
      .items li input[type="checkbox"]:checked { background-color:rgba(255,255,255,.3);
        background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 13 13'%3E%3Cpath d='M1.9 7.4c1.1 1.2 2.2 2.3 3.3 3.4C7.1 8.3 9.2 5.4 11.3 2.7' fill='none' stroke='%233d382a' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
        background-repeat:no-repeat; background-position:center; background-size:12px 12px; }
      .items li input[type="checkbox"]:focus-visible { outline:1.5px dashed rgba(47,44,36,.5); outline-offset:1px; }
      .items li input[type="text"] { flex:1; border:none; background:transparent; font:inherit; color:inherit;
        outline:none; border-bottom:1px dashed rgba(47,44,36,.16); min-width:0; }
      .items li input[type="text"]:focus { border-bottom-color:rgba(47,44,36,.4); }
      .items li.done input[type="text"] { text-decoration:line-through; opacity:.5; }
      .items li .del { border:none; background:transparent; cursor:pointer; color:rgba(47,44,36,.66); flex:none;
        width:19px; height:19px; border-radius:50%; padding:0; opacity:0; transition:opacity .15s, background .15s; }
      .items li:hover .del, .items li:focus-within .del { opacity:1; }
      .items li .del:hover { background:radial-gradient(circle, rgba(60,48,16,.14) 0%, rgba(60,48,16,.06) 55%, transparent 72%); }
      .items li .del svg { width:10px; height:10px; display:block; margin:auto; }
      .additem { width:100%; box-sizing:border-box; border:none; background:transparent; font:inherit; color:inherit;
        outline:none; opacity:.8; margin-top:5px; }
      .foot { display:flex; align-items:center; gap:5px; padding:4px 11px 11px; flex-wrap:wrap; position:relative; z-index:2;
        opacity:0; transition:opacity .18s; }
      .note:hover .foot, .note:focus-within .foot, .note.editing .foot { opacity:1; }
      /* Colour choices are chips torn from the other sticky-note colours:
         same paper gradients as the notes, a tiny contact shadow and a
         slight rotation each. The selected chip gets a pencil circle. */
      .dot { width:16px !important; height:16px !important; border-radius:2px 3px 2px 4px / 3px 2px 4px 2px !important;
        border:1px solid rgba(74,60,20,.25) !important; padding:0; cursor:pointer; position:relative; flex:none;
        box-shadow:0 1px 2px rgba(74,60,20,.35), inset 0 1px 1px rgba(255,255,255,.35), inset 0 -1px 2px rgba(74,60,20,.14); }
      .dot.sw-yellow { background:linear-gradient(178deg,#f9e98a,#eecf42); transform:rotate(-3deg); }
      .dot.sw-pink { background:linear-gradient(178deg,#ffd9e4,#f79fbc); transform:rotate(2deg); }
      .dot.sw-blue { background:linear-gradient(178deg,#d6f0fd,#93d2f5); transform:rotate(-2deg); }
      .dot.sw-green { background:linear-gradient(178deg,#e8f9cf,#aede85); transform:rotate(3deg); }
      .dot.sw-orange { background:linear-gradient(178deg,#ffe7bd,#ffb968); transform:rotate(-1deg); }
      .dot.sel::after { content:""; position:absolute; inset:-4.5px; pointer-events:none;
        border:1.6px solid rgba(47,44,36,.62); border-radius:54% 46% 56% 44% / 47% 56% 44% 53%; transform:rotate(-2deg); }
      /* Font-size A-/A+ as pencil letters written on the paper */
      .fsbtn { border:none; background:transparent; color:rgba(47,44,36,.78); cursor:pointer; padding:1px 5px 2px; line-height:1.25;
        font-family:inherit; text-shadow:0 0 .5px rgba(47,44,36,.35); border-radius:48% 52% 55% 45% / 55% 48% 52% 45%; }
      .fsbtn.small { font-size:11px; }
      .fsbtn.large { font-size:16px; }
      .fsbtn:not(:disabled):hover { background:radial-gradient(circle, rgba(255,255,255,.5) 0%, rgba(255,255,255,.18) 60%, transparent 75%);
        box-shadow:inset 0 0 0 1.4px rgba(47,44,36,.35); }
      .fsbtn:disabled { opacity:.3; cursor:default; }
      /* Scope and tags sit on a faint ruled pencil line, not in UI boxes */
      .foot select { font-family:inherit; font-size:12px; max-width:92px; color:#2f2c24; padding:2px 2px 3px;
        border:none; border-bottom:1.5px dashed rgba(47,44,36,.32); border-radius:0; background:transparent; cursor:pointer; }
      .foot .tags { flex:1; min-width:70px; border:none; border-bottom:1.5px dashed rgba(47,44,36,.25); background:transparent;
        font-family:inherit; font-size:12px; color:inherit; padding:2px 4px 3px; border-radius:0; outline:none; }
      .foot .tags:focus, .foot select:focus { border-bottom:1.5px solid rgba(47,44,36,.5); }
      /* "anchor broken" as a small red-ink stamp */
      .badge { font-size:10px; font-weight:700; letter-spacing:.05em; color:rgba(172,52,32,.85); background:rgba(255,255,255,.14);
        border:1.6px solid rgba(172,52,32,.62); border-radius:3px 4px 3px 4px; padding:1px 6px 2px; flex:none; transform:rotate(-3deg);
        box-shadow:inset 0 0 3px rgba(172,52,32,.18); text-shadow:0 0 .6px rgba(172,52,32,.3); }
      /* Action pills as hand-circled pencil annotations */
      .suggest { display:inline-flex; align-items:center; gap:5px; font-family:inherit;
        font-size:13px; background:rgba(255,255,255,.22); padding:3px 13px 4px; cursor:pointer;
        border:1.6px solid rgba(47,44,36,.48); border-radius:255px 15px 225px 15px / 15px 225px 15px 255px;
        color:#2f2c24; margin-top:6px; transition:background .15s; }
      .suggest:hover { background:rgba(255,255,255,.5); }
      .suggest svg { width:11px; height:11px; }
      .resize { position:absolute; right:0; bottom:0; width:18px; height:18px; cursor:nwse-resize; z-index:4; }
      .resize::after { content:""; position:absolute; right:2px; bottom:2px; width:11px; height:11px; opacity:0; transition:opacity .15s;
        clip-path:polygon(100% 0, 100% 100%, 0 100%);
        background:repeating-linear-gradient(315deg, transparent 0 2.6px, rgba(47,44,36,.4) 2.6px 4px, transparent 4px 6.2px); }
      .note:hover .resize::after { opacity:.55; }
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
    if (note.scope === 'global') {
      // A pinned (all-pages) note gets a real pushpin stuck through its
      // top edge; clicking the pin unpins it back to its own page.
      const pin = document.createElement('button');
      pin.className = 'pin';
      pin.title = 'ピン留め中（クリックで解除）';
      pin.append(el('span', 'pin-shadow'), el('span', 'pin-needle'), el('span', 'pin-head'));
      pin.addEventListener('pointerdown', (e) => e.stopPropagation());
      pin.addEventListener('click', (e) => { e.stopPropagation(); note.scope = 'url'; save(note, true).then(() => render()); });
      root.appendChild(pin);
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
    if (note.type === 'list') li.appendChild(el('span', 'marker'));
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
      const d = el('button', 'dot sw-' + color + (note.color === color ? ' sel' : ''));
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
