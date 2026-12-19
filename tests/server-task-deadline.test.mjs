import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {readTask, saveTask} from '../server/tasks.mjs';

test('invalid date types cannot silently clear a task deadline and reminder', t => {
 const db = openDatabase(':memory:');
 t.after(() => db.close());
 seedDemo(db);
 const owner = 'demo-user';
 const task = saveTask(db, owner, {
  title: 'Study', due_date: '2027-01-12', due_time: '09:00', notify: true,
 });
 for (const due_date of [false, 0]) {
  assert.throws(() => saveTask(db, owner, {due_date}, task.id), {status: 400});
  assert.deepEqual(readTask(db, owner, task.id), task);
 }
 for (const due_date of [null, '']) {
  saveTask(db, owner, task, task.id);
  const cleared = saveTask(db, owner, {due_date}, task.id);
  assert.equal(cleared.due_date, null);
  assert.equal(cleared.due_time, null);
  assert.equal(cleared.notify, false);
 }
});
