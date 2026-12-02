import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runLocalWatch } from '../src/cli.mjs';

test('local SQLite retries rejected notifications and remembers sends across runs', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'codex-reset-watch-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = {
    TG_TOKEN: 'test-token', TG_CHAT_ID: '123', DISPLAY_TIME_ZONE: 'UTC',
    STATE_PATH: join(dir, 'watch.sqlite')
  };
  let attempts = 0;
  const options = {
    now: Date.parse('2026-12-01T10:00:00Z'),
    fetcher: async url => url.endsWith('/api/feed')
      ? Response.json({ tweets: [{ id: '12345', at: '2026-12-01T06:13:50Z', text: 'Global reset tomorrow around 4pm PST.' }] })
      : new Response('<rss><channel></channel></rss>'),
    send: async (_, method, payload) => {
      assert.equal(method, 'sendMessage');
      assert.equal(payload.chat_id, '123');
      assert.match(payload.text, /02\.12\.2026, 00:00/);
      if (++attempts === 1) throw Object.assign(new Error('rejected'), { uncertain: false });
    }
  };
  await assert.rejects(runLocalWatch(env, options), /rejected/);
  assert.deepEqual(await runLocalWatch(env, options), { sent: 1 });
  assert.deepEqual(await runLocalWatch(env, options), { sent: 0 });
  assert.equal(attempts, 2);
});
