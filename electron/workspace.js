const params = new URLSearchParams(window.location.search);
const accountId = Number(params.get('accountId'));

const tabsBar = document.getElementById('tabs-bar');
const views = document.getElementById('views');
const workspaceTitle = document.getElementById('workspace-title');
const workspaceSubtitle = document.getElementById('workspace-subtitle');
const tabTemplate = document.getElementById('tab-template');

const tabs = [];
let activeId = null;
let partition = '';

function makeId() {
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function defaultTabs() {
  return [
    { title: 'AI 创作', url: 'https://www.doubao.com/chat/create-image' },
    { title: '账号设置', url: 'https://www.doubao.com/flow-account/setting-flow-web?biz_name=doubao' },
    { title: '设备管理', url: 'https://www.doubao.com/flow-account/setting-flow-web/device-list?biz_name=doubao' },
  ];
}

function currentTab() {
  return tabs.find((item) => item.id === activeId) || null;
}

function serializeState() {
  const active = currentTab();
  return {
    tabs: tabs.map((item) => ({
      title: item.title,
      url: item.url,
    })),
    activeUrl: active?.url || tabs[0]?.url || defaultTabs()[0].url,
  };
}

async function syncState() {
  await window.doubaoWorkspace.updateState(accountId, serializeState());
}

function activateTab(id) {
  activeId = id;
  for (const item of tabs) {
    item.button.classList.toggle('active', item.id === id);
    item.pane.classList.toggle('active', item.id === id);
  }
  syncState().catch(() => {});
}

function removeTab(id) {
  const index = tabs.findIndex((item) => item.id === id);
  if (index === -1) return;
  const [item] = tabs.splice(index, 1);
  item.button.remove();
  item.pane.remove();
  if (!tabs.length) {
    addTab(defaultTabs()[0]);
    return;
  }
  if (activeId === id) {
    activateTab(tabs[Math.max(0, index - 1)].id);
  } else {
    syncState().catch(() => {});
  }
}

function addTab({ title, url }, makeActive = true) {
  const id = makeId();

  const button = tabTemplate.content.firstElementChild.cloneNode(true);
  button.querySelector('.tabTitle').textContent = title;
  button.addEventListener('click', (event) => {
    const closeHit = event.target.closest('.tabClose');
    if (closeHit) {
      event.stopPropagation();
      removeTab(id);
      return;
    }
    activateTab(id);
  });

  const pane = document.createElement('section');
  pane.className = 'webviewPane';

  const webview = document.createElement('webview');
  webview.setAttribute('src', url);
  webview.setAttribute('partition', partition);
  webview.setAttribute('allowpopups', 'true');
  webview.addEventListener('page-title-updated', (event) => {
    if (!event.title) return;
    const tab = tabs.find((item) => item.id === id);
    if (!tab) return;
    tab.title = event.title.slice(0, 36);
    tab.button.querySelector('.tabTitle').textContent = tab.title;
    syncState().catch(() => {});
  });
  webview.addEventListener('did-navigate', (event) => {
    const tab = tabs.find((item) => item.id === id);
    if (!tab) return;
    tab.url = event.url;
    syncState().catch(() => {});
  });

  pane.appendChild(webview);

  tabs.push({ id, button, pane, webview, title, url });
  tabsBar.appendChild(button);
  views.appendChild(pane);
  if (makeActive) {
    activateTab(id);
  } else {
    syncState().catch(() => {});
  }
}

function refreshActiveTab() {
  const active = currentTab();
  if (!active) return;
  active.webview.reload();
}

function closeOtherTabs() {
  const active = currentTab();
  if (!active) return;
  const keepId = active.id;
  const others = tabs.filter((item) => item.id !== keepId).map((item) => item.id);
  for (const id of others) {
    removeTab(id);
  }
  activateTab(keepId);
}

function addCustomTab() {
  const input = window.prompt('请输入要打开的豆包页面 URL：', 'https://www.doubao.com/chat/create-image');
  if (!input) return;
  try {
    const url = new URL(input);
    if (!url.hostname.endsWith('doubao.com')) {
      throw new Error('只允许打开 doubao.com 域名页面');
    }
    addTab({ title: '自定义标签', url: url.toString() });
  } catch (error) {
    window.alert(error.message || 'URL 不合法');
  }
}

async function bootstrap() {
  const state = await window.doubaoWorkspace.getBootstrap(accountId);
  partition = state.partition;
  const account = state.account;

  workspaceTitle.textContent = account?.name || `账号 #${accountId}`;
  workspaceSubtitle.textContent = `手机号：${account?.maskedMobile || '-'} · 分区：${partition} · 同账号多标签共享隔离会话`;

  const bootstrapTabs = Array.isArray(state.snapshot?.tabs) && state.snapshot.tabs.length
    ? state.snapshot.tabs
    : defaultTabs();
  for (const tab of bootstrapTabs) {
    addTab(tab, false);
  }

  const activeUrl = state.snapshot?.activeUrl;
  const active = tabs.find((item) => item.url === activeUrl) || tabs[0];
  if (active) {
    activateTab(active.id);
  }
}

document.getElementById('add-create-tab').addEventListener('click', () => {
  addTab({ title: 'AI 创作', url: 'https://www.doubao.com/chat/create-image' });
});

document.getElementById('add-setting-tab').addEventListener('click', () => {
  addTab({ title: '账号设置', url: 'https://www.doubao.com/flow-account/setting-flow-web?biz_name=doubao' });
});

document.getElementById('add-device-tab').addEventListener('click', () => {
  addTab({ title: '设备管理', url: 'https://www.doubao.com/flow-account/setting-flow-web/device-list?biz_name=doubao' });
});

document.getElementById('add-custom-tab').addEventListener('click', addCustomTab);
document.getElementById('refresh-active').addEventListener('click', refreshActiveTab);
document.getElementById('close-others').addEventListener('click', closeOtherTabs);

document.getElementById('sync-cookies').addEventListener('click', async () => {
  await window.doubaoWorkspace.flushCookies(accountId);
  const button = document.getElementById('sync-cookies');
  button.textContent = '已回写';
  setTimeout(() => {
    button.textContent = '回写最新 Cookie';
  }, 1400);
});

window.addEventListener('beforeunload', () => {
  window.doubaoWorkspace.updateState(accountId, serializeState()).catch(() => {});
});

bootstrap().catch((error) => {
  workspaceTitle.textContent = '工作区初始化失败';
  workspaceSubtitle.textContent = error.message;
});
