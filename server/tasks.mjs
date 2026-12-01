import {randomUUID} from 'node:crypto';
import {transaction} from './db.mjs';
import {date, HttpError, object, text} from './validation.mjs';

const taskFields = `SELECT t.id,t.title,t.due_date,t.done,t.created_at,
 COALESCE(d.notes,'') notes,COALESCE(d.notify,0) notify
 FROM tasks t LEFT JOIN task_details d ON d.task_id=t.id`;
const order = 'ORDER BY t.done,t.due_date IS NULL,t.due_date,t.created_at,t.id';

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
 return transaction(db, () => {
  const old = id === null ? null : readTask(db, userId, id);
  const dueDate = input.due_date === undefined ? old?.due_date ?? null : input.due_date ? date(input.due_date) : null;
  const title = input.title === undefined && old ? old.title : text(input.title, 300);
  const notes = input.notes === undefined ? old?.notes ?? '' : text(input.notes, 2000, true);
  const done = input.done === undefined ? old?.done ?? false : input.done;
  const notify = input.notify === undefined ? !!dueDate && !!old?.notify : input.notify;
  if (typeof done !== 'boolean' || typeof notify !== 'boolean') throw new HttpError(400, 'Use true or false for done and notify');
  if (notify && !dueDate) throw new HttpError(400, 'Choose a due date for the notification');
  const task = {id: old?.id ?? randomUUID(), title, due_date: dueDate, done, created_at: old?.created_at ?? Date.now(), notes, notify};
  if (old) {
   db.prepare('UPDATE tasks SET title=?,due_date=?,done=? WHERE user_id=? AND id=?').run(title, dueDate, Number(done), userId, id);
  } else {
   const count = db.prepare('SELECT COUNT(*) n FROM tasks WHERE user_id=?').get(userId).n;
   if (count >= 1000) throw new HttpError(400, 'Task limit reached');
   db.prepare('INSERT INTO tasks(id,user_id,title,due_date,done,created_at) VALUES(?,?,?,?,?,?)').run(task.id, userId, title, dueDate, Number(done), task.created_at);
  }
  if (notes || notify) {
   db.prepare(`INSERT INTO task_details(task_id,notes,notify) VALUES(?,?,?)
    ON CONFLICT(task_id) DO UPDATE SET notes=excluded.notes,notify=excluded.notify`).run(task.id, notes, Number(notify));
  } else if (old?.notes || old?.notify) {
   db.prepare('DELETE FROM task_details WHERE task_id=?').run(task.id);
  }
  return task;
 });
}

export function deleteTask(db, userId, id) {
 if (!db.prepare('DELETE FROM tasks WHERE id=? AND user_id=?').run(id, userId).changes) throw new HttpError(404, 'Task not found');
}
