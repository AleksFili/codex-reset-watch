import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { runResetWatch } from './codex-resets.mjs';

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
    const delivery = {
      claim: id => insert.run(id).changes > 0,
      release: id => remove.run(id)
    };
    return await runResetWatch(env, { ...options, delivery });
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
