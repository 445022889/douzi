import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const standaloneDir = path.join(ROOT, '.next', 'standalone');
const staticSrc = path.join(ROOT, '.next', 'static');
const outDir = path.join(ROOT, 'runtime-resources', 'next-standalone');
const staticDest = path.join(outDir, '.next', 'static');
const skipDirs = new Set([
  path.join(standaloneDir, 'data'),
  path.join(standaloneDir, 'dist'),
  path.join(standaloneDir, 'dist-resources'),
  path.join(standaloneDir, 'node_modules', 'electron'),
]);

function ensureExists(target, label) {
  if (!fs.existsSync(target)) {
    throw new Error(`${label} 不存在：${target}`);
  }
}

function resetDir(target) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
}

function shouldSkip(source) {
  for (const skipPath of skipDirs) {
    if (source === skipPath || source.startsWith(`${skipPath}${path.sep}`)) {
      return true;
    }
  }
  return false;
}

function copyRecursive(source, destination) {
  if (shouldSkip(source)) return;
  const stat = fs.statSync(source);
  if (stat.isDirectory()) {
    fs.mkdirSync(destination, { recursive: true });
    for (const entry of fs.readdirSync(source)) {
      copyRecursive(path.join(source, entry), path.join(destination, entry));
    }
    return;
  }

  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

try {
  ensureExists(standaloneDir, 'Next standalone 输出');
  ensureExists(staticSrc, 'Next static 输出');

  resetDir(path.dirname(outDir));
  copyRecursive(standaloneDir, outDir);
  copyRecursive(staticSrc, staticDest);

  console.log(`已准备精简后的 standalone 资源：${outDir}`);
} catch (error) {
  console.error('[prepare-standalone] 失败：', error?.stack || error?.message || error);
  process.exit(1);
}
