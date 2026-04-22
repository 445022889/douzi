export const DOUBAO_AID = '497858';
export const DOUBAO_REAL_AID = '497858';
export const DOUBAO_PC_VERSION = '2.41.0';
export const PASSPORT_SDK_VERSION = '4.1.5';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0 Safari/537.36';

export function normalizeCookies(input) {
  let data = input;
  if (typeof input === 'string') {
    const text = input.trim();
    if (!text) throw new Error('cookie JSON 为空');
    data = JSON.parse(text);
  }

  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.cookies)
      ? data.cookies
      : Array.isArray(data?.data)
        ? data.data
        : null;

  if (!Array.isArray(list)) {
    throw new Error('不支持的 cookie JSON 格式：需要数组或 { cookies: [...] }');
  }

  const normalized = list
    .filter((item) => item && typeof item.name === 'string')
    .map((item) => ({
      name: String(item.name),
      value: item.value == null ? '' : String(item.value),
      domain: item.domain ? String(item.domain) : '.doubao.com',
      path: item.path ? String(item.path) : '/',
      expirationDate: item.expirationDate ?? item.expires ?? undefined,
      httpOnly: Boolean(item.httpOnly),
      secure: Boolean(item.secure),
      sameSite: item.sameSite ?? undefined,
    }));

  if (!normalized.length) throw new Error('没有识别到有效 cookie');
  return normalized;
}

export function getCookieValue(cookies, name) {
  return cookies.find((cookie) => cookie.name === name)?.value || '';
}

export function buildCookieHeader(cookies) {
  const pairs = [];
  const seen = new Set();
  for (const cookie of cookies) {
    if (!cookie?.name || seen.has(cookie.name)) continue;
    seen.add(cookie.name);
    pairs.push(`${cookie.name}=${cookie.value ?? ''}`);
  }
  return pairs.join('; ');
}

function baseHeaders(cookies, extra = {}) {
  return {
    'User-Agent': UA,
    Accept: 'application/json, text/plain, */*',
    Origin: 'https://www.doubao.com',
    Referer: 'https://www.doubao.com/flow-account/setting-flow-web/device-list?biz_name=doubao',
    Cookie: buildCookieHeader(cookies),
    'Agw-Js-Conv': 'str',
    ...extra,
  };
}

async function readJsonResponse(response, label) {
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${label} 返回非 JSON：HTTP ${response.status} ${text.slice(0, 120)}`);
  }
  if (!response.ok) {
    throw new Error(`${label} HTTP ${response.status}: ${JSON.stringify(json).slice(0, 200)}`);
  }
  return json;
}

async function fetchJson(url, options, label) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(options?.timeoutMs || 25_000),
  });
  return readJsonResponse(response, label);
}

export async function fetchAccountInfo(cookies) {
  const url = new URL('https://www.doubao.com/passport/account/info/v2/');
  url.searchParams.set('aid', DOUBAO_AID);
  url.searchParams.set('account_sdk_source', 'web');
  url.searchParams.set('sdk_version', '2.2.11-doubao.0');

  const json = await fetchJson(
    url,
    {
      method: 'GET',
      headers: baseHeaders(cookies, {
        Referer: 'https://www.doubao.com/flow-account/setting-flow-web?biz_name=doubao',
      }),
    },
    '账号信息接口',
  );

  if (!json?.data || json.message !== 'success') {
    throw new Error(`读取账号信息失败：${JSON.stringify(json).slice(0, 200)}`);
  }
  return json.data;
}

export async function fetchRawDeviceList(cookies) {
  const url = new URL('https://www.doubao.com/passport/safe/login_device/list/');
  url.searchParams.set('passport_jssdk_version', PASSPORT_SDK_VERSION);
  url.searchParams.set('passport_jssdk_type', 'normal');
  url.searchParams.set('is_from_ttaccountsdk', '1');
  url.searchParams.set('aid', DOUBAO_AID);
  url.searchParams.set('language', 'zh');
  url.searchParams.set('account_app_language', 'zh-CN');
  url.searchParams.set('multi_login', '1');
  url.searchParams.set('account_sdk_source', 'web');

  const body = new URLSearchParams({
    need_group_app_id: '1',
    need_check_session_login_status: '1',
    include_web: '1',
  });

  const json = await fetchJson(
    url,
    {
      method: 'POST',
      headers: baseHeaders(cookies, {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      }),
      body,
    },
    '登录设备列表接口',
  );

  if (json.message !== 'success' || !Array.isArray(json.data)) {
    throw new Error(`读取设备列表失败：${JSON.stringify(json).slice(0, 200)}`);
  }
  return json.data;
}

export async function filterDeviceList(cookies, devices) {
  const json = await fetchJson(
    'https://www.doubao.com/alice/user/filter_device_list',
    {
      method: 'POST',
      headers: baseHeaders(cookies, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({ device_list: devices }),
    },
    '设备列表过滤接口',
  );

  if (json.code !== 0 || !Array.isArray(json.data)) {
    // 过滤接口只是豆包 UI 的二次整理，失败时保留原始 passport 列表。
    return devices;
  }
  return json.data;
}

export async function fetchDeviceList(cookies) {
  const raw = await fetchRawDeviceList(cookies);
  return filterDeviceList(cookies, raw);
}

export function getDoubaoId(accountInfo) {
  return String(accountInfo?.user_id_str || accountInfo?.user_id || accountInfo?.sec_user_id || '').trim();
}

function passportCsrf(cookies) {
  return getCookieValue(cookies, 'passport_csrf_token') || getCookieValue(cookies, 'passport_csrf_token_default');
}

export async function deletePassportDevice(cookies, device) {
  const csrf = passportCsrf(cookies);
  if (!csrf) throw new Error('缺少 passport_csrf_token，无法调用设备退出接口');

  const url = new URL('https://www.doubao.com/passport/safe/login_device/del/');
  url.searchParams.set('passport_jssdk_version', PASSPORT_SDK_VERSION);
  url.searchParams.set('passport_jssdk_type', 'normal');
  url.searchParams.set('is_from_ttaccountsdk', '1');
  url.searchParams.set('aid', DOUBAO_AID);
  url.searchParams.set('language', 'zh');
  url.searchParams.set('account_app_language', 'zh-CN');
  url.searchParams.set('multi_login', '1');
  url.searchParams.set('account_sdk_source', 'web');

  const isLark = Number(device.LoginAPPSource ?? device.login_app_source) === 2;
  const body = new URLSearchParams();
  if (isLark && device.SessionUUID) {
    body.set('session_uuid', String(device.SessionUUID));
  } else {
    body.set('del_did', String(device.StrDid || device.str_did || device.Did || device.did));
    body.set('kick_app_id', String(device.AppId || device.app_id || DOUBAO_AID));
    body.set('delete_device_type', String(device.DeviceType ?? device.device_type ?? 2));
  }

  const json = await fetchJson(
    url,
    {
      method: 'POST',
      headers: baseHeaders(cookies, {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'x-tt-passport-csrf-token': csrf,
      }),
      body,
    },
    '设备退出 passport 接口',
  );

  if (json.message !== 'success' || json.data?.error_code) {
    const code = json.data?.error_code ?? 'unknown';
    const desc = json.data?.description || json.message || 'unknown error';
    throw new Error(`passport 退出失败：${code} ${desc}`);
  }
  return json;
}

export async function accountManagerLogout(cookies, device) {
  const url = new URL('https://www.doubao.com/alice/account_manager/logout');
  url.searchParams.set('version_code', '20800');
  url.searchParams.set('language', 'zh');
  url.searchParams.set('device_platform', 'web');
  url.searchParams.set('aid', DOUBAO_AID);
  url.searchParams.set('real_aid', DOUBAO_REAL_AID);
  url.searchParams.set('pkg_type', 'release_version');
  url.searchParams.set('region', 'CN');
  url.searchParams.set('device_id', '0');
  url.searchParams.set('use-olympus-account', '1');
  url.searchParams.set('pc_version', DOUBAO_PC_VERSION);

  const json = await fetchJson(
    url,
    {
      method: 'POST',
      headers: baseHeaders(cookies, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        logout_device_id: String(device.StrDid || device.str_did || device.Did || device.did),
        is_logout_all: false,
      }),
    },
    '设备退出 account_manager 接口',
  );

  if (json.code !== 0) {
    throw new Error(`account_manager 退出失败：${json.code} ${json.msg || ''}`);
  }
  return json;
}

export async function kickDevice(cookies, device) {
  const results = [];
  let passportOk = false;

  try {
    const passport = await deletePassportDevice(cookies, device);
    passportOk = true;
    results.push({ step: 'passport', ok: true, response: passport });
  } catch (error) {
    results.push({ step: 'passport', ok: false, message: error.message });
  }

  try {
    const manager = await accountManagerLogout(cookies, device);
    results.push({ step: 'account_manager', ok: true, response: manager });
  } catch (error) {
    results.push({ step: 'account_manager', ok: false, message: error.message });
  }

  const ok = results.some((item) => item.ok) && passportOk;
  if (!ok) {
    const message = results.map((item) => `${item.step}: ${item.ok ? 'ok' : item.message}`).join('; ');
    throw new Error(message);
  }
  return results;
}
