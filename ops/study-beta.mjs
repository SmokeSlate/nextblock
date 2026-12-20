import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { nextBlockSite } from '../server/next-block.mjs';
import { securityHeaders, readJson } from '../server/security.mjs';
import { HttpError, fail, object } from '../server/validation.mjs';
import { study } from '../server/study.mjs';

const origin = 'https://beta.nextblock.fyi';
const site = nextBlockSite(origin);
const db = new DatabaseSync(process.env.DATABASE_PATH);
db.exec('CREATE TABLE IF NOT EXISTS study_plans(user_id TEXT PRIMARY KEY,state TEXT NOT NULL)');
// Expire abandoned beta records, including accounts deleted outside beta.
if (!db.prepare('PRAGMA table_info(study_plans)').all().some(c=>c.name==='seen'))
  db.exec('ALTER TABLE study_plans ADD COLUMN seen INTEGER');
db.exec('UPDATE study_plans SET seen=unixepoch() WHERE seen IS NULL');
const expire = () => db.exec("DELETE FROM study_plans WHERE seen<unixepoch('-90 days')");
expire();
setInterval(expire,86400000).unref();
const model = {llamaUrl:'http://127.0.0.1:11435',llamaModel:'qwen3-4b-q4_k_m'};

async function serve(req,res) {
  securityHeaders(res,true);
  res.setHeader('X-Robots-Tag','noindex');
  res.setHeader('Cache-Control','no-store');
  const url = new URL(req.url,origin);
  const path = url.pathname;
  const method = req.method;
  const read = ['GET','HEAD'].includes(method);
  if (url.origin !== origin || !req.url.startsWith('/') || req.url.startsWith('//')) fail('Invalid path');
  if (read && site(req,res,path)) return;
  if (read && ['/privacy','/terms','/privacy-policy','/terms-of-service'].includes(path))
    return res.writeHead(302,{Location:'https://nextblock.fyi'+path}).end();
  if (path === '/healthz') return res.end('ok');
  if (!/^\/(?:api\/|oauth\/native\/(?:start|session|poll)$)/.test(path)) fail('Unknown route',404);
  const bearer = path.startsWith('/api/v1/');
  if (!bearer && ((!read && req.headers.origin !== origin) ||
    (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site']))))
    fail('Invalid origin',403);
  const headers = {origin:'https://nextblock.fyi'};
  if (bearer) {
    if (req.headers.authorization) headers.authorization = req.headers.authorization;
  } else {
    const session = req.headers.cookie?.match(/(?:^|;\s*)(__Host-wickcentral_session=[\w-]{43})(?:;|$)/);
    if (session) headers.cookie = session[1];
    if (req.headers['x-csrf-token']) headers['x-csrf-token'] = req.headers['x-csrf-token'];
  }
  if (req.headers['content-type']) headers['content-type'] = req.headers['content-type'];
  const upstream = (route,options={}) => fetch('http://127.0.0.1:3010'+route,{
    headers,redirect:'error',signal:AbortSignal.timeout(90000),...options
  });
  const relay = async response => {
    const cookie = response.headers.get('set-cookie');
    if (!bearer && cookie?.startsWith('__Host-wickcentral_session=')) res.setHeader('Set-Cookie',cookie);
    res.writeHead(response.status,{'Content-Type':response.headers.get('content-type') || 'application/json'});
    res.end(Buffer.from(await response.arrayBuffer()));
  };
  const prefix = bearer ? '/api/v1/' : '/api/site/v1/';
  if (path === prefix+'study' && ['GET','POST'].includes(method)) {
    const command = read ? null : object(await readJson(req));
    // Discover support with a collection read. A failed mutation must never switch stores.
    const response = await upstream(path);
    if (response.status !== 404) {
      if (read || !response.ok) return relay(response);
      await response.body?.cancel();
      return relay(await upstream(path,{method,body:JSON.stringify(command)}));
    }
    if (!read && !bearer) {
      const session = await upstream('/api/site/session');
      if (!session.ok) return relay(session);
      if ((await session.json()).csrf !== headers['x-csrf-token']) fail('Invalid session',403);
    }
    await response.body?.cancel();
    // Fallback only after the issuer authenticates this exact session or full native grant.
    if (bearer && !/^Bearer wc_oat_/.test(headers.authorization || '')) fail('Use OAuth for beta study plans',403);
    const get = async route => {
      const result = await upstream(prefix+route);
      if (!result.ok) fail('School data unavailable',result.status);
      return result.json();
    };
    const {data:user} = await get('me');
    if (bearer) {
      // Older issuers have no introspection endpoint. A null task cannot pass
      // object validation. Only grants with tasks:write reach that validation.
      const check = await upstream(prefix+'tasks',{method:'POST',body:'null',
        headers:{...headers,'content-type':'application/json'}});
      if (check.status !== 400 || (await check.json()).error !== 'Expected an object')
        fail('Task write permission required',403);
    }
    const list = async route => {
      const rows = [];
      for (let offset=0; offset<=10000; offset+=500) {
        const page = await get(route+(route.includes('?')?'&':'?')+'limit=500&offset='+offset);
        rows.push(...page.data);
        if (rows.length >= page.meta.count || !page.data.length) return rows;
      }
      fail('Coursework limit exceeded',413);
    };
    const [courses,assignments,tasks,posts] = await Promise.all([
      list('courses'),list('assignments?status=all'),list('tasks'),
      bearer || command?.action === 'match' ? get('stream').then(r=>r.data) : []
    ]);
    const data = await study(db,user.id,{courses,assignments,tasks,posts},command,model);
    db.prepare('UPDATE study_plans SET seen=unixepoch() WHERE user_id=?').run(user.id);
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({data}));
    return;
  }
  if (path === '/api/account/export' && method === 'GET') {
    const result = await upstream(path);
    if (!result.ok) return relay(result);
    const data = await result.json();
    const session = await upstream('/api/site/session');
    if (!session.ok) return relay(session);
    const {user} = await session.json();
    data.betaStudy = JSON.parse(db.prepare('SELECT state FROM study_plans WHERE user_id=?').get(user.id)?.state || 'null');
    res.writeHead(200,{'Content-Type':'application/json','Content-Disposition':'attachment; filename="nextblock-personal-data.json"'});
    return res.end(JSON.stringify(data));
  }
  const deleting = path === '/api/account' && method === 'DELETE';
  const account = deleting ? await upstream('/api/site/session') : null;
  const response = await upstream(path+url.search,{method,...(!read && {body:req,duplex:'half'})});
  if (account?.ok && response.ok)
    db.prepare('DELETE FROM study_plans WHERE user_id=?').run((await account.json()).user.id);
  return relay(response);
}
createServer((req,res)=>serve(req,res).catch(error=>{
  if (res.headersSent) return res.destroy();
  res.writeHead(error instanceof HttpError ? error.status : 502,{'Content-Type':'application/json'})
    .end(JSON.stringify({error:error instanceof HttpError ? error.message : 'Beta service unavailable'}));
})).listen(3016,'127.0.0.1');
