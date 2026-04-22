import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const APP_URL = 'http://127.0.0.1:3210';

function npmCli() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ].filter(Boolean);

  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error('未找到 npm-cli.js，无法启动 Next 开发服务。');
  }
  return found;
}

function electronBinary() {
  const candidates = process.platform === 'win32'
    ? [path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')]
    : [path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron')];

  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    throw new Error('未找到 Electron 可执行文件，请先执行 npm install。');
  }
  return found;
}

async function waitForUrl(url, timeoutMs = 120000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url, { cache: 'no-store' });
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`等待 Next 服务超时：${url}`);
}

async function isUrlReady(url) {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    return response.ok;
  } catch {
    return false;
  }
}

let nextProcess = null;

let electronProcess = null;

function cleanup() {
  electronProcess?.kill();
  nextProcess?.kill();
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

try {
  const exists = await isUrlReady(APP_URL);
  if (!exists) {
    nextProcess = spawn(process.execPath, [npmCli(), 'run', 'dev', '--', '--hostname', '127.0.0.1', '--port', '3210'], {
      cwd: ROOT,
      stdio: 'inherit',
      env: process.env,
    });
    await waitForUrl(APP_URL);
  }
  electronProcess = spawn(electronBinary(), [path.join(__dirname, 'main.mjs')], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      DOUBAO_APP_URL: APP_URL,
    },
  });

  electronProcess.on('exit', (code) => {
    nextProcess?.kill();
    process.exit(code ?? 0);
  });
} catch (error) {
  console.error(error);
  cleanup();
  process.exit(1);
}
