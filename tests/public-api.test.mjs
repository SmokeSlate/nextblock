import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {createApp} from '../server/app.mjs';
import {hash} from '../server/security.mjs';
import {createClub} from '../server/clubs.mjs';
import {setCourseChatApproval} from '../server/course-chat.mjs';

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

test('assignment pages count filtered rows and use Eastern date boundaries on DST days',async t=>{
 const {db,call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Pagination'}})).json();
 const insert=db.prepare('INSERT INTO assignments VALUES(?,?,?,?,?,?,?,?,?)');
 for(const [id,due,state] of [['before','2026-11-01T03:59:59.999Z','NEW'],['first','2026-11-01T04:00:00.000Z','NEW'],['done','2026-11-01T15:00:00Z','RETURNED'],['last','2026-11-02T04:59:59.999Z','NEW'],['after','2026-11-02T05:00:00Z','NEW']]){
  insert.run('demo-user','demo-A',id,id,'Instructions',due,'https://classroom.google.com/',state,0);
 }
 const path='/api/v1/assignments?dueFrom=2026-11-01&dueThrough=2026-11-01&courseId=demo-A';
 const result=await(await call(path+'&limit=1&offset=1',{bearer})).json();
 assert.deepEqual(result.meta,{count:2,limit:1,offset:1});
 assert.equal(result.data[0].id,'last');
 const completed=await(await call(path+'&status=completed',{bearer})).json();
 assert.deepEqual(completed.data.map(a=>a.id),['done']);
 const empty=await(await call(path+'&offset=3',{bearer})).json();
 assert.equal(empty.meta.count,2);assert.deepEqual(empty.data,[]);
 const wide=await call('/api/v1/assignments?status=all&dueFrom=0001-01-01&dueThrough=9999-12-31',{bearer});
 assert.equal(wide.status,200);
 assert.ok((await wide.json()).data.some(a=>a.id==='first'));
});

test('task notes and push preferences survive partial API updates',async t=>{
 const {call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Reminders'}})).json();
 const create=body=>call('/api/v1/tasks',{method:'POST',bearer,body});
 assert.equal((await create({title:'Invalid',notify:true})).status,400);
 const {data:task}=await(await create({title:'Bring lunch',notes:'Check the fridge',due_date:'2026-09-10',notify:true})).json();
 const patch=body=>call('/api/v1/tasks/'+task.id,{method:'PATCH',bearer,body});
 const {data:changed}=await(await patch({done:true})).json();
 assert.equal(changed.notes,'Check the fridge');assert.equal(changed.notify,true);
 const {data:cleared}=await(await patch({due_date:null})).json();
 assert.equal(cleared.notify,false);assert.equal(cleared.due_date,null);
});

test('API v1 supports club membership and approved class chat',async t=>{
 const {db,call}=await fixture(t);
 const club=createClub(db,'demo-user',{name:'Robotics',description:'Build robots',category:'STEM',meeting_schedule:'Fridays',location:'Lab',website_url:'',tags:['robots'],visibility:'published',membership_mode:'open'});
 const token=(await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Native app'}})).json()).token;
 assert.equal((await call('/api/v1/clubs')).status,401);
 const list=(await(await call('/api/v1/clubs',{bearer:token})).json()).data;
 assert.equal(list.find(item=>item.id===club.id).name,'Robotics');
 assert.equal((await call('/api/v1/clubs/'+club.id+'/membership',{method:'POST',bearer:token,body:{}})).status,201);
 assert.equal((await(await call('/api/v1/clubs/'+club.id,{bearer:token})).json()).data.membership.status,'active');
 assert.equal((await call('/api/v1/clubs/'+club.id+'/membership',{method:'DELETE',bearer:token})).status,200);
 setCourseChatApproval(db,'demo-user','demo-A',true);
 assert.equal((await(await call('/api/v1/courses',{bearer:token})).json()).data.find(item=>item.id==='demo-A').chatEnabled,true);
 const posted=await call('/api/v1/courses/demo-A/chat',{method:'POST',bearer:token,body:{body:'Hello class'}});
 assert.equal(posted.status,201);
 const thread=(await(await call('/api/v1/courses/demo-A/chat',{bearer:token})).json()).data;
 assert.equal(thread.messages.at(-1).body,'Hello class');
});

test('API v1 lunch endpoint reads past menus by start, end, and school ranges',async t=>{
 const {call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Lunch history'}})).json();
 const range=await(await call('/api/v1/lunch?start=2026-09-03&end=2026-09-04&school=north',{bearer})).json();
 assert.deepEqual(range.data.map(menu=>menu.date),['2026-09-03','2026-09-04']);
 assert.equal(range.meta.count,2);
 const backward=await(await call('/api/v1/lunch?end=2026-09-04&days=2&school=south',{bearer})).json();
 assert.deepEqual(backward.data.map(menu=>menu.date),['2026-09-03','2026-09-04']);
 assert.equal((await call('/api/v1/lunch?start=2026-09-10&end=2026-09-03',{bearer})).status,400);
 assert.equal((await call('/api/v1/lunch?start=2026-09-03&end=2026-09-04&days=2',{bearer})).status,400);
 assert.equal((await call('/api/v1/lunch?start=2025-01-01&end=2026-09-04',{bearer})).status,400);
 assert.equal((await call('/api/v1/lunch?end=0001-01-01&days=7',{bearer})).status,400);
 assert.equal((await call('/api/v1/lunch?start=0000-12-31&days=1',{bearer})).status,400);
 assert.equal((await call('/api/v1/lunch?end=0000-12-31&days=1',{bearer})).status,400);
 assert.equal((await call('/api/v1/lunch?start=9999-12-31&days=7',{bearer})).status,400);
 assert.equal((await call('/api/v1/lunch?start=9999-12-31&days=1',{bearer})).status,200);
 const spec=await(await call('/api/v1/openapi.json')).json();
 assert.deepEqual(spec.paths['/api/v1/lunch'].get.parameters.map(param=>param.name),['start','end','days','school','limit','offset']);
});
