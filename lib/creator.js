import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { getDb, nowIso, parseJsonSafe } from './db.js';
import { normalizeCookies } from './doubao.js';

const CREATE_URL = 'https://www.doubao.com/chat/create-image';
const DEFAULT_MODE = 'video';
const DEFAULT_RATIO = '9:16';
const DEBUG_DIR = path.join(process.cwd(), 'data', 'creator-debug');

function runnerState() {
  if (!globalThis.__doubaoCreatorRunner) {
    globalThis.__doubaoCreatorRunner = {
      running: false,
      runCount: 0,
      currentTaskIds: [],
      lastRunAt: null,
      lastFinishedAt: null,
      lastError: null,
    };
  }
  return globalThis.__doubaoCreatorRunner;
}

function makeBatchId() {
  return `batch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizePromptLines(promptText) {
  return String(promptText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function getAccountRows({ accountIds = null, activeOnly = false } = {}) {
  const db = getDb();
  const ids = Array.isArray(accountIds) && accountIds.length
    ? accountIds.map((id) => Number(id)).filter(Boolean)
    : null;
  const conditions = [];
  const params = [];

  if (activeOnly) {
    conditions.push(`status = 'active'`);
  }

  if (ids?.length) {
    conditions.push(`id IN (${ids.map(() => '?').join(', ')})`);
    params.push(...ids);
  }

  return db.prepare(`
    SELECT *
    FROM accounts
    ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
    ORDER BY id ASC
  `).all(...params);
}

function getRunnableAccounts(accountIds = null) {
  return getAccountRows({ accountIds, activeOnly: true });
}

function summarizeAccounts(rows) {
  return rows.map((row) => ({
    id: row.id,
    doubaoId: row.doubao_id,
    name: row.name,
    avatarUrl: row.avatar_url,
    sourceName: row.source_name,
    status: row.status,
    lastError: row.last_error,
    lastAccountSync: row.last_account_sync,
    cookieCount: row.cookie_count,
    updatedAt: row.updated_at,
  }));
}

function taskRowToPublic(row) {
  return {
    id: row.id,
    batchId: row.batch_id,
    accountId: row.account_id,
    accountName: row.account_name,
    doubaoId: row.doubao_id,
    promptText: row.prompt_text,
    mode: row.mode,
    ratio: row.ratio,
    status: row.status,
    attemptCount: row.attempt_count,
    submitNote: row.submit_note,
    failureReason: row.failure_reason,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    debug: parseJsonSafe(row.debug_json, null),
  };
}

function queryTaskRows({ batchId = null, limit = 80, status = null } = {}) {
  const db = getDb();
  const params = [];
  const where = [];

  if (batchId) {
    where.push('t.batch_id = ?');
    params.push(batchId);
  }
  if (status) {
    where.push('t.status = ?');
    params.push(status);
  }

  const sql = `
    SELECT
      t.*,
      a.name AS account_name,
      a.doubao_id AS doubao_id
    FROM creation_tasks t
    INNER JOIN accounts a ON a.id = t.account_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY t.id DESC
    LIMIT ?
  `;
  params.push(Number(limit) || 80);
  return db.prepare(sql).all(...params);
}

export function getCreatorStatus() {
  const state = runnerState();
  return {
    running: state.running,
    runCount: state.runCount,
    currentTaskIds: [...state.currentTaskIds],
    lastRunAt: state.lastRunAt,
    lastFinishedAt: state.lastFinishedAt,
    lastError: state.lastError,
  };
}

export function buildTaskDistribution(promptText, accountIds = null) {
  const prompts = normalizePromptLines(promptText);
  const accounts = getRunnableAccounts(accountIds);

  if (!accounts.length) {
    return {
      prompts,
      usableAccounts: [],
      totalTasks: prompts.length,
      distribution: [],
    };
  }

  const distribution = accounts.map((account) => ({
    accountId: account.id,
    accountName: account.name,
    doubaoId: account.doubao_id,
    count: 0,
  }));

  prompts.forEach((_, index) => {
    distribution[index % distribution.length].count += 1;
  });

  return {
    prompts,
    usableAccounts: summarizeAccounts(accounts),
    totalTasks: prompts.length,
    distribution,
  };
}

export function listCreatorDashboard() {
  const accounts = summarizeAccounts(getAccountRows());
  const usableAccounts = summarizeAccounts(getRunnableAccounts());
  const tasks = queryTaskRows({ limit: 80 }).map(taskRowToPublic);
  const stats = {
    accounts: usableAccounts.length,
    queued: tasks.filter((task) => task.status === 'queued').length,
    running: tasks.filter((task) => task.status === 'running').length,
    submitted: tasks.filter((task) => task.status === 'submitted').length,
    failed: tasks.filter((task) => task.status === 'failed').length,
  };

  return {
    accounts,
    usableAccounts,
    tasks,
    stats,
    runner: getCreatorStatus(),
  };
}

export function queueCreationTasks(promptText, { accountIds = null, ratio = DEFAULT_RATIO, mode = DEFAULT_MODE } = {}) {
  const prompts = normalizePromptLines(promptText);
  if (!prompts.length) {
    throw new Error('请先输入多行提示词，每行会创建一个任务。');
  }

  const accounts = getRunnableAccounts(accountIds);
  if (!accounts.length) {
    throw new Error('当前没有可用账号，请先导入至少一个豆包 Cookie。');
  }

  const db = getDb();
  const insert = db.prepare(`
    INSERT INTO creation_tasks (
      batch_id, account_id, prompt_text, mode, ratio, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'queued', ?, ?)
  `);

  const batchId = makeBatchId();
  const createdAt = nowIso();
  db.exec('BEGIN');
  try {
    prompts.forEach((prompt, index) => {
      const account = accounts[index % accounts.length];
      insert.run(batchId, account.id, prompt, mode, ratio, createdAt, createdAt);
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return {
    batchId,
    created: prompts.length,
    mode,
    ratio,
    distribution: buildTaskDistribution(promptText, accountIds),
    tasks: queryTaskRows({ batchId, limit: prompts.length }).map(taskRowToPublic).reverse(),
  };
}

export function clearCreationTasks({ statuses = ['queued', 'failed', 'submitted'] } = {}) {
  const allow = Array.isArray(statuses) && statuses.length ? statuses : ['queued'];
  const placeholders = allow.map(() => '?').join(', ');
  const result = getDb().prepare(`
    DELETE FROM creation_tasks
    WHERE status IN (${placeholders})
  `).run(...allow);
  return { deleted: result.changes };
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

async function collectBodyText(page, maxLength = 5000) {
  try {
    return (await page.locator('body').innerText()).slice(0, maxLength);
  } catch {
    return '';
  }
}

function ensureDebugDir() {
  fs.mkdirSync(DEBUG_DIR, { recursive: true });
}

function rememberEvent(store, event) {
  if (store.length < 60) {
    store.push(event);
  }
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

async function dismissPageNoise(page) {
  try {
    const closeButton = page.getByRole('button', { name: '关闭' }).last();
    if (await closeButton.count()) {
      await closeButton.click({ timeout: 1200 }).catch(() => {});
    }
  } catch {}

  await page.evaluate(() => {
    const popup = document.querySelector('#activity-entrance-popup-root');
    if (popup) popup.remove();
  }).catch(() => {});
}

async function isVideoMode(page) {
  const selectedTab = page.locator('[role="tab"][aria-selected="true"]').first();
  const selectedText = await selectedTab.innerText().catch(() => '');
  if (selectedText.includes('视频')) {
    return true;
  }

  const textbox = page.locator('[role="textbox"]').first();
  const text = await textbox.innerText().catch(() => '');
  return text.includes('视频');
}

async function ensureLoggedInForCreation(page, accountName) {
  const body = await collectBodyText(page, 2500);
  const loggedOut = body.includes('\n登录\n') && !body.includes('我的创作') && !(accountName && body.includes(accountName));
  if (loggedOut) {
    throw new Error('Cookie 当前未通过豆包创作页的登录校验，请重新导入最新 Cookie。');
  }
  return body;
}

async function switchToVideoMode(page) {
  if (await isVideoMode(page)) return;

  const candidates = [
    page.getByRole('tab', { name: /视频/ }).first(),
    page.locator('[role="tab"]').filter({ hasText: '视频' }).first(),
    page.locator('button[role="tab"]').filter({ hasText: '视频' }).first(),
    page.locator('button').filter({ hasText: /^视频$/ }).first(),
  ];

  let clicked = false;
  for (const locator of candidates) {
    const count = await locator.count().catch(() => 0);
    if (!count) continue;
    try {
      await locator.click({ timeout: 4_000 });
      clicked = true;
      break;
    } catch {}
  }

  if (!clicked) {
    throw new Error('未找到“视频”切换控件，豆包创作页结构可能已变化。');
  }

  await page.waitForFunction(() => {
    const selected = document.querySelector('[role="tab"][aria-selected="true"]');
    const selectedText = (selected?.textContent || '').trim();
    const textboxText = (document.querySelector('[role="textbox"]')?.textContent || '').trim();
    return selectedText.includes('视频') || textboxText.includes('视频');
  }, { timeout: 6_000 }).catch(() => {});

  if (!(await isVideoMode(page))) {
    throw new Error('切换到“视频”模式失败。');
  }
}

async function selectRatio(page, ratio) {
  await page.getByRole('button', { name: /比例/ }).first().click();
  await page.waitForTimeout(500);
  await page.getByRole('menuitem', { name: ratio }).click();
  await page.waitForTimeout(500);
}

async function fillPrompt(page, prompt) {
  const textbox = page.locator('[role="textbox"]').first();
  await textbox.click();
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(prompt, { delay: 16 });
  await page.waitForTimeout(300);

  let text = await textbox.innerText().catch(() => '');
  if (!text.includes(prompt.trim().slice(0, 6))) {
    await textbox.evaluate((element, value) => {
      element.focus();
      element.textContent = value;
      element.dispatchEvent(new InputEvent('input', { bubbles: true, data: value, inputType: 'insertText' }));
    }, prompt);
    await page.waitForTimeout(300);
    text = await textbox.innerText().catch(() => '');
  }

  if (!text.includes(prompt.trim().slice(0, 6))) {
    throw new Error('提示词写入失败。');
  }
}

async function submitPrompt(page) {
  const sendButton = page.getByRole('button', { name: '发送' });
  await sendButton.click({ force: true });
  await page.waitForTimeout(6000);
}

function buildDebugJson({ pageUrl, body, networkEvents, screenshotPath }) {
  return JSON.stringify({
    pageUrl,
    bodyPreview: body.slice(0, 2000),
    networkEvents,
    screenshotPath,
  });
}

function cleanErrorMessage(error) {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/\u001b\[[0-9;]*m/g, '')
    .replace(/\r/g, '')
    .trim();
}

async function runBrowserTask(taskRow) {
  const chromePath = findChromeExecutable();
  if (!chromePath) {
    throw new Error('未找到本机 Chrome / Edge，可先安装 Chrome 再执行视频创作。');
  }

  const cookies = normalizeCookies(parseJsonSafe(taskRow.cookies_json, []));
  const browserCookies = toPlaywrightCookies(cookies);
  const networkEvents = [];
  let browser;
  let screenshotPath = null;

  try {
    browser = await chromium.launch({
      executablePath: chromePath,
      headless: true,
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 1200 },
      locale: 'zh-CN',
      timezoneId: 'Asia/Shanghai',
    });

    pageSetupNetwork(context, networkEvents);
    await context.addCookies(browserCookies);

    const page = await context.newPage();
    await page.goto(CREATE_URL, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForTimeout(4_500);
    await dismissPageNoise(page);
    await ensureLoggedInForCreation(page, taskRow.name);
    await switchToVideoMode(page);
    await selectRatio(page, taskRow.ratio || DEFAULT_RATIO);
    await fillPrompt(page, taskRow.prompt_text);
    await dismissPageNoise(page);
    await submitPrompt(page);

    const body = await collectBodyText(page, 5000);
    const url = page.url();

    if (url.includes('from_logout=1')) {
      ensureDebugDir();
      screenshotPath = path.join(DEBUG_DIR, `task-${taskRow.id}-logout.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => {});
      throw new Error('发送任务后被豆包重定向到退出页，当前 Cookie 可能已过期或未通过自动化校验。');
    }

    const promptSnippet = taskRow.prompt_text.trim().slice(0, 10);
    const sendRateLimitPassed = networkEvents.some((event) => event.url.includes('/im/message/send_rate_limit') && event.status === 200);
    const likelyAccepted = (promptSnippet && body.includes(promptSnippet))
      || /生成中|处理中|创作中|视频生成请求/.test(body)
      || sendRateLimitPassed;

    if (!likelyAccepted) {
      ensureDebugDir();
      screenshotPath = path.join(DEBUG_DIR, `task-${taskRow.id}-uncertain.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true }).catch(() => {});
      throw new Error('任务发送结果不明确，未能从页面上确认已提交到豆包。');
    }

    return {
      submitNote: sendRateLimitPassed
        ? '已触发发送动作并通过发送限流检查，豆包已接收本次创作请求。'
        : '已完成页面填写与发送点击，页面显示任务已进入创作流程。',
      debugJson: buildDebugJson({
        pageUrl: url,
        body,
        networkEvents,
        screenshotPath,
      }),
    };
  } catch (error) {
    if (browser && !screenshotPath) {
      ensureDebugDir();
      screenshotPath = path.join(DEBUG_DIR, `task-${taskRow.id}-failed.png`);
    }
    const message = cleanErrorMessage(error);
    throw Object.assign(error, {
      message,
      debugJson: buildDebugJson({
        pageUrl: CREATE_URL,
        body: '',
        networkEvents,
        screenshotPath,
      }),
    });
  } finally {
    await browser?.close().catch(() => {});
  }
}

function pageSetupNetwork(context, networkEvents) {
  context.on('response', async (response) => {
    const request = response.request();
    if (request.method() !== 'POST') return;
    if (!response.url().includes('doubao.com')) return;

    let text = '';
    try {
      text = (await response.text()).slice(0, 300);
    } catch {}

    rememberEvent(networkEvents, {
      type: 'response',
      status: response.status(),
      url: response.url(),
      text,
    });
  });
}

function updateTaskState(id, fields) {
  const entries = Object.entries(fields);
  if (!entries.length) return;

  const sql = `
    UPDATE creation_tasks
    SET ${entries.map(([key]) => `${key} = ?`).join(', ')}
    WHERE id = ?
  `;
  getDb().prepare(sql).run(...entries.map(([, value]) => value), Number(id));
}

async function executeTask(taskRow) {
  const startedAt = nowIso();
  updateTaskState(taskRow.id, {
    status: 'running',
    attempt_count: Number(taskRow.attempt_count || 0) + 1,
    started_at: startedAt,
    updated_at: startedAt,
    failure_reason: null,
  });

  try {
    const result = await runBrowserTask(taskRow);
    const finishedAt = nowIso();
    updateTaskState(taskRow.id, {
      status: 'submitted',
      submit_note: result.submitNote,
      debug_json: result.debugJson,
      finished_at: finishedAt,
      updated_at: finishedAt,
    });
    return { taskId: taskRow.id, ok: true };
  } catch (error) {
    const finishedAt = nowIso();
    const message = cleanErrorMessage(error);
    updateTaskState(taskRow.id, {
      status: 'failed',
      failure_reason: message,
      debug_json: error.debugJson || null,
      finished_at: finishedAt,
      updated_at: finishedAt,
    });
    return { taskId: taskRow.id, ok: false, message };
  }
}

async function processAccountQueue(taskRows) {
  const results = [];
  for (const taskRow of taskRows) {
    results.push(await executeTask(taskRow));
  }
  return results;
}

export async function runCreationQueue({ batchId = null, limit = null } = {}) {
  const state = runnerState();
  if (state.running) {
    return { skipped: true, message: '已有一轮创作任务在执行中。', runner: getCreatorStatus() };
  }

  const db = getDb();
  const params = [];
  const where = [`t.status = 'queued'`];
  if (batchId) {
    where.push('t.batch_id = ?');
    params.push(batchId);
  }

  const sql = `
    SELECT t.*, a.name, a.doubao_id, a.cookies_json
    FROM creation_tasks t
    INNER JOIN accounts a ON a.id = t.account_id
    WHERE ${where.join(' AND ')}
    ORDER BY t.id ASC
    ${limit ? `LIMIT ${Number(limit)}` : ''}
  `;
  const tasks = db.prepare(sql).all(...params);
  if (!tasks.length) {
    return { skipped: true, message: '当前没有待执行的创作任务。', runner: getCreatorStatus() };
  }

  state.running = true;
  state.lastRunAt = nowIso();
  state.lastError = null;
  state.currentTaskIds = tasks.map((task) => task.id);

  try {
    const grouped = new Map();
    for (const task of tasks) {
      if (!grouped.has(task.account_id)) grouped.set(task.account_id, []);
      grouped.get(task.account_id).push(task);
    }

    const settled = await Promise.all(
      [...grouped.values()].map((rows) => processAccountQueue(rows)),
    );

    state.runCount += 1;
    return {
      skipped: false,
      processed: tasks.length,
      results: settled.flat(),
      runner: getCreatorStatus(),
    };
  } catch (error) {
    state.lastError = error.message;
    throw error;
  } finally {
    state.running = false;
    state.currentTaskIds = [];
    state.lastFinishedAt = nowIso();
  }
}
