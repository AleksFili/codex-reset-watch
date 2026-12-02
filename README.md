<h1 align="center">Codex Reset Watch</h1>

<p align="center">Telegram alerts for Codex usage-limit resets.</p>

<p align="center">
  <strong>English</strong> · <a href="README.ru.md">Русский</a>
</p>

---

## Example alert

The Worker sends a Telegram message when a reset is announced or confirmed, or when OpenAI announces or grants a saved reset. Each alert links to the original post.

> 📣 **Codex: анонсирован сброс лимитов**
>
> Примерно **02.12.2026, 03:00** по Минску.
>
> [Пост Тибо в X](https://x.com/thsottiaux/status/2127647342405054646)

Messages are in Russian. The default display time zone is `Europe/Minsk`. Set `DISPLAY_TIME_ZONE` in `wrangler.jsonc` to another IANA time zone if needed.

## How it works

On Cloudflare the Worker runs every 20 minutes. The CLI runs once per invocation. Both read a [JSON timeline](https://codex-reset.com/api/feed) and an [RSS feed](https://codexlimitreset.com/feed.xml?provider=codex). The parser prefers JSON when both feeds carry the same post. The RSS parser accepts items linked directly to posts by `@thsottiaux`.

The parser uses rules for phrases such as `Global reset tomorrow` and `Banked reset is online`. A post can report a completed reset and announce the next one. SQLite or D1 records the post ID and alert type to avoid repeated sends. A definite rejection from Telegram can be retried on a later run. A send with an unknown outcome is kept in the delivery database to avoid duplicates.

An OpenAI API key, ChatGPT login and X credentials are unnecessary. This is an independent project. Coverage depends on the feeds and the wording of announcements. It reads public posts and has no access to your account balance or eligibility. Posts over 24 hours old are skipped, so the first run can send alerts from the preceding day.

## Run on a VPS or any host with Node.js

The CLI needs Node.js 22 or later. It uses built-in SQLite and has no runtime npm dependencies. Get a bot token from [@BotFather](https://t.me/BotFather), start the bot in Telegram and note the destination chat ID.

```sh
git clone https://github.com/AleksFili/codex-reset-watch.git
cd codex-reset-watch
cp .dev.vars.example .env
```

Set `TG_TOKEN` and `TG_CHAT_ID` in `.env`. You can also set `DISPLAY_TIME_ZONE` (defaults to `Europe/Minsk`) and `STATE_PATH` (defaults to `codex-reset-watch.sqlite` in the working directory). Keep the SQLite file between runs to avoid repeat alerts.

```sh
node --env-file=.env src/cli.mjs
```

Each run checks the feeds once, prints the number of messages sent and exits. On Linux, add this line with `crontab -e` and replace the paths with your own:

```cron
*/20 * * * * cd /opt/codex-reset-watch && /usr/bin/node --env-file=.env src/cli.mjs
```

On Windows, use Task Scheduler with the same Node command and set **Start in** to the project directory.

## Deploy on Cloudflare Workers Free

You can also run the hosted version on the free Cloudflare Workers plan with D1, within the free allowances. Cloudflare runs the schedule, so your own computer or VPS can be off. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [D1 Free](https://developers.cloudflare.com/d1/reference/faq/#will-d1-always-have-a-free-plan)


You need Node.js 22 or later, a Cloudflare account, and a Telegram bot token from [@BotFather](https://t.me/BotFather). Start your bot in Telegram before configuring a personal chat. For a group or channel, give the bot permission to post there. Set `TG_CHAT_ID` to the destination chat's numeric ID or a public channel's `@username`.

1. Clone the repo, install dependencies and sign in to Cloudflare.

   ```sh
   git clone https://github.com/AleksFili/codex-reset-watch.git
   cd codex-reset-watch
   npm ci
   npx wrangler login
   npx wrangler d1 create codex-reset-watch
   ```

2. Copy the D1 database ID into `wrangler.jsonc`. Keep the binding name `DB`. If Wrangler offers to edit the file, check that it updated the existing entry.

3. Apply the migration, set the Telegram secrets and deploy.

   ```sh
   npx wrangler d1 migrations apply codex-reset-watch --remote
   npx wrangler secret put TG_TOKEN
   npx wrangler secret put TG_CHAT_ID
   npm run deploy
   ```

4. In the Cloudflare dashboard, open the Worker's triggers and check for `*/20 * * * *`. The trigger runs in UTC. Times shown in messages use the configured display zone.

## Check locally

```sh
npm test
```

Tests cover a post that both confirms and announces a reset, time-zone conversion, RSS parsing, Telegram formatting and repeat delivery. They use mocked feeds and Telegram calls.

To try the scheduled handler locally, copy `.dev.vars.example` to `.dev.vars`, fill in your test bot credentials and apply the D1 migration locally. With valid credentials, this can send real messages to the configured Telegram chat.

```sh
npx wrangler d1 migrations apply codex-reset-watch --local
npx wrangler dev --test-scheduled
```

In a second terminal:

```sh
curl 'http://localhost:8787/cdn-cgi/local/scheduled?cron=%2A%2F20%20%2A%20%2A%20%2A%20%2A'
```

## License

[MIT](LICENSE)
