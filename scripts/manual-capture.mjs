import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright-core';

const ROOT = process.cwd();
const DB_PATH = path.join(ROOT, 'data', 'doubao-manager.sqlite');
const CAPTURE_ROOT = path.join(ROOT, 'data', 'manual-capture');

function nowStamp() {
  const date = new Date();
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function findChromeExecutable() {
  const candidates = [
    process.env.DOUBAO_CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);

  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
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
  return cookies
    .filter((cookie) => String(cookie.domain || '').includes('doubao.com'))
    .map((cookie) => {
      const sameSite = toPlaywrightSameSite(cookie.sameSite);
      const expires = typeof cookie.expirationDate === 'number'
        ? cookie.expirationDate
        : (typeof cookie.expires === 'number' ? cookie.expires : undefined);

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

function loadAccount(accountId) {
  const db = new DatabaseSync(DB_PATH);
  if (accountId) {
    return db.prepare('SELECT * FROM accounts WHERE id = ?').get(Number(accountId));
  }

  return db.prepare("SELECT * FROM accounts WHERE status = 'active' ORDER BY id ASC LIMIT 1").get();
}

async function main() {
  const accountId = process.argv[2] ? Number(process.argv[2]) : null;
  const row = loadAccount(accountId);
  if (!row) {
    throw new Error(accountId ? `未找到账号 #${accountId}` : '未找到可用账号');
  }

  const chromePath = findChromeExecutable();
  if (!chromePath) {
    throw new Error('未找到 Chrome / Edge 可执行文件');
  }

  const timestamp = nowStamp();
  const captureDir = path.join(CAPTURE_ROOT, `${timestamp}-account-${row.id}`);
  fs.mkdirSync(captureDir, { recursive: true });

  const harPath = path.join(captureDir, 'capture.har');
  const storagePath = path.join(captureDir, 'storage-state.json');
  const metaPath = path.join(captureDir, 'meta.json');
  const consolePath = path.join(captureDir, 'console.log');
  const pageInfoPath = path.join(captureDir, 'page-info.json');

  const cookies = JSON.parse(row.cookies_json || '[]');
  const browserCookies = toPlaywrightCookies(cookies);
  const consoleLines = [];
  const pageInfo = {
    startUrl: 'https://www.doubao.com/chat/create-image',
    startedAt: new Date().toISOString(),
    account: {
      id: row.id,
      name: row.name,
      doubaoId: row.doubao_id,
    },
  };

  const browser = await chromium.launch({
    executablePath: chromePath,
    headless: false,
    slowMo: 60,
  });

  const context = await browser.newContext({
    viewport: { width: 1440, height: 1200 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    recordHar: {
      path: harPath,
      mode: 'full',
      content: 'embed',
      urlFilter: /doubao\.com|doubaoimg\.com|byteimg\.com|ibytedtos\.com/i,
    },
  });

  await context.addCookies(browserCookies);
  const page = await context.newPage();

  page.on('console', (message) => {
    consoleLines.push(`[${new Date().toISOString()}] ${message.type()}: ${message.text()}`);
  });

  page.on('pageerror', (error) => {
    consoleLines.push(`[${new Date().toISOString()}] pageerror: ${error.message}`);
  });

  await page.goto(pageInfo.startUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  await page.waitForTimeout(4_000);

  pageInfo.readyAt = new Date().toISOString();
  pageInfo.initialTitle = await page.title().catch(() => '');
  pageInfo.initialUrl = page.url();
  pageInfo.instructions = [
    '请在这个浏览器里手工完成一次视频创作。',
    '建议流程：切到视频 -> 选择 9:16 -> 输入测试提示词 -> 点击发送。',
    '等待视频结果出来后，直接关闭这个页面（标签页或窗口）即可结束抓包。',
  ];

  fs.writeFileSync(metaPath, JSON.stringify(pageInfo, null, 2), 'utf8');
  console.log(`手工抓包已启动：${captureDir}`);
  console.log(`账号：#${row.id} ${row.name} / ${row.doubao_id}`);
  console.log('请在弹出的浏览器中手工完成一次视频创作，结果出来后关闭该页面。');

  await page.waitForEvent('close', { timeout: 0 });

  const pages = context.pages();
  if (!pages.length) {
    await context.storageState({ path: storagePath }).catch(() => {});
  }

  fs.writeFileSync(consolePath, consoleLines.join('\n'), 'utf8');
  await context.close();
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
