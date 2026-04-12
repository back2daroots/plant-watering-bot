# Plant Watering Telegram Bot

A Telegram bot you can add to a group chat to track whether the plants in your common area have been watered. It shows inline buttons (**✅ Watered** and **↩️ Reset (Not watered)**), keeps state per group, and automatically flips back to “not watered” after 7 days, posting a reminder: **🌱 It's time to water the plants**.

## Tech stack

- **Node.js 20+** with **TypeScript**
- **grammY** for Telegram
- **better-sqlite3** for SQLite (file-based DB)
- **luxon** for time and timezone formatting

## Prerequisites

1. **Create a bot with BotFather**
   - Open [@BotFather](https://t.me/BotFather) on Telegram.
   - Send `/newbot` and follow the prompts (name and username).
   - Copy the **token** you receive (e.g. `123456:ABC-DEF...`).

2. **Add the bot to a group chat**
   - In your group, use “Add members” and search for your bot’s username.
   - Add it to the group.

3. **Privacy and commands**
   - In groups, Telegram’s “privacy mode” can hide messages from the bot. For this bot, only **commands** (e.g. `/status`, `/water`) and **inline button presses** are used, so the bot does not need to read every message.
   - Commands always start with `/` (e.g. `/status`, `/water`, `/history`, `/help`).

## Environment variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `BOT_TOKEN` | Yes | — | Telegram bot token from BotFather |
| `DB_PATH` | No | `./data.sqlite` (local) | Path to SQLite file; use `/data/data.sqlite` in Docker |
| `TIMEZONE` | No | `Europe/Paris` | Timezone for displayed times |
| `WATERING_INTERVAL_DAYS` | No | `7` | Days after which status auto-flips to “not watered” |
| `SCHEDULER_INTERVAL_MINUTES` | No | `60` | How often the background job checks for expiration |

## Local run (without Docker)

1. Install dependencies:
   ```bash
   npm i
   ```

2. Copy env example and set your token:
   ```bash
   cp .env.example .env
   # Edit .env and set BOT_TOKEN=your_token_here
   ```

3. Run in development:
   ```bash
   npm run dev
   ```

4. Or build and run:
   ```bash
   npm run build
   npm start
   ```

## Local run with Docker

1. Copy the example env and set your token:
   ```bash
   cp .env.example .env
   # Edit .env and set BOT_TOKEN=your_token_here
   ```

2. Build and start the container:
   ```bash
   docker compose up --build -d
   ```

3. View logs:
   ```bash
   docker compose logs -f
   ```

4. **Data persistence**  
   The compose file mounts `./data` into the container. The SQLite database is stored at `./data/data.sqlite` (or whatever `DB_PATH` is set to in `.env`). So your data survives container restarts as long as you keep the `./data` directory.

## Commands (in a group)

- **`/status`** or **`/water`** — Show current watering status, last watered by/date, and inline buttons (✅ Watered / ↩️ Reset).
- **`/history`** — Last 5 watering events (who + local time).
- **`/help`** — Short usage instructions.

In **private chat**, the bot replies that it should be added to a group and explains basic usage.

## Behaviour

- **State per group**: Each group has its own state (watered / not watered and last watering info).
- **Auto-expiration**: If the plants were marked watered and 7 days (or `WATERING_INTERVAL_DAYS`) pass without a new “Watered” press, the status flips to “not watered” and the bot sends: **🌱 It's time to water the plants** (once per expiration).
- **Rate limiting**: Inline button presses are limited to one action per user per chat every 3 seconds; otherwise the user sees “Slow down 🙂”.

## Project layout

```
plant-watering-bot/
├── src/
│   ├── index.ts    # Bot entry, commands, inline buttons, rate limit
│   ├── db.ts       # SQLite schema, migrations, chat state & events
│   ├── scheduler.ts# Background job: expire old “watered” state & send reminder
│   └── time.ts     # nowUtcIso(), formatInTimezone()
├── package.json
├── tsconfig.json
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

## License

MIT.
