const notice = document.getElementById('notice');
const accountList = document.getElementById('account-list');
const tabsScrollLeftButton = document.getElementById('tabs-scroll-left');
const tabsBar = document.getElementById('tabs-bar');
const tabsScrollRightButton = document.getElementById('tabs-scroll-right');
const maximizeButton = document.getElementById('win-maximize');
const browserViews = document.getElementById('browser-views');
const browserStage = document.getElementById('browser-stage');
const homePane = document.getElementById('home-pane');
const accountTemplate = document.getElementById('account-item-template');
const tabTemplate = document.getElementById('tab-template');
const cookieTextarea = document.getElementById('cookie-json');
const fileInput = document.getElementById('file-input');
const homeStats = document.getElementById('home-stats');
const homeTable = document.getElementById('home-account-table');
const importModal = document.getElementById('import-modal');

let appUrl = '';
let cookieSyncIntervalMs = 120000;
let accounts = [];
let activeTabId = 'home';
const tabs = [];
let removeTabEventListener = null;
let noticeTimer = null;

function fallbackAvatar() {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="100%" height="100%" rx="40" fill="#e5e7eb"/><circle cx="40" cy="30" r="16" fill="#94a3b8"/><rect x="18" y="52" width="44" height="18" rx="9" fill="#94a3b8"/></svg>`);
}

function formatAccountTabTitle(account) {
  const label = account?.name || account?.doubaoId || `账号 ${account?.id ?? ''}`;
  return `豆包号 - ${label}`.slice(0, 22);
}

function formatDateTime(value) {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function getLastSyncTime(account) {
  const values = [account?.lastAccountSync, account?.lastDeviceSync]
    .map((value) => {
      const time = value ? new Date(value).getTime() : NaN;
      return Number.isNaN(time) ? null : time;
    })
    .filter((value) => value != null);

  if (!values.length) return '';
  return new Date(Math.max(...values)).toISOString();
}

function setNotice(message = '', type = '') {
  clearTimeout(noticeTimer);
  if (!message) {
    notice.className = 'notice hidden';
    notice.textContent = '';
    return;
  }
  notice.className = `notice visible${type ? ` ${type}` : ''}`;
  notice.textContent = message;
  noticeTimer = setTimeout(() => {
    notice.className = 'notice hidden';
    notice.textContent = '';
  }, type === 'error' ? 5200 : 3200);
}

async function copyText(text) {
  const value = String(text ?? '');
  if (!value) {
    throw new Error('当前账号没有可复制的 Cookies。');
  }

  if (window.doubaoDesktop?.writeClipboardText) {
    window.doubaoDesktop.writeClipboardText(value);
    return;
  }

  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value);
    return;
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', 'readonly');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  textarea.remove();
}

function openImportModal() {
  importModal.classList.remove('hidden');
}

function closeImportModal() {
  importModal.classList.add('hidden');
}

function syncWindowControlState(maximized) {
  maximizeButton.classList.toggle('isMaximized', Boolean(maximized));
  maximizeButton.title = maximized ? '还原' : '最大化';
  maximizeButton.setAttribute('aria-label', maximized ? '还原' : '最大化');
}

async function api(path, options = {}) {
  const res = await fetch(`${appUrl}${path}`, {
    ...options,
    headers: {
      ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `请求失败：${res.status}`);
  }
  return data;
}

function renderHomeStats() {
  const active = accounts.filter((item) => item.status === 'active').length;
  const invalid = accounts.filter((item) => item.status === 'error').length;
  homeStats.textContent = `账号总数 ${accounts.length} · 可用 ${active} · 失效 ${invalid} · 当前每 ${cookieSyncIntervalMs / 60000} 分钟自动同步 Cookie 与设备`;
}

function renderAccounts() {
  accountList.innerHTML = '';

  for (const account of accounts) {
    const node = accountTemplate.content.firstElementChild.cloneNode(true);
    node.querySelector('.avatar').src = account.avatarUrl || fallbackAvatar();
    node.querySelector('.accountName').textContent = account.name || account.doubaoId || `账号 ${account.id}`;
    node.classList.toggle('active', tabs.some((tab) => tab.accountId === account.id && tab.id === activeTabId));
    node.classList.toggle('inactive', account.status !== 'active');
    node.addEventListener('click', () => openAccountTab(account).catch((error) => setNotice(error.message, 'error')));
    accountList.appendChild(node);
  }
}

function renderHomeTable() {
  if (!accounts.length) {
    homeTable.innerHTML = '<div class="homeEmpty">暂无账号</div>';
    return;
  }
  homeTable.innerHTML = accounts.map((account) => {
    const statusClass = account.status === 'active' ? 'success' : account.status === 'pending' ? 'pending' : 'error';
    const statusText = account.status === 'active' ? '可用' : account.status === 'pending' ? '待登录' : '失效';
    const actionButtons = [];
    if (account.status === 'active') {
      actionButtons.push(`<button class="miniAction" data-action="copy-cookies" data-id="${account.id}">复制 Cookies</button>`);
    }
    if (account.status !== 'active') {
      actionButtons.push(`<button class="miniAction danger" data-action="delete" data-id="${account.id}">删除账号</button>`);
    }
    return `
      <div class="homeTableRow">
        <div class="homeTableMain">
          <img class="avatar" src="${account.avatarUrl || fallbackAvatar()}" alt="" />
          <div class="homeTableText">
            <strong>${account.name || account.doubaoId || `账号 ${account.id}`}</strong>
            <small>手机号：${account.maskedMobile || '-'}${account.lastError ? ` · ${account.lastError}` : ''}</small>
          </div>
        </div>
        <div><span class="statusBadge ${statusClass}">${statusText}</span></div>
        <div class="lastKickText">${formatDateTime(getLastSyncTime(account))}</div>
        <div class="homeRowActions">
          ${actionButtons.join('')}
        </div>
      </div>
    `;
  }).join('');
}

function renderHome() {
  renderHomeStats();
  renderHomeTable();
}

function ensureHomeTab() {
  if (document.getElementById('home-tab')) return;
  const button = tabTemplate.content.firstElementChild.cloneNode(true);
  button.id = 'home-tab';
  button.querySelector('.tabLeading').style.background = 'linear-gradient(135deg, #4c73ff, #6e8cff)';
  button.querySelector('.tabTitle').textContent = '账号管理';
  button.querySelector('.tabClose').style.display = 'none';
  button.addEventListener('click', () => activateTab('home'));
  tabsBar.appendChild(button);
  syncTabScrollButtons();
}

function getBrowserBounds() {
  const rect = browserStage.getBoundingClientRect();
  return {
    x: Math.round(rect.left),
    y: Math.round(rect.top),
    width: Math.max(0, Math.round(rect.width)),
    height: Math.max(0, Math.round(rect.height)),
  };
}

function syncActiveBrowserBounds() {
  if (activeTabId === 'home') return;
  return window.doubaoDesktop.updateBrowserBounds(getBrowserBounds()).catch(() => {});
}

function ensureTabVisible(tabId, behavior = 'smooth') {
  const target = tabId === 'home'
    ? document.getElementById('home-tab')
    : tabs.find((tab) => tab.id === tabId)?.button;

  if (!target) return;
  target.scrollIntoView({ behavior, block: 'nearest', inline: 'nearest' });
}

function syncTabScrollButtons() {
  const canScroll = tabsBar.scrollWidth > tabsBar.clientWidth + 4;
  const maxScrollLeft = Math.max(0, tabsBar.scrollWidth - tabsBar.clientWidth);
  const currentScrollLeft = Math.min(maxScrollLeft, tabsBar.scrollLeft);

  tabsScrollLeftButton.disabled = !canScroll || currentScrollLeft <= 4;
  tabsScrollRightButton.disabled = !canScroll || currentScrollLeft >= maxScrollLeft - 4;
}

function activateTab(tabId) {
  activeTabId = tabId;
  document.getElementById('home-tab')?.classList.toggle('active', tabId === 'home');
  homePane.classList.toggle('active', tabId === 'home');
  browserStage.classList.toggle('active', tabId !== 'home');

  for (const tab of tabs) {
    tab.button.classList.toggle('active', tab.id === tabId);
    tab.pane.classList.toggle('active', tab.id === tabId);
  }

  requestAnimationFrame(() => {
    ensureTabVisible(tabId);
    syncTabScrollButtons();
    window.doubaoDesktop.setActiveTab(tabId === 'home' ? null : tabId, getBrowserBounds()).catch(() => {});
  });

  renderAccounts();
}

function findTabByAccountId(accountId) {
  return tabs.find((tab) => tab.accountId === accountId) || null;
}

function updateTabLoading(tabId, loading, message = '') {
  const tab = tabs.find((item) => item.id === tabId);
  if (!tab) return;

  tab.loading.classList.toggle('hidden', !loading);
  if (message) {
    const text = tab.loading.querySelector('.browserLoadingText');
    if (text) text.textContent = message;
  }
}

async function closeTab(tabId) {
  const index = tabs.findIndex((item) => item.id === tabId);
  if (index === -1) return;
  const [tab] = tabs.splice(index, 1);
  clearInterval(tab.syncTimer);
  await window.doubaoDesktop.closeTabSession(tab.id).catch(() => {});
  tab.button.remove();
  tab.pane.remove();

  if (!tabs.length) {
    activateTab('home');
  } else if (activeTabId === tabId) {
    activateTab(tabs[Math.max(0, index - 1)].id);
  }

  renderAccounts();
  syncTabScrollButtons();
}

async function syncTabCookies(tabId, silent = true) {
  try {
    const result = await window.doubaoDesktop.syncTabCookies(tabId);
    if (!silent) setNotice(`当前标签 Cookie 已同步，共 ${result.cookieCount || 0} 个。`);
  } catch (error) {
    if (!silent) setNotice(error.message, 'error');
  }
}

async function openAccountTab(account) {
  const existingTab = findTabByAccountId(account.id);
  if (existingTab) {
    activateTab(existingTab.id);
    return;
  }

  const tabId = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await window.doubaoDesktop.createTabSession({ tabId, accountId: account.id });

  const button = tabTemplate.content.firstElementChild.cloneNode(true);
  button.querySelector('.tabTitle').textContent = formatAccountTabTitle(account);
  button.addEventListener('click', (event) => {
    if (event.target.closest('.tabClose')) {
      event.stopPropagation();
      closeTab(tabId).catch(() => {});
      return;
    }
    activateTab(tabId);
  });

  const pane = document.createElement('section');
  pane.className = 'browserPane';
  pane.innerHTML = `
    <div class="browserLoading">
      <div class="browserLoadingCard">
        <strong>正在打开账号页面</strong>
        <span class="browserLoadingText">首次打开会自动注入 Cookie，请稍候。</span>
        <button class="ghostAction small browserRetry" type="button">重新加载</button>
      </div>
    </div>
  `;

  const loading = pane.querySelector('.browserLoading');
  const retryButton = pane.querySelector('.browserRetry');
  retryButton?.addEventListener('click', () => {
    updateTabLoading(tabId, true, '正在重新加载账号页面...');
    window.doubaoDesktop.reloadTab(tabId).catch((error) => {
      setNotice(error.message, 'error');
    });
  });

  const syncTimer = setInterval(() => {
    syncTabCookies(tabId, true).catch(() => {});
  }, cookieSyncIntervalMs);
  syncTimer.unref?.();

  const tab = { id: tabId, accountId: account.id, accountTitle: formatAccountTabTitle(account), button, pane, loading, syncTimer };
  tabs.push(tab);
  tabsBar.appendChild(button);
  browserViews.appendChild(pane);
  syncTabScrollButtons();
  activateTab(tabId);
}

async function openLoginTab() {
  const pending = await api('/api/accounts', {
    method: 'POST',
    body: JSON.stringify({
      createPending: true,
      sourceName: '新浏览器登录',
    }),
  });
  await loadAccounts();

  const result = await window.doubaoDesktop.createLoginSession({ accountId: pending.account.id });
  const tabId = result.tabId;

  const button = tabTemplate.content.firstElementChild.cloneNode(true);
  button.querySelector('.tabTitle').textContent = formatAccountTabTitle(pending.account);
  button.addEventListener('click', (event) => {
    if (event.target.closest('.tabClose')) {
      event.stopPropagation();
      closeTab(tabId).catch(() => {});
      return;
    }
    activateTab(tabId);
  });

  const pane = document.createElement('section');
  pane.className = 'browserPane';
  pane.innerHTML = `
    <div class="browserLoading">
      <div class="browserLoadingCard">
        <strong>请在新浏览器里登录豆包</strong>
        <span class="browserLoadingText">登录成功后会自动同步 Cookie 并写入本地账号池。</span>
        <button class="ghostAction small browserRetry" type="button">重新加载</button>
      </div>
    </div>
  `;

  const loading = pane.querySelector('.browserLoading');
  const retryButton = pane.querySelector('.browserRetry');
  retryButton?.addEventListener('click', () => {
    updateTabLoading(tabId, true, '正在重新加载登录页面...');
    window.doubaoDesktop.reloadTab(tabId).catch((error) => {
      setNotice(error.message, 'error');
    });
  });

  const syncTimer = setInterval(() => {
    syncTabCookies(tabId, true).catch(() => {});
  }, cookieSyncIntervalMs);
  syncTimer.unref?.();

  const tab = { id: tabId, accountId: pending.account.id, accountTitle: formatAccountTabTitle(pending.account), button, pane, loading, syncTimer };
  tabs.push(tab);
  tabsBar.appendChild(button);
  browserViews.appendChild(pane);
  activateTab(tabId);
  setNotice('已创建待登录账号，请在新标签页完成登录。');
}

function handleTabEvent(payload) {
  const { tabId, type } = payload || {};
  if (type === 'window-state') {
    syncWindowControlState(Boolean(payload.maximized));
    return;
  }
  const tab = tabs.find((item) => item.id === tabId);
  if (!tab) return;

  if (type === 'title' && payload.title) {
    tab.button.querySelector('.tabTitle').textContent = tab.accountTitle;
  }
  if (type === 'account-linked' && payload.account) {
    tab.accountId = payload.account.id;
    tab.accountTitle = formatAccountTabTitle(payload.account);
    tab.button.querySelector('.tabTitle').textContent = tab.accountTitle;
    loadAccounts().catch(() => {});
    setNotice(`账号已同步：${payload.account.name || payload.account.doubaoId}`);
  }
  if (type === 'loading') {
    updateTabLoading(tabId, Boolean(payload.loading));
  }
  if (type === 'dom-ready') {
    updateTabLoading(tabId, false);
  }
  if (type === 'fail') {
    updateTabLoading(tabId, true, `页面加载失败：${payload.errorDescription || '未知错误'}`);
    setNotice(`账号页面加载失败：${payload.errorDescription || '未知错误'}`, 'error');
  }
}

async function loadAccounts() {
  const data = await api('/api/accounts');
  accounts = data.accounts || [];
  renderAccounts();
  renderHome();
}

async function importCookies() {
  const text = cookieTextarea.value.trim();
  if (!text) {
    setNotice('请先选择或粘贴 Cookie JSON。', 'error');
    return;
  }

  await api('/api/accounts', {
    method: 'POST',
    body: JSON.stringify({
      cookiesText: text,
      sourceName: 'shell-import.json',
    }),
  });

  cookieTextarea.value = '';
  fileInput.value = '';
  closeImportModal();
  await loadAccounts();
  setNotice('账号已导入本地 SQLite。');
}

async function importTest() {
  await api('/api/accounts/import-test', { method: 'POST', body: JSON.stringify({}) });
  closeImportModal();
  await loadAccounts();
  setNotice('已导入测试 Cookie。');
}

async function runKick() {
  await api('/api/scheduler/run', { method: 'POST', body: JSON.stringify({}) });
  await loadAccounts();
  setNotice('已手动执行一轮踢设备。');
}

async function checkCookies() {
  const result = await api('/api/accounts/check', { method: 'POST', body: JSON.stringify({}) });
  await loadAccounts();
  setNotice(`Cookie 状态检测完成：成功 ${result.success} 个，失败 ${result.failed} 个。`);
}

async function refreshStatus() {
  const result = await api('/api/accounts/refresh', { method: 'POST', body: JSON.stringify({}) });
  await loadAccounts();
  setNotice(`状态刷新完成：成功 ${result.success} 个，失败 ${result.failed} 个。`);
}

async function clearCache() {
  const result = await window.doubaoDesktop.clearCache();
  setNotice(`缓存已清理，影响分区 ${result.partitions} 个。`);
}

async function handleHomeAction(action, id) {
  const account = accounts.find((item) => item.id === Number(id));
  if (!account) return;
  if (action === 'copy-cookies') {
    await copyText(account.cookiesText);
    setNotice(`已复制 ${account.name || account.doubaoId || `账号 ${account.id}`} 的 Cookies。`);
    return;
  }
  if (action === 'delete') {
    const openedTab = findTabByAccountId(account.id);
    if (openedTab) {
      await closeTab(openedTab.id);
    }
    await api(`/api/accounts/${id}`, { method: 'DELETE' });
    await loadAccounts();
    setNotice('账号已删除。');
  }
}

async function bootstrap() {
  const desktopInfo = await window.doubaoDesktop.getDesktopInfo();
  appUrl = desktopInfo.appUrl;
  cookieSyncIntervalMs = desktopInfo.cookieSyncIntervalMs || 120000;
  syncWindowControlState(false);
  ensureHomeTab();
  syncTabScrollButtons();
  removeTabEventListener = window.doubaoDesktop.onTabEvent(handleTabEvent);
  activateTab('home');
  await loadAccounts();
}

document.getElementById('home-nav').addEventListener('click', () => activateTab('home'));
document.getElementById('home-add').addEventListener('click', openImportModal);
document.getElementById('close-import-modal').addEventListener('click', closeImportModal);
document.getElementById('open-login-browser').addEventListener('click', () => {
  closeImportModal();
  openLoginTab().catch((error) => setNotice(error.message, 'error'));
});
document.getElementById('refresh-status').addEventListener('click', () => refreshStatus().catch((error) => setNotice(error.message, 'error')));
document.getElementById('run-kick').addEventListener('click', () => runKick().catch((error) => setNotice(error.message, 'error')));
document.getElementById('check-cookies').addEventListener('click', () => checkCookies().catch((error) => setNotice(error.message, 'error')));
document.getElementById('clear-cache').addEventListener('click', () => clearCache().catch((error) => setNotice(error.message, 'error')));
document.getElementById('win-minimize').addEventListener('click', () => window.doubaoDesktop.windowControl('minimize'));
document.getElementById('win-maximize').addEventListener('click', () => window.doubaoDesktop.windowControl('maximize'));
document.getElementById('win-close').addEventListener('click', () => window.doubaoDesktop.windowControl('close'));
document.getElementById('import-account').addEventListener('click', () => importCookies().catch((error) => setNotice(error.message, 'error')));
document.getElementById('import-test').addEventListener('click', () => importTest().catch((error) => setNotice(error.message, 'error')));
tabsScrollLeftButton.addEventListener('click', () => {
  tabsBar.scrollBy({ left: -240, behavior: 'smooth' });
});
tabsScrollRightButton.addEventListener('click', () => {
  tabsBar.scrollBy({ left: 240, behavior: 'smooth' });
});
tabsBar.addEventListener('scroll', syncTabScrollButtons);

fileInput.addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    cookieTextarea.value = String(reader.result || '');
  };
  reader.onerror = () => {
    setNotice('读取文件失败。', 'error');
  };
  reader.readAsText(file, 'utf-8');
});

homeTable.addEventListener('click', (event) => {
  const button = event.target.closest('.miniAction');
  if (!button) return;
  handleHomeAction(button.dataset.action, button.dataset.id).catch((error) => setNotice(error.message, 'error'));
});

importModal.addEventListener('click', (event) => {
  if (event.target === importModal) closeImportModal();
});

window.addEventListener('resize', () => {
  requestAnimationFrame(() => {
    syncActiveBrowserBounds();
    syncTabScrollButtons();
  });
});

window.addEventListener('beforeunload', () => {
  removeTabEventListener?.();
  for (const tab of tabs) {
    clearInterval(tab.syncTimer);
    window.doubaoDesktop.closeTabSession(tab.id).catch(() => {});
  }
});

bootstrap().catch((error) => setNotice(error.message, 'error'));
