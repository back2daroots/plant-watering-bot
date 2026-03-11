import Database from "better-sqlite3";
import { DateTime } from "luxon";
import { nowUtcIso } from "./time";

type SqliteDb = InstanceType<typeof Database>;

const DB_PATH = process.env.DB_PATH ?? "./data.sqlite";
const WATERING_INTERVAL_DAYS = parseInt(
  process.env.WATERING_INTERVAL_DAYS ?? "7",
  10
);

let db: SqliteDb | null = null;

export interface ChatStateRow {
  chat_id: string;
  is_watered: number;
  updated_at: string;
  last_watered_at: string | null;
  last_watered_by_user_id: string | null;
  last_watered_by_name: string | null;
}

export interface WateringEventRow {
  id: number;
  chat_id: string;
  watered_at: string;
  user_id: string;
  user_name: string;
}

function getDb(): SqliteDb {
  if (!db) {
    db = new Database(DB_PATH);
    db.pragma("journal_mode = WAL");
    migrate();
  }
  return db;
}

function migrate(): void {
  const database = db!;
  database.exec(`
    CREATE TABLE IF NOT EXISTS chat_state (
      chat_id TEXT PRIMARY KEY,
      is_watered INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL,
      last_watered_at TEXT NULL,
      last_watered_by_user_id TEXT NULL,
      last_watered_by_name TEXT NULL
    );

    CREATE TABLE IF NOT EXISTS watering_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id TEXT NOT NULL,
      watered_at TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_watering_events_chat_at
      ON watering_events(chat_id, watered_at);
  `);
}

/**
 * Ensure a row exists for the chat; return it (possibly newly created).
 */
export function ensureChatRow(chatId: string): ChatStateRow {
  const database = getDb();
  const now = nowUtcIso();
  database
    .prepare(
      `INSERT INTO chat_state (chat_id, is_watered, updated_at)
       VALUES (?, 0, ?)
       ON CONFLICT(chat_id) DO NOTHING`
    )
    .run(chatId, now);

  const row = database
    .prepare("SELECT * FROM chat_state WHERE chat_id = ?")
    .get(chatId) as ChatStateRow;
  if (!row) throw new Error("ensureChatRow failed");
  return row;
}

/**
 * Get chat state; returns null if no row (call ensureChatRow first if you need a row).
 */
export function getChatState(chatId: string): ChatStateRow | null {
  const database = getDb();
  return database
    .prepare("SELECT * FROM chat_state WHERE chat_id = ?")
    .get(chatId) as ChatStateRow | null;
}

/**
 * Atomic expire: set is_watered=0 only if currently 1 and last_watered_at is older than interval.
 * Returns true if the row was actually updated (reminder should be sent).
 */
export function expireChatIfNeeded(chatId: string): boolean {
  const database = getDb();
  const now = nowUtcIso();
  const cutoff = getCutoffIso();
  const stmt = database.prepare(
    `UPDATE chat_state
     SET is_watered = 0, updated_at = ?
     WHERE chat_id = ? AND is_watered = 1 AND last_watered_at IS NOT NULL AND last_watered_at < ?`
  );
  const result = stmt.run(now, chatId, cutoff);
  return result.changes > 0;
}

function getCutoffIso(): string {
  return (
    DateTime.utc().minus({ days: WATERING_INTERVAL_DAYS }).toISO() ?? ""
  );
}

/**
 * Set watered: is_watered=1, last_watered_* and updated_at, and insert watering_events row.
 */
export function setWatered(
  chatId: string,
  userId: string,
  userName: string
): void {
  const database = getDb();
  const now = nowUtcIso();
  database.prepare(
    `INSERT INTO chat_state (chat_id, is_watered, updated_at, last_watered_at, last_watered_by_user_id, last_watered_by_name)
     VALUES (?, 1, ?, ?, ?, ?)
     ON CONFLICT(chat_id) DO UPDATE SET
       is_watered = 1,
       updated_at = excluded.updated_at,
       last_watered_at = excluded.last_watered_at,
       last_watered_by_user_id = excluded.last_watered_by_user_id,
       last_watered_by_name = excluded.last_watered_by_name`
  ).run(chatId, now, now, userId, userName);

  database
    .prepare(
      `INSERT INTO watering_events (chat_id, watered_at, user_id, user_name)
       VALUES (?, ?, ?, ?)`
    )
    .run(chatId, now, userId, userName);
}

/**
 * Reset to not watered; keep last_watered_*.
 */
export function setNotWatered(chatId: string): void {
  const database = getDb();
  const now = nowUtcIso();
  database
    .prepare(
      `UPDATE chat_state SET is_watered = 0, updated_at = ? WHERE chat_id = ?`
    )
    .run(now, chatId);
}

/**
 * Last N watering events for a chat.
 */
export function getWateringHistory(
  chatId: string,
  limit: number
): WateringEventRow[] {
  const database = getDb();
  const rows = database
    .prepare(
      `SELECT * FROM watering_events WHERE chat_id = ? ORDER BY watered_at DESC LIMIT ?`
    )
    .all(chatId, limit) as WateringEventRow[];
  return rows;
}

/**
 * All chat_ids that have a row (for scheduler).
 */
export function getAllChatIds(): string[] {
  const database = getDb();
  const rows = database.prepare("SELECT chat_id FROM chat_state").all() as {
    chat_id: string;
  }[];
  return rows.map((r) => r.chat_id);
}

export function initDb(): void {
  getDb();
}
