import type { Bot } from "grammy";
import { DateTime } from "luxon";
import { getAllChatIds, expireChatIfNeeded } from "./db";

const SCHEDULER_INTERVAL_MS =
  (parseInt(process.env.SCHEDULER_INTERVAL_MINUTES ?? "60", 10) || 60) *
  60 *
  1000;

const REMINDER_TEXT = "🌱 It's time to water the plants";

const TIMEZONE = process.env.TIMEZONE ?? "Europe/Paris";

const PAYDAY_TEXT =
  'HAPPY PAYDAY, GUYS! PLEASE TRANSFER $$ TO IGOR. (17117,1+1500) / 3 = 6206rub. CHEERS!';

let lastPaydayRunDate: string | null = null;

export function startScheduler(bot: Bot): void {
  setInterval(() => {
    runExpirationPass(bot).catch((err) => {
      console.error("[scheduler] Error during expiration pass:", err);
    });
    runPaydayPass(bot).catch((err) => {
      console.error("[scheduler] Error during payday pass:", err);
    });
  }, SCHEDULER_INTERVAL_MS);
  console.log(
    `[scheduler] Started; interval ${SCHEDULER_INTERVAL_MS / 60000} minutes`
  );
}

async function runExpirationPass(bot: Bot): Promise<void> {
  const chatIds = getAllChatIds();
  for (const chatId of chatIds) {
    try {
      const expired = expireChatIfNeeded(chatId);
      if (expired) {
        await bot.api.sendMessage(chatId, REMINDER_TEXT);
      }
    } catch (err) {
      console.error(`[scheduler] Failed for chat ${chatId}:`, err);
    }
  }
}

async function runPaydayPass(bot: Bot): Promise<void> {
  const now = DateTime.now().setZone(TIMEZONE);

  // Only send once per month on/after the 10th, and only once per day.
  const todayKey = now.toFormat("yyyy-MM-dd");
  if (lastPaydayRunDate === todayKey) return;

  // If it's the 10th and time is midday or later in the configured timezone,
  // send the payday message to all chats and remember we've done it today.
  if (now.day === 10 && now.hour >= 12) {
    lastPaydayRunDate = todayKey;
    const chatIds = getAllChatIds();
    for (const chatId of chatIds) {
      try {
        await bot.api.sendMessage(chatId, PAYDAY_TEXT);
      } catch (err) {
        console.error(`[scheduler] Failed payday message for chat ${chatId}:`, err);
      }
    }
  }
}
