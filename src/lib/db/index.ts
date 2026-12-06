import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { SCHEMA } from "./schema";

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? "./data");

const g = globalThis as unknown as { __rosDb?: Database.Database };

export function db(): Database.Database {
  if (!g.__rosDb) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const d = new Database(path.join(DATA_DIR, "relationship-os.db"));
    d.pragma("journal_mode = WAL");
    d.pragma("foreign_keys = ON");
    d.exec(SCHEMA);
    migrate(d);
    g.__rosDb = d;
  }
  return g.__rosDb;
}

/** Brings a database made by an earlier version up to the current shape. Safe to run every start. */
function migrate(d: Database.Database) {
  const userCols = (d.prepare("PRAGMA table_info(users)").all() as { name: string }[]).map((c) => c.name);
  if (!userCols.includes("adult_confirmed_at")) d.exec("ALTER TABLE users ADD COLUMN adult_confirmed_at INTEGER");

  const linkCols = (d.prepare("PRAGMA table_info(telegram_links)").all() as { name: string }[]).map((c) => c.name);
  if (!linkCols.includes("auto_day")) d.exec("ALTER TABLE telegram_links ADD COLUMN auto_day TEXT");
  const scoreCols = (d.prepare("PRAGMA table_info(daily_scores)").all() as { name: string }[]).map((c) => c.name);
  if (!scoreCols.includes("intimacy")) d.exec("ALTER TABLE daily_scores ADD COLUMN intimacy REAL NOT NULL DEFAULT 65");

  // The server's own Claude access belongs to the account that set the server up. Record who
  // that is once, so it can never fall to whoever happens to be the oldest account later.
  d.exec("INSERT OR IGNORE INTO meta (key, value) SELECT 'server_ai_owner', id FROM users ORDER BY created_at, rowid LIMIT 1");

  const keyCols = (d.prepare("PRAGMA table_info(ai_keys)").all() as { name: string }[]).map((c) => c.name);
  if (!keyCols.includes("config")) d.exec("ALTER TABLE ai_keys ADD COLUMN config TEXT");

  // Earlier: one app per bubble, recorded on the conversation. Now: one row per app.
  const msgCols = (d.prepare("PRAGMA table_info(messages)").all() as { name: string }[]).map((c) => c.name);
  if (!msgCols.includes("source")) {
    d.exec("ALTER TABLE messages ADD COLUMN source TEXT NOT NULL DEFAULT ''");
    d.exec("UPDATE messages SET source = (SELECT source FROM conversations c WHERE c.id = messages.conversation_id)");
  }
  d.exec(`INSERT OR IGNORE INTO conversation_sources (conversation_id, source, external_id, title, self_external_id, partner_external_id, added_at, last_import_at)
          SELECT id, source, external_id, title, self_external_id, partner_external_id, created_at, last_import_at FROM conversations WHERE is_demo = 0`);

  // Earlier: a person could belong to one shared dashboard only (member_id UNIQUE). Now: any number.
  const shares = (d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'shares'").get() as { sql: string } | undefined)?.sql ?? "";
  if (/member_id TEXT UNIQUE/.test(shares)) {
    d.transaction(() => {
      d.exec(`
        DROP INDEX IF EXISTS shares_pair;
        CREATE TABLE shares_v2 (
          id TEXT PRIMARY KEY,
          owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          token_hash TEXT NOT NULL UNIQUE,
          role TEXT NOT NULL,
          member_id TEXT REFERENCES users(id) ON DELETE CASCADE,
          created_at INTEGER NOT NULL,
          accepted_at INTEGER
        );
        INSERT INTO shares_v2 SELECT id, owner_id, token_hash, role, member_id, created_at, accepted_at FROM shares;
        DROP TABLE shares;
        ALTER TABLE shares_v2 RENAME TO shares;
        CREATE INDEX IF NOT EXISTS shares_owner ON shares(owner_id);
        CREATE UNIQUE INDEX IF NOT EXISTS shares_pair ON shares(owner_id, member_id) WHERE member_id IS NOT NULL;
      `);
    })();
  }
}

export const now = () => Math.floor(Date.now() / 1000);
