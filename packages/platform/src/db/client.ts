import type { DbClient } from '../types';
import type { DbRequest, DbResponse, SqlParam } from './protocol';

export async function openDbClient(): Promise<DbClient> {
  const worker = new Worker(new URL('./db.worker.ts', import.meta.url), { type: 'module', name: 'cinevyx-db' });
  let nextId = 1;
  const pending = new Map<number, { resolve: (r: Extract<DbResponse, { ok: true }>) => void; reject: (e: Error) => void }>();
  worker.onmessage = (ev: MessageEvent<DbResponse>) => {
    const p = pending.get(ev.data.id);
    if (!p) return;
    pending.delete(ev.data.id);
    if (ev.data.ok) p.resolve(ev.data);
    else p.reject(new Error(ev.data.error));
  };
  worker.onerror = (ev) => {
    for (const p of pending.values()) p.reject(new Error(ev.message || 'Database worker failed'));
    pending.clear();
  };
  const call = (req: DbRequest) =>
    new Promise<Extract<DbResponse, { ok: true }>>((resolve, reject) => {
      pending.set(req.id, { resolve, reject });
      worker.postMessage(req);
    });
  const opened = await call({ id: nextId++, type: 'open' });
  return {
    persistent: opened.persistent,
    sqliteVersion: opened.sqliteVersion,
    async exec(sql: string, params: readonly SqlParam[] = []) {
      return (await call({ id: nextId++, type: 'exec', sql, params })).rows;
    },
  };
}
