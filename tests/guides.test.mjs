import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../server/app.mjs';
import { openDatabase } from '../server/db.mjs';
import { seedDemo } from '../server/demo.mjs';

test('Next Block publishes only the policies, without a session',async t=>{
  const db=openDatabase(':memory:');
  seedDemo(db);
  const server=createApp(db,{demo:true,nextBlock:true,origin:'https://nextblock.fyi',
    key:randomBytes(32),domains:['example.invalid'],admins:[],verifiedStudents:[],canvasReady:false,automation:false});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close();db.close();});
  const get=(path,options)=>fetch('http://127.0.0.1:'+server.address().port+path,options);
  for(const route of ['/privacy','/terms']){
    const res=await get(route);
    assert.equal(res.status,200,route);
    assert.match(res.headers.get('content-type'),/^text\/html/);
    const html=await res.text();
    assert.match(html,/<title>.*Next Block<\/title>/);
    assert.doesNotMatch(html,/wick[ -]?central|<script/i);
    assert.doesNotMatch(html,/href="\/docs/);
    assert.match(html,/mailto:admin@nextblock\.fyi/);
    for(const [,id] of html.matchAll(/href="#([^"]+)"/g))assert.ok(html.includes('id="'+id+'"'),id);
    assert.equal((await get(route,{method:'HEAD'})).status,200);
  }
  assert.match((await get('/guide.css')).headers.get('content-type'),/^text\/css/);
  for(const [from,to] of [['/privacy-policy','/privacy'],['/terms-of-use','/terms']]){
    const res=await get(from,{redirect:'manual'});
    assert.equal(res.status,308);
    assert.equal(res.headers.get('location'),to);
  }
  for(const path of ['/oauth-guide.html','/docs/OAUTH.md','/docs','/docs/','/docs/api','/docs/index.html','/docs/terms','/docs/privacy','/docs/STUDENT_GUIDE.md','/docs/OPERATIONS.md','/docs/site/privacy.html','/docs/incidents/']){
    assert.equal((await get(path)).status,404,path);
  }
  assert.equal((await (await get('/api/v1/openapi.json')).json()).info.title,'Next Block API');
});
