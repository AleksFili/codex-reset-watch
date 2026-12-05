import { telegram } from './telegram.mjs';

export const RESET_CRON = '*/20 * * * *';
const JSON_FEED = 'https://codex-reset.com/api/feed';
const RSS_FEED = 'https://codexlimitreset.com/feed.xml?provider=codex';
const DAY = 86_400_000;
const PACIFIC = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
const PACIFIC_OFFSET = new Intl.DateTimeFormat('en', { timeZone: 'America/Los_Angeles', timeZoneName: 'shortOffset' });
const formatDate = timeZone => new Intl.DateTimeFormat('ru-RU', {
  timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
});

function decodeXml(text) {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#\d+|#x[\da-f]+);/gi, (entity, key) => {
      if (!key.startsWith('#')) return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }[key.toLowerCase()];
      const code = key[1].toLowerCase() === 'x' ? Number.parseInt(key.slice(2), 16) : Number(key.slice(1));
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    }).replace(/\s+/g, ' ').trim();
}

export function parseResetRss(xml) {
  if (!/<rss\b/i.test(xml) || !/<\/channel\s*>/i.test(xml)) throw new Error('codex_reset_invalid_rss');
  return Array.from(xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi), ([, item]) => {
    const field = (tag) => decodeXml(item.match(new RegExp('<' + tag + '\\b[^>]*>([\\s\\S]*?)</' + tag + '\\s*>', 'i'))?.[1] ?? '');
    const id = field('link').match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/thsottiaux\/status\/(\d+)(?:[?#].*)?$/i)?.[1];
    return { id, at: field('pubDate'), text: [field('title'), field('description')].filter(Boolean).join(' ') };
  }).filter(post => post.id && Number.isFinite(Date.parse(post.at)));
}

function resetWindow(text, at, display, zoneLabel) {
  const clean = text.replace(/https?:\/\/\S+/gi, '');
  const tomorrow = /\btomorrow\b/i.test(clean);
  const today = /\btoday\b/i.test(clean);
  const clock = clean.match(/\b(around|about|at|by|before)?\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(PST|PDT|PT|Pacific(?:\s+Time)?|UTC|GMT|MSK)\b/i);
  const eod = clean.match(/\b(?:EOD|end of (?:the )?day)(?:\s+(?:in\s+)?(PST|PDT|PT|Pacific(?:\s+Time)?|UTC|GMT|MSK)\b)?/i);
  const zone = (clock?.[5] || eod?.[1])?.toUpperCase();
  const relative = clean.match(/\b(?:within|in (?:the next )?|over the next )(?:(\d+)|(?:an?|one))\s*(minutes?|hours?)\b/i);
  if (relative) {
    const interval = Number(relative[1] ?? 1) * (/^hour/i.test(relative[2]) ? 3_600_000 : 60_000);
    const prefix = /^(within|over|in the next)/i.test(relative[0]) ? 'До ' : 'Около ';
    return prefix + '<b>' + display.format(at + interval) + '</b> ' + zoneLabel + '.';
  }
  if (zone && (today || tomorrow)) {
    const hour = Number(clock?.[2] ?? 12);
    const minute = Number(clock?.[3] ?? 0);
    if (hour >= 1 && hour <= 12 && minute <= 59) {
      const fixed = { PST: -8, PDT: -7, UTC: 0, GMT: 0, MSK: 3 }[zone];
      const civil = fixed === undefined
        ? PACIFIC.format(at)
        : new Date(at + fixed * 3_600_000).toISOString().slice(0, 10);
      const wall = Date.parse(civil + 'T00:00:00Z') + (Number(tomorrow) + Number(!clock)) * DAY
        + ((hour % 12 + (/^pm$/i.test(clock?.[4] ?? '') ? 12 : 0)) * 60 + minute) * 60_000;
      const offsetAt = instant => Number(PACIFIC_OFFSET.formatToParts(instant)
        .find(part => part.type === 'timeZoneName').value.slice(3));
      const offset = fixed ?? offsetAt(wall - offsetAt(wall) * 3_600_000);
      const prefix = !clock || /^(by|before)$/i.test(clock[1]) ? 'До ' : /^(around|about)$/i.test(clock[1]) ? 'Около ' : '';
      return prefix + '<b>' + display.format(wall - offset * 3_600_000) + '</b> ' + zoneLabel + '.';
    }
  }
  const day = tomorrow ? 'завтра' : today ? 'сегодня' : '';
  if (eod) return 'По словам Тибо, <b>' + [day, 'к концу дня'].filter(Boolean).join(' ') + '</b>.';
  if (/\bsoon\b/i.test(clean)) return 'По словам Тибо, <b>скоро</b>.';
  const unspecifiedClock = clean.match(/\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/i);
  if (unspecifiedClock) return 'Тибо указал <b>' + [day, unspecifiedClock[0]].filter(Boolean).join(', ') + '</b>. Часовой пояс не уточнён.';
  if (day) return 'По словам Тибо, <b>' + day + '</b>.';
  return 'Тибо пока не назвал время.';
}

const CONTEXT_MAX_AGE = 2 * DAY;
const CONTEXT_PREFIX = 'context:';
const CONTEXT_END = 'context;';
export const contextStart = at => CONTEXT_PREFIX + String(Math.max(0, at)).padStart(13, '0');
export const contextEnd = CONTEXT_END;
export const contextKey = alert => /:(?:announced|confirmed)$/.test(alert.id)
  ? contextStart(alert.at) + ':' + alert.id : null;
function contextEvent(key) {
  const match = /^context:(\d{13}):(\d+):(announced|confirmed)$/.exec(key);
  return match && { id: match[2], at: new Date(Number(match[1])).toISOString(), event: match[3] };
}

export function resetAlerts(posts, timeZone = 'Europe/Moscow', context = []) {
  const display = formatDate(timeZone);
  const zoneLabel = timeZone === 'Europe/Moscow' ? 'МСК' : timeZone === 'Europe/Minsk' ? 'по Минску' : '(' + display.resolvedOptions().timeZone + ')';
  const alerts = [];
  let pending = null;
  const current = [...posts];
  const ids = new Set(current.map(post => post.id));
  const remembered = context.map(contextEvent).filter(post => post && !ids.has(post.id));
  // Stored decisions from missing posts restore context, but never create alerts on their own.
  for (const post of [...remembered, ...current].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (post.event) {
      pending = post.event === 'announced' ? { at: Date.parse(post.at), id: post.id } : null;
      continue;
    }
    if (!/^\d+$/.test(post.id) || typeof post.text !== 'string') continue;
    const at = Date.parse(post.at);
    if (!Number.isFinite(at)) continue;
    const text = post.text.replace(/[’‘]/g, "'");
    const url = 'https://x.com/thsottiaux/status/' + post.id;
    const plans = [...new Set(text.match(/\b(?:Go|Plus|Pro|Business|Enterprise)\b/g))];
    const scope = plans.length ? '\n<b>Тарифы:</b> ' + plans.join(', ') + '.' : '';
    const add = (kind, title, body) => alerts.push({ id: post.id + ':' + kind, at, text: title + '\n\n' + body + scope + '\n\n<a href="' + url + '">Пост Тибо в X</a>' });
    const postedAt = 'Опубликовано: <b>' + display.format(at) + '</b> ' + zoneLabel + '.';
    const banked = /\bbanked reset\b/i.test(text);
    const hasPending = pending !== null && at >= pending.at && at - pending.at < CONTEXT_MAX_AGE;
    const notGlobal = /\b(?:password|factory|phone|device|personal|my own|your account|banked)\s+reset\b/i;
    const negated = /\b(?:not|never|if|once|when|until|unless|whether|almost|nearly|soon|should|would|might|may|will|planned|expected|scheduled)\b/i;
    const isExplicitGlobal = line => /\b(?:Codex|ChatGPT Work|all paid (?:users|accounts|plans|subscriptions)|for everyone)\b/i.test(line);
    const subject = text.split(/\n\s*(?:[^\n]{1,65}\s+\(@[A-Za-z0-9_]+\))(?=\s|$)/u)[0];
    const sentences = subject.replace(/https?:\/\/\S+/gi, '').match(/[^\n.!?;]+[.!?;]?/g) ?? [];
    const resetObject = String.raw`(?:(?:(?:the|all|everyone's|your|our|current|weekly|Codex|ChatGPT Work|rate|usage)\s+){0,5}limits?|(?:(?:the|all|everyone's|your|our|weekly|Codex|ChatGPT Work)\s+){0,4}usage)`;
    const resetVerb = new RegExp(String.raw`\b(?:(?:we|I)(?:'ve| have)(?: now| just)? reset ${resetObject}|reset (?:the |all |everyone's )?(?:Codex )?(?:rate|usage) limits? (?:for|to|alongside))\b`, 'i');
    const explicitConfirmation = sentences.some(line => !line.endsWith('?') && !notGlobal.test(line) && !negated.test(line)
      && (resetVerb.test(line) || /\b(?:usage limits? (?:(?:have|has) (?:now |just )?been|(?:are|is) (?:now |already )?|(?:were|was) (?:just )?)\s*reset|(?:we|I) (?:have |just |have just )?reset (?:the |everyone's |usage |Codex )*limits|(?:we|I)'ve (?:now |just )?reset (?:the |everyone's |usage |Codex )*limits|(?:global|codex(?: usage(?: limits?)?)?) reset (?:(?:is|was) (?:now )?(?:done|complete)|has (?:now )?(?:landed|completed|finished))|reset (?:all|everyone's) (?:usage |rate )?limits|all reset for everyone|reset(?:s)? (?:has been |(?:was |is )?all )?(?:fully )?propagated|(?:the |global |full )reset has been processed|full reset (?:was )?applied)\b/i.test(line)
        || (isExplicitGlobal(line) || /\bCodex\b/i.test(subject)) && /(?:^|[,;:])\s*reset\s+(?:the\s+)?(?:rate\s+|usage\s+)?limits\b/i.test(line)
        || /\b(?:holiday gift: reset (?:rate|usage) limits|let Codex reset its own (?:rate|usage) limits(?: across all plans)?)\b/i.test(line)
        || /^reset (?:the )?(?:rate|usage) limits?\b/i.test(line)
          && /\b(?:all paid|for everyone|Codex|ChatGPT Work)\b/i.test(subject)));
    const contextualConfirmation = hasPending && sentences.some(line => !line.endsWith('?') && !notGlobal.test(line) && !negated.test(line)
      && (/\b(?:the reset (?:(?:is|was) (?:now )?(?:done|complete|finished)|has (?:landed|completed|finished))|reset(?:'s| is) (?:now )?done|propagat\w*[^.!?]{0,70}\b(?:all done|fully propagated|complete[sd]?))\b/i.test(line)
        || /\ball propagated\b/i.test(line) && /\breset\b/i.test(subject)
        || (post.in_reply_to_tweet_id === pending.id || post.conversation_id === pending.id)
          && /^\s*(?:and\s+)?(?:it(?:'s| is) done|done(?: and dusted)?|all done)[\s.!✅🎉]*$/iu.test(line)));
    const deliberatelyExplicit = !banked && /\bside of reset[?.!]\s*it(?:'s| is) done\b/i.test(text);

    if (contextualConfirmation || explicitConfirmation || deliberatelyExplicit) {
      add('confirmed', '✅ <b>Codex: сброс лимитов подтверждён</b>', 'Тибо подтвердил сброс.' + '\n' + postedAt + '\n<i>Это время публикации. Время обновления личного лимита может отличаться.</i>');
      pending = null;
    }
    const announcement = subject.match(/\b(?:(?:we are|we're) (?:once again )?reset+t?ing (?:the |rate |usage )*(?:usage|limits?)\b|reset button pressed,?\s+(?:you )?should see it|(?:full|global) reset (?:of your (?:usage|rate) limits )?(?:for (?:ChatGPT Work and Codex|Codex and ChatGPT Work)[.\s]+)?propagating|(?:another|new) (?:usage )?(?:limit )?reset for (?:all |our |paid )*(?:(?:ChatGPT Work and )?Codex|ChatGPT Work)|reset day today|today is a reset|(?:global|codex) reset landing\b|we(?:'ll| will) do (?:another|a)\s+(?:performative\s+)?reset (?:on |this |today|tomorrow)|(?:full|global)(?: (?:usage|limit))? reset (?:within|in the next|later today)|(?:your )?(?:Codex and ChatGPT Work|ChatGPT Work and Codex|Codex usage) reset (?:will |should )?(?:land|start|happen)|we (?:(?:will|are going to) do |(?:will|are going to) (?:be )?reset(?:t?ing)? )(?:(?:a |the )?(?:global |full )(?:usage )?reset|(?:rate |usage )?limits?)|(?:global|codex(?: usage(?: limits?)?)?) reset (?:today|tomorrow|tonight|is (?:scheduled|planned)|will (?:land|happen|roll out))|(?:today|tomorrow),?\s+(?:we(?:'ll| will)? )?reset again|(?:usage )?limits? (?:will|are going to) be (?:fully )?reset|(?:we will|we'll|we are going to) reset (?:the |your |usage |Codex )*limits|(?:another|new) (?:usage )?(?:limit )?reset (?:will|should|lands?))\b/i);
    if (announcement && !announcement[0].match(/\b(?:if|not|might)\b/i)
      && !/\b(?:not|if|whether|only if|maybe|might)\s*$/i.test(text.slice(Math.max(0, announcement.index - 24), announcement.index))) {
      add('announced', '📣 <b>Codex: анонсирован сброс лимитов</b>', resetWindow(text.slice(announcement.index), at, display, zoneLabel));
      pending = { at, id: post.id };
    }
    if (banked && /\b(?:banked reset (?:is (?:now )?(?:online|available)|(?:has|have) (?:landed|been (?:added|granted)))|(?:added|granted) (?:one |a |an? additional )?banked reset)\b/i.test(text)) {
      add('banked-available', '🎁 <b>Codex: доступен сохранённый сброс</b>', 'Его нужно активировать вручную в аккаунте.' + '\n' + postedAt);
    } else if (banked && /\b(?:will be adding|'ll be adding|will (?:add|grant)|'ll (?:add|grant)|banked reset (?:will be there|will land|lands?))\b/i.test(text)) {
      add('banked-announced', '🎟 <b>Codex: анонсирован сохранённый сброс</b>', 'После выдачи его можно будет активировать вручную.' + '\n' + postedAt);
    }
  }
  return alerts;
}

async function fetchFeed(fetcher, url) {
  const response = await fetcher(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('codex_reset_feed_http_' + response.status);
  return response;
}

function d1Delivery(db) {
  return {
    async claim(id) {
      const row = await db.prepare('INSERT OR IGNORE INTO codex_reset_delivery(id) VALUES(?)').bind(id).run();
      return row.meta.changes > 0;
    },
    async readContext(since) {
      const rows = await db.prepare('SELECT id FROM codex_reset_delivery WHERE id >= ? AND id < ? ORDER BY id')
        .bind(contextStart(since), contextEnd).all();
      return rows.results.map(row => row.id);
    },
    async remember(key) {
      await db.prepare('INSERT OR IGNORE INTO codex_reset_delivery(id) VALUES(?)').bind(key).run();
    },
    async release(id) {
      await db.prepare('DELETE FROM codex_reset_delivery WHERE id=?').bind(id).run();
    }
  };
}

export async function runResetWatch(env, {
  now = Date.now(), fetcher = fetch, send = telegram, delivery = d1Delivery(env.DB)
} = {}) {
  const [rss, json] = await Promise.allSettled([
    fetchFeed(fetcher, RSS_FEED).then(async response => parseResetRss(await response.text())),
    fetchFeed(fetcher, JSON_FEED).then(async response => {
      const feed = await response.json();
      if (!Array.isArray(feed.tweets) || feed.stale === true) throw new Error('codex_reset_invalid_json');
      return feed.tweets;
    })
  ]);
  if (rss.status === 'rejected' && json.status === 'rejected') throw new Error('codex_reset_feeds_unavailable');
  if (rss.status === 'rejected' || json.status === 'rejected') {
    console.warn(JSON.stringify({ event: 'codex_reset_feed_degraded', rss: rss.status, json: json.status }));
  }
  const posts = new Map();
  for (const post of [...(rss.value ?? []), ...(json.value ?? [])]) {
    if (post && typeof post.text === 'string' && Number.isFinite(Date.parse(post.at))) posts.set(post.id, post);
  }
  const context = await delivery.readContext?.(now - CONTEXT_MAX_AGE) ?? [];
  const alerts = resetAlerts(posts.values(), env.DISPLAY_TIME_ZONE, context);
  let sent = 0;
  let matched = 0;
  for (const alert of alerts) {
    const key = contextKey(alert);
    if (key && alert.at >= now - CONTEXT_MAX_AGE && alert.at <= now) await delivery.remember?.(key);
    if (alert.at < now - DAY || alert.at > now) continue;
    matched += 1;
    if (!await delivery.claim(alert.id)) continue;
    try {
      await send(env, 'sendMessage', { chat_id: env.TG_CHAT_ID, text: alert.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      sent += 1;
    } catch (error) {
      if (error.uncertain === false) {
        await delivery.release(alert.id);
      }
      throw error;
    }
  }
  return { sent, matched, posts: posts.size };
}
