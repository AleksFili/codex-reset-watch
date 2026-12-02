import test from 'node:test';
import assert from 'node:assert/strict';
import { parseResetRss, resetAlerts, runResetWatch } from '../src/codex-resets.mjs';

const first = {
  id: '2127647342405054646', at: '2026-12-01T06:13:50Z',
  text: "Global reset tomorrow around 4pm PST. We're so back"
};
const second = {
  id: '2127987172976529572', at: '2026-12-02T04:44:12Z',
  text: 'Took a while longer to propagate, but all done. Tomorrow, we reset again. Will just say that it will by by EOD and not a specific time to give a little more flexibility.'
};
test('uses Pacific calendar dates and splits confirmation from the next announcement', () => {
  const alerts = resetAlerts([second, first]);
  assert.equal(alerts.length, 3);
  assert.match(alerts[0].text, /^📣 <b>Codex: анонсирован сброс лимитов<\/b>/);
  assert.match(alerts[0].text, /<b>02\.12\.2026, 03:00<\/b>/);
  assert.match(alerts[0].text, /<a href="https:\/\/x\.com\/thsottiaux\/status\/2127647342405054646">Пост Тибо в X<\/a>$/);
  assert.match(alerts[1].text, /^✅ <b>/);
  assert.match(alerts[0].text, /02\.12\.2026.*03:00/);
  assert.match(alerts[1].text, /подтверждён.*02\.12\.2026.*07:44/s);
  assert.match(alerts[2].text, /03\.12\.2026.*11:00/);
  assert.equal(resetAlerts([{...second, text: 'all done'}]).length, 0);
  assert.match(resetAlerts([first], 'UTC')[0].text, /<b>02\.12\.2026, 00:00<\/b> \(UTC\)/);
});
test('reads RSS items, strips markup and keeps only direct posts from Tibo', () => {
  const posts = parseResetRss('<rss><channel><item><title>Reset</title><link>https://x.com/thsottiaux/status/123</link><pubDate>Wed, 02 Dec 2026 04:44:12 GMT</pubDate><description><![CDATA[<p>Banked reset is online &amp; ready.</p>]]></description></item></channel></rss>');
  assert.equal(posts[0].text, 'Reset Banked reset is online & ready.');
  assert.equal(posts[0].id, '123');
  assert.throws(() => parseResetRss('<html>Unavailable</html>'));
});
test('deduplicates repeated runs and retries a send that Telegram rejected', async () => {
  const claimed = new Set();
  const DB = { prepare(sql) { return { bind(id) { return { async run() {
    if (sql.startsWith('DELETE')) { claimed.delete(id); return; }
    const changed = !claimed.has(id);
    claimed.add(id);
    return { meta: { changes: Number(changed) } };
  } }; } }; } };
  const sent = [];
  let reject = true;
  const options = {
    now: Date.parse('2026-12-02T05:00Z'),
    fetcher: async (url) => url.endsWith('/api/feed')
      ? Response.json({ fetched_at: '2026-12-02T04:59Z', tweets: [second, first] })
      : new Response('<rss><channel></channel></rss>'),
    send: async (_env, _method, payload) => {
      if (reject) { reject = false; throw Object.assign(new Error('rejected'), { uncertain: false }); }
      assert.equal(payload.parse_mode, 'HTML');
      sent.push(payload.text);
    }
  };
  await assert.rejects(runResetWatch({ DB }, options), /rejected/);
  await runResetWatch({ DB }, options);
  await runResetWatch({ DB }, options);
  assert.equal(sent.length, 3);
});
