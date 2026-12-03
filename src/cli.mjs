import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { contextStart, contextEnd, runResetWatch } from './codex-resets.mjs';

export async function runLocalWatch(env = process.env, options = {}) {
  for (const key of ['TG_TOKEN', 'TG_CHAT_ID']) {
    if (!env[key]?.trim()) throw new Error('Missing environment variable: ' + key);
  }
  const schema = readFileSync(new URL('../migrations/0001_delivery.sql', import.meta.url), 'utf8');
  const db = new DatabaseSync(env.STATE_PATH || 'codex-reset-watch.sqlite');
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.exec(schema);
    const insert = db.prepare('INSERT OR IGNORE INTO codex_reset_delivery(id) VALUES(?)');
    const remove = db.prepare('DELETE FROM codex_reset_delivery WHERE id=?');
    const readContext = db.prepare('SELECT id FROM codex_reset_delivery WHERE id >= ? AND id < ? ORDER BY id');
    const delivery = {
      readContext: since => readContext.all(contextStart(since), contextEnd).map(row => row.id),
      remember: key => insert.run(key),
      claim: id => insert.run(id).changes > 0,
      release: id => remove.run(id)
    };
    const { sent } = await runResetWatch(env, { ...options, delivery });
    return { sent };
  } finally {
    db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { sent } = await runLocalWatch();
    console.log(JSON.stringify({ sent }));
  } catch (error) {
    console.error('Codex Reset Watch: ' + error.message);
    process.exitCode = 1;
  }
}
