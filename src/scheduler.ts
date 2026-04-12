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

/**
 * Payment notifier runs on the 7th of each month in TIMEZONE.
 * If the 7th is Saturday or Sunday, it runs on the Friday before (5th or 6th).
 */
function paymentNotifyDateForMonth(year: number, month: number): DateTime {
  const seventh = DateTime.fromObject(
    { year, month, day: 7 },
    { zone: TIMEZONE }
  );
  const weekday = seventh.weekday; // 1=Mon … 7=Sun (Luxon ISO)
  if (weekday === 6) {
    // Saturday → Friday before
    return seventh.minus({ days: 1 });
  }
  if (weekday === 7) {
    // Sunday → Friday before
    return seventh.minus({ days: 2 });
  }
  return seventh;
}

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
  const notifyDate = paymentNotifyDateForMonth(now.year, now.month);

  const todayKey = now.toFormat("yyyy-MM-dd");
  if (lastPaydayRunDate === todayKey) return;

  const isNotifyDay = now.hasSame(notifyDate, "day");
  if (isNotifyDay && now.hour >= 12) {
    lastPaydayRunDate = todayKey;
    const chatIds = getAllChatIds();
    for (const chatId of chatIds) {
      try {
        await bot.api.sendMessage(chatId, PAYDAY_TEXT);
      } catch (err) {
        console.error(
          `[scheduler] Failed payday message for chat ${chatId}:`,
          err
        );
      }
    }
  }
}
