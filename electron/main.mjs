import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { app, BrowserView, BrowserWindow, ipcMain, session } from 'electron';
import { getDb, parseJsonSafe } from '../lib/db.js';
import { finalizePendingLoginAccount, importCookiesFromSession, updateAccountCookiesFromSession } from '../lib/accounts.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_APP_URL = 'http://127.0.0.1:3210';
const COOKIE_SYNC_INTERVAL_MS = 2 * 60 * 1000;
const DOUBAO_CREATE_URL = 'https://www.doubao.com/chat/create-image';
const DOUBAO_LOGIN_URL = 'https://www.doubao.com/chat/';
const NORMAL_CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36';
const ALLOWED_TOP_LEVEL_PROTOCOLS = new Set(['http:', 'https:', 'file:', 'about:', 'data:', 'blob:']);

let mainWindow = null;
let activeTabId = null;
const SIDEBAR_WIDTH = 214;
let currentBrowserBounds = { x: SIDEBAR_WIDTH, y: 52, width: 1200, height: 800 };
const tabSessions = new Map();
let packagedServerProcess = null;
let appUrl = process.env.DOUBAO_APP_URL || DEFAULT_APP_URL;

function getUserDataDir() {
  return path.join(app.getPath('userData'), 'data');
}

function getDesktopAppUrl() {
  return appUrl;
}

function ensureDataDirEnv() {
  if (!process.env.DOUBAO_DATA_DIR) {
    process.env.DOUBAO_DATA_DIR = getUserDataDir();
  }
  return process.env.DOUBAO_DATA_DIR;
}

function getAccountRow(id) {
  return getDb().prepare('SELECT * FROM accounts WHERE id = ?').get(Number(id));
}

function getShellHtmlUrl() {
  return pathToFileURL(path.join(__dirname, 'shell.html')).toString();
}

function getUrlProtocol(targetUrl) {
  try {
    return new URL(String(targetUrl || '')).protocol.toLowerCase();
  } catch {
    return '';
  }
}

function shouldBlockExternalProtocol(targetUrl) {
  const protocol = getUrlProtocol(targetUrl);
  if (!protocol) return false;
  return !ALLOWED_TOP_LEVEL_PROTOCOLS.has(protocol);
}

function preventExternalProtocolLaunch(event, targetUrl, source) {
  if (!shouldBlockExternalProtocol(targetUrl)) return false;
  event.preventDefault();
  console.log('[doubao-electron] blocked external protocol', source, targetUrl);
  return true;
}

async function isUrlReady(url) {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForUrl(url, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await isUrlReady(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`等待内置服务超时：${url}`);
}

function getPackagedServerDir() {
  return path.join(process.resourcesPath, 'next-standalone');
}

async function ensureAppServer() {
  ensureDataDirEnv();
  if (process.env.DOUBAO_APP_URL) {
    appUrl = process.env.DOUBAO_APP_URL;
    return;
  }

  if (!app.isPackaged) {
    appUrl = DEFAULT_APP_URL;
    return;
  }

  appUrl = DEFAULT_APP_URL;
  if (await isUrlReady(appUrl)) return;

  const serverDir = getPackagedServerDir();
  const serverFile = path.join(serverDir, 'server.js');
  if (!fs.existsSync(serverFile)) {
    throw new Error(`未找到内置服务文件：${serverFile}`);
  }

  packagedServerProcess = spawn(process.execPath, [serverFile], {
    cwd: serverDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: '3210',
      DOUBAO_DATA_DIR: ensureDataDirEnv(),
    },
  });

  packagedServerProcess.on('exit', () => {
    packagedServerProcess = null;
  });

  await waitForUrl(appUrl);
}

function normalizeBounds(bounds) {
  const width = Math.max(0, Math.floor(Number(bounds?.width || 0)));
  const height = Math.max(0, Math.floor(Number(bounds?.height || 0)));
  const x = Math.max(0, Math.floor(Number(bounds?.x || 0)));
  const y = Math.max(0, Math.floor(Number(bounds?.y || 0)));
  return { x, y, width, height };
}

function fallbackBrowserBounds() {
  if (!mainWindow) return currentBrowserBounds;
  const size = mainWindow.getContentBounds();
  return {
    x: SIDEBAR_WIDTH,
    y: 52,
    width: Math.max(320, size.width - SIDEBAR_WIDTH),
    height: Math.max(240, size.height - 52),
  };
}

function sanitizeBounds(bounds) {
  const normalized = normalizeBounds(bounds);
  if (normalized.width < 320 || normalized.height < 240) {
    return fallbackBrowserBounds();
  }
  return normalized;
}

function emitTabEvent(payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('desktop:tab-event', payload);
}

function toElectronSameSite(value) {
  if (value == null || value === '') return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'strict') return 'strict';
  if (normalized === 'lax') return 'lax';
  if (normalized === 'none' || normalized === 'no_restriction' || normalized === 'no restriction') return 'no_restriction';
  return undefined;
}

function toSessionCookie(cookie) {
  const sameSite = toElectronSameSite(cookie.sameSite);
  const domain = String(cookie.domain || '.doubao.com');
  const host = domain.startsWith('.') ? domain.slice(1) : domain;
  const pathValue = String(cookie.path || '/');
  const secure = sameSite === 'no_restriction' ? true : Boolean(cookie.secure);
  const url = `${secure ? 'https' : 'http'}://${host}${pathValue}`;

  return {
    url,
    name: String(cookie.name),
    value: cookie.value == null ? '' : String(cookie.value),
    domain,
    path: pathValue,
    httpOnly: Boolean(cookie.httpOnly),
    secure,
    ...(typeof cookie.expirationDate === 'number' ? { expirationDate: cookie.expirationDate } : {}),
    ...(sameSite ? { sameSite } : {}),
  };
}

function toStoredCookie(cookie) {
  return {
    name: String(cookie.name),
    value: cookie.value == null ? '' : String(cookie.value),
    domain: String(cookie.domain || '.doubao.com'),
    path: String(cookie.path || '/'),
    expirationDate: typeof cookie.expirationDate === 'number' ? cookie.expirationDate : undefined,
    httpOnly: Boolean(cookie.httpOnly),
    secure: Boolean(cookie.secure),
    sameSite: cookie.sameSite,
  };
}

function createTabPartition(tabId) {
  return `persist:doubao-tab-${tabId}`;
}

async function removeDoubaoCookies(ses) {
  const cookies = await ses.cookies.get({});
  const targets = cookies.filter((cookie) => String(cookie.domain || '').includes('doubao.com'));
  await Promise.all(targets.map(async (cookie) => {
    const domain = String(cookie.domain || '');
    const host = domain.startsWith('.') ? domain.slice(1) : domain;
    const secure = cookie.secure !== false;
    const url = `${secure ? 'https' : 'http'}://${host}${cookie.path || '/'}`;
    try {
      await ses.cookies.remove(url, cookie.name);
    } catch {}
  }));
}

async function primeSessionWithAccountCookies(accountId, ses) {
  const row = getAccountRow(accountId);
  if (!row) throw new Error(`未找到账号 #${accountId}`);
  const cookies = parseJsonSafe(row.cookies_json, []) || [];
  await removeDoubaoCookies(ses);
  for (const cookie of cookies) {
    try {
      await ses.cookies.set(toSessionCookie(cookie));
    } catch {}
  }
}

async function flushTabCookies(tabId) {
  const state = tabSessions.get(tabId);
  if (!state) return { ok: false, skipped: true };

  const ses = session.fromPartition(state.partition);
  const cookies = await ses.cookies.get({});
  const doubaoCookies = cookies
    .filter((cookie) => String(cookie.domain || '').includes('doubao.com'))
    .map(toStoredCookie);

  if (doubaoCookies.length && state.accountId) {
    updateAccountCookiesFromSession(state.accountId, doubaoCookies, 'Electron Tab 会话');
    if (state.loginMode) {
      await tryFinalizeLoginSession(tabId, doubaoCookies);
    }
  }

  if (doubaoCookies.length && !state.accountId) {
    await tryLinkLoginSession(tabId, doubaoCookies);
  }

  return { ok: true, accountId: state.accountId, tabId, cookieCount: doubaoCookies.length };
}

function detachAllViews() {
  if (!mainWindow) return;
  const current = mainWindow.getBrowserView?.();
  if (current) {
    try {
      mainWindow.removeBrowserView(current);
    } catch {}
  }
  for (const view of mainWindow.getBrowserViews()) {
    try {
      mainWindow.removeBrowserView(view);
    } catch {}
  }
}

function showActiveView() {
  if (!mainWindow) return;
  detachAllViews();
  if (!activeTabId) return;
  const state = tabSessions.get(activeTabId);
  if (!state?.view) return;
  mainWindow.setBrowserView?.(state.view);
  if (!mainWindow.getBrowserView?.()) {
    mainWindow.addBrowserView(state.view);
  }
  state.view.setBounds(currentBrowserBounds);
  state.view.setAutoResize({ width: true, height: true });
  console.log('[doubao-electron] show view', activeTabId, currentBrowserBounds);
}

function bindTabCookieSync(tabId, accountId, partition) {
  const ses = session.fromPartition(partition);
  const onChanged = (_event, cookie) => {
    if (!String(cookie?.domain || '').includes('doubao.com')) return;
    const current = tabSessions.get(tabId);
    if (!current) return;
    clearTimeout(current.cookieDebounce);
    current.cookieDebounce = setTimeout(() => {
      flushTabCookies(tabId).catch(() => {});
    }, 1500);
  };

  ses.cookies.on('changed', onChanged);

  const interval = setInterval(() => {
    flushTabCookies(tabId).catch(() => {});
  }, COOKIE_SYNC_INTERVAL_MS);
  interval.unref?.();

  return { interval, onChanged, cookieDebounce: null };
}

async function tryLinkLoginSession(tabId, cookies) {
  const state = tabSessions.get(tabId);
  if (!state || state.accountId || state.importing) return;
  state.importing = true;
  try {
    const result = await importCookiesFromSession(cookies, '新浏览器登录');
    state.accountId = result.account.id;
    emitTabEvent({
      tabId,
      type: 'account-linked',
      account: result.account,
    });
  } catch {
    // 忽略未登录完成的中间态
  } finally {
    state.importing = false;
  }
}

async function tryFinalizeLoginSession(tabId, cookies) {
  const state = tabSessions.get(tabId);
  if (!state || !state.accountId || !state.loginMode || state.importing) return;
  const row = getAccountRow(state.accountId);
  if (!row || row.status !== 'pending') return;
  state.importing = true;
  try {
    const result = await finalizePendingLoginAccount(state.accountId, cookies, '新浏览器登录');
    state.accountId = result.account.id;
    emitTabEvent({
      tabId,
      type: 'account-linked',
      account: result.account,
    });
  } catch {
    // 等待登录完全完成后重试
  } finally {
    state.importing = false;
  }
}

function attachViewEvents(tabId, view) {
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (shouldBlockExternalProtocol(url)) {
      console.log('[doubao-electron] blocked window.open external protocol', tabId, url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
  view.webContents.on('will-navigate', (event, url) => {
    preventExternalProtocolLaunch(event, url, `will-navigate:${tabId}`);
  });
  view.webContents.on('will-redirect', (event, url) => {
    preventExternalProtocolLaunch(event, url, `will-redirect:${tabId}`);
  });
  view.webContents.on('page-title-updated', (_event, title) => {
    console.log('[doubao-electron] title', tabId, title);
    if (title) emitTabEvent({ tabId, type: 'title', title });
  });
  view.webContents.on('did-start-loading', () => {
    console.log('[doubao-electron] did-start-loading', tabId);
    emitTabEvent({ tabId, type: 'loading', loading: true });
  });
  view.webContents.on('did-stop-loading', () => {
    console.log('[doubao-electron] did-stop-loading', tabId, view.webContents.getURL());
    emitTabEvent({ tabId, type: 'loading', loading: false });
    flushTabCookies(tabId).catch(() => {});
  });
  view.webContents.on('dom-ready', () => {
    console.log('[doubao-electron] dom-ready', tabId, view.webContents.getURL());
    emitTabEvent({ tabId, type: 'dom-ready' });
  });
  view.webContents.on('did-fail-load', (_event, errorCode, errorDescription) => {
    if (errorCode === -3) return;
    console.error('[doubao-electron] did-fail-load', tabId, errorCode, errorDescription);
    emitTabEvent({ tabId, type: 'fail', errorCode, errorDescription });
  });
}

async function registerTabSession(tabId, accountId, { loginMode = false } = {}) {
  const partition = createTabPartition(tabId);
  const ses = session.fromPartition(partition, { cache: true });
  if (accountId) {
    await primeSessionWithAccountCookies(accountId, ses);
  } else {
    await removeDoubaoCookies(ses);
  }

  const view = new BrowserView({
    webPreferences: {
      partition,
      sandbox: false,
      contextIsolation: true,
    },
  });

  view.webContents.setUserAgent(NORMAL_CHROME_UA);
  attachViewEvents(tabId, view);
  const cookieState = bindTabCookieSync(tabId, Number(accountId), partition);

  tabSessions.set(tabId, {
    accountId: accountId ? Number(accountId) : null,
    partition,
    view,
    loginMode,
    importing: false,
    ...cookieState,
  });

  view.webContents.loadURL(loginMode ? DOUBAO_LOGIN_URL : DOUBAO_CREATE_URL).catch((error) => {
    console.error('[doubao-electron] loadURL failed', tabId, error?.message);
    emitTabEvent({
      tabId,
      type: 'fail',
      errorCode: -1,
      errorDescription: error?.message || 'loadURL 失败',
    });
  });

  return { ok: true, tabId, accountId: accountId ? Number(accountId) : null, partition, loginMode };
}

async function unregisterTabSession(tabId) {
  const state = tabSessions.get(tabId);
  if (!state) return { ok: true, skipped: true };

  clearInterval(state.interval);
  clearTimeout(state.cookieDebounce);
  const ses = session.fromPartition(state.partition);
  try {
    ses.cookies.off?.('changed', state.onChanged);
  } catch {}

  await flushTabCookies(tabId).catch(() => {});
  if (mainWindow) {
    try {
      mainWindow.removeBrowserView(state.view);
    } catch {}
  }
  try {
    state.view.webContents.close({ waitForBeforeUnload: false });
  } catch {}
  tabSessions.delete(tabId);
  if (activeTabId === tabId) {
    activeTabId = null;
    showActiveView();
  }
  return { ok: true };
}

async function clearAllWorkspaceCaches() {
  const partitions = new Set(['persist:default']);
  for (const state of tabSessions.values()) partitions.add(state.partition);
  for (const partition of partitions) {
    const ses = partition === 'persist:default' ? session.defaultSession : session.fromPartition(partition);
    await ses.clearCache().catch(() => {});
  }
  return { ok: true, partitions: [...partitions].length };
}

function updateBrowserBounds(bounds) {
  currentBrowserBounds = sanitizeBounds(bounds);
  showActiveView();
  console.log('[doubao-electron] update bounds', currentBrowserBounds);
  return { ok: true, bounds: currentBrowserBounds };
}

function setActiveTab(tabId, bounds) {
  if (bounds) currentBrowserBounds = sanitizeBounds(bounds);
  activeTabId = tabId || null;
  showActiveView();
  console.log('[doubao-electron] active tab', activeTabId, currentBrowserBounds);
  return { ok: true, activeTabId };
}

async function reloadTab(tabId) {
  const state = tabSessions.get(String(tabId));
  if (!state) return { ok: false, error: 'tab_not_found' };
  emitTabEvent({ tabId: String(tabId), type: 'loading', loading: true });
  try {
    await state.view.webContents.loadURL(DOUBAO_CREATE_URL);
    return { ok: true };
  } catch (error) {
    console.error('[doubao-electron] reload failed', tabId, error?.message);
    emitTabEvent({
      tabId: String(tabId),
      type: 'fail',
      errorCode: -1,
      errorDescription: error?.message || 'reload 失败',
    });
    throw error;
  }
}

function controlWindow(action) {
  if (!mainWindow) return { ok: false };
  if (action === 'minimize') mainWindow.minimize();
  if (action === 'maximize') {
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  }
  if (action === 'close') mainWindow.close();
  return { ok: true, maximized: mainWindow.isMaximized() };
}

async function createMainWindow() {
  app.userAgentFallback = NORMAL_CHROME_UA;
  mainWindow = new BrowserWindow({
    width: 1680,
    height: 980,
    minWidth: 1380,
    minHeight: 820,
    backgroundColor: '#F6F7FB',
    icon: path.join(__dirname, 'assets', 'doubao_avatar.png'),
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (shouldBlockExternalProtocol(url)) {
      console.log('[doubao-electron] blocked shell window.open external protocol', url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  await mainWindow.loadURL(getShellHtmlUrl());
  mainWindow.on('resize', () => {
    currentBrowserBounds = fallbackBrowserBounds();
    showActiveView();
  });
  mainWindow.on('maximize', () => emitTabEvent({ type: 'window-state', maximized: true }));
  mainWindow.on('unmaximize', () => emitTabEvent({ type: 'window-state', maximized: false }));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('desktop:get-desktop-info', async () => ({
  appUrl: getDesktopAppUrl(),
  root: ROOT,
  sqlitePath: path.join(process.env.DOUBAO_DATA_DIR || getUserDataDir(), 'doubao-manager.sqlite'),
  cookieSyncIntervalMs: COOKIE_SYNC_INTERVAL_MS,
}));
ipcMain.handle('desktop:create-tab-session', async (_event, payload) => {
  const { tabId, accountId } = payload || {};
  if (!tabId || !accountId) throw new Error('缺少 tabId 或 accountId');
  return registerTabSession(String(tabId), Number(accountId));
});
ipcMain.handle('desktop:create-login-session', async (_event, payload) => {
  const accountId = Number(payload?.accountId || 0);
  if (!accountId) throw new Error('缺少 accountId');
  const tabId = `login-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return registerTabSession(tabId, accountId, { loginMode: true });
});
ipcMain.handle('desktop:close-tab-session', async (_event, tabId) => unregisterTabSession(String(tabId)));
ipcMain.handle('desktop:sync-tab-cookies', async (_event, tabId) => flushTabCookies(String(tabId)));
ipcMain.handle('desktop:clear-cache', async () => clearAllWorkspaceCaches());
ipcMain.handle('desktop:set-active-tab', async (_event, tabId, bounds) => setActiveTab(tabId ? String(tabId) : null, bounds));
ipcMain.handle('desktop:update-browser-bounds', async (_event, bounds) => updateBrowserBounds(bounds));
ipcMain.handle('desktop:reload-tab', async (_event, tabId) => reloadTab(String(tabId)));
ipcMain.handle('desktop:window-control', async (_event, action) => controlWindow(String(action)));

app.whenReady().then(async () => {
  ensureDataDirEnv();
  await ensureAppServer();
  await createMainWindow();
  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) await createMainWindow();
  });
});

app.on('before-quit', () => {
  for (const [tabId, state] of tabSessions.entries()) {
    clearInterval(state.interval);
    clearTimeout(state.cookieDebounce);
    flushTabCookies(tabId).catch(() => {});
  }
  packagedServerProcess?.kill();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
