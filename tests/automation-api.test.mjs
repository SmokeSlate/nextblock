import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';
import {fixture,ID,NOW,prefs} from './automation-fixture.mjs';
import {createApp} from '../server/app.mjs';import {hash} from '../server/security.mjs';
import {profile} from '../server/automation/store.mjs';import {reconcileLocal} from '../server/automation/calendar.mjs';
async function start(t){const{db,env}=fixture(t);let kicks=0;const server=createApp(db,env,{worker:{request(){kicks++;}}});server.listen(0,'127.0.0.1');await once(server,'listening');env.origin='http://127.0.0.1:'+server.address().port;t.after(()=>{server.closeAllConnections();server.close();});for(const id of [ID,'demo-jamie'])db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash('test-'+id),id,'csrf-'+id,Date.now()+3600000);const call=(path,{method='GET',body,user=ID,csrf=true}={})=>fetch(env.origin+path,{method,headers:{...(user?{Cookie:'wickcentral_session=test-'+user}:{}),...(['GET','HEAD'].includes(method)?{}:{Origin:env.origin,...(csrf?{'X-CSRF-Token':'csrf-'+user}:{})}),'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});return{db,env,call,get kicks(){return kicks;}};}

test('calendar dashboard and mutations require a session and CSRF',async t=>{const{call}=await start(t);assert.equal((await call('/api/automation',{user:null})).status,401);assert.equal((await call('/api/automation',{method:'PATCH',body:{prefs:{mirrorEnabled:true}},csrf:false})).status,403);const response=await call('/api/automation');assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');});

test('calendar settings reject removed mailbox and bus fields',async t=>{const{call}=await start(t);for(const prefs of [{imapEnabled:true},{automatic:true},{trips:[]},{authMode:'password'}])assert.equal((await call('/api/automation',{method:'PATCH',body:{prefs}})).status,400);const response=await call('/api/automation',{method:'PATCH',body:{prefs:{scheduleConfirmed:true,includeAssignments:false,mirrorEnabled:false}}});assert.equal(response.status,200);});

test('private feeds work without a cookie and exclude the removed bus category',async t=>{const{db,env,call}=await start(t);reconcileLocal(db,env,ID,{now:NOW,days:2});await call('/api/automation/feed',{method:'POST',body:{action:'create'}});const data=await(await call('/api/automation')).json();assert.deepEqual(Object.keys(data.feed).sort(),['all','assignment','class','lunch']);const path=new URL(data.feed.all).pathname,response=await call(path,{user:null});assert.equal(response.status,200);assert.match(await response.text(),/BEGIN:VCALENDAR/);assert.equal((await call(path.replace('/all.ics','/bus.ics'),{user:null})).status,404);await call('/api/automation/feed',{method:'POST',body:{action:'rotate'}});assert.equal((await call(path,{user:null})).status,404);});

test('unready feed returns 503 rather than an empty calendar',async t=>{const{db,env,call}=await start(t);await call('/api/automation/feed',{method:'POST',body:{action:'create'}});const data=await(await call('/api/automation')).json();prefs(db,env,{scheduleConfirmed:false});assert.equal((await call(new URL(data.feed.all).pathname,{user:null})).status,503);});

test('Apps Script disconnection pauses calendar sync and revokes feed links',async t=>{const{db,env,call}=await start(t);await call('/api/automation/feed',{method:'POST',body:{action:'create'}});const url=(await(await call('/api/automation')).json()).feed.all;await call('/api/account/disconnect',{method:'POST',body:{}});const state=profile(db,env,ID);assert.equal(state.prefs.mirrorEnabled,false);assert.equal(state.feed_hash,null);assert.equal((await call(new URL(url).pathname,{user:null})).status,404);});

test('calendar page contains no mailbox, email, bus, or Canvas credential controls',async t=>{const{call}=await start(t);const source=await(await call('/automation.js',{user:null})).text();assert.match(source,/Background calendar sync/);assert.doesNotMatch(source,/appPassword|imapEnabled|mailbox|trustedSenders|data-remove-trip|accessToken/);});

test('upcoming published events exclude cancelled assignments',async t=>{
 const {db,env,call}=await start(t);
 const tomorrow=new Date(Date.now()+86400000).toISOString().slice(0,10);
 db.prepare("UPDATE assignments SET due_at=? WHERE user_id=? AND course_id='demo-B' AND id='1'").run(tomorrow,ID);
 const upcoming=async()=> (await (await call('/api/automation')).json()).events;
 reconcileLocal(db,env,ID,{days:2});
 assert.ok((await upcoming()).some(e=>e.category==='assignment'));
 prefs(db,env,{includeAssignments:false});
 assert.equal((await upcoming()).some(e=>e.category==='assignment'),false);
 prefs(db,env,{includeAssignments:true});
 db.prepare("UPDATE assignments SET state='TURNED_IN' WHERE user_id=? AND course_id='demo-B' AND id='1'").run(ID);
 reconcileLocal(db,env,ID,{days:2});
 assert.equal((await upcoming()).some(e=>e.status==='cancelled'),false);
});
