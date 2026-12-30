export type SqlParam = string | number | null | Uint8Array;
export type DbRequest =
  | { id: number; type: 'open' }
  | { id: number; type: 'exec'; sql: string; params: readonly SqlParam[] };
export type DbResponse =
  | { id: number; ok: true; rows: Record<string, unknown>[]; persistent: boolean; sqliteVersion: string }
  | { id: number; ok: false; error: string };
