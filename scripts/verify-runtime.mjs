import {environment} from '../server/config.mjs';
import {openDatabase} from '../server/db.mjs';

const env=environment();
const db=openDatabase(env.dbPath);
const count=sql=>db.prepare(sql).get().count;
console.log(JSON.stringify({
 origin:env.origin,
 automation:env.automation,
 background:env.background,
 llamaUrl:env.llamaUrl,
 llamaModel:env.llamaModel,
 users:count('SELECT COUNT(*) count FROM users'),
 courses:count('SELECT COUNT(*) count FROM courses'),
 assignments:count('SELECT COUNT(*) count FROM assignments'),
 notices:count('SELECT COUNT(*) count FROM announcements'),
 canvasConnections:count('SELECT COUNT(*) count FROM canvas_connections WHERE revoked_at IS NULL'),
 encryptedCanvasTokens:count('SELECT COUNT(*) count FROM canvas_connections WHERE revoked_at IS NULL AND length(credentials)>0')
}));
db.close();
