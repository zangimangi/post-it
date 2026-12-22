/* Post !t - service worker: context menus, shortcut, side panel, jump relay */
'use strict';

const MENU_PARENT = 'postit-parent';
const MENU_TYPES = [
  { id: 'postit-create-memo', title: 'メモとして付箋', noteType: 'memo' },
  { id: 'postit-create-list', title: 'リストとして付箋', noteType: 'list' },
  { id: 'postit-create-todo', title: 'TODOとして付箋', noteType: 'todo' },
  { id: 'postit-create-quote', title: '引用として付箋', noteType: 'quote' },
];
const MENU_PAGE_PARENT = 'postit-page-parent';
const MENU_PAGE_TYPES = [
  { id: 'postit-page-memo', title: 'メモとして付箋', noteType: 'memo' },
  { id: 'postit-page-list', title: 'リストとして付箋', noteType: 'list' },
  { id: 'postit-page-todo', title: 'TODOとして付箋', noteType: 'todo' },
];
const CONTENT_FILES = ['src/common.js', 'src/store.js', 'src/anchor.js', 'src/content.js'];

function ensureMenus() {
  chrome.contextMenus.removeAll(() => {
    void chrome.runtime.lastError; // clear (no menus yet is fine)
    chrome.contextMenus.create({
      id: MENU_PARENT,
      title: 'Post !t：選択文を付箋に',
      contexts: ['selection'],
    });
    for (const m of MENU_TYPES) {
      chrome.contextMenus.create({ id: m.id, parentId: MENU_PARENT, title: m.title, contexts: ['selection'] });
    }
    chrome.contextMenus.create({
      id: MENU_PAGE_PARENT,
      title: 'Post !t：このページに付箋を追加',
      contexts: ['page'],
    });
    for (const m of MENU_PAGE_TYPES) {
      chrome.contextMenus.create({ id: m.id, parentId: MENU_PAGE_PARENT, title: m.title, contexts: ['page'] });
    }
  });
}

function ensurePanelBehavior() {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
}

// Menus are created on install/update AND on browser startup, so they
// survive service-worker restarts and profile states where onInstalled
// did not run for this version.
chrome.runtime.onInstalled.addListener(() => {
  ensureMenus();
  ensurePanelBehavior();
});
chrome.runtime.onStartup.addListener(() => {
  ensureMenus();
  ensurePanelBehavior();
});

async function sendToTab(tabId, msg) {
  try {
    await chrome.tabs.sendMessage(tabId, msg);
    return true;
  } catch (e) {
    // Content script is usually missing because the tab was already open
    // when the extension was installed/reloaded. Inject it, then retry.
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files: CONTENT_FILES });
      await chrome.tabs.sendMessage(tabId, msg);
      return true;
    } catch (e2) {
      // Special pages (chrome://, Web Store, PDF viewer) cannot be injected.
      return false;
    }
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || tab.id == null) return;
  const m = MENU_TYPES.find((x) => x.id === info.menuItemId);
  if (m) {
    await sendToTab(tab.id, { type: 'postit:create-anchored', noteType: m.noteType });
    return;
  }
  const p = MENU_PAGE_TYPES.find((x) => x.id === info.menuItemId);
  if (p) {
    await sendToTab(tab.id, { type: 'postit:create-plain', noteType: p.noteType });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'create-note') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id != null) {
    await sendToTab(tab.id, { type: 'postit:create-plain', noteType: 'memo' });
  }
});

/* Side panel -> jump to a note: reuse an existing tab for the URL if any. */
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || msg.type !== 'postit:jump') return;
  (async () => {
    const target = (msg.url || '').split('#')[0];
    let tab = null;
    if (target) {
      const tabs = await chrome.tabs.query({});
      tab = tabs.find((t) => (t.url || '').split('#')[0] === target) || null;
    }
    if (tab) {
      await chrome.tabs.update(tab.id, { active: true });
      if (tab.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
      await sendToTab(tab.id, { type: 'postit:jump-to', noteId: msg.noteId });
    } else if (target) {
      await chrome.storage.local.set({ 'postit.pendingJump': { noteId: msg.noteId, url: target } });
      tab = await chrome.tabs.create({ url: target });
    }
    sendResponse({ ok: true });
  })();
  return true; // async response
});
