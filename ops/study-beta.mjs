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
    const response = await upstream(path,{method,body:command ? JSON.stringify(command) : undefined});
    if (response.status !== 404) return relay(response);
    await response.body?.cancel();
    // Fallback only after the issuer authenticates this exact session or full native grant.
    if (bearer && !/^Bearer wc_oat_/.test(headers.authorization || '')) fail('Use OAuth for beta study plans',403);
    const get = async route => {
      const result = await upstream(prefix+route);
      if (!result.ok) fail('School data unavailable',result.status);
      return result.json();
    };
    const {data:user} = await get('me');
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
    res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({data}));
    return;
  }
  return relay(await upstream(path+url.search,{method,...(!read && {body:req,duplex:'half'})}));
}
createServer((req,res)=>serve(req,res).catch(error=>{
  if (res.headersSent) return res.destroy();
  res.writeHead(error instanceof HttpError ? error.status : 502,{'Content-Type':'application/json'})
    .end(JSON.stringify({error:error instanceof HttpError ? error.message : 'Beta service unavailable'}));
})).listen(3016,'127.0.0.1');
