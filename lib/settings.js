import { getDb, nowIso, parseJsonSafe } from './db.js';

const DEFAULT_DESKTOP_SETTINGS = {
  restoreWorkspacesOnLaunch: true,
  autoSyncCookies: true,
};

function readSetting(key) {
  return getDb().prepare('SELECT value_json FROM app_settings WHERE key = ?').get(key);
}

function writeSetting(key, value) {
  getDb().prepare(`
    INSERT INTO app_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), nowIso());
}

export function getDesktopSettings() {
  const stored = readSetting('desktop.settings');
  return {
    ...DEFAULT_DESKTOP_SETTINGS,
    ...(stored ? parseJsonSafe(stored.value_json, {}) : {}),
  };
}

export function updateDesktopSettings(patch = {}) {
  const current = getDesktopSettings();
  const next = {
    ...current,
    ...patch,
  };
  writeSetting('desktop.settings', next);
  return next;
}

export function getWorkspaceSnapshot(accountId) {
  const row = getDb().prepare('SELECT * FROM workspace_snapshots WHERE account_id = ?').get(Number(accountId));
  if (!row) return null;
  return {
    accountId: row.account_id,
    tabs: parseJsonSafe(row.tabs_json, []),
    activeUrl: row.active_url || '',
    updatedAt: row.updated_at,
  };
}

export function listWorkspaceSnapshots() {
  const rows = getDb().prepare('SELECT * FROM workspace_snapshots ORDER BY updated_at DESC').all();
  return rows.map((row) => ({
    accountId: row.account_id,
    tabs: parseJsonSafe(row.tabs_json, []),
    activeUrl: row.active_url || '',
    updatedAt: row.updated_at,
  }));
}

export function saveWorkspaceSnapshot(accountId, snapshot = {}) {
  const tabs = Array.isArray(snapshot.tabs) ? snapshot.tabs : [];
  const sanitizedTabs = tabs
    .filter((item) => item && item.url)
    .map((item) => ({
      title: String(item.title || '标签页'),
      url: String(item.url),
    }))
    .slice(0, 16);

  getDb().prepare(`
    INSERT INTO workspace_snapshots (account_id, tabs_json, active_url, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET
      tabs_json = excluded.tabs_json,
      active_url = excluded.active_url,
      updated_at = excluded.updated_at
  `).run(
    Number(accountId),
    JSON.stringify(sanitizedTabs),
    snapshot.activeUrl ? String(snapshot.activeUrl) : '',
    nowIso(),
  );

  return getWorkspaceSnapshot(accountId);
}

export function clearWorkspaceSnapshot(accountId) {
  getDb().prepare('DELETE FROM workspace_snapshots WHERE account_id = ?').run(Number(accountId));
  return true;
}
