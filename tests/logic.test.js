/* Post !t - pure logic tests: node tests/logic.test.js */
'use strict';
const assert = require('assert');
const C = require('../src/common.js');
const S = require('../src/store.js');

let passed = 0;
function t(name, fn) {
  fn();
  passed++;
  console.log('ok -', name);
}

t('normalizeUrl strips hash, domainOf extracts host', () => {
  assert.strictEqual(C.normalizeUrl('https://example.com/a?x=1#frag'), 'https://example.com/a?x=1');
  assert.strictEqual(C.domainOf('https://sub.example.com/path'), 'sub.example.com');
});

t('createNote applies defaults and sanitizes', () => {
  const n = C.createNote({ type: 'todo', color: 'pink', tags: [' a ', '', 'b'] });
  assert.strictEqual(n.type, 'todo');
  assert.strictEqual(n.color, 'pink');
  assert.deepStrictEqual(n.tags, ['a', 'b']);
  assert.strictEqual(n.scope, 'url');
  assert.ok(n.id && n.createdAt > 0);
  const bad = C.createNote({ type: 'nope', color: 'black' });
  assert.strictEqual(bad.type, 'memo');
  assert.strictEqual(bad.color, 'yellow');
});

t('scopeMatches: url / domain / global', () => {
  const base = { url: 'https://example.com/page', domain: 'example.com' };
  assert.strictEqual(C.scopeMatches(C.createNote({ ...base, scope: 'url' }), 'https://example.com/page#x'), true);
  assert.strictEqual(C.scopeMatches(C.createNote({ ...base, scope: 'url' }), 'https://example.com/other'), false);
  assert.strictEqual(C.scopeMatches(C.createNote({ ...base, scope: 'domain' }), 'https://example.com/other'), true);
  assert.strictEqual(C.scopeMatches(C.createNote({ ...base, scope: 'domain' }), 'https://other.com/page'), false);
  assert.strictEqual(C.scopeMatches(C.createNote({ ...base, scope: 'global' }), 'https://anything.example/'), true);
});

t('search covers body/items/quote/tags (legacy title is ignored)', () => {
  const n = C.createNote({ type: 'todo', title: '買い物', items: [{ text: '牛乳' }], tags: ['週末'] });
  assert.strictEqual(C.noteMatchesSearch(n, '牛乳'), true);
  assert.strictEqual(C.noteMatchesSearch(n, '週末'), true);
  assert.strictEqual(C.noteMatchesSearch(n, '卵'), false);
  assert.strictEqual(C.noteMatchesSearch(n, '買い物'), false);
  const q = C.createNote({ type: 'quote', quoteText: '習慣である' });
  assert.strictEqual(C.noteMatchesSearch(q, '習慣'), true);
});

t('filters: status/type/tag/site', () => {
  const n = C.createNote({ type: 'memo', archived: true, tags: ['x'], domain: 'a.com' });
  assert.strictEqual(C.noteMatchesFilters(n, { status: 'active' }), false);
  assert.strictEqual(C.noteMatchesFilters(n, { status: 'archived' }), true);
  assert.strictEqual(C.noteMatchesFilters(n, { type: 'list' }), false);
  assert.strictEqual(C.noteMatchesFilters(n, { tag: 'y' }), false);
  assert.strictEqual(C.noteMatchesFilters(n, { tag: 'x', site: 'a.com' }), true);
});

t('todoProgress', () => {
  const n = C.createNote({ type: 'todo', items: [{ text: 'a', done: true }, { text: 'b' }, { text: 'c', done: true }] });
  assert.deepStrictEqual(C.todoProgress(n), { done: 2, total: 3, complete: false });
  const done = C.createNote({ type: 'todo', items: [{ text: 'a', done: true }] });
  assert.strictEqual(C.todoProgress(done).complete, true);
  assert.strictEqual(C.todoProgress(C.createNote({ type: 'todo', items: [] })).complete, false);
});

t('anchor: build + find exact, and disambiguate duplicates by context', () => {
  const text = '前文です。対象の文です。後文です。別の場所にも対象の文です。があります。';
  const start = text.indexOf('対象の文です。');
  const anchor = C.buildAnchor(text, start, start + '対象の文です。'.length, 40);
  assert.strictEqual(anchor.text, '対象の文です。');
  assert.strictEqual(C.findAnchor(text, anchor), start);
  // second occurrence with its own context
  const start2 = text.lastIndexOf('対象の文です。');
  const anchor2 = C.buildAnchor(text, start2, start2 + '対象の文です。'.length, 40);
  assert.strictEqual(C.findAnchor(text, anchor2), start2);
  // missing
  assert.strictEqual(C.findAnchor(text, { text: '存在しない文', prefix: '', suffix: '' }), -1);
  // whitespace-tolerant fallback still reports found (>= 0)
  const ws = { text: '対象の 文です', prefix: '', suffix: '' };
  assert.ok(C.findAnchor('対象の  文です', ws) >= 0);
});

t('store list helpers: upsert/patch/remove', () => {
  let list = [];
  const n = C.createNote({ title: 'a' });
  list = S.upsertNote(list, n);
  assert.strictEqual(list.length, 1);
  list = S.upsertNote(list, { ...n, title: 'b' });
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].title, 'b');
  list = S.patchNote(list, n.id, { archived: true });
  assert.strictEqual(list[0].archived, true);
  list = S.removeNote(list, n.id);
  assert.strictEqual(list.length, 0);
});

t('displayTitle comes from content only (title field ignored)', () => {
  assert.strictEqual(C.displayTitle(C.createNote({ title: 'タイトル', body: '本文です\n二行目' })), '本文です');
  assert.strictEqual(C.displayTitle(C.createNote({ title: 'だけ' })), 'メモ');
  assert.strictEqual(C.displayTitle(C.createNote({ body: '一行目\n二行目' })), '一行目');
  assert.strictEqual(C.displayTitle(C.createNote({ type: 'quote', quoteText: '引用タイトル' })), '引用タイトル');
  assert.strictEqual(C.displayTitle(C.createNote({ type: 'list', title: 'x', items: [{ text: '' }, { text: '最初の項目' }] })), '最初の項目');
  assert.strictEqual(C.displayTitle(C.createNote({ type: 'todo', items: [] })), 'TODO');
});

t('fontSize normalization and stepping', () => {
  assert.strictEqual(C.createNote({}).fontSize, C.DEFAULT_FONT_SIZE);
  assert.strictEqual(C.createNote({ fontSize: 19 }).fontSize, 19);
  assert.strictEqual(C.createNote({ fontSize: 18 }).fontSize, 17); // snaps to nearest step (ties go down)
  assert.strictEqual(C.createNote({ fontSize: 100 }).fontSize, 21); // clamps to max step
  assert.strictEqual(C.createNote({ fontSize: 1 }).fontSize, 13); // clamps to min step
  assert.strictEqual(C.createNote({ fontSize: 'big' }).fontSize, C.DEFAULT_FONT_SIZE);
  assert.strictEqual(C.stepFontSize(15, 1), 17);
  assert.strictEqual(C.stepFontSize(15, -1), 13);
  assert.strictEqual(C.stepFontSize(21, 1), 21);
  assert.strictEqual(C.stepFontSize(13, -1), 13);
  assert.strictEqual(C.stepFontSize(undefined, 1), 17);
});

t('shouldShieldKey: hover/editing blocks page keys, note-origin and modifiers pass', () => {
  assert.strictEqual(C.shouldShieldKey({ hover: true }), true);
  assert.strictEqual(C.shouldShieldKey({ editing: true }), true);
  assert.strictEqual(C.shouldShieldKey({ hover: false, editing: false }), false);
  assert.strictEqual(C.shouldShieldKey({ hover: true, fromNote: true }), false);
  assert.strictEqual(C.shouldShieldKey({ hover: true, ctrlKey: true }), false);
  assert.strictEqual(C.shouldShieldKey({ editing: true, metaKey: true }), false);
  assert.strictEqual(C.shouldShieldKey(), false);
  assert.strictEqual(C.shouldShieldKey({}), false);
});

console.log(`\nAll ${passed} tests passed.`);
