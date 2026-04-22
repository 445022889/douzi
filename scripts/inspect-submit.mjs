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
const events = [];
page.on('request', (req) => {
  if (req.method() !== 'POST') return;
  if (!req.url().includes('doubao.com')) return;
  events.push({ type: 'request', method: req.method(), url: req.url(), postData: (req.postData() || '').slice(0, 300) });
});
page.on('response', async (res) => {
  if (res.request().method() !== 'POST') return;
  if (!res.url().includes('doubao.com')) return;
  let text = '';
  try { text = (await res.text()).slice(0, 500); } catch {}
  events.push({ type: 'response', status: res.status(), url: res.url(), text });
});

await page.goto('https://www.doubao.com/chat/create-image', { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForTimeout(4000);

const closeBtn = page.getByRole('button', { name: '关闭' }).last();
if (await closeBtn.count()) {
  try { await closeBtn.click({ timeout: 2000 }); } catch {}
}
await page.evaluate(() => {
  const popup = document.querySelector('#activity-entrance-popup-root');
  if (popup) popup.remove();
});

await page.getByRole('button', { name: /图像\s*视频|视频/ }).first().click();
await page.waitForTimeout(1200);
await page.getByRole('button', { name: /比例/ }).first().click();
await page.waitForTimeout(800);
await page.getByRole('menuitem', { name: '9:16' }).click();
await page.waitForTimeout(800);
const box = page.locator('[role="textbox"]').first();
await box.click();
await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
await page.keyboard.type('自动化测试任务，请忽略。一个女生在海边回头微笑，电影感，9:16短视频。', { delay: 20 });
await page.waitForTimeout(1000);
const sendBtn = page.getByRole('button', { name: '发送' });
await sendBtn.click({ force: true });
await page.waitForTimeout(10000);
console.log(JSON.stringify({ url: page.url(), body: (await page.locator('body').innerText()).slice(0, 5000), events }, null, 2));
await page.screenshot({ path: 'tmp-create-image-submit.png', fullPage: true });
await browser.close();
