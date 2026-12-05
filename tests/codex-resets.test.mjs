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
  assert.match(alerts[2].text, /завтра к концу дня/);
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
  const DB = { prepare(sql) { return { bind(id, end) { return { async all() { return { results: [...claimed].filter(key => key >= id && key < end).map(id => ({ id })) }; }, async run() {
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

const confirmation = {
  id: '2128395632465576043', at: '2026-12-03T07:47:17.000Z',
  text: 'My dot just confirmed that the reset is done'
};
test('December 3 confirmation uses announcement context, not the upstream label', () => {
  const input = [first, second, { ...confirmation, kind: 'other' }];
  assert.deepEqual(resetAlerts(input).slice(-2).map(alert => alert.id),
    [second.id + ':announced', confirmation.id + ':confirmed']);
  assert.deepEqual(resetAlerts([confirmation]), []);
  for (const text of ['The password reset is done', 'If the reset is done, check your limits.',
    'My dot confirmed that the reset is not done', 'The banked reset is done',
    'The Dots launch is all done', 'The reset is almost done']) {
    assert.equal(resetAlerts([second, { ...confirmation, text }]).at(-1)?.id,
      second.id + ':announced', text);
  }
});
test('persists announcement context when the source rotates and deduplicates the push', async () => {
  const claims = new Set(), context = new Set(), sent = [];
  let tweets = [second];
  let now = Date.parse('2026-12-02T05:00Z');
  const delivery = {
    readContext: since => [...context].filter(key => Number(key.split(':')[1]) >= since),
    remember: key => context.add(key),
    claim: id => !claims.has(id) && Boolean(claims.add(id)),
    release: id => claims.delete(id)
  };
  const run = () => runResetWatch({}, {
    now, delivery,
    fetcher: async url => url.endsWith('/api/feed')
      ? Response.json({ tweets }) : new Response('<rss><channel></channel></rss>'),
    send: async (_, __, payload) => sent.push(payload.text)
  });
  await run();
  now = Date.parse('2026-12-03T08:00Z');
  tweets = [confirmation];
  assert.equal((await run()).sent, 1);
  assert.equal((await run()).sent, 0);
  assert.match(sent.at(-1), /сброс лимитов подтверждён/);
});

test('separates concrete announcements, confirmations and unrelated historical phrasing', () => {
  const states = text => resetAlerts([{ ...confirmation, text }]).map(alert => alert.id.split(':').at(-1));
  assert.deepEqual(states("Global reset landing by EOD PST time. Enjoy"), ['announced']);
  assert.deepEqual(states("We have now reset usage for all paid subscriptions for ChatGPT Work and Codex."), ['confirmed']);
  assert.deepEqual(states("Reset all propagated. Enjoy."), ['confirmed']);
  assert.deepEqual(states("What would you like with your side of reset? It's done."), ['confirmed']);
  assert.deepEqual(states("You forgot the part where I reset usage twice in the middle"), []);
  assert.deepEqual(states("Which Codex reset?"), []);
  assert.deepEqual(states("There is no schedule, only resets"), []);
  assert.deepEqual(states("The banked reset has landed, I repeat, the banked reset has landed."), ['banked-available']);
});

test('uses Moscow time and separates publication, vague timing and banked grants', () => {
  const post = text => ({ id: '2128395632465576043', at: '2026-12-03T07:47:17Z', text });
  const confirmed = resetAlerts([second, post('My dot just confirmed that the reset is done')]).at(-1);
  assert.match(confirmed.text, /Тибо подтвердил сброс/);
  assert.match(confirmed.text, /Опубликовано: <b>03\.12\.2026, 10:47<\/b> МСК/);
  assert.match(confirmed.text, /личного лимита/);
  assert.equal(resetAlerts([post('The reset is almost done')]).length, 0);
  assert.equal(resetAlerts([post('Has the Codex reset completed?')]).length, 0);
  assert.equal(resetAlerts([post('Codex usage limits will be reset soon')])[0].text.includes('скоро'), true);
  assert.match(resetAlerts([post('Global reset tomorrow by EOD PST')])[0].text, /04\.12\.2026, 11:00/);
  assert.doesNotMatch(resetAlerts([post('Global reset tomorrow at 4pm')])[0].text, /\d{2}:\d{2}/);
  const [banked] = resetAlerts([post('Banked reset is online')]);
  assert.match(banked.id, /:banked-available$/);
  assert.match(banked.text, /активировать вручную/);
});
