// Emit a local API snapshot for the Swift model tests. The token stays in memory.
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { openDatabase } from '../../../server/db.mjs';
import { seedDemo } from '../../../server/demo.mjs';
import { createApp } from '../../../server/app.mjs';
import { issueApiToken } from '../../../server/public-api.mjs';
import { writeFile } from 'node:fs/promises';
const db = openDatabase(':memory:');
seedDemo(db);
const env = {
  demo: true, key: randomBytes(32), origin: 'http://localhost:0', domains: ['example.invalid'],
  admins: [], verifiedStudents: [], canvasReady: false, automation: false,
};
const server = createApp(db, env);
server.listen(0, '127.0.0.1');
await once(server,'listening');
env.origin = 'http://127.0.0.1:' + server.address().port;
const {token} = issueApiToken(db, 'demo-user', { name:'Swift integration tests' });
async function call(route,method='GET',body) {
  const res = await fetch(env.origin + '/api/v1/' + route, {
    method, headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body: body && JSON.stringify(body)
  });
  if (!res.ok) throw Error(route + ' failed ' + res.status);
  return (await res.json()).data;
}
try {
  await call('tasks','POST',{title:'Native deadline',due_date:'2026-09-09',due_time:'16:05',estimate_minutes:25});
  const [person,prefs,courses,days,meals,assignments,tasks] = await Promise.all(
    ['me','settings','courses','schedule?start=2026-09-07&days=14','lunch?start=2026-09-07&days=14','assignments?status=all','tasks'].map(r=>call(r))
  );
  await writeFile(process.argv[2],JSON.stringify({person,prefs,courses,days,meals,work:[...assignments,...tasks],updated:0}));
} finally { server.close(); db.close(); }
