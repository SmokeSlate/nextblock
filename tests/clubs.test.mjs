import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {createApp} from '../server/app.mjs';
import {hash} from '../server/security.mjs';

async function start(t){
 const db=openDatabase(':memory:');seedDemo(db);const env={demo:true,beta:true,secure:false,key:randomBytes(32),origin:'http://localhost:0',domains:['example.invalid'],admins:['student@example.invalid'],verifiedStudents:[],schoolFeed:'',lunchFeed:''};const server=createApp(db,env);server.listen(0,'127.0.0.1');await once(server,'listening');env.origin='http://127.0.0.1:'+server.address().port;t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
 const session=id=>{const raw='clubs-'+id,csrf='csrf-'+id;db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(raw),id,csrf,Date.now()+3600000);return {cookie:'wickcentral_session='+raw,csrf};},admin=session('demo-user'),student=session('demo-jamie'),morgan=session('demo-morgan');
 const call=(path,{method='GET',body,who=admin}={})=>fetch(env.origin+path,{method,headers:{Cookie:who.cookie,...(!['GET','HEAD'].includes(method)?{Origin:env.origin,'X-CSRF-Token':who.csrf}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)});
 return {db,call,admin,student,morgan};
}

test('published club discovery is private and excludes drafts',async t=>{const{call,student}=await start(t);const response=await call('/api/clubs',{who:student}),body=await response.json();assert.equal(response.status,200);assert.equal(body.clubs.length,3);assert.ok(body.clubs.every(club=>club.visibility==='published'));assert.ok(!JSON.stringify(body).includes('@example.invalid'));assert.ok(body.clubs.every(club=>club.leaders.every(leader=>Object.keys(leader).sort().join(',')==='id,name')));});

test('open clubs join immediately while approval clubs stay pending',async t=>{const{call,morgan}=await start(t);let response=await call('/api/clubs/demo-club-outdoors/membership',{method:'POST',body:{},who:morgan}),body=await response.json();assert.equal(response.status,201);assert.equal(body.membership.status,'active');response=await call('/api/clubs/demo-club-robotics/membership',{method:'POST',body:{},who:morgan});body=await response.json();assert.equal(body.membership.status,'pending');assert.equal((await call('/api/clubs/demo-club-outdoors/membership',{method:'DELETE',body:{},who:morgan})).status,200);});

test('club roster and administration are permission checked',async t=>{const{call,student}=await start(t);assert.equal((await call('/api/clubs/demo-club-newspaper/members',{who:student})).status,403);assert.equal((await call('/api/admin/clubs',{method:'POST',body:{name:'Unauthorized',visibility:'published',membership_mode:'open'},who:student})).status,403);let response=await call('/api/admin/clubs',{method:'POST',body:{name:'Chess Club',description:'Play and learn.',category:'Games',meeting_schedule:'Mondays',location:'Library',website_url:'',tags:['chess'],visibility:'published',membership_mode:'open'}}),body=await response.json();assert.equal(response.status,201);assert.equal(body.club.name,'Chess Club');assert.equal(body.club.visibility,'published');});

test('administrators manage student policy without rewriting identity',async t=>{const{call,student,morgan}=await start(t);assert.equal((await call('/api/admin/students/demo-morgan',{method:'PATCH',body:{status:'suspended'},who:student})).status,403);let response=await call('/api/admin/students/demo-morgan',{method:'PATCH',body:{status:'suspended',verificationOverride:'unverified',note:'Test policy'}}),body=await response.json();assert.equal(response.status,200);assert.equal(body.student.status,'suspended');assert.equal(body.student.email,'demo-morgan@example.invalid');assert.equal((await call('/api/bootstrap',{who:morgan})).status,403);assert.equal((await call('/api/admin/students/demo-user',{method:'PATCH',body:{status:'suspended'}})).status,400);});
