/* Post !t - shared pure logic (browser global + Node module for tests) */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PostItCommon = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const COLORS = ['yellow', 'pink', 'blue', 'green', 'orange'];
  const TYPES = ['memo', 'list', 'todo', 'quote'];
  const SCOPES = ['url', 'domain', 'global'];

  const COLOR_HEX = {
    yellow: '#f5da5f',
    pink: '#ffb7cd',
    blue: '#b2e2fa',
    green: '#cdf0a6',
    orange: '#ffd08d',
  };

  const FONT_SIZE_STEPS = [13, 15, 17, 19, 21];
  const DEFAULT_FONT_SIZE = 15;

  /** Snap any value to the nearest supported font-size step (px). */
  function normalizeFontSize(v) {
    if (!Number.isFinite(v)) return DEFAULT_FONT_SIZE;
    let best = FONT_SIZE_STEPS[0];
    for (const s of FONT_SIZE_STEPS) {
      if (Math.abs(s - v) < Math.abs(best - v)) best = s;
    }
    return best;
  }

  /** Move one step up/down the font-size scale, clamped at both ends. */
  function stepFontSize(current, delta) {
    const i = FONT_SIZE_STEPS.indexOf(normalizeFontSize(current));
    const j = Math.min(FONT_SIZE_STEPS.length - 1, Math.max(0, i + (delta > 0 ? 1 : -1)));
    return FONT_SIZE_STEPS[j];
  }

  /**
   * Should a keyboard event that did NOT originate inside a note be kept
   * away from the host page? True while the pointer hovers a note or a
   * note has focus, except for browser/OS combos (Ctrl/Cmd+...) which
   * must never be swallowed.
   */
  function shouldShieldKey(opts) {
    const o = opts || {};
    if (o.fromNote) return false;
    if (o.ctrlKey || o.metaKey) return false;
    return !!(o.hover || o.editing);
  }

  function uid() {
    return 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  }

  function normalizeUrl(url) {
    try {
      const u = new URL(url);
      u.hash = '';
      return u.toString();
    } catch (e) {
      return String(url || '');
    }
  }

  function domainOf(url) {
    try {
      return new URL(url).hostname;
    } catch (e) {
      return '';
    }
  }

  function createNote(partial) {
    const p = partial || {};
    const now = Date.now();
    const note = {
      id: p.id || uid(),
      type: TYPES.includes(p.type) ? p.type : 'memo',
      title: typeof p.title === 'string' ? p.title : '',
      body: typeof p.body === 'string' ? p.body : '',
      items: Array.isArray(p.items)
        ? p.items
            .filter((it) => it && typeof it.text === 'string')
            .map((it) => ({ id: it.id || uid(), text: it.text, done: !!it.done }))
        : [],
      quoteText: typeof p.quoteText === 'string' ? p.quoteText : '',
      sourceTitle: typeof p.sourceTitle === 'string' ? p.sourceTitle : '',
      sourceUrl: typeof p.sourceUrl === 'string' ? p.sourceUrl : '',
      color: COLORS.includes(p.color) ? p.color : 'yellow',
      fontSize: normalizeFontSize(p.fontSize),
      tags: Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()) : [],
      scope: SCOPES.includes(p.scope) ? p.scope : 'url',
      url: typeof p.url === 'string' ? p.url : '',
      domain: typeof p.domain === 'string' ? p.domain : '',
      x: Number.isFinite(p.x) ? p.x : 120,
      y: Number.isFinite(p.y) ? p.y : 120,
      w: Number.isFinite(p.w) ? p.w : 240,
      h: Number.isFinite(p.h) ? p.h : 220,
      minimized: !!p.minimized,
      archived: !!p.archived,
      rotation: Number.isFinite(p.rotation) ? p.rotation : (Math.random() * 2 - 1),
      anchor: sanitizeAnchor(p.anchor),
      anchorBroken: !!p.anchorBroken,
      createdAt: Number.isFinite(p.createdAt) ? p.createdAt : now,
      updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt : now,
    };
    if (note.scope === 'global') note.url = note.url || '';
    return note;
  }

  function sanitizeAnchor(a) {
    if (!a || typeof a.text !== 'string' || !a.text) return null;
    return {
      text: a.text,
      prefix: typeof a.prefix === 'string' ? a.prefix : '',
      suffix: typeof a.suffix === 'string' ? a.suffix : '',
    };
  }

  /** Does this note belong on the given page URL? */
  function scopeMatches(note, pageUrl) {
    if (!note) return false;
    if (note.scope === 'global') return true;
    if (note.scope === 'domain') return note.domain === domainOf(pageUrl);
    return normalizeUrl(note.url) === normalizeUrl(pageUrl);
  }

  function searchableText(note) {
    const parts = [note.body, note.quoteText, note.sourceTitle, (note.tags || []).join(' ')];
    if (Array.isArray(note.items)) parts.push(note.items.map((i) => i.text).join(' '));
    return parts.join('\n').toLowerCase();
  }

  function noteMatchesSearch(note, query) {
    if (!query) return true;
    return searchableText(note).includes(String(query).trim().toLowerCase());
  }

  function noteMatchesFilters(note, f) {
    const filters = f || {};
    if (filters.status === 'active' && note.archived) return false;
    if (filters.status === 'archived' && !note.archived) return false;
    if (filters.type && note.type !== filters.type) return false;
    if (filters.tag && !(note.tags || []).includes(filters.tag)) return false;
    if (filters.site && note.domain !== filters.site && note.scope !== 'global') return false;
    if (filters.query && !noteMatchesSearch(note, filters.query)) return false;
    return true;
  }

  function todoProgress(note) {
    const items = (note && note.items) || [];
    const done = items.filter((i) => i.done).length;
    return { done, total: items.length, complete: items.length > 0 && done === items.length };
  }

  function displayTitle(note) {
    // Notes have no title field in the UI; the display name always comes
    // from the content itself (legacy note.title values are ignored).
    if (note.type === 'quote') return (note.quoteText || '').split('\n')[0].slice(0, 40) || '引用';
    if (note.type === 'list' || note.type === 'todo') {
      const first = (note.items || []).find((i) => i.text.trim());
      return first ? first.text : note.type === 'todo' ? 'TODO' : 'リスト';
    }
    return (note.body || '').split('\n')[0].slice(0, 40) || 'メモ';
  }

  /**
   * Find the best occurrence of anchor.text inside haystack.
   * Returns character index or -1. When multiple occurrences exist,
   * prefix/suffix context decides. Whitespace differences are tolerated
   * by also trying a whitespace-collapsed comparison (index is then
   * approximate, in collapsed-string coordinates).
   */
  function findAnchor(haystack, anchor) {
    if (!anchor || !anchor.text || !haystack) return -1;
    const direct = findBest(haystack, anchor.text, anchor.prefix, anchor.suffix);
    if (direct >= 0) return direct;
    const collapse = (s) => s.replace(/\s+/g, ' ');
    const cHay = collapse(haystack);
    const idx = findBest(cHay, collapse(anchor.text), collapse(anchor.prefix || ''), collapse(anchor.suffix || ''));
    return idx; // -1 or index in collapsed coordinates (caller treats >-1 as found)
  }

  function findBest(haystack, text, prefix, suffix) {
    const occurrences = [];
    let from = 0;
    for (;;) {
      const i = haystack.indexOf(text, from);
      if (i < 0) break;
      occurrences.push(i);
      from = i + 1;
      if (occurrences.length > 500) break;
    }
    if (occurrences.length === 0) return -1;
    if (occurrences.length === 1) return occurrences[0];
    let best = occurrences[0];
    let bestScore = -1;
    for (const i of occurrences) {
      let score = 0;
      if (prefix) {
        const before = haystack.slice(Math.max(0, i - prefix.length), i);
        if (before === prefix) score += 2;
        else if (prefix.endsWith(before) && before.length > 4) score += 1;
      }
      if (suffix) {
        const after = haystack.slice(i + text.length, i + text.length + suffix.length);
        if (after === suffix) score += 2;
        else if (suffix.startsWith(after) && after.length > 4) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    return best;
  }

  /** Build an anchor object from a selection inside a plain text. */
  function buildAnchor(fullText, start, end, contextLen) {
    const len = contextLen || 40;
    const text = fullText.slice(start, end);
    if (!text) return null;
    return {
      text,
      prefix: fullText.slice(Math.max(0, start - len), start),
      suffix: fullText.slice(end, end + len),
    };
  }

  return {
    COLORS,
    TYPES,
    SCOPES,
    COLOR_HEX,
    uid,
    normalizeUrl,
    domainOf,
    createNote,
    sanitizeAnchor,
    scopeMatches,
    searchableText,
    noteMatchesSearch,
    noteMatchesFilters,
    todoProgress,
    displayTitle,
    findAnchor,
    buildAnchor,
    FONT_SIZE_STEPS,
    DEFAULT_FONT_SIZE,
    normalizeFontSize,
    stepFontSize,
    shouldShieldKey,
  };
});
