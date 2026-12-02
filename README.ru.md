<h1 align="center">Codex Reset Watch</h1>

<p align="center">Уведомления в Telegram о сбросах лимитов Codex.</p>

<p align="center">
  <a href="README.md">English</a> · <strong>Русский</strong>
</p>

---

## Пример уведомления

Worker отправляет сообщение, когда OpenAI анонсирует или подтверждает сброс лимитов. Он также сообщает об анонсах и выдаче сохранённых сбросов. В каждом уведомлении есть ссылка на исходный пост.

> 📣 **Codex: анонсирован сброс лимитов**
>
> Примерно **02.12.2026, 03:00** по Минску.
>
> [Пост Тибо в X](https://x.com/thsottiaux/status/2127647342405054646)

Уведомления приходят на русском. По умолчанию время отображается в часовом поясе `Europe/Minsk`. Чтобы сменить его, укажите другой часовой пояс IANA в параметре `DISPLAY_TIME_ZONE` файла `wrangler.jsonc`.

## Как это работает

В Cloudflare Worker запускается раз в 20 минут, а CLI выполняет одну проверку за запуск. Обе версии читают две ленты. Если один пост есть в обеих, Worker берёт текст из JSON. Из RSS он принимает записи с прямой ссылкой на пост `@thsottiaux`. [JSON-лента](https://codex-reset.com/api/feed) · [RSS](https://codexlimitreset.com/feed.xml?provider=codex)

Скрипт распознаёт фразы вроде `Global reset tomorrow` и `Banked reset is online`. Из одного поста он может извлечь и подтверждение прошедшего сброса, и анонс следующего. В SQLite или D1 сохраняются ID поста и тип уведомления, чтобы избежать дублей. Если Telegram явно отклонил сообщение, Worker может повторить отправку при следующем запуске. Если результат отправки неизвестен, запись остаётся в базе.

Для работы достаточно публичных лент. Ключ OpenAI API и доступ к аккаунтам ChatGPT или X не требуются. Полнота уведомлений зависит от доступности лент и формулировок в постах. Worker не проверяет остаток лимита и доступность сброса для конкретного аккаунта. При первом запуске могут прийти уведомления по постам за последние 24 часа.

## Запуск на VPS или любом компьютере с Node.js

Для CLI нужен Node.js 22 или новее. Используется встроенная SQLite, устанавливать npm-зависимости для запуска не нужно. Получите токен через [@BotFather](https://t.me/BotFather), запустите бота в Telegram и узнайте ID чата для уведомлений.

```sh
git clone https://github.com/AleksFili/codex-reset-watch.git
cd codex-reset-watch
cp .dev.vars.example .env
```

Укажите `TG_TOKEN` и `TG_CHAT_ID` в `.env`. Дополнительно можно задать `DISPLAY_TIME_ZONE` (по умолчанию `Europe/Minsk`) и `STATE_PATH` (по умолчанию `codex-reset-watch.sqlite` в рабочей папке). Сохраняйте файл SQLite между запусками, чтобы бот не присылал повторы.

```sh
node --env-file=.env src/cli.mjs
```

Скрипт один раз проверяет ленты, печатает число отправленных сообщений и завершается. На Linux добавьте строку через `crontab -e`, подставив свои пути:

```cron
*/20 * * * * cd /opt/codex-reset-watch && /usr/bin/node --env-file=.env src/cli.mjs
```

На Windows можно использовать Планировщик заданий с той же командой Node. В поле «Рабочая папка» укажите папку проекта.

## Бесплатное развёртывание в Cloudflare Workers

Проект можно бесплатно запустить на тарифе Cloudflare Workers Free с базой D1 в рамках лимитов тарифа. Cloudflare сам запускает проверку по расписанию, поэтому компьютер или VPS можно выключить. [Лимиты Workers](https://developers.cloudflare.com/workers/platform/limits/) · [Бесплатный D1](https://developers.cloudflare.com/d1/reference/faq/#will-d1-always-have-a-free-plan)


Понадобятся Node.js 22 или новее, аккаунт Cloudflare и токен Telegram-бота. Для личного чата сначала нажмите «Запустить» у бота. Для группы или канала дайте боту право публиковать сообщения. В `TG_CHAT_ID` укажите числовой ID чата или `@username` публичного канала. [Создать бота через @BotFather](https://t.me/BotFather)

1. Склонируйте репозиторий, установите зависимости, войдите в Cloudflare и создайте базу D1.

   ```sh
   git clone https://github.com/AleksFili/codex-reset-watch.git
   cd codex-reset-watch
   npm ci
   npx wrangler login
   npx wrangler d1 create codex-reset-watch
   ```

2. Подставьте ID базы D1 в `wrangler.jsonc` и сохраните имя привязки `DB`. Если Wrangler предложил обновить файл, проверьте, что он изменил существующую запись.

3. Примените миграцию, добавьте секреты Telegram и разверните Worker.

   ```sh
   npx wrangler d1 migrations apply codex-reset-watch --remote
   npx wrangler secret put TG_TOKEN
   npx wrangler secret put TG_CHAT_ID
   npm run deploy
   ```

4. Откройте настройки триггеров Worker в Cloudflare и проверьте наличие расписания `*/20 * * * *`. Cron работает по UTC. В уведомлениях время отображается в выбранном часовом поясе.

## Локальная проверка

```sh
npm test
```

Тесты проверяют обработку двух событий из одного поста, перевод времени, разбор RSS, форматирование сообщений и защиту от повторной отправки. Ленты и Telegram в тестах подменяются.

Для локальной проверки запуска по расписанию скопируйте `.dev.vars.example` в `.dev.vars`, заполните параметры тестового бота и примените миграцию локально. При действующих настройках Worker может отправить реальные сообщения в указанный чат.

```sh
npx wrangler d1 migrations apply codex-reset-watch --local
npx wrangler dev --test-scheduled
```

В другом терминале выполните:

```sh
curl 'http://localhost:8787/cdn-cgi/local/scheduled?cron=%2A%2F20%20%2A%20%2A%20%2A%20%2A'
```

## Лицензия

[MIT](LICENSE)
