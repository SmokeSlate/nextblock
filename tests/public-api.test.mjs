import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {createApp} from '../server/app.mjs';
import {hash} from '../server/security.mjs';

async function fixture(t){
 const db=openDatabase(':memory:');seedDemo(db);const env={demo:true,secure:false,key:randomBytes(32),origin:'http://localhost:0',domains:['example.invalid'],admins:['student@example.invalid'],verifiedStudents:[],canvasReady:false,canvasTokenOwner:'',canvasOrigin:'',pushPublicKey:'',pushPrivateKey:'',pushSubject:'',automation:false};
 const server=createApp(db,env);server.listen(0,'127.0.0.1');await once(server,'listening');env.origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
 const sessionToken='browser-session',csrf='browser-csrf';db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(sessionToken),'demo-user',csrf,Date.now()+3600000);
 const call=(path,{method='GET',body,bearer,browser=false}={})=>fetch(env.origin+path,{method,headers:{...(bearer?{Authorization:'Bearer '+bearer}:{}),...(browser?{Cookie:'wickcentral_session='+sessionToken,'X-CSRF-Token':csrf,Origin:env.origin}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
 return {db,env,call};
}

test('OpenAPI discovery and CORS are public but user resources require a bearer token',async t=>{
 const {call}=await fixture(t);let response=await call('/api/v1/openapi.json');assert.equal(response.status,200);const spec=await response.json();assert.equal(spec.openapi,'3.1.0');assert.ok(spec.paths['/api/v1/tasks']);
 response=await call('/api/v1/me');assert.equal(response.status,401);assert.equal(response.headers.get('access-control-allow-origin'),'*');
 response=await call('/api/v1/me',{method:'OPTIONS'});assert.equal(response.status,204);assert.match(response.headers.get('access-control-allow-headers'),/Authorization/);
});

test('personal API tokens are shown once, stored as hashes, and revocable',async t=>{
 const {db,call}=await fixture(t);let response=await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Test client',expiresInDays:30}});assert.equal(response.status,201);const created=await response.json();assert.match(created.token,/^wc_pat_[A-Za-z0-9_-]{43}$/);assert.equal(created.record.name,'Test client');
 const stored=db.prepare('SELECT * FROM api_tokens WHERE id=?').get(created.record.id);assert.notEqual(stored.token_hash,created.token);assert.equal(stored.token_hash,hash(created.token));assert.ok(!JSON.stringify(stored).includes(created.token));
 response=await call('/api/bootstrap',{browser:true});const bootstrap=await response.json();assert.equal(bootstrap.apiTokens[0].prefix,created.record.prefix);assert.ok(!JSON.stringify(bootstrap).includes(created.token));
 response=await call('/api/v1/me',{bearer:created.token});assert.equal(response.status,200);assert.equal((await response.json()).data.id,'demo-user');
 assert.equal((await call('/api/developer/tokens/'+created.record.id,{method:'DELETE',browser:true})).status,200);assert.equal((await call('/api/v1/me',{bearer:created.token})).status,401);
});

test('API v1 reads core resources and applies owner-scoped writes',async t=>{
 const {call}=await fixture(t);const issued=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Integration'}})).json(),bearer=issued.token;
 let response=await call('/api/v1/schedule?start=2026-09-13&days=7',{bearer});assert.equal(response.status,200);let value=await response.json();assert.equal(value.data.length,7);assert.equal(value.data[0].date,'2026-09-13');
 value=await(await call('/api/v1/courses',{bearer})).json();assert.equal(value.data.length,7);value=await(await call('/api/v1/assignments?status=all',{bearer})).json();assert.equal(value.data.length,3);
 value=await(await call('/api/v1/lunch?start=2026-09-08&days=1',{bearer})).json();assert.equal(value.data.length,2);assert.ok(value.data.every(menu=>menu.summary));
 response=await call('/api/v1/tasks',{method:'POST',bearer,body:{title:'API task',due_date:'2026-09-20'}});assert.equal(response.status,201);const task=(await response.json()).data;
 response=await call('/api/v1/tasks/'+task.id,{method:'PATCH',bearer,body:{done:true}});assert.equal(response.status,200);assert.equal((await response.json()).data.done,true);
 response=await call('/api/v1/notifications',{method:'PATCH',bearer,body:{lunch:false}});assert.equal(response.status,200);assert.equal((await response.json()).data.lunch,false);
 response=await call('/api/v1/courses/demo-A',{method:'PATCH',bearer,body:{block:'G'}});assert.equal(response.status,200);assert.equal((await(await call('/api/v1/courses',{bearer})).json()).data.find(course=>course.id==='demo-A').block,'G');
 assert.equal((await call('/api/v1/tasks/'+task.id,{method:'DELETE',bearer})).status,204);assert.equal((await call('/api/v1/tasks/'+task.id,{bearer})).status,404);
});
