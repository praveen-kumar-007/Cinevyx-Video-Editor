/// <reference lib="webworker" />
import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type { DbRequest, DbResponse } from './protocol';
import { MIGRATIONS } from './schema';

interface Db {
  exec(opts: { sql: string; bind?: unknown; rowMode?: 'object'; returnValue?: 'resultRows' }): unknown;
}

let db: Db | null = null;
let persistent = false;
let sqliteVersion = '';

async function open(): Promise<void> {
  if (db) return;
  const sqlite3 = await sqlite3InitModule();
  sqliteVersion = sqlite3.version.libVersion;
  try {
    const pool = await sqlite3.installOpfsSAHPoolVfs({ name: 'cinevyx-pool', directory: '.cinevyx-db', initialCapacity: 8 });
    db = new pool.OpfsSAHPoolDb('/cinevyx.sqlite3') as unknown as Db;
    persistent = true;
  } catch (err) {
    // OPFS sync handles unavailable (private mode, old WebView, or another tab holds the pool).
    console.warn('[db] OPFS unavailable, using in-memory database:', err);
    db = new sqlite3.oo1.DB(':memory:') as unknown as Db;
    persistent = false;
  }
  db.exec({ sql: 'PRAGMA foreign_keys = ON;' });
  const rows = db.exec({ sql: 'PRAGMA user_version;', rowMode: 'object', returnValue: 'resultRows' }) as { user_version: number }[];
  let version = rows[0]?.user_version ?? 0;
  for (; version < MIGRATIONS.length; version++) {
    db.exec({ sql: `BEGIN; ${MIGRATIONS[version]} PRAGMA user_version = ${version + 1}; COMMIT;` });
  }
}

self.onmessage = async (ev: MessageEvent<DbRequest>) => {
  const req = ev.data;
  let res: DbResponse;
  try {
    await open();
    let rows: Record<string, unknown>[] = [];
    if (req.type === 'exec') {
      rows = db!.exec({ sql: req.sql, bind: req.params.length ? req.params : undefined, rowMode: 'object', returnValue: 'resultRows' }) as Record<string, unknown>[];
    }
    res = { id: req.id, ok: true, rows, persistent, sqliteVersion };
  } catch (err) {
    res = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  (self as unknown as Worker).postMessage(res);
};
