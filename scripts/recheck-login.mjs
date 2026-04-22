import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

function normalizeCookies(input) {
  const data = typeof input === 'string' ? JSON.parse(input) : input;
  const list = Array.isArray(data) ? data : Array.isArray(data?.cookies) ? data.cookies : [];
  return list.map((item) => ({
    name: String(item.name),
    value: item.value == null ? '' : String(item.value),
    domain: item.domain ? String(item.domain) : '.doubao.com',
    path: item.path ? String(item.path) : '/',
    expirationDate: item.expirationDate ?? item.expires ?? undefined,
    httpOnly: Boolean(item.httpOnly),
    secure: Boolean(item.secure),
    sameSite: item.sameSite ?? undefined,
  }));
}
function toPlaywrightSameSite(value) {
  if (value == null || value === '') return undefined;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'strict') return 'Strict';
  if (normalized === 'lax') return 'Lax';
  if (normalized === 'none' || normalized === 'no_restriction' || normalized === 'no restriction') return 'None';
  return undefined;
}
function toPlaywrightCookies(cookies) {
  return cookies.filter((c) => String(c.domain || '').includes('doubao.com')).map((cookie) => {
    const sameSite = toPlaywrightSameSite(cookie.sameSite);
    const expires = typeof cookie.expirationDate === 'number' ? cookie.expirationDate : (typeof cookie.expires === 'number' ? cookie.expires : undefined);
    return {
      name: String(cookie.name),
      value: cookie.value == null ? '' : String(cookie.value),
      domain: String(cookie.domain || '.doubao.com'),
      path: String(cookie.path || '/'),
      httpOnly: Boolean(cookie.httpOnly),
      secure: sameSite === 'None' ? true : Boolean(cookie.secure),
      ...(typeof expires === 'number' ? { expires } : {}),
      ...(sameSite ? { sameSite } : {}),
    };
  });
}
const raw = JSON.parse(await fs.readFile('doubao-test.json', 'utf8'));
const cookies = toPlaywrightCookies(normalizeCookies(raw));
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1200 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
await context.addCookies(cookies);
const page = await context.newPage();
await page.goto('https://www.doubao.com/chat/create-image', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(8000);
const body = (await page.locator('body').innerText()).slice(0, 3000);
console.log(JSON.stringify({ url: page.url(), body }, null, 2));
await page.screenshot({ path: 'tmp-login-check.png', fullPage: true });
await browser.close();
