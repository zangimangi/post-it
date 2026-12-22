/* Post !t - side panel: list / search / filter / jump / archive */
(function () {
  'use strict';
  const C = window.PostItCommon;
  const S = window.PostItStore;
  const TYPE_LABEL = { memo: 'メモ', list: 'リスト', todo: 'TODO', quote: '引用' };
  let notes = [];

  const $ = (id) => document.getElementById(id);
  const listEl = $('list');

  function currentFilters() {
    return {
      query: $('search').value,
      status: $('f-status').value,
      type: $('f-type').value,
      tag: $('f-tag').value,
      site: $('f-site').value,
    };
  }

  function refreshFilterOptions() {
    const tags = new Set();
    const sites = new Set();
    for (const n of notes) {
      (n.tags || []).forEach((t) => tags.add(t));
      if (n.domain) sites.add(n.domain);
    }
    fillSelect($('f-tag'), [...tags].sort(), 'タグ：すべて');
    fillSelect($('f-site'), [...sites].sort(), 'サイト：すべて');
  }

  function fillSelect(sel, values, allLabel) {
    const cur = sel.value;
    sel.innerHTML = '';
    const o = document.createElement('option');
    o.value = '';
    o.textContent = allLabel;
    sel.appendChild(o);
    for (const v of values) {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      sel.appendChild(opt);
    }
    sel.value = values.includes(cur) ? cur : '';
  }

  function render() {
    refreshFilterOptions();
    const f = currentFilters();
    const filtered = notes.filter((n) => C.noteMatchesFilters(n, f));
    listEl.innerHTML = '';
    $('empty').hidden = filtered.length > 0;
    const groups = new Map();
    for (const n of filtered) {
      const key = n.scope === 'global' ? '全ページ共通（ピン留め）' : n.domain || '(不明)';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(n);
    }
    for (const [key, group] of groups) {
      const sec = document.createElement('section');
      sec.className = 'group';
      const h = document.createElement('h2');
      h.textContent = key;
      sec.appendChild(h);
      group.sort((a, b) => b.updatedAt - a.updatedAt);
      for (const n of group) sec.appendChild(card(n));
      listEl.appendChild(sec);
    }
  }

  function card(n) {
    const card = document.createElement('div');
    card.className = 'card';
    card.style.borderLeftColor = C.COLOR_HEX[n.color] || '#ccc';
    const main = document.createElement('div');
    main.className = 'main';
    const ttl = document.createElement('div');
    ttl.className = 'ttl';
    ttl.textContent = C.displayTitle(n);
    main.appendChild(ttl);
    const meta = document.createElement('div');
    meta.className = 'meta';
    let metaText = `${TYPE_LABEL[n.type] || n.type} ・ ${new Date(n.updatedAt).toLocaleString('ja-JP')}`;
    if (n.type === 'todo') {
      const p = C.todoProgress(n);
      metaText += ` ・ ${p.done}/${p.total}`;
    }
    if (n.scope !== 'global') metaText += `\n${n.sourceTitle || ''} ${n.url}`;
    if (n.anchorBroken) metaText += ' ・ アンカー切れ';
    meta.textContent = metaText;
    main.appendChild(meta);
    if (n.tags && n.tags.length) {
      const tags = document.createElement('div');
      tags.className = 'tags';
      tags.textContent = n.tags.map((t) => '#' + t).join(' ');
      main.appendChild(tags);
    }
    card.appendChild(main);
    const btn = document.createElement('button');
    btn.textContent = n.archived ? '復帰' : 'アーカイブ';
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      notes = await S.mutate((list) => S.patchNote(list, n.id, { archived: !n.archived }));
      render();
    });
    card.appendChild(btn);
    card.addEventListener('click', async () => {
      const url = n.scope === 'global' ? '' : n.url;
      if (!url) return;
      await chrome.runtime.sendMessage({ type: 'postit:jump', noteId: n.id, url });
    });
    return card;
  }

  for (const id of ['search', 'f-status', 'f-type', 'f-tag', 'f-site']) {
    $(id).addEventListener('input', render);
    $(id).addEventListener('change', render);
  }

  (async () => {
    notes = await S.loadNotes();
    render();
  })();
  S.onNotesChanged((newNotes) => {
    notes = newNotes || [];
    render();
  });
})();
