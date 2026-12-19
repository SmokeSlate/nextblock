import {randomUUID} from 'node:crypto';
import {estimateMinutes} from './estimates.mjs';
import {minutes} from '../public/core/schedule.js';
import {transaction} from './db.mjs';
import {date, HttpError, object, text} from './validation.mjs';

const taskFields = `SELECT t.id,t.title,t.due_date,d.due_time,d.estimate_minutes,t.done,t.created_at,
 COALESCE(d.notes,'') notes,COALESCE(d.notify,0) notify
 FROM tasks t LEFT JOIN task_details d ON d.task_id=t.id`;
const order = 'ORDER BY t.done,t.due_date IS NULL,t.due_date,d.due_time IS NULL,d.due_time,t.created_at,t.id';
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function taskView(row) {
 return {...row, done: !!row.done, notify: !!row.notify};
}

export function listTasks(db, userId, page) {
 const query = taskFields + ' WHERE t.user_id=? ' + order;
 if (!page) return db.prepare(query).all(userId).map(row => ({...taskView(row), done: row.done}));
 const count = db.prepare('SELECT COUNT(*) n FROM tasks WHERE user_id=?').get(userId).n;
 const data = db.prepare(query + ' LIMIT ? OFFSET ?').all(userId, page.limit, page.offset).map(taskView);
 return {data, meta: {count, ...page}};
}

export function readTask(db, userId, id) {
 const task = db.prepare(taskFields + ' WHERE t.user_id=? AND t.id=?').get(userId, id);
 if (!task) throw new HttpError(404, 'Task not found');
 return taskView(task);
}

export function saveTask(db, userId, input, id = null) {
 object(input);
 const clientId = id === null ? input.client_id : undefined;
 if (clientId !== undefined && (typeof clientId !== 'string' || !uuidV4.test(clientId)))
  throw new HttpError(400, 'Use a UUID v4 for client_id');
 return transaction(db, () => {
  // Resolve retries before validating stale fields or checking the task limit.
  if (clientId) {
   const existing = db.prepare('SELECT id,user_id FROM tasks WHERE id=? COLLATE NOCASE').get(clientId);
   if (existing?.user_id === userId) return readTask(db, userId, existing.id);
   if (existing || db.prepare('SELECT 1 FROM deleted_task_ids WHERE id=?').get(clientId))
    throw new HttpError(409, 'Task ID unavailable');
  }
  const old = id === null ? null : readTask(db, userId, id);
  // A browser can import an old local time only while the same date is still untimed.
  if (input.if_time_unset_on !== undefined && (!old || old.due_date !== date(input.if_time_unset_on) || old.due_time !== null))
   throw new HttpError(409, 'The deadline has already changed');
  const dueDate = input.due_date === undefined ? old?.due_date ?? null
   : input.due_date === null || input.due_date === '' ? null : date(input.due_date);
  const dueTime = input.due_time === undefined ? (dueDate ? old?.due_time ?? null : null) : input.due_time;
  if (dueTime !== null) {
   if (!dueDate) throw new HttpError(400, 'Choose a date for the due time');
   try { minutes(dueTime); } catch { throw new HttpError(400, 'Use a 24-hour due time such as 13:20'); }
  }
  const estimate = input.estimate_minutes === undefined ? old?.estimate_minutes ?? null : estimateMinutes(input.estimate_minutes);
  const title = input.title === undefined && old ? old.title : text(input.title, 300);
  const notes = input.notes === undefined ? old?.notes ?? '' : text(input.notes, 2000, true);
  const done = input.done === undefined ? old?.done ?? false : input.done;
  const notify = input.notify === undefined ? !!dueDate && !!old?.notify : input.notify;
  if (typeof done !== 'boolean' || typeof notify !== 'boolean') throw new HttpError(400, 'Use true or false for done and notify');
  if (notify && !dueDate) throw new HttpError(400, 'Choose a due date for the notification');
  const task = {id: old?.id ?? clientId ?? randomUUID(), title, due_date: dueDate, due_time: dueTime, estimate_minutes: estimate, done, created_at: old?.created_at ?? Date.now(), notes, notify};
  if (old) {
   if (old.title !== title || old.due_date !== dueDate || old.done !== done)
    db.prepare('UPDATE tasks SET title=?,due_date=?,done=? WHERE user_id=? AND id=?').run(title, dueDate, Number(done), userId, id);
  } else {
   const count = db.prepare('SELECT COUNT(*) n FROM tasks WHERE user_id=?').get(userId).n;
   if (count >= 1000) throw new HttpError(400, 'Task limit reached');
   db.prepare('INSERT INTO tasks(id,user_id,title,due_date,done,created_at) VALUES(?,?,?,?,?,?)').run(task.id, userId, title, dueDate, Number(done), task.created_at);
  }
  if (old && old.notes === notes && old.notify === notify && old.due_time === dueTime && old.estimate_minutes === estimate) return task;
  if (notes || notify || dueTime || estimate) {
   db.prepare(`INSERT INTO task_details(task_id,notes,notify,due_time,estimate_minutes) VALUES(?,?,?,?,?)
    ON CONFLICT(task_id) DO UPDATE SET notes=excluded.notes,notify=excluded.notify,due_time=excluded.due_time,estimate_minutes=excluded.estimate_minutes`).run(task.id, notes, Number(notify), dueTime, estimate);
  } else if (old?.notes || old?.notify || old?.due_time || old?.estimate_minutes) {
   db.prepare('DELETE FROM task_details WHERE task_id=?').run(task.id);
  }
  return task;
 });
}

export function deleteTask(db, userId, id) {
 transaction(db, () => {
  if (!db.prepare('DELETE FROM tasks WHERE id=? AND user_id=?').run(id, userId).changes) throw new HttpError(404, 'Task not found');
  db.prepare('INSERT INTO deleted_task_ids(id,user_id) VALUES(?,?)').run(id, userId);
 });
}
