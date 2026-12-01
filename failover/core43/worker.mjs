// Isolated scheduler prototype. No GitHub dispatch endpoint or production credentials.
export const COOLDOWN = 30 * 60 * 1000;
export const WINDOW = 24 * 60 * 60 * 1000;
export const MAX_ATTEMPTS = 2;

export function init(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, created INTEGER NOT NULL, outcome TEXT NOT NULL)');
}

export function reserve(storage, event, now, enabled) {
  if (enabled !== true) return 'disabled';
  if (event.trusted !== true || event.complete !== true || event.active !== false || event.stale !== true) return 'blocked';
  if (typeof event.id !== 'string' || !/^[0-9]{1,20}$/.test(event.id)) return 'invalid_event';
  return storage.transactionSync(() => {
    const sql = storage.sql;
    const duplicate = [...sql.exec('SELECT id FROM attempts WHERE id = ?', event.id)];
    if (duplicate.length) return 'duplicate';
    const recent = [...sql.exec('SELECT created FROM attempts WHERE created > ? ORDER BY created DESC', now-WINDOW)];
    if (recent.length >= MAX_ATTEMPTS) return 'limit';
    if (recent.length && now-recent[0].created < COOLDOWN) return 'cooldown';
    sql.exec('INSERT INTO attempts VALUES (?, ?, ?)', event.id, now, 'reserved');
    return 'reserved';
  });
}

// Test adapter only: reservation persists even if the outcome is uncertain.
export async function simulate(storage, event, now, enabled, adapter) {
  const state = reserve(storage,event,now,enabled);
  if (state !== 'reserved') return state;
  try {
    await adapter(event.id);
    storage.sql.exec('UPDATE attempts SET outcome = ? WHERE id = ?', 'simulated_success',event.id);
    return 'simulated_success';
  } catch {
    storage.sql.exec('UPDATE attempts SET outcome = ? WHERE id = ?', 'uncertain',event.id);
    return 'uncertain';
  }
}

export class Ledger {
  constructor(ctx, env) { this.storage=ctx.storage; init(this.storage.sql); }
  async fetch() { return Response.json({mode:'disabled', dispatch:false}); }
}

export default {
  async fetch() { return new Response('Not found', {status:404}); },
  async scheduled(_event, env) {
    // No production path exists. Even an accidental cron cannot dispatch.
    const ledger=env.LEDGER.get(env.LEDGER.idFromName('core43-isolated'));
    await ledger.fetch('https://internal.invalid/status');
  }
};
