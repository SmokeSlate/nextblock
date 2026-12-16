import {transaction} from './db.mjs';
import {HttpError} from './validation.mjs';

export function estimateMinutes(value) {
 if (value === null) return null;
 if (!Number.isInteger(value) || value < 1 || value > 1440)
  throw new HttpError(400, 'Use a whole number of minutes from 1 to 1440 or null');
 return value;
}

export function setAssignmentEstimate(db, userId, courseId, assignmentId, value) {
 const minutes = estimateMinutes(value);
 return transaction(db, () => {
  const key = [userId, courseId, assignmentId];
  if (!db.prepare('SELECT 1 FROM assignments WHERE user_id=? AND course_id=? AND id=?').get(...key))
   throw new HttpError(404, 'Assignment not found');
  if (minutes === null) {
   db.prepare('DELETE FROM assignment_estimates WHERE user_id=? AND course_id=? AND assignment_id=?').run(...key);
  } else {
   db.prepare(`INSERT INTO assignment_estimates(user_id,course_id,assignment_id,estimate_minutes) VALUES(?,?,?,?)
    ON CONFLICT(user_id,course_id,assignment_id) DO UPDATE SET estimate_minutes=excluded.estimate_minutes`).run(...key,minutes);
  }
  return {estimate_minutes: minutes};
 });
}

// Provider refreshes replace course rows. Restore only estimates whose assignments still exist.
export function preserveEstimates(db, userId, provider) {
 const rows = db.prepare(`SELECT e.course_id,e.assignment_id,e.estimate_minutes
  FROM assignment_estimates e JOIN courses c ON c.user_id=e.user_id AND c.id=e.course_id
  WHERE e.user_id=? AND c.source=?`).all(userId,provider);
 return () => {
  if (!rows.length) return;
  const restore = db.prepare(`INSERT INTO assignment_estimates(user_id,course_id,assignment_id,estimate_minutes)
   SELECT user_id,course_id,id,? FROM assignments WHERE user_id=? AND course_id=? AND id=?`);
  for (const row of rows) restore.run(row.estimate_minutes,userId,row.course_id,row.assignment_id);
 };
}
