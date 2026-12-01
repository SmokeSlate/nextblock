import {addDays, schoolDate, zonedInstant} from '../public/core/schedule.js';
import {transaction} from './db.mjs';

export function createAnalytics(db, {clock = Date.now, onError = console.error} = {}) {
 const pending = new Map();
 let lastPruned = '';

 function record(userId, channel, status, durationMs) {
  const day = schoolDate(new Date(clock()));
  let entry = pending.get(day);
  if (!entry) pending.set(day, entry = {accounts: new Set(), channels: new Map()});
  let metrics = entry.channels.get(channel);
  if (!metrics) entry.channels.set(channel, metrics = {requests: 0, errors: 0, elapsedMs: 0});
  metrics.requests++;
  metrics.errors += Number(status >= 500);
  metrics.elapsedMs += durationMs;
  if (status < 400) entry.accounts.add(userId);
 }

 function flush() {
  if (db.isOpen === false) return;
  const oldest = addDays(schoolDate(new Date(clock())), -29);
  if (!pending.size && oldest === lastPruned) return;
  transaction(db, () => {
   const traffic = db.prepare(`INSERT INTO analytics_daily(day,channel,requests,errors,elapsed_ms) VALUES(?,?,?,?,?)
    ON CONFLICT(day,channel) DO UPDATE SET requests=requests+excluded.requests,errors=errors+excluded.errors,elapsed_ms=elapsed_ms+excluded.elapsed_ms`);
   const activity = db.prepare('INSERT OR IGNORE INTO analytics_activity(day,user_id) SELECT ?,id FROM users WHERE id=?');
   for (const [day, entry] of pending) {
    for (const [channel, m] of entry.channels) traffic.run(day, channel, m.requests, m.errors, m.elapsedMs);
    for (const id of entry.accounts) activity.run(day, id);
   }
   if (oldest !== lastPruned) {
    db.prepare('DELETE FROM analytics_daily WHERE day<?').run(oldest);
    db.prepare('DELETE FROM analytics_activity WHERE day<?').run(oldest);
   }
  });
  lastPruned = oldest;
  pending.clear();
 }

 function flushSafely() {
  try { flush(); } catch (error) { onError(error); }
 }

 function view() {
  flush();
  const end = schoolDate(new Date(clock()));
  const start = addDays(end, -29);
  const traffic = db.prepare('SELECT day,channel,requests,errors,elapsed_ms FROM analytics_daily WHERE day BETWEEN ? AND ? ORDER BY day,channel').all(start, end);
  const activity = db.prepare('SELECT day,COUNT(*) active FROM analytics_activity WHERE day BETWEEN ? AND ? GROUP BY day ORDER BY day').all(start, end);
  const activeAccounts = db.prepare('SELECT COUNT(DISTINCT user_id) n FROM analytics_activity WHERE day BETWEEN ? AND ?').get(start, end).n;
  const accounts = db.prepare(`SELECT COUNT(*) total,COUNT(*) FILTER (WHERE created_at>=?) new,
   COUNT(*) FILTER (WHERE json_valid(settings) AND json_extract(settings,'$.fullAssignmentPage')=1) opted_in FROM users`)
   .get(zonedInstant(start, '00:00').getTime());
  return {start, end, activeAccounts, accounts, traffic, activity};
 }

 const timer = setInterval(flushSafely, 60_000);
 timer.unref();
 return {record, view, close() { clearInterval(timer); flushSafely(); }};
}
