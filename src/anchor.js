/* Post !t - DOM anchor capture / re-find / highlight.
   Pure string logic lives in common.js; this file maps it onto live DOM text nodes. */
(function (root) {
  'use strict';

  const HL_CLASS = 'postit-hl';

  function blockAncestor(node) {
    let el = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (el && el !== document.body) {
      const d = getComputedStyle(el).display;
      if (d === 'block' || d === 'list-item' || d === 'table-cell' || /^(P|DIV|LI|ARTICLE|SECTION|TD|H[1-6]|BLOCKQUOTE)$/.test(el.tagName)) return el;
      el = el.parentElement;
    }
    return document.body;
  }

  /** Capture an anchor from the current selection. Returns {anchor, rect} or null. */
  function captureSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
    const text = sel.toString();
    if (!text.trim()) return null;
    const range = sel.getRangeAt(0);
    const block = blockAncestor(range.startContainer);
    const blockText = block ? block.innerText || block.textContent || '' : '';
    let anchor = null;
    const idx = blockText.indexOf(text);
    if (idx >= 0 && root.PostItCommon) {
      anchor = root.PostItCommon.buildAnchor(blockText, idx, idx + text.length, 40);
    }
    if (!anchor) anchor = { text, prefix: '', suffix: '' };
    const rect = range.getBoundingClientRect();
    return { anchor, rect };
  }

  /** Concatenate all visible text nodes (excluding our own host) with a position map. */
  function buildTextMap() {
    const host = document.getElementById('postit-host');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (host && host.contains(node)) return NodeFilter.FILTER_REJECT;
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const p = node.parentElement;
        if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let full = '';
    const map = []; // {node, start, end}
    let node;
    while ((node = walker.nextNode())) {
      const start = full.length;
      full += node.nodeValue;
      map.push({ node, start, end: full.length });
    }
    return { full, map };
  }

  function scoreOccurrence(full, i, text, prefix, suffix) {
    let score = 0;
    if (prefix) {
      const before = full.slice(Math.max(0, i - prefix.length), i);
      if (before === prefix) score += 2;
      else if (before.length > 4 && prefix.endsWith(before)) score += 1;
    }
    if (suffix) {
      const after = full.slice(i + text.length, i + text.length + suffix.length);
      if (after === suffix) score += 2;
      else if (after.length > 4 && suffix.startsWith(after)) score += 1;
    }
    return score;
  }

  /** Find {start,end} char offsets of anchor in the text map, or null. */
  function findOffsets(full, anchor) {
    if (!anchor || !anchor.text) return null;
    const occ = [];
    let from = 0;
    for (;;) {
      const i = full.indexOf(anchor.text, from);
      if (i < 0) break;
      occ.push(i);
      from = i + 1;
      if (occ.length > 500) break;
    }
    if (!occ.length) return null;
    let best = occ[0];
    let bestScore = -1;
    for (const i of occ) {
      const s = scoreOccurrence(full, i, anchor.text, anchor.prefix, anchor.suffix);
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    }
    return { start: best, end: best + anchor.text.length };
  }

  function rangeFromOffsets(map, start, end) {
    let startNode = null, startOff = 0, endNode = null, endOff = 0;
    for (const seg of map) {
      if (startNode === null && start >= seg.start && start < seg.end) {
        startNode = seg.node;
        startOff = start - seg.start;
      }
      if (end > seg.start && end <= seg.end) {
        endNode = seg.node;
        endOff = end - seg.start;
        break;
      }
    }
    if (!startNode || !endNode) return null;
    const range = document.createRange();
    try {
      range.setStart(startNode, startOff);
      range.setEnd(endNode, endOff);
    } catch (e) {
      return null;
    }
    return range;
  }

  /** Wrap the anchor range in highlight spans. Returns true on success. */
  function highlight(anchor, colorHex, noteId) {
    clearHighlight(noteId);
    const { full, map } = buildTextMap();
    const off = findOffsets(full, anchor);
    if (!off) return false;
    // Collect intersecting text node segments first (DOM changes invalidate offsets).
    const segments = map.filter((s) => s.end > off.start && s.start < off.end);
    let ok = false;
    for (const seg of segments) {
      const s = Math.max(off.start, seg.start) - seg.start;
      const e = Math.min(off.end, seg.end) - seg.start;
      if (e <= s) continue;
      const r = document.createRange();
      try {
        r.setStart(seg.node, s);
        r.setEnd(seg.node, e);
        const span = document.createElement('span');
        span.className = HL_CLASS;
        span.dataset.noteId = noteId;
        span.style.background = colorHex;
        span.style.borderRadius = '2px';
        r.surroundContents(span);
        ok = true;
      } catch (err) {
        /* skip segment that cannot be wrapped */
      }
    }
    return ok;
  }

  function clearHighlight(noteId) {
    document.querySelectorAll(`.${HL_CLASS}[data-note-id="${CSS.escape(noteId)}"]`).forEach((span) => {
      const parent = span.parentNode;
      if (!parent) return;
      while (span.firstChild) parent.insertBefore(span.firstChild, span);
      parent.removeChild(span);
      parent.normalize();
    });
  }

  function scrollToHighlight(noteId) {
    const el = document.querySelector(`.${HL_CLASS}[data-note-id="${CSS.escape(noteId)}"]`);
    if (!el) return false;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.style.transition = 'background 0.3s';
    const orig = el.style.background;
    let n = 0;
    const iv = setInterval(() => {
      el.style.background = n % 2 === 0 ? '#ff5f45' : orig;
      if (++n > 5) {
        el.style.background = orig;
        clearInterval(iv);
      }
    }, 280);
    return true;
  }

  root.PostItAnchor = { captureSelection, highlight, clearHighlight, scrollToHighlight, buildTextMap, findOffsets };
})(typeof self !== 'undefined' ? self : globalThis);
