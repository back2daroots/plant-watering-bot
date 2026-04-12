import Database from "better-sqlite3";
import { DateTime } from "luxon";
import { nowUtcIso } from "./time";

const DB_PATH = process.env.DB_PATH ?? "./data.sqlite";
const WATERING_INTERVAL_DAYS =
  parseInt(process.env.WATERING_INTERVAL_DAYS ?? "7", 10) || 7;

let db!: Database.Database;

export type ChatStateRow = {
  chat_id: string;
  is_watered: boolean;
  last_watered_at: string | null;
  last_watered_by_name: string | null;
  last_watered_by_user_id: string | null;
};

export function initDb(): void {
  db = new Database(DB_PATH);
  db.exec(`
    CREATE TABLE IF NOT EXISTS chats (
      chat_id TEXT PRIMARY KEY,
      is_watered INTEGER NOT NULL DEFAULT 0,
      last_watered_at TEXT,
      last_watered_by_user_id TEXT,
      last_watered_by_name TEXT
    );
    CREATE TABLE IF NOT EXISTS watering_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      chat_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      watered_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_events_chat ON watering_events(chat_id);
  `);
}

export function ensureChatRow(chatId: string): ChatStateRow {
  db.prepare(
    `INSERT OR IGNORE INTO chats (chat_id, is_watered) VALUES (?, 0)`
  ).run(chatId);
  return getChatState(chatId)!;
}

export function getChatState(chatId: string): ChatStateRow | undefined {
  const row = db
    .prepare(
      `SELECT chat_id, is_watered, last_watered_at, last_watered_by_user_id, last_watered_by_name
       FROM chats WHERE chat_id = ?`
    )
    .get(chatId) as
    | {
        chat_id: string;
        is_watered: number;
        last_watered_at: string | null;
        last_watered_by_user_id: string | null;
        last_watered_by_name: string | null;
      }
    | undefined;
  if (!row) return undefined;
  return {
    chat_id: row.chat_id,
    is_watered: row.is_watered === 1,
    last_watered_at: row.last_watered_at,
    last_watered_by_name: row.last_watered_by_name,
    last_watered_by_user_id: row.last_watered_by_user_id,
  };
}

export function setWatered(
  chatId: string,
  userId: string,
  userName: string
): void {
  const iso = nowUtcIso();
  db.prepare(
    `UPDATE chats SET is_watered = 1, last_watered_at = ?, last_watered_by_user_id = ?, last_watered_by_name = ?
     WHERE chat_id = ?`
  ).run(iso, userId, userName, chatId);
  db.prepare(
    `INSERT INTO watering_events (chat_id, user_id, user_name, watered_at) VALUES (?, ?, ?, ?)`
  ).run(chatId, userId, userName, iso);
}

export function setNotWatered(chatId: string): void {
  db.prepare(`UPDATE chats SET is_watered = 0 WHERE chat_id = ?`).run(chatId);
}

export type WateringEvent = {
  user_name: string;
  watered_at: string;
};

export function getWateringHistory(
  chatId: string,
  limit: number
): WateringEvent[] {
  return db
    .prepare(
      `SELECT user_name, watered_at FROM watering_events WHERE chat_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(chatId, limit) as WateringEvent[];
}

export function expireChatIfNeeded(chatId: string): boolean {
  const state = getChatState(chatId);
  if (!state || !state.is_watered || !state.last_watered_at) return false;
  const last = DateTime.fromISO(state.last_watered_at, { zone: "utc" });
  const days = DateTime.utc().diff(last, "days").days;
  if (days >= WATERING_INTERVAL_DAYS) {
    setNotWatered(chatId);
    return true;
  }
  return false;
}

export function getAllChatIds(): string[] {
  const rows = db.prepare(`SELECT chat_id FROM chats`).all() as {
    chat_id: string;
  }[];
  return rows.map((r) => r.chat_id);
}
