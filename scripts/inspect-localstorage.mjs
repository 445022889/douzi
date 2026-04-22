import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

const raw = JSON.parse(await fs.readFile('doubao-test.json', 'utf8'));
const get = (name) => raw.find((item) => item.name === name)?.value || '';
const uid = get('uid_tt') || get('uid_tt_ss') || '';
const cookies = raw.map((item) => ({
  name: String(item.name),
  value: item.value == null ? '' : String(item.value),
  domain: item.domain ? String(item.domain) : '.doubao.com',
  path: item.path ? String(item.path) : '/',
  expires: typeof item.expirationDate === 'number' ? item.expirationDate : (typeof item.expires === 'number' ? item.expires : -1),
  httpOnly: Boolean(item.httpOnly),
  secure: Boolean(item.secure),
  sameSite: item.sameSite === 'no_restriction' ? 'None' : item.sameSite === 'lax' ? 'Lax' : item.sameSite === 'strict' ? 'Strict' : 'Lax',
}));
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1200 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
await context.addInitScript(({ uid }) => {
  try {
    localStorage.setItem('flow_web_has_login', 'true');
    if (uid) localStorage.setItem('flow_tea_user_id', String(uid));
  } catch {}
}, { uid });
await context.addCookies(cookies.filter((c) => c.domain.includes('doubao.com')));
const page = await context.newPage();
await page.goto('https://www.doubao.com/chat/create-image', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(6000);
console.log(JSON.stringify({
  url: page.url(),
  body: (await page.locator('body').innerText()).slice(0, 1200)
}, null, 2));
await browser.close();
