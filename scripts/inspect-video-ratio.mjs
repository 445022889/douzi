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
const context = await browser.newContext({ viewport: { width: 1440, height: 1200 } });
await context.addCookies(cookies.filter((c) => c.domain.includes('doubao.com')));
const page = await context.newPage();
await page.goto('https://www.doubao.com/chat/create-image', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(5000);

const before = await page.evaluate(() => ({
  body: document.body.innerText.slice(0, 1200),
  textboxCount: document.querySelectorAll('[role="textbox"],textarea,[contenteditable="true"]').length,
}));

const videoButton = page.getByRole('button', { name: /图像\s*视频|视频/ }).first();
await videoButton.click();
await page.waitForTimeout(1500);

const afterVideo = await page.evaluate(() => ({
  body: document.body.innerText.slice(0, 1600),
  controls: Array.from(document.querySelectorAll('button,[role="button"],[role="textbox"],textarea,[contenteditable="true"]')).map((el) => ({
    tag: el.tagName,
    role: el.getAttribute('role'),
    text: (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 80),
    placeholder: el.getAttribute('placeholder') || '',
    aria: el.getAttribute('aria-label') || ''
  })).filter((item) => item.text || item.placeholder || item.aria).slice(0, 80),
}));

const ratioBtn = page.getByRole('button', { name: /比例/ }).first();
await ratioBtn.click();
await page.waitForTimeout(1200);

const ratioState = await page.evaluate(() => ({
  body: document.body.innerText.slice(0, 2200),
  options: Array.from(document.querySelectorAll('[role="option"], [role="menuitem"], li, button, div')).map((el) => ({
    role: el.getAttribute('role'),
    text: (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60),
  })).filter((item) => ['1:1','3:4','4:3','9:16','16:9','21:9'].includes(item.text)).slice(0, 20),
}));

console.log(JSON.stringify({ before, afterVideo, ratioState }, null, 2));
await page.screenshot({ path: 'tmp-create-image-video-ratio.png', fullPage: true });
await browser.close();
