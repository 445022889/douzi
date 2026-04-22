import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function getDataDir() {
  return process.env.DOUBAO_DATA_DIR || path.join(process.cwd(), 'data');
}

function getDbFile() {
  return path.join(getDataDir(), 'doubao-manager.sqlite');
}

function initialize(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      doubao_id TEXT NOT NULL UNIQUE,
      mobile TEXT,
      sec_user_id TEXT,
      name TEXT,
      screen_name TEXT,
      avatar_url TEXT,
      cookies_json TEXT NOT NULL,
      cookie_count INTEGER NOT NULL DEFAULT 0,
      source_name TEXT,
      auto_kick_enabled INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'active',
      last_error TEXT,
      last_account_sync TEXT,
      last_device_sync TEXT,
      last_kick_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS devices (
      account_id INTEGER NOT NULL,
      str_did TEXT NOT NULL,
      did TEXT,
      device_name TEXT,
      app_id INTEGER,
      app_name TEXT,
      device_type INTEGER,
      os TEXT,
      location TEXT,
      ip TEXT,
      login_status INTEGER,
      is_local INTEGER,
      last_use_time TEXT,
      last_use_timestamp INTEGER,
      login_time INTEGER,
      login_app_source INTEGER,
      session_uuid TEXT,
      raw_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (account_id, str_did),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS kick_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL,
      str_did TEXT,
      device_name TEXT,
      action TEXT NOT NULL,
      success INTEGER NOT NULL,
      message TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS creation_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id TEXT NOT NULL,
      account_id INTEGER NOT NULL,
      prompt_text TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'video',
      ratio TEXT NOT NULL DEFAULT '9:16',
      status TEXT NOT NULL DEFAULT 'queued',
      attempt_count INTEGER NOT NULL DEFAULT 0,
      submit_note TEXT,
      failure_reason TEXT,
      debug_json TEXT,
      started_at TEXT,
      finished_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_creation_tasks_status_created_at
      ON creation_tasks(status, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_creation_tasks_batch_id
      ON creation_tasks(batch_id);

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS workspace_snapshots (
      account_id INTEGER PRIMARY KEY,
      tabs_json TEXT NOT NULL,
      active_url TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
    );
  `);

  const accountColumns = db.prepare(`PRAGMA table_info(accounts)`).all();
  const accountColumnNames = new Set(accountColumns.map((column) => column.name));
  if (!accountColumnNames.has('mobile')) {
    db.exec(`ALTER TABLE accounts ADD COLUMN mobile TEXT`);
  }
}

export function getDb() {
  const dbFile = getDbFile();
  if (
    globalThis.__doubaoManagerDb &&
    globalThis.__doubaoManagerDbPath &&
    globalThis.__doubaoManagerDbPath !== dbFile
  ) {
    try {
      globalThis.__doubaoManagerDb.close();
    } catch {}
    globalThis.__doubaoManagerDb = null;
    globalThis.__doubaoManagerDbPath = null;
  }

  if (!globalThis.__doubaoManagerDb) {
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
    const db = new DatabaseSync(dbFile);
    initialize(db);
    globalThis.__doubaoManagerDb = db;
    globalThis.__doubaoManagerDbPath = dbFile;
  }
  return globalThis.__doubaoManagerDb;
}

export function nowIso() {
  return new Date().toISOString();
}

export function asBool(value) {
  return value ? 1 : 0;
}

export function parseJsonSafe(text, fallback = null) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}
