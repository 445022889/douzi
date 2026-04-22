import { getDb, nowIso, parseJsonSafe } from './db.js';
import {
  fetchAccountInfo,
  fetchDeviceList,
  getDoubaoId,
  kickDevice,
  normalizeCookies,
} from './doubao.js';

function toDeviceRow(accountId, device) {
  const strDid = String(device.StrDid || device.str_did || device.Did || device.did || '');
  return {
    account_id: accountId,
    str_did: strDid,
    did: String(device.Did || device.did || strDid),
    device_name: device.DeviceName || device.device_name || '',
    app_id: Number(device.AppId || device.app_id || 0),
    app_name: device.AppName || device.app_name || '',
    device_type: Number(device.DeviceType ?? device.device_type ?? 0),
    os: device.Os || device.os || '',
    location: device.Location || device.location || '',
    ip: device.Ip || device.ip || '',
    login_status: device.LoginStatus === false ? 0 : 1,
    is_local: device.IsLocalDevice ? 1 : 0,
    last_use_time: device.LastUseTime || device.last_use_time || '',
    last_use_timestamp: Number(device.LastUseTimestamp || device.last_use_timestamp || 0),
    login_time: Number(device.LoginTime || device.login_time || 0),
    login_app_source: Number(device.LoginAPPSource || device.login_app_source || 0),
    session_uuid: device.SessionUUID || device.session_uuid || '',
    raw_json: JSON.stringify(device),
  };
}

function maskMobile(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const compact = text.replace(/\s+/g, '');
  const raw = compact.replace(/\*/g, '');
  if (raw.length >= 5) {
    return `${raw.slice(0, 3)}****${raw.slice(-2)}`;
  }
  if (compact.length >= 5) {
    return `${compact.slice(0, 3)}****${compact.slice(-2)}`;
  }
  return compact;
}

function publicAccount(row, devices = [], logs = []) {
  return {
    id: row.id,
    doubaoId: row.doubao_id,
    mobile: row.mobile || '',
    maskedMobile: maskMobile(row.mobile),
    secUserId: row.sec_user_id,
    name: row.name,
    screenName: row.screen_name,
    avatarUrl: row.avatar_url,
    cookieCount: row.cookie_count,
    sourceName: row.source_name,
    autoKickEnabled: Boolean(row.auto_kick_enabled),
    status: row.status,
    lastError: row.last_error,
    lastAccountSync: row.last_account_sync,
    lastDeviceSync: row.last_device_sync,
    lastKickAt: row.last_kick_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    cookiesText: row.cookies_json || '[]',
    devices,
    logs,
    deviceCount: devices.length,
    remoteActiveCount: devices.filter((device) => device.loginStatus && !device.isLocal).length,
  };
}

function publicDevice(row) {
  return {
    strDid: row.str_did,
    did: row.did,
    deviceName: row.device_name,
    appId: row.app_id,
    appName: row.app_name,
    deviceType: row.device_type,
    os: row.os,
    location: row.location,
    ip: row.ip,
    loginStatus: Boolean(row.login_status),
    isLocal: Boolean(row.is_local),
    lastUseTime: row.last_use_time,
    lastUseTimestamp: row.last_use_timestamp,
    loginTime: row.login_time,
    loginAppSource: row.login_app_source,
    sessionUuid: row.session_uuid,
    updatedAt: row.updated_at,
  };
}

function publicLog(row) {
  return {
    id: row.id,
    strDid: row.str_did,
    deviceName: row.device_name,
    action: row.action,
    success: Boolean(row.success),
    message: row.message,
    createdAt: row.created_at,
  };
}

function getPrivateAccount(id) {
  return getDb().prepare('SELECT * FROM accounts WHERE id = ?').get(Number(id));
}

function listPrivateAccounts() {
  return getDb().prepare('SELECT * FROM accounts ORDER BY created_at DESC, id DESC').all();
}

function makePendingDoubaoId() {
  return `pending-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function listAccounts() {
  const db = getDb();
  const rows = listPrivateAccounts();
  const deviceStmt = db.prepare('SELECT * FROM devices WHERE account_id = ? ORDER BY is_local DESC, login_status DESC, last_use_timestamp DESC');
  const logStmt = db.prepare('SELECT * FROM kick_logs WHERE account_id = ? ORDER BY id DESC LIMIT 12');
  return rows.map((row) => publicAccount(
    row,
    deviceStmt.all(row.id).map(publicDevice),
    logStmt.all(row.id).map(publicLog),
  ));
}

export function getPublicAccount(id) {
  const row = getPrivateAccount(id);
  if (!row) return null;
  const db = getDb();
  const devices = db.prepare('SELECT * FROM devices WHERE account_id = ? ORDER BY is_local DESC, login_status DESC, last_use_timestamp DESC').all(row.id).map(publicDevice);
  const logs = db.prepare('SELECT * FROM kick_logs WHERE account_id = ? ORDER BY id DESC LIMIT 12').all(row.id).map(publicLog);
  return publicAccount(row, devices, logs);
}

export function saveDevices(accountId, devices) {
  const db = getDb();
  const insert = db.prepare(`
    INSERT INTO devices (
      account_id, str_did, did, device_name, app_id, app_name, device_type,
      os, location, ip, login_status, is_local, last_use_time, last_use_timestamp,
      login_time, login_app_source, session_uuid, raw_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM devices WHERE account_id = ?').run(accountId);
    for (const device of devices) {
      const row = toDeviceRow(accountId, device);
      if (!row.str_did) continue;
      insert.run(
        row.account_id,
        row.str_did,
        row.did,
        row.device_name,
        row.app_id,
        row.app_name,
        row.device_type,
        row.os,
        row.location,
        row.ip,
        row.login_status,
        row.is_local,
        row.last_use_time,
        row.last_use_timestamp,
        row.login_time,
        row.login_app_source,
        row.session_uuid,
        row.raw_json,
        nowIso(),
      );
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function upsertAccountRow({ cookies, accountInfo, sourceName }) {
  const db = getDb();
  const doubaoId = getDoubaoId(accountInfo);
  if (!doubaoId) throw new Error('无法从账号信息中识别豆包号/user_id');

  const now = nowIso();
  const existing = db.prepare('SELECT * FROM accounts WHERE doubao_id = ?').get(doubaoId);
  const values = {
    doubao_id: doubaoId,
    mobile: String(accountInfo.mobile || ''),
    sec_user_id: accountInfo.sec_user_id || '',
    name: accountInfo.screen_name || accountInfo.name || doubaoId,
    screen_name: accountInfo.screen_name || '',
    avatar_url: accountInfo.avatar_url || '',
    cookies_json: JSON.stringify(cookies),
    cookie_count: cookies.length,
    source_name: sourceName || existing?.source_name || '',
    last_account_sync: now,
    updated_at: now,
  };

  if (existing) {
    db.prepare(`
      UPDATE accounts
      SET mobile = ?, sec_user_id = ?, name = ?, screen_name = ?, avatar_url = ?, cookies_json = ?,
          cookie_count = ?, source_name = ?, status = 'active', last_error = NULL,
          last_account_sync = ?, updated_at = ?
      WHERE id = ?
    `).run(
      values.mobile,
      values.sec_user_id,
      values.name,
      values.screen_name,
      values.avatar_url,
      values.cookies_json,
      values.cookie_count,
      values.source_name,
      values.last_account_sync,
      values.updated_at,
      existing.id,
    );
    return { id: existing.id, doubaoId, deduped: true };
  }

  const result = db.prepare(`
    INSERT INTO accounts (
      doubao_id, mobile, sec_user_id, name, screen_name, avatar_url, cookies_json,
      cookie_count, source_name, auto_kick_enabled, status, last_account_sync, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?, ?)
  `).run(
    values.doubao_id,
    values.mobile,
    values.sec_user_id,
    values.name,
    values.screen_name,
    values.avatar_url,
    values.cookies_json,
    values.cookie_count,
    values.source_name,
    values.last_account_sync,
    values.updated_at,
  );

  return { id: Number(result.lastInsertRowid), doubaoId, deduped: false };
}

function updateAccountProfile(row, cookies, accountInfo, extraFields = {}) {
  const db = getDb();
  const doubaoId = getDoubaoId(accountInfo);
  if (!doubaoId) {
    throw new Error('当前 Cookie 无法正确获取豆包号 / User ID');
  }

  const duplicated = db.prepare('SELECT id FROM accounts WHERE doubao_id = ? AND id != ?').get(doubaoId, row.id);
  if (duplicated) {
    throw new Error(`当前 Cookie 对应的豆包号已与现有账号重复：${doubaoId}`);
  }

  const now = nowIso();
  const values = {
    doubao_id: doubaoId,
    mobile: String(accountInfo.mobile || row.mobile || ''),
    sec_user_id: accountInfo.sec_user_id || '',
    name: accountInfo.screen_name || accountInfo.name || doubaoId || row.name,
    screen_name: accountInfo.screen_name || '',
    avatar_url: accountInfo.avatar_url || '',
    cookies_json: JSON.stringify(cookies),
    cookie_count: cookies.length,
    status: 'active',
    last_error: null,
    last_account_sync: now,
    updated_at: now,
    ...extraFields,
  };

  db.prepare(`
    UPDATE accounts
    SET doubao_id = ?, mobile = ?, sec_user_id = ?, name = ?, screen_name = ?, avatar_url = ?,
        cookies_json = ?, cookie_count = ?, status = ?, last_error = ?, last_account_sync = ?,
        last_device_sync = ?, updated_at = ?
    WHERE id = ?
  `).run(
    values.doubao_id,
    values.mobile,
    values.sec_user_id,
    values.name,
    values.screen_name,
    values.avatar_url,
    values.cookies_json,
    values.cookie_count,
    values.status,
    values.last_error,
    values.last_account_sync,
    values.last_device_sync ?? row.last_device_sync ?? null,
    values.updated_at,
    row.id,
  );

  return { doubaoId, checkedAt: now };
}

function markAccountCheckError(row, error) {
  const now = nowIso();
  getDb().prepare('UPDATE accounts SET status = ?, last_error = ?, updated_at = ? WHERE id = ?').run(
    'error',
    error.message,
    now,
    row.id,
  );
}

export async function importCookies(input, sourceName = '手动导入') {
  const cookies = normalizeCookies(input);
  const accountInfo = await fetchAccountInfo(cookies);
  const devices = await fetchDeviceList(cookies);
  const { id, doubaoId, deduped } = upsertAccountRow({ cookies, accountInfo, sourceName });
  saveDevices(id, devices);
  getDb().prepare('UPDATE accounts SET last_device_sync = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
  addLog(id, null, null, deduped ? 'import_update' : 'import', 1, `导入成功：${devices.length} 台设备`);
  return { account: getPublicAccount(id), doubaoId, deduped };
}

export async function importCookiesFromSession(input, sourceName = '新浏览器登录') {
  const cookies = normalizeCookies(input);
  const accountInfo = await fetchAccountInfo(cookies);
  const { id, doubaoId, deduped } = upsertAccountRow({ cookies, accountInfo, sourceName });

  try {
    const devices = await fetchDeviceList(cookies);
    saveDevices(id, devices);
    getDb().prepare('UPDATE accounts SET last_device_sync = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id);
    addLog(id, null, null, deduped ? 'browser_login_update' : 'browser_login', 1, `登录成功：${devices.length} 台设备`);
  } catch (error) {
    addLog(id, null, null, deduped ? 'browser_login_update' : 'browser_login', 1, `登录成功，设备同步稍后重试：${error.message}`);
  }

  return { account: getPublicAccount(id), doubaoId, deduped };
}

export function createPendingLoginAccount(sourceName = '新浏览器登录') {
  const now = nowIso();
  const doubaoId = makePendingDoubaoId();
  const result = getDb().prepare(`
    INSERT INTO accounts (
      doubao_id, sec_user_id, name, screen_name, avatar_url, cookies_json,
      cookie_count, source_name, auto_kick_enabled, status, last_error,
      last_account_sync, updated_at
    ) VALUES (?, '', ?, '', '', '[]', 0, ?, 1, 'pending', ?, NULL, ?)
  `).run(
    doubaoId,
    '待登录账号',
    sourceName,
    '等待浏览器登录',
    now,
  );

  return getPublicAccount(Number(result.lastInsertRowid));
}

export async function finalizePendingLoginAccount(id, input, sourceName = '新浏览器登录') {
  const row = getPrivateAccount(id);
  if (!row) throw new Error('占位账号不存在');

  const cookies = normalizeCookies(input);
  const accountInfo = await fetchAccountInfo(cookies);
  const doubaoId = getDoubaoId(accountInfo);
  if (!doubaoId) throw new Error('当前 Cookie 无法正确获取豆包号 / User ID');

  const duplicated = getDb().prepare('SELECT * FROM accounts WHERE doubao_id = ? AND id != ?').get(doubaoId, row.id);
  if (duplicated) {
    updateAccountProfile(duplicated, cookies, accountInfo);
    try {
      const devices = await fetchDeviceList(cookies);
      saveDevices(duplicated.id, devices);
      getDb().prepare('UPDATE accounts SET last_device_sync = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), duplicated.id);
    } catch {}
    getDb().prepare('DELETE FROM accounts WHERE id = ?').run(row.id);
    return { account: getPublicAccount(duplicated.id), doubaoId, deduped: true, replacedPending: true };
  }

  const now = nowIso();
  updateAccountProfile(row, cookies, accountInfo, { source_name: sourceName, status: 'active' });
  getDb().prepare('UPDATE accounts SET source_name = ?, updated_at = ? WHERE id = ?').run(sourceName, now, row.id);
  try {
    const devices = await fetchDeviceList(cookies);
    saveDevices(row.id, devices);
    getDb().prepare('UPDATE accounts SET last_device_sync = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), row.id);
    addLog(row.id, null, null, 'browser_login', 1, `登录成功：${devices.length} 台设备`);
  } catch (error) {
    addLog(row.id, null, null, 'browser_login', 1, `登录成功，设备同步稍后重试：${error.message}`);
  }
  return { account: getPublicAccount(row.id), doubaoId, deduped: false, replacedPending: false };
}

export async function refreshAccount(id) {
  const row = getPrivateAccount(id);
  if (!row) throw new Error('账号不存在');
  const cookies = normalizeCookies(parseJsonSafe(row.cookies_json, []));

  try {
    const accountInfo = await fetchAccountInfo(cookies);
    const devices = await fetchDeviceList(cookies);
    const now = nowIso();
    updateAccountProfile(row, cookies, accountInfo, { last_device_sync: now });
    saveDevices(row.id, devices);
    return getPublicAccount(row.id);
  } catch (error) {
    markAccountCheckError(row, error);
    addLog(row.id, null, null, 'refresh', 0, error.message);
    throw error;
  }
}

export async function checkAccountCookieStatus(id) {
  const row = getPrivateAccount(id);
  if (!row) throw new Error('账号不存在');
  const cookies = normalizeCookies(parseJsonSafe(row.cookies_json, []));

  try {
    const accountInfo = await fetchAccountInfo(cookies);
    const result = updateAccountProfile(row, cookies, accountInfo);
    return {
      ok: true,
      id: row.id,
      doubaoId: result.doubaoId,
      account: getPublicAccount(row.id),
      checkedAt: result.checkedAt,
    };
  } catch (error) {
    markAccountCheckError(row, error);
    throw error;
  }
}

export async function refreshAllAccounts() {
  const rows = listPrivateAccounts();
  const results = [];
  let success = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      const account = await refreshAccount(row.id);
      success += 1;
      results.push({
        id: row.id,
        name: account?.name || row.name || row.doubao_id,
        doubaoId: account?.doubaoId || row.doubao_id,
        ok: true,
        status: account?.status || 'active',
        lastAccountSync: account?.lastAccountSync || null,
        lastDeviceSync: account?.lastDeviceSync || null,
      });
    } catch (error) {
      failed += 1;
      const latest = getPublicAccount(row.id);
      results.push({
        id: row.id,
        name: latest?.name || row.name || row.doubao_id,
        doubaoId: latest?.doubaoId || row.doubao_id,
        ok: false,
        status: latest?.status || 'error',
        message: error.message,
      });
    }
  }

  return {
    total: rows.length,
    success,
    failed,
    results,
    refreshedAt: nowIso(),
  };
}

export async function checkAllAccountCookies() {
  const rows = listPrivateAccounts();
  const results = [];
  let success = 0;
  let failed = 0;

  for (const row of rows) {
    try {
      const result = await checkAccountCookieStatus(row.id);
      success += 1;
      results.push({
        id: row.id,
        name: result.account?.name || row.name || row.doubao_id,
        doubaoId: result.account?.doubaoId || result.doubaoId,
        ok: true,
        status: result.account?.status || 'active',
        checkedAt: result.checkedAt,
      });
    } catch (error) {
      failed += 1;
      const latest = getPublicAccount(row.id);
      results.push({
        id: row.id,
        name: latest?.name || row.name || row.doubao_id,
        doubaoId: latest?.doubaoId || row.doubao_id,
        ok: false,
        status: latest?.status || 'error',
        message: error.message,
      });
    }
  }

  return {
    total: rows.length,
    success,
    failed,
    results,
    checkedAt: nowIso(),
  };
}

export function updateAccountCookiesFromSession(id, input, sourceName = null) {
  const row = getPrivateAccount(id);
  if (!row) throw new Error('账号不存在');

  const cookies = normalizeCookies(input);
  const now = nowIso();
  getDb().prepare(`
    UPDATE accounts
    SET cookies_json = ?, cookie_count = ?, source_name = ?, updated_at = ?
    WHERE id = ?
  `).run(
    JSON.stringify(cookies),
    cookies.length,
    sourceName || row.source_name || '',
    now,
    row.id,
  );

  return getPublicAccount(row.id);
}

export function setAutoKickEnabled(id, enabled) {
  const row = getPrivateAccount(id);
  if (!row) throw new Error('账号不存在');
  getDb().prepare('UPDATE accounts SET auto_kick_enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, nowIso(), Number(id));
  return getPublicAccount(id);
}

export function deleteAccount(id) {
  const result = getDb().prepare('DELETE FROM accounts WHERE id = ?').run(Number(id));
  return result.changes > 0;
}

export function addLog(accountId, strDid, deviceName, action, success, message = '') {
  getDb().prepare(`
    INSERT INTO kick_logs (account_id, str_did, device_name, action, success, message)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(Number(accountId), strDid || null, deviceName || null, action, success ? 1 : 0, message || '');
}

function shouldKick(device, localIds) {
  const strDid = String(device.StrDid || device.Did || '');
  if (!device.LoginStatus) return false;
  if (device.IsLocalDevice) return false;
  if (localIds.has(strDid)) return false;
  return true;
}

export async function kickAccountDevices(id, { refreshAfter = true } = {}) {
  const row = getPrivateAccount(id);
  if (!row) throw new Error('账号不存在');
  const cookies = normalizeCookies(parseJsonSafe(row.cookies_json, []));

  const devices = await fetchDeviceList(cookies);
  saveDevices(row.id, devices);
  getDb().prepare('UPDATE accounts SET last_device_sync = ?, updated_at = ?, status = ?, last_error = NULL WHERE id = ?').run(nowIso(), nowIso(), 'active', row.id);

  const localDevices = devices.filter((device) => device.IsLocalDevice);
  if (!localDevices.length) {
    const message = '未识别到当前设备，已跳过本轮踢设备，避免误退自己';
    addLog(row.id, null, null, 'kick_skip', 0, message);
    return { account: getPublicAccount(row.id), targetCount: 0, results: [], skipped: true, message };
  }

  const localIds = new Set(localDevices.map((device) => String(device.StrDid || device.Did || '')));
  const targets = devices.filter((device) => shouldKick(device, localIds));
  const results = [];

  for (const device of targets) {
    const strDid = String(device.StrDid || device.Did || '');
    const deviceName = device.DeviceName || device.AppName || strDid;
    try {
      const detail = await kickDevice(cookies, device);
      addLog(row.id, strDid, deviceName, 'kick', 1, '已提交退出登录');
      results.push({ strDid, deviceName, ok: true, detail });
    } catch (error) {
      addLog(row.id, strDid, deviceName, 'kick', 0, error.message);
      results.push({ strDid, deviceName, ok: false, message: error.message });
    }
  }

  const now = nowIso();
  getDb().prepare('UPDATE accounts SET last_kick_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);

  if (refreshAfter) {
    try {
      const latest = await fetchDeviceList(cookies);
      saveDevices(row.id, latest);
      getDb().prepare('UPDATE accounts SET last_device_sync = ?, updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), row.id);
    } catch (error) {
      addLog(row.id, null, null, 'refresh_after_kick', 0, error.message);
    }
  }

  return { account: getPublicAccount(row.id), targetCount: targets.length, results, skipped: false };
}

export function listEnabledPrivateAccounts() {
  return getDb().prepare('SELECT * FROM accounts WHERE auto_kick_enabled = 1 ORDER BY id ASC').all();
}

export async function kickPrivateAccountRow(row) {
  return kickAccountDevices(row.id, { refreshAfter: true });
}
