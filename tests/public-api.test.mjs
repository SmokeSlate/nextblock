import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {createApp} from '../server/app.mjs';
import {hash} from '../server/security.mjs';
import {replaceAcademicSnapshot} from '../server/academic-store.mjs';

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

test('Classroom posts and dismissals require distinct scopes from campus notices',async t=>{
 const {call}=await fixture(t);
 const token=async scope=>(await (await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Stream test',scopes:[scope]}})).json()).token;
 const read=await token('stream:read'),write=await token('stream:write');
 const endpoint='/api/v1/stream';
 assert.equal((await call(endpoint,{bearer:await token('announcements:read')})).status,403);
 const {data,canDismiss}=await(await call(endpoint,{bearer:read})).json();
 assert.equal(canDismiss,false);
 const body={ids:data.map(p=>p.id)};
 assert.equal((await call(endpoint,{bearer:read,method:'PATCH',body})).status,403);
 assert.equal((await call(endpoint,{bearer:write,method:'PATCH',body})).status,200);
 const result=await(await call(endpoint,{bearer:read})).json();
 assert.equal(result.data.length,2);
 assert.ok(result.data.every(p=>p.dismissed));
});

test('a stale lunch list replaces another device’s edit, while single-date writes preserve it', async t => {
 const {call} = await fixture(t);
 const {token:bearer} = await (await call('/api/developer/tokens', {
  method:'POST', browser:true, body:{name:'Two devices'}
 })).json();
 const settings = async body => {
  const response = await call('/api/v1/settings', {bearer, method:body ? 'PATCH' : 'GET', body});
  assert.equal(response.status, 200);
  return (await response.json()).data.lunchOrderDays;
 };
 const a = '2026-09-09', b = '2026-09-10';
 const cached = await settings();
 const otherDevice = {lunchOrderEdit:{date:b, order:'eat_then_meet'}};
 await settings(otherDevice);
 // Reproduce the full replacement sent by the MAUI picker at the audited revision.
 await settings({lunchOrderDays:{...cached, [a]:'meet_then_eat'}});
 assert.equal((await settings())[b], undefined);
 await settings(otherDevice);
 await settings({lunchOrderEdit:{date:a, order:null}});
 assert.deepEqual(await settings(), {[b]:'eat_then_meet'});
});

test('a lunch edit changes only the selected date and clearing restores its schedule',async t=>{
 const {db,call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Lunch'}})).json();
 const patch=body=>call('/api/v1/settings',{method:'PATCH',bearer,body});
 const day='2026-09-09',next='2026-09-10';
 const edit=(date,order)=>patch({lunchOrderEdit:{date,order}});
 const lunch=async()=>{
  const {data}=await(await call('/api/v1/schedule?start='+day+'&days=1',{bearer})).json();
  return data[0].slots.find(slot=>slot.type==='lunch').start;
 };
 const original=await lunch();
 assert.equal((await edit(next,'meet_then_eat')).status,200);
 assert.equal((await edit(day,'eat_then_meet')).status,200);
 const early=await lunch();
 assert.equal((await edit(day,'meet_then_eat')).status,200);
 assert.ok(early<await lunch());
 assert.equal((await edit(day,'invalid')).status,400);
 assert.equal((await edit('2026-02-30',null)).status,400);
 assert.equal((await patch({lunchOrderDays:{},lunchOrderEdit:{date:day,order:null}})).status,400);
 const cleared=await(await edit(day,null)).json();
 assert.deepEqual(cleared.data.lunchOrderDays,{[next]:'meet_then_eat'});
 assert.equal(await lunch(),original);
 const slots=[{type:'lunch',label:'Lunch',start:'12:00',end:'12:30'}];
 db.prepare('INSERT OR REPLACE INTO exceptions VALUES(?,?,?)').run(day,JSON.stringify({date:day,kind:'special',slots}),Date.now());
 const schedule=await(await call('/api/v1/schedule?start='+day+'&days=2',{bearer})).json();
 assert.deepEqual(schedule.data.map(d=>d.fixedLunchOrder),[true,false]);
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

test('browser and public task creates share a retry ID and preserve newer edits',async t=>{
 const {call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Offline tasks'}})).json();
 const client_id='ABCDEF01-2345-4678-ABCD-0123456789AB';
 const body={client_id,title:'Offline draft'};
 const browser=()=>call('/api/tasks',{method:'POST',browser:true,body});
 const api=()=>call('/api/v1/tasks',{method:'POST',bearer,body:{...body,client_id:client_id.toLowerCase()}});
 const first=await browser();
 assert.equal(first.status,201);
 const created=await first.json();
 assert.equal(created.id,client_id);
 assert.equal(created.task.id,client_id);
 const path='/api/v1/tasks/'+client_id;
 const patch=await call(path,{method:'PATCH',bearer,body:{title:'Revised',done:true,notes:'Keep this'}});
 assert.equal(patch.status,200);
 const updated=(await patch.json()).data;
 const replay=await api();
 assert.equal(replay.status,201);
 assert.deepEqual((await replay.json()).data,updated);
 assert.deepEqual((await (await browser()).json()).task,updated);
 assert.equal((await call(path,{method:'DELETE',bearer})).status,204);
 assert.equal((await browser()).status,409);
 assert.equal((await api()).status,409);
 assert.equal((await call(path,{bearer})).status,404);
});

test('personal tasks can set, move, and clear a school time independently',async t=>{
 const {call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Task editor'}})).json();
 const create=body=>call('/api/v1/tasks',{method:'POST',bearer,body:{title:'Project',...body}});
 const due_date='2026-09-10';
 assert.equal((await create({due_time:'08:00'})).status,400);
 for(const due_time of ['24:00','9:30','17:60','10:12:00',12])assert.equal((await create({due_date,due_time})).status,400);
 const {data:task}=await(await create({due_date,due_time:'00:00',notes:'Keep',notify:true})).json();
 assert.equal(task.due_time,'00:00');
 const path='/api/v1/tasks/'+task.id;
 const patch=async body=>(await(await call(path,{method:'PATCH',bearer,body})).json()).data;
 const importTime=day=>call(path,{method:'PATCH',bearer,body:{if_time_unset_on:day,due_time:'11:30'}});
 assert.equal((await importTime(due_date)).status,409);
 assert.equal((await patch({done:true})).due_time,'00:00');
 assert.equal((await patch({due_date:'2026-09-12'})).due_time,'00:00');
 assert.equal((await patch({due_time:null})).due_date,'2026-09-12');
 assert.equal((await(await call(path,{bearer})).json()).data.due_time,null);
 assert.equal((await importTime(due_date)).status,409);
 assert.equal((await(await importTime('2026-09-12')).json()).data.due_time,'11:30');
 const changed=await patch({due_time:'23:59'});
 assert.equal(changed.notes,'Keep'); assert.equal(changed.notify,true); assert.equal(changed.done,true);
 assert.equal((await patch({due_date:null})).due_time,null);
 assert.equal((await(await call(path,{bearer})).json()).data.due_time,null);
});

test('estimates are private, survive edits and provider refreshes, and can be cleared',async t=>{
 const {db,call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Estimates'}})).json();
 const patch=(path,body)=>call('/api/v1/'+path,{method:'PATCH',bearer,body});
 const taskPath='tasks/demo-task', path='assignments/demo-B/1/estimate';
 const exported=async()=> (await (await call('/api/account/export',{browser:true})).json()).assignments.find(a=>a.course_id==='demo-B'&&a.id==='1');
 const read=async path=>(await(await call('/api/v1/'+path,{bearer})).json()).data;
 for(const estimate_minutes of [0,1441,-5,2.5,'25',true]) {
  assert.equal((await patch(taskPath,{estimate_minutes})).status,400);
  assert.equal((await patch(path,{estimate_minutes})).status,400);
 }
 assert.equal((await patch(path,{})).status,400);
 assert.equal((await patch(taskPath,{estimate_minutes:25})).status,200);
 await patch(taskPath,{title:'New title',done:true});
 assert.equal((await read(taskPath)).estimate_minutes,25);
 await patch(taskPath,{estimate_minutes:null});
 assert.equal((await read(taskPath)).estimate_minutes,null);
 assert.equal((await patch(path,{estimate_minutes:15})).status,200);
 const snapshot={courses:[{id:'demo-B',name:'Science',url:'https://classroom.google.com/'}],
  assignments:[{courseId:'demo-B',id:'1',title:'Updated',url:'https://classroom.google.com/'}]};
 replaceAcademicSnapshot(db,'demo-user','classroom',snapshot);
 const assignments=await read('assignments?status=all');
 assert.equal(assignments[0].estimate_minutes,15);
 assert.equal((await exported()).estimate_minutes,15);
 assert.equal(assignments[0].title,'Updated');
 assert.equal((await patch(path,{estimate_minutes:null})).status,200);
 assert.equal((await read('assignments?status=all'))[0].estimate_minutes,null);
 assert.equal((await exported()).estimate_minutes,null);
 replaceAcademicSnapshot(db,'demo-user','classroom',{courses:[]});
 replaceAcademicSnapshot(db,'demo-jamie','classroom',snapshot);
 assert.equal((await patch(path,{estimate_minutes:10})).status,404);
 replaceAcademicSnapshot(db,'demo-user','canvas',snapshot);
 await patch(path,{estimate_minutes:1440});
 replaceAcademicSnapshot(db,'demo-user','canvas',snapshot);
 assert.equal((await read('assignments?status=all'))[0].estimate_minutes,1440);
 assert.equal(db.prepare("SELECT count(*) n FROM assignment_estimates WHERE user_id='demo-jamie'").get().n,0);
 replaceAcademicSnapshot(db,'demo-user','canvas',{courses:[]});
 assert.equal(db.prepare('SELECT count(*) n FROM assignment_estimates').get().n,0);
});

test('retired community routes and permissions are unavailable',async t=>{
 const {call}=await fixture(t);
 const token=(await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Native app'}})).json()).token;
 for(const path of ['clubs','clubs/1','clubs/1/membership','clubs/1/members','clubs/1/members/2','courses/demo-A/chat']){
  assert.equal((await call('/api/v1/'+path,{bearer:token})).status,404);
  assert.equal((await call('/api/'+path,{browser:true})).status,404);
 }
 for(const scope of ['clubs:read','rosters:write','chat:write']){
  assert.equal((await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Retired',scopes:[scope]}})).status,400);
 }
 const bootstrap=await(await call('/api/bootstrap',{browser:true})).json();
 assert.ok(!Object.hasOwn(bootstrap,'clubs'));
 assert.ok(bootstrap.courses.every(course=>!Object.hasOwn(course,'chatEnabled')));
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

test('a delegated admin cannot access courses with settings alone',async t=>{
 const {call}=await fixture(t);
 const issue=async scopes=>(await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Limited',scopes}})).json()).token;
 const bearer=await issue(['settings:write']);
 const path='/api/v1/settings';
 for(const field of ['courseBlocks','courseNames','manualClasses','manualClassEdits']){
  assert.equal((await call(path,{bearer,method:'PATCH',body:{[field]:{}}})).status,403);
  assert.equal(Object.hasOwn((await(await call(path,{bearer})).json()).data,field),false);
 }
 const res=await call(path,{bearer,method:'PATCH',body:{grade:'10'}});
 assert.equal(res.status,200);
 assert.equal(Object.hasOwn((await res.json()).data,'courseBlocks'),false);
 const both=await issue(['settings:write','courses:write']);
 assert.equal((await call(path,{bearer:both,method:'PATCH',body:{courseBlocks:{'demo-A':'B'}}})).status,200);
});

test('rejected combined course edits preserve visibility, assignments and estimates',async t=>{
 const {db,call}=await fixture(t);
 const bearer=(await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Courses',scopes:['courses:write']}})).json()).token;
 const row=db.prepare("SELECT * FROM assignments WHERE user_id='demo-user' LIMIT 1").get();
 db.prepare('INSERT OR REPLACE INTO assignment_estimates VALUES(?,?,?,?)').run(row.user_id,row.course_id,row.id,45);
 const path='/api/v1/courses/'+encodeURIComponent(row.course_id);
 const snapshot=()=>['courses','assignments','assignment_estimates','course_preferences','classroom_streams'].map(table=>db.prepare('SELECT * FROM '+table).all());
 const before=snapshot();
 for(const body of [{disposition:'removed',block:''},{disposition:'hidden',block:'XYZ'}]){
  assert.equal((await call(path,{bearer,method:'PATCH',body})).status,400);
  assert.deepEqual(snapshot(),before);
 }
 db.exec("CREATE TRIGGER reject_change BEFORE UPDATE OF settings ON users BEGIN SELECT RAISE(ABORT,'fixture failure'); END");
 assert.equal((await call(path,{bearer,method:'PATCH',body:{disposition:'hidden',block:'A'}})).status,500);
 assert.deepEqual(snapshot(),before);
});

test('partial sync diagnostics require course access even when profile access is granted',async t=>{
 const {db,call}=await fixture(t);
 const issue=async scopes=>(await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Sync status',scopes}})).json()).token;
 const warning='Unable to read private studio course';
 replaceAcademicSnapshot(db,'demo-user','classroom',{courses:[],warnings:[warning]});
 replaceAcademicSnapshot(db,'demo-user','canvas',{courses:[],warnings:[]});
 for(const courseAccess of [false,true]){
  const bearer=await issue(courseAccess?['profile:read','courses:read']:['profile:read']);
  const result=await call('/api/v1/me',{bearer});
  assert.equal(result.status,200);
  const {data}=await result.json();
  assert.ok(data.syncError);
  assert.equal(JSON.stringify(data).includes(warning),courseAccess);
 }
 replaceAcademicSnapshot(db,'demo-user','classroom',{courses:[],warnings:[]});
 assert.equal(db.prepare("SELECT sync_error FROM users WHERE id='demo-user'").get().sync_error,null);
});

test('an estimate-only edit preserves a second client’s changes to the task',async t=>{
 const {call}=await fixture(t);
 const issue=async name=>(await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name}})).json()).token;
 const phone=await issue('Phone'), desktop=await issue('Desktop');
 const path='/api/v1/tasks/demo-task';
 const original=(await(await call(path,{bearer:phone})).json()).data;
 const changes={done:!original.done,notes:'Edited on desktop',notify:true,due_date:'2027-04-12',due_time:'14:30'};
 assert.equal((await call(path,{method:'PATCH',bearer:desktop,body:changes})).status,200);
 const saved=await call(path,{method:'PATCH',bearer:phone,body:{estimate_minutes:30}});
 assert.equal(saved.status,200);
 const {data}=await saved.json();
 assert.deepEqual(data,{...original,...changes,estimate_minutes:30});
});

test('block edits merge individual entries and accept explicit clears',async t=>{
 const {call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Block settings'}})).json();
 const save=async body=>{
  const res=await call('/api/v1/settings',{method:'PATCH',bearer,body});
  assert.equal(res.status,200);
  return (await res.json()).data;
 };
 await save({rooms:{A:'204'},blockNames:{B:'Lab'},courseBlocks:{'demo-C':'F'}});
 const next=await save({rooms:{B:'102'},blockNames:{A:'Writing'},courseBlocks:{'demo-A':''}});
 assert.equal(next.rooms.A,'204');
 assert.equal(next.blockNames.B,'Lab');
 assert.equal(next.courseBlocks['demo-C'],'F');
 assert.equal(next.courseBlocks['demo-A'],'');
 const cleared=await save({rooms:{A:''},blockNames:{B:''}});
 assert.equal(cleared.rooms.A,'');
 assert.equal(cleared.rooms.B,'102');
 assert.equal(cleared.blockNames.B,'');
 assert.equal(cleared.blockNames.A,'Writing');
});

test('renamed courses follow assignments in Work and bootstrap until cleared',async t=>{
 const {call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Work'}})).json();
 for(const name of ['Chem lab','']){
  const response=await call('/api/v1/settings',{method:'PATCH',bearer,body:{courseNames:{'demo-B':name}}});
  assert.equal(response.status,200);
  const page=await(await call('/api/v1/assignments?status=all&courseId=demo-B',{bearer})).json();
  const snapshot=await(await call('/api/bootstrap',{browser:true})).json();
  for(const rows of [page.data,snapshot.assignments]){
   assert.equal(rows.find(row=>row.course_id==='demo-B').course_name,name||'Honors Chemistry');
  }
 }
});

test('manual class edits from different devices preserve other classes and unrelated fields',async t=>{
 const {call}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Classes'}})).json();
 const patch=manualClassEdits=>call('/api/v1/settings',{method:'PATCH',bearer,body:{manualClassEdits}});
 const a='manual:11111111-1111-1111-1111-111111111111',b='manual:22222222-2222-2222-2222-222222222222';
 assert.equal((await patch([{id:a,create:true,name:'Studio',block:'A'}])).status,200);
 assert.equal((await patch([{id:b,create:true,name:'Art'},{id:a,room:'101'}])).status,200);
 const saved=await(await patch([{id:a,name:'Study'}])).json();
 assert.deepEqual(saved.data.manualClasses,[{id:a,name:'Study',block:'A',room:'101'},{id:b,name:'Art',block:'',room:''}]);
 assert.equal((await patch([{id:a,remove:true}])).status,200);
 assert.equal((await patch([{id:a,name:'Late write'}])).status,409);
 assert.deepEqual((await(await call('/api/v1/settings',{bearer})).json()).data.manualClasses.map(c=>c.id),[b]);
});

test('assignment ranges keep date-only deadlines on the school day and convert timed ones',async t=>{
 const {call,db}=await fixture(t);
 const {token:bearer}=await(await call('/api/developer/tokens',{method:'POST',browser:true,body:{name:'Work'}})).json();
 db.prepare("DELETE FROM assignments WHERE user_id='demo-user'").run();
 const add=db.prepare("INSERT INTO assignments(user_id,course_id,id,title,description,due_at,url,state,late) VALUES('demo-user','demo-B',?,'Read','',?,'','ASSIGNED',0)");
 add.run('date','2026-09-22');
 add.run('timed','2026-09-22T03:59:59Z');
 add.run('midnight','2026-09-22T04:00:00Z');
 async function range(from,through){
  const response=await call('/api/v1/assignments?status=all&dueFrom='+from+'&dueThrough='+through,{bearer});
  assert.equal(response.status,200);
  const {data,meta}=await response.json();
  assert.equal(meta.count,data.length);
  return data.map(item=>item.id).sort();
 }
 assert.deepEqual([
  await range('2026-09-21','2026-09-21'),
  await range('2026-09-22','2026-09-22'),
  await range('2026-09-22','9999-12-31'),
 ],[['timed'],['date','midnight'],['date','midnight']]);
});
