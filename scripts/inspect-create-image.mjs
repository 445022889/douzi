import fs from 'node:fs/promises';
import { chromium } from 'playwright-core';

const chromePath = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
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
const context = await browser.newContext();
await context.addCookies(cookies.filter((c) => c.domain.includes('doubao.com')));
const page = await context.newPage();
await page.goto('https://www.doubao.com/chat/create-image', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(12000);
await page.screenshot({ path: 'tmp-create-image-auth.png', fullPage: true });
const data = await page.evaluate(() => {
  const texts = Array.from(document.querySelectorAll('button,[role="button"],input,textarea,[contenteditable="true"],[role="option"],[role="menuitem"]')).map((el) => ({
    tag: el.tagName,
    role: el.getAttribute('role'),
    text: (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
    placeholder: el.getAttribute('placeholder') || '',
    aria: el.getAttribute('aria-label') || '',
    title: el.getAttribute('title') || '',
  })).filter((item) => item.text || item.placeholder || item.aria || item.title);
  return {
    url: location.href,
    title: document.title,
    bodyText: document.body.innerText.slice(0, 4000),
    controls: texts.slice(0, 250),
  };
});
console.log(JSON.stringify(data, null, 2));
await browser.close();
