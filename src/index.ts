import { Bot, InlineKeyboard } from "grammy";
import {
  initDb,
  ensureChatRow,
  getChatState,
  expireChatIfNeeded,
  setWatered,
  setNotWatered,
  getWateringHistory,
  type ChatStateRow,
} from "./db";
import { formatInTimezone } from "./time";
import { startScheduler } from "./scheduler";

const BOT_TOKEN = process.env.BOT_TOKEN;
const TIMEZONE = process.env.TIMEZONE ?? "Europe/Paris";

if (!BOT_TOKEN) {
  console.error("Missing BOT_TOKEN");
  process.exit(1);
}

initDb();

const bot = new Bot(BOT_TOKEN);

// Rate limit: key = `${chatId}:${userId}`, last action timestamp
const rateLimitMap = new Map<string, number>();
const RATE_LIMIT_MS = 3000;

function checkRateLimit(chatId: string, userId: string): boolean {
  const key = `${chatId}:${userId}`;
  const now = Date.now();
  const last = rateLimitMap.get(key) ?? 0;
  if (now - last < RATE_LIMIT_MS) return false;
  rateLimitMap.set(key, now);
  return true;
}

const REMINDER_TEXT = "🌱 It's time to water the plants";

async function maybeExpire(chatId: string): Promise<boolean> {
  const expired = expireChatIfNeeded(chatId);
  if (expired) {
    try {
      await bot.api.sendMessage(chatId, REMINDER_TEXT);
    } catch (err) {
      console.error("[maybeExpire] sendMessage failed:", err);
    }
  }
  return expired;
}

function statusKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text("✅ Watered", "watered")
    .text("↩️ Reset (Not watered)", "reset");
}

function buildStatusMessage(state: ChatStateRow): string {
  const tz = TIMEZONE;
  if (state.is_watered) {
    const by = state.last_watered_by_name ?? "Someone";
    const at = state.last_watered_at
      ? formatInTimezone(state.last_watered_at, tz)
      : "—";
    return `Plants status: ✅ Watered\nLast watered by ${by} on ${at} (${tz})`;
  }
  let msg = "Plants status: ❌ Not watered";
  if (state.last_watered_at) {
    const by = state.last_watered_by_name ?? "Someone";
    const at = formatInTimezone(state.last_watered_at, tz);
    msg += `\nLast watering: ${by} on ${at} (${tz})`;
  }
  return msg;
}

async function replyWithStatus(
  chatId: string,
  editMessageId?: number
): Promise<void> {
  await maybeExpire(chatId);
  const state = ensureChatRow(chatId);
  const stateNow = getChatState(chatId)!;
  const text = buildStatusMessage(stateNow);
  const keyboard = statusKeyboard();

  if (editMessageId !== undefined) {
    try {
      await bot.api.editMessageText(chatId, editMessageId, text, {
        reply_markup: keyboard,
      });
    } catch {
      await bot.api.sendMessage(chatId, text, { reply_markup: keyboard });
    }
  } else {
    await bot.api.sendMessage(chatId, text, { reply_markup: keyboard });
  }
}

function isGroupChat(chatId: number): boolean {
  return chatId < 0;
}

bot.command("status", async (ctx) => {
  const chatId = String(ctx.chat?.id ?? "");
  if (!chatId) return;
  if (!isGroupChat(ctx.chat!.id) && ctx.chat?.type === "private") {
    await ctx.reply(
      "Add me to a group chat to use this bot. In a group, use /status to see if the plants have been watered."
    );
    return;
  }
  try {
    await replyWithStatus(chatId);
  } catch (err) {
    console.error("[status]", err);
    await ctx.reply("Something went wrong. Please try again.");
  }
});

bot.command("water", async (ctx) => {
  const chatId = String(ctx.chat?.id ?? "");
  if (!chatId) return;
  if (!isGroupChat(ctx.chat!.id) && ctx.chat?.type === "private") {
    await ctx.reply(
      "Add me to a group chat to use this bot. In a group, use /water or /status to update watering."
    );
    return;
  }
  try {
    await replyWithStatus(chatId);
  } catch (err) {
    console.error("[water]", err);
    await ctx.reply("Something went wrong. Please try again.");
  }
});

bot.command("history", async (ctx) => {
  const chatId = String(ctx.chat?.id ?? "");
  if (!chatId) return;
  if (!isGroupChat(ctx.chat!.id) && ctx.chat?.type === "private") {
    await ctx.reply("Add me to a group chat to use this bot.");
    return;
  }
  try {
    await maybeExpire(chatId);
    ensureChatRow(chatId);
    const events = getWateringHistory(chatId, 5);
    if (events.length === 0) {
      await ctx.reply("No watering history yet for this chat.");
      return;
    }
    const lines = events.map(
      (e) =>
        `• ${e.user_name} — ${formatInTimezone(e.watered_at, TIMEZONE)} (${TIMEZONE})`
    );
    await ctx.reply("Last 5 waterings:\n" + lines.join("\n"));
  } catch (err) {
    console.error("[history]", err);
    await ctx.reply("Something went wrong. Please try again.");
  }
});

bot.command("help", async (ctx) => {
  const isPrivate = ctx.chat?.type === "private";
  if (isPrivate) {
    await ctx.reply(
      "Add me to a group chat to track plant watering.\n\nIn a group:\n• Use /status to see if plants are watered\n• Press ✅ when you've watered\n• Bot will remind after 7 days if not watered"
    );
    return;
  }
  await ctx.reply(
    "Use /status to see if plants are watered.\nPress ✅ when watered.\nBot will remind after 7 days if not watered."
  );
});

bot.on("callback_query:data", async (ctx) => {
  const data = ctx.callbackQuery.data;
  const msg = ctx.callbackQuery.message;
  const chatId =
    msg && "chat" in msg ? String(msg.chat.id) : String(ctx.chat?.id ?? "");
  const userId = String(ctx.from?.id ?? "");
  const messageId =
    msg && "message_id" in msg ? (msg.message_id as number) : undefined;

  if (!chatId || messageId === undefined) return;

  const from = ctx.from;
  const userName =
    from?.username ? `@${from.username}` : from?.first_name ?? "Someone";

  if (!checkRateLimit(chatId, userId)) {
    await ctx.answerCallbackQuery({ text: "Slow down 🙂" });
    return;
  }

  try {
    if (data === "watered") {
      setWatered(chatId, userId, userName);
      await maybeExpire(chatId); // no-op if just set to watered
      const state = getChatState(chatId)!;
      const text = buildStatusMessage(state);
      try {
        await ctx.api.editMessageText(chatId, messageId, text, {
          reply_markup: statusKeyboard(),
        });
      } catch {
        await ctx.api.sendMessage(chatId, text, {
          reply_markup: statusKeyboard(),
        });
      }
      await ctx.answerCallbackQuery();
    } else if (data === "reset") {
      setNotWatered(chatId);
      const state = getChatState(chatId)!;
      const text = buildStatusMessage(state);
      try {
        await ctx.api.editMessageText(chatId, messageId, text, {
          reply_markup: statusKeyboard(),
        });
      } catch {
        await ctx.api.sendMessage(chatId, text, {
          reply_markup: statusKeyboard(),
        });
      }
      await ctx.answerCallbackQuery();
    } else {
      await ctx.answerCallbackQuery();
    }
  } catch (err) {
    console.error("[callback]", err);
    await ctx.answerCallbackQuery({ text: "Something went wrong." });
  }
});

startScheduler(bot);

bot.start().then(() => {
  console.log("Plant watering bot is running.");
}).catch((err) => {
  console.error("Bot failed to start:", err);
  process.exit(1);
});
