/* Post !t - storage layer over chrome.storage.local (+ pure list helpers for tests) */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.PostItStore = api;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const KEY = 'postit.notes.v1';

  function upsertNote(list, note) {
    const out = (list || []).slice();
    const i = out.findIndex((n) => n.id === note.id);
    const stamped = Object.assign({}, note, { updatedAt: Date.now() });
    if (i >= 0) out[i] = stamped;
    else out.push(stamped);
    return out;
  }

  function removeNote(list, id) {
    return (list || []).filter((n) => n.id !== id);
  }

  function patchNote(list, id, patch) {
    return (list || []).map((n) => (n.id === id ? Object.assign({}, n, patch, { updatedAt: Date.now() }) : n));
  }

  function hasChromeStorage() {
    return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
  }

  async function loadNotes() {
    if (!hasChromeStorage()) return [];
    const data = await chrome.storage.local.get(KEY);
    const arr = data[KEY];
    return Array.isArray(arr) ? arr : [];
  }

  async function saveNotes(notes) {
    if (!hasChromeStorage()) return;
    await chrome.storage.local.set({ [KEY]: notes });
  }

  async function mutate(fn) {
    const notes = await loadNotes();
    const next = fn(notes);
    await saveNotes(next);
    return next;
  }

  function onNotesChanged(cb) {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.onChanged) return;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) cb(changes[KEY].newValue || []);
    });
  }

  return { KEY, upsertNote, removeNote, patchNote, loadNotes, saveNotes, mutate, onNotesChanged };
});
