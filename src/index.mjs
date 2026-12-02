import { RESET_CRON, runResetWatch } from './codex-resets.mjs';

export default {
  async scheduled(controller, env) {
    if (controller.cron !== RESET_CRON) return;
    const result = await runResetWatch(env);
    console.log(JSON.stringify({ event: 'codex_reset_watch', sent: result.sent }));
  }
};
