import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36';
const raw = JSON.parse(await fs.readFile('doubao-test.json', 'utf8'));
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

const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1200 },
  userAgent: UA,
  locale: 'zh-CN',
  timezoneId: 'Asia/Shanghai',
});
await context.addCookies(cookies.filter((c) => c.domain.includes('doubao.com')));
const page = await context.newPage();
await page.goto('https://www.doubao.com/chat/create-image', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(4000);
console.log('before:', page.url(), (await page.locator('body').innerText()).slice(0, 600));
await browser.close();
