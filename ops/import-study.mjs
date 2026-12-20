// Run once during cutover with the study service stopped and both databases backed up.
import { DatabaseSync } from 'node:sqlite';
import { realpathSync } from 'node:fs';

const [source,target] = process.argv.slice(2).map(file=>realpathSync(file));
if (!source || !target || source === target) throw Error('Expected beta and production database paths');
const db = new DatabaseSync(target);
try {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  db.prepare('ATTACH DATABASE ? AS beta').run(source);
  db.exec('BEGIN IMMEDIATE');
  db.exec('CREATE TABLE IF NOT EXISTS main.study_plans(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,state TEXT NOT NULL)');
  // Do not overwrite an existing plan or restore data for a deleted user.
  const result = db.prepare(`INSERT INTO main.study_plans(user_id,state)
    SELECT b.user_id,b.state FROM beta.study_plans b JOIN main.users u ON u.id=b.user_id
    WHERE json_valid(b.state) AND NOT EXISTS (SELECT 1 FROM main.study_plans p WHERE p.user_id=b.user_id)`).run();
  db.exec('COMMIT');
  console.log('Imported plans',result.changes);
} finally {
  db.close();
}
