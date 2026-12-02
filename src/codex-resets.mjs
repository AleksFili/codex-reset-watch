import { telegram } from './telegram.mjs';

export const RESET_CRON = '*/20 * * * *';
const JSON_FEED = 'https://codex-reset.com/api/feed';
const RSS_FEED = 'https://codexlimitreset.com/feed.xml?provider=codex';
const DAY = 86_400_000;
const PACIFIC = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', dateStyle: 'short' });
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
  const clock = text.match(/\b(around\s+|about\s+|at\s+|by\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\s*(PST|PDT|PT|Pacific(?:\s+Time)?)?\b/i);
  const endOfDay = /\b(?:EOD|end of (?:the )?day)\b/i.test(text);
  const tomorrow = /\btomorrow\b/i.test(text);
  if (!tomorrow && !/\btoday\b/i.test(text)) return 'Время сброса не указано.';
  if (!clock && !endOfDay) return 'Точное время сброса не указано.';
  const parts = Object.fromEntries(PACIFIC.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
  const rawHour = Number(clock?.[2]);
  const minute = Number(clock?.[3] ?? 0);
  if (clock && (rawHour < 1 || rawHour > 12 || minute > 59)) return 'Точное время сброса не указано.';
  const hour = clock ? rawHour % 12 + (/^p/i.test(clock[4]) ? 12 : 0) : 0;
  // End of day is represented by the start of the following day in Pacific time.
  const wallTime = Date.UTC(parts.year < 100 ? 2000 + parts.year : parts.year, parts.month - 1,
    parts.day + Number(tomorrow) + Number(!clock), hour, minute);
  const offsetAt = instant => Number(PACIFIC_OFFSET.formatToParts(instant)
    .find(part => part.type === 'timeZoneName').value.slice(3));
  const zone = clock?.[5]?.toUpperCase();
  const initial = wallTime - offsetAt(wallTime) * 3_600_000;
  const offset = zone === 'PST' ? -8 : zone === 'PDT' ? -7 : offsetAt(initial);
  const prefix = !clock || /^by/i.test(clock[1] ?? '') ? 'До ' : /^(around|about)/i.test(clock[1] ?? '') ? 'Примерно ' : '';
  return prefix + '<b>' + display.format(wallTime - offset * 3_600_000) + '</b> ' + zoneLabel + (!clock ? ' (к концу дня по тихоокеанскому времени).' : '.');
}

export function resetAlerts(posts, timeZone = 'Europe/Minsk') {
  const display = formatDate(timeZone);
  const zoneLabel = timeZone === 'Europe/Minsk' ? 'по Минску' : '(' + display.resolvedOptions().timeZone + ')';
  const alerts = [];
  let pending = null;
  for (const post of [...posts].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (!/^\d+$/.test(post.id) || typeof post.text !== 'string') continue;
    const at = Date.parse(post.at);
    if (!Number.isFinite(at)) continue;
    const { text } = post;
    const url = 'https://x.com/thsottiaux/status/' + post.id;
    const plans = [...new Set(text.match(/\b(?:Go|Plus|Pro|Business|Enterprise)\b/g))];
    const scope = plans.length ? '\n<b>Тарифы:</b> ' + plans.join(', ') + '.' : '';
    const add = (kind, title, body) => alerts.push({ id: post.id + ':' + kind, at, text: title + '\n\n' + body + scope + '\n\n<a href="' + url + '">Пост Тибо в X</a>' });
    const postedAt = 'Сообщение опубликовано <b>' + display.format(at) + '</b> ' + zoneLabel + '.';
    const banked = /\bbanked reset\b/i.test(text);
    const contextualConfirmation = pending !== null && at - pending < 2 * DAY
      && /\b(?:propagat\w*|reset)\b[^.!?]{0,100}\b(?:all done|fully propagated|complete[sd]?)\b/i.test(text);
    if (contextualConfirmation || /\b(?:usage limits? (?:have|has) (?:now )?been reset|(?:we|I) (?:have |'ve )?reset (?:the |your |usage |Codex )*limits|global reset (?:is (?:done|complete)|has completed))\b/i.test(text)) {
      add('confirmed', '✅ <b>Codex: сброс лимитов подтверждён</b>', postedAt);
      pending = null;
    }
    const announcement = text.match(/\b(?:global reset (?:today|tomorrow)|(?:today|tomorrow),?\s+(?:we(?:'ll| will)? )?reset again|(?:usage )?limits? (?:will|are going to) be (?:fully )?reset|(?:we will|we'll|we are going to) reset (?:the |your |usage |Codex )*limits|(?:another|new) (?:usage )?(?:limit )?reset (?:will|should|lands?))\b/i);
    if (announcement) {
      add('announced', '📣 <b>Codex: анонсирован сброс лимитов</b>', resetWindow(text.slice(announcement.index), at, display, zoneLabel));
      pending = at;
    }
    if (banked && /\b(?:banked reset (?:is (?:now )?(?:online|available)|(?:has|have) been (?:added|granted))|(?:added|granted) (?:one |a |an? additional )?banked reset)\b/i.test(text)) {
      add('banked-available', '🎁 <b>Codex: выдан сохранённый сброс</b>', postedAt);
    } else if (banked && /\b(?:will be adding|'ll be adding|will (?:add|grant)|'ll (?:add|grant))\b/i.test(text)) {
      add('banked-announced', '📣 <b>Codex: анонсирован сохранённый сброс</b>', postedAt);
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
  let sent = 0;
  for (const alert of resetAlerts(posts.values(), env.DISPLAY_TIME_ZONE)) {
    if (alert.at < now - DAY || alert.at > now) continue;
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
  return { sent };
}
