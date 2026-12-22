/* Post !t - content script smoke test with a minimal DOM stub.
   Verifies the main display path: init -> layer creation -> message ->
   note element rendered (incl. legacy notes missing fields).
   Run: node tests/content.test.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/* ---------------- DOM stub ---------------- */
class El {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = { setProperty(k, v) { this[k] = v; } };
    this._classes = new Set();
    this._listeners = {};
    this._innerHTML = '';
    this.textContent = '';
    this.value = '';
    this.activeElement = null;
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get classList() {
    const s = this._classes;
    return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c) };
  }
  set innerHTML(v) { this._innerHTML = v; if (v === '') this.children = []; }
  get innerHTML() { return this._innerHTML; }
  appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
  append(...cs) { cs.forEach((c) => this.appendChild(c)); }
  addEventListener(type, fn) { (this._listeners[type] ||= []).push(fn); }
  removeEventListener() {}
  _queryAll(sel) {
    const m = sel.match(/^\.([\w-]+)(?:\[data-id="([^"]*)"\])?$/);
    if (!m) return [];
    const out = [];
    const walk = (el) => {
      for (const c of el.children) {
        if (c._classes.has(m[1]) && (!m[2] || c.dataset.id === m[2])) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this._queryAll(sel)[0] || null; }
  querySelectorAll(sel) { return this._queryAll(sel); }
  closest(sel) {
    const cls = sel.replace('.', '');
    let el = this;
    while (el) { if (el._classes && el._classes.has(cls)) return el; el = el.parentNode; }
    return null;
  }
  attachShadow() { const sr = new El('#shadow-root'); this.shadowRoot = sr; return sr; }
  scrollIntoView() {}
  focus() {}
}

const documentElement = new El('html');
const bodyEl = new El('body');
const documentStub = {
  documentElement,
  body: bodyEl,
  title: 'Test Page',
  createElement: (t) => new El(t),
  createRange: () => ({ setStart() {}, setEnd() {}, surroundContents() {} }),
  createTreeWalker: () => ({ nextNode: () => null }),
  addEventListener() {},
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: () => null,
};

/* ---------------- chrome stub ---------------- */
const storageData = {
  // Legacy note: fields a render crash would choke on are missing on purpose.
  'postit.notes.v1': [{ id: 'legacy1', type: 'memo', url: 'https://example.com/page', scope: 'url', body: 'old note' }],
};
const changeListeners = [];
let messageHandler = null;
const chromeStub = {
  runtime: {
    lastError: null,
    getURL: (p) => 'chrome-extension://test/' + p,
    onMessage: { addListener: (fn) => { messageHandler = fn; } },
  },
  storage: {
    local: {
      get: async (k) => (typeof k === 'string' ? { [k]: storageData[k] } : { ...storageData }),
      set: async (obj) => {
        const changes = {};
        for (const [k, v] of Object.entries(obj)) { changes[k] = { newValue: v }; storageData[k] = v; }
        changeListeners.forEach((fn) => fn(changes, 'local'));
      },
      remove: async (k) => { delete storageData[k]; },
    },
    onChanged: { addListener: (fn) => changeListeners.push(fn) },
  },
};

/* ---------------- sandbox ---------------- */
const sandbox = {
  console, setTimeout, clearTimeout, setInterval, clearInterval,
  document: documentStub,
  location: { href: 'https://example.com/page' },
  chrome: chromeStub,
  CSS: { escape: (s) => String(s) },
  ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
  NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
  getComputedStyle: () => ({ display: 'block' }),
  navigator: { clipboard: { writeText: async () => {} } },
  confirm: () => true,
  scrollX: 0, scrollY: 0, innerWidth: 1200, innerHeight: 800,
  addEventListener() {}, removeEventListener() {},
  getSelection: () => ({ isCollapsed: true, rangeCount: 0, toString: () => '' }),
};
sandbox.window = sandbox;
sandbox.self = sandbox;
vm.createContext(sandbox);

const srcDir = path.join(__dirname, '..', 'src');
for (const f of ['common.js', 'store.js', 'anchor.js', 'content.js']) {
  vm.runInContext(fs.readFileSync(path.join(srcDir, f), 'utf8'), sandbox, { filename: f });
}

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0;
async function t(name, fn) {
  await fn();
  passed++;
  console.log('ok -', name);
}

(async () => {
  await tick(30);

  const host = documentElement.children.find((c) => c.id === 'postit-host');
  await t('init creates shadow host and layer', () => {
    assert.ok(host, 'host appended to documentElement');
    assert.ok(host.shadowRoot, 'shadow root exists');
  });
  const layer = host.shadowRoot.children.find((c) => c._classes.has('layer'));
  assert.ok(layer, 'layer exists');
  const renderedNotes = () => layer.querySelectorAll('.note');

  await t('legacy note with missing fields still renders (normalization)', () => {
    const els = renderedNotes();
    assert.strictEqual(els.length, 1);
    assert.strictEqual(els[0].dataset.id, 'legacy1');
    assert.ok(els[0].style.left.endsWith('px'));
  });

  await t('note chrome: traffic lights, no title element, default font size, size buttons', () => {
    const note = renderedNotes()[0];
    assert.strictEqual(note.querySelectorAll('.tl').length, 3);
    assert.ok(note.querySelector('.tl-close'), 'red close light');
    assert.ok(note.querySelector('.tl-min'), 'yellow minimize light');
    assert.ok(note.querySelector('.tl-arc'), 'green archive light');
    assert.strictEqual(note.querySelector('.ttl'), null);
    assert.strictEqual(note.style['--fs'], '15px');
    assert.strictEqual(note.querySelectorAll('.fsbtn').length, 2);
  });

  await t('event shield listeners are installed on the layer', () => {
    for (const type of ['keydown', 'keypress', 'keyup', 'wheel']) {
      assert.ok((layer._listeners[type] || []).length >= 1, type + ' shield listener');
    }
  });

  await t('create-plain message renders a new note immediately', async () => {
    messageHandler({ type: 'postit:create-plain', noteType: 'memo' });
    await tick(30);
    const els = renderedNotes();
    assert.strictEqual(els.length, 2);
    const stored = storageData['postit.notes.v1'];
    assert.strictEqual(stored.length, 2);
    assert.strictEqual(stored[1].type, 'memo');
  });

  await t('create-plain list note renders with items', async () => {
    messageHandler({ type: 'postit:create-plain', noteType: 'list' });
    await tick(30);
    assert.strictEqual(renderedNotes().length, 3);
    assert.strictEqual(storageData['postit.notes.v1'][2].type, 'list');
  });

  await t('create-anchored without selection falls back to a plain note', async () => {
    messageHandler({ type: 'postit:create-anchored', noteType: 'todo' });
    await tick(30);
    assert.strictEqual(renderedNotes().length, 4);
    assert.strictEqual(storageData['postit.notes.v1'][3].type, 'todo');
  });

  await t('jump-to message does not throw', async () => {
    messageHandler({ type: 'postit:jump-to', noteId: 'legacy1' });
    await tick(10);
  });

  await t('list items carry a marker dot; colour chips use paper classes', () => {
    const stored = storageData['postit.notes.v1'];
    const listEl = renderedNotes().find((e) => e.dataset.id === stored[2].id);
    assert.ok(listEl, 'list note rendered');
    assert.ok(listEl.querySelector('.marker'), 'marker dot rendered');
    const chip = listEl.querySelector('.sw-pink');
    assert.ok(chip, 'colour chip carries its paper class');
    assert.ok(chip.classList.contains('dot'), 'chip keeps .dot class');
  });

  await t('global-scope note renders on any page with a pushpin', async () => {
    const cur = storageData['postit.notes.v1'];
    await chromeStub.storage.local.set({
      'postit.notes.v1': [...cur, { id: 'pin1', type: 'memo', scope: 'global', body: 'pinned note', url: 'https://elsewhere.example/x', domain: 'elsewhere.example' }],
    });
    await tick(30);
    const pinEl = renderedNotes().find((e) => e.dataset.id === 'pin1');
    assert.ok(pinEl, 'global note rendered');
    const pin = pinEl.querySelector('.pin');
    assert.ok(pin, 'pushpin rendered');
    assert.ok(pin.querySelector('.pin-head'), 'pushpin head present');
    assert.ok(pin.querySelector('.pin-needle'), 'pushpin needle present');
  });

  console.log(`\n${passed} content tests passed`);
})().catch((e) => {
  console.error('FAIL:', e);
  process.exit(1);
});
