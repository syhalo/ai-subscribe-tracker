// One SQL interface, two backends:
// - Desktop (Tauri): SQLite file in the app data dir via tauri-plugin-sql.
// - Browser preview (`npm run dev` without Tauri): in-memory SQLite (sql.js)
//   persisted to localStorage, so the UI can be developed and demoed in a browser.
// Queries use $1, $2 ... placeholders in both.

import { isTauri } from "@tauri-apps/api/core";
import schema from "./schema.sql?raw";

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
  db.exec(schema);

  const persist = () => {
    const bytes = db.export();
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    localStorage.setItem(LS_KEY, btoa(bin));
  };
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
