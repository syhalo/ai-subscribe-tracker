// One SQL interface, two backends:
// - Desktop (Tauri): SQLite file in the app data dir via tauri-plugin-sql.
// - Browser preview (`npm run dev` without Tauri): in-memory SQLite (sql.js)
//   persisted to localStorage, so the UI can be developed and demoed in a browser.
// Queries use $1, $2 ... placeholders in both.

import { isTauri } from "@tauri-apps/api/core";
import schema from "./schema.sql?raw";
import m002 from "./migrations/002_scheduled_and_mail.sql?raw";

// Browser path mirrors the Tauri migrations in src-tauri/src/lib.rs.
const BROWSER_MIGRATIONS: [number, string][] = [
  [1, schema],
  [2, m002],
];

export type Row = Record<string, unknown>;

export interface Db {
  select<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  execute(sql: string, params?: unknown[]): Promise<{ lastInsertId?: number; rowsAffected: number }>;
}

let dbPromise: Promise<Db> | null = null;

export function getDb(): Promise<Db> {
  if (!dbPromise) dbPromise = isTauri() ? openTauri() : openBrowser();
  return dbPromise;
}

async function openTauri(): Promise<Db> {
  const { default: Database } = await import("@tauri-apps/plugin-sql");
  // Migrations (schema.sql) are registered on the Rust side and run on load.
  const db = await Database.load("sqlite:subscriptions.db");
  return {
    select: (sql, params = []) => db.select(sql, params),
    execute: async (sql, params = []) => {
      const r = await db.execute(sql, params);
      return { lastInsertId: r.lastInsertId, rowsAffected: r.rowsAffected };
    },
  };
}

const LS_KEY = "ai-subscribe-tracker.sqlite";

async function openBrowser(): Promise<Db> {
  const [{ default: initSqlJs }, { default: wasmUrl }] = await Promise.all([
    import("sql.js"),
    import("sql.js/dist/sql-wasm.wasm?url"),
  ]);
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  const saved = localStorage.getItem(LS_KEY);
  const db = saved
    ? new SQL.Database(Uint8Array.from(atob(saved), (c) => c.charCodeAt(0)))
    : new SQL.Database();
  const current = Number(db.exec("PRAGMA user_version")[0]?.values[0]?.[0] ?? 0);
  if (current === 0) db.exec(schema); // v1 is idempotent; older previews never set user_version
  for (const [version, sql] of BROWSER_MIGRATIONS) {
    if (version > Math.max(current, 1)) db.exec(sql);
  }
  db.exec(`PRAGMA user_version = ${BROWSER_MIGRATIONS[BROWSER_MIGRATIONS.length - 1][0]}`);

  const persist = () => {
    const bytes = db.export();
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    localStorage.setItem(LS_KEY, btoa(bin));
  };
  persist(); // keep migrated schema
  const bind = (params: unknown[]) =>
    Object.fromEntries(params.map((v, i) => [`$${i + 1}`, v ?? null])) as Record<string, never>;

  return {
    async select<T>(sql: string, params: unknown[] = []) {
      const stmt = db.prepare(sql);
      stmt.bind(bind(params));
      const rows: T[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as T);
      stmt.free();
      return rows;
    },
    async execute(sql, params = []) {
      db.run(sql, bind(params));
      const rowsAffected = db.getRowsModified();
      const id = db.exec("SELECT last_insert_rowid() AS id")[0]?.values[0]?.[0];
      persist();
      return { lastInsertId: typeof id === "number" ? id : undefined, rowsAffected };
    },
  };
}
