import { addLog, kickPrivateAccountRow, listEnabledPrivateAccounts } from './accounts.js';

const INTERVAL_MS = 2 * 60 * 1000;

function state() {
  if (!globalThis.__doubaoScheduler) {
    globalThis.__doubaoScheduler = {
      started: false,
      running: false,
      timer: null,
      lastRunAt: null,
      lastFinishedAt: null,
      lastError: null,
      runCount: 0,
    };
  }
  return globalThis.__doubaoScheduler;
}

export function ensureScheduler() {
  const s = state();
  if (!s.started) {
    s.started = true;
    s.timer = setInterval(() => {
      runAutoKick('interval').catch((error) => {
        state().lastError = error.message;
      });
    }, INTERVAL_MS);
    s.timer.unref?.();
  }
  return getSchedulerStatus();
}

export function getSchedulerStatus() {
  const s = state();
  return {
    started: s.started,
    running: s.running,
    intervalMs: INTERVAL_MS,
    lastRunAt: s.lastRunAt,
    lastFinishedAt: s.lastFinishedAt,
    lastError: s.lastError,
    runCount: s.runCount,
  };
}

export async function runAutoKick(reason = 'manual') {
  ensureScheduler();
  const s = state();
  if (s.running) return { skipped: true, message: '已有一轮自动踢设备正在执行', status: getSchedulerStatus() };

  s.running = true;
  s.lastRunAt = new Date().toISOString();
  s.lastError = null;
  const accounts = listEnabledPrivateAccounts();
  const results = [];

  try {
    for (const account of accounts) {
      try {
        const result = await kickPrivateAccountRow(account);
        results.push({ accountId: account.id, doubaoId: account.doubao_id, ok: true, result });
      } catch (error) {
        addLog(account.id, null, null, `auto_${reason}`, 0, error.message);
        results.push({ accountId: account.id, doubaoId: account.doubao_id, ok: false, message: error.message });
      }
    }
    s.runCount += 1;
    return { skipped: false, accounts: accounts.length, results, status: getSchedulerStatus() };
  } catch (error) {
    s.lastError = error.message;
    throw error;
  } finally {
    s.running = false;
    s.lastFinishedAt = new Date().toISOString();
  }
}
