import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import * as schedule from '../public/core/schedule.js';
import * as assignments from '../public/core/assignments.js';
import { schedulePresentation } from '../public/core/schedule-presentation.js';

// Exercise the dashboard loader with local API responses and no browser session.
const source = readFileSync(new URL('../beta/api.js', import.meta.url), 'utf8');
function fixture(rows, tasks = []) {
  let conversions = 0;
  const local = new Map();
  const Account = runInNewContext(
    source.slice(source.indexOf('const deadlineClock'), source.indexOf('const api =')) +
    source.slice(source.indexOf('export const monday')).replaceAll('export ', '') + '\nAccount',
    {
      ...schedule, ...assignments, schedulePresentation, firstParty: true, AbortController,
      taskConsent: () => false,
      assignmentDeadline(row) {
        conversions++;
        return assignments.assignmentDeadline(row);
      },
      localStorage: {getItem: key => local.get(key), removeItem: key => local.delete(key)},
    },
  );
  const account = new Account({csrf:'fixture'});
  account.request = async route => ({data:route === 'me' ? {id:'student'} : route === 'settings' ? {} : []});
  account.list = async route => {
    if (route === 'courses') return [{id:'a'}];
    if (route.startsWith('assignments')) return rows;
    if (route === 'tasks') return tasks;
    return [];
  };
  return {account, local, conversions: () => conversions, load: () => account.load('2026-09-08')};
}

test('refresh reuses visible deadline conversions while updating assignment content', async () => {
  const rows = Array.from({length:20}, (_, id) => ({id,course_id:'a',due_at:'2026-09-08T18:00:00Z'}));
  const {load, conversions} = fixture(rows);
  assert.equal((await load()).work[0].dueMinute, 840);
  assert.equal(conversions(), 1);
  rows[0].title = 'Revised';
  rows[1].due_at = '2026-09-09';
  const updated = await load();
  assert.equal(updated.work[0].title, 'Revised');
  assert.equal(updated.work.at(-1).date, '2026-09-09');
  assert.equal(updated.work.at(-1).dueMinute, null);
  assert.equal(conversions(), 2);
  const saved = rows.splice(0);
  await load();
  rows.push(saved[0]);
  await load();
  assert.equal(conversions(), 3);
});

test('legacy clocks survive a service outage without a request per task and retry on refresh', async () => {
  const tasks = Array.from({length:120}, (_, id) => ({id, due_date:'2026-09-08',due_time:null}));
  const {account, local, load} = fixture([], tasks);
  for (const task of tasks) local.set('nextblock.beta.due.student.' + task.id, '2026-09-08T14:55');
  const read = account.request;
  let attempts = 0;
  account.request = async (route, method, fields) => {
    if (method !== 'PATCH') return read(route);
    if (++attempts === 1) throw Object.assign(Error('Unavailable'), {status:503});
    return {data:{due_time:fields.due_time}};
  };
  const partial = await load();
  assert.equal(partial.pendingTimes, true);
  assert.equal(attempts, 1);
  assert.equal(local.size, 120);
  assert.equal(partial.work.filter(t => t.dueTime === '14:55').length, 120);
  assert.equal((await load()).pendingTimes, false);
  assert.equal(attempts, 121);
  assert.equal(local.size, 0);
});
