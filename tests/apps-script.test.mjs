import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createHmac,randomBytes} from 'node:crypto';
import {openDatabase,publicUser} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {profile,saveProfile} from '../server/automation/store.mjs';
import {beginAppsScriptPairing,finishAppsScriptPairing,authenticateAppsScriptRequest,pairAppsScriptUser,importAppsScriptCycle,reportAppsScriptFailure} from '../server/apps-script.mjs';
import {appsScriptRuntime} from '../server/apps-script-runtime.mjs';
import {readStream,dismissStream} from '../server/classroom-stream.mjs';
import {assignmentViews,setCourseDisposition} from '../server/academic-store.mjs';

test('Classroom imports published posts and keeps assignment sync working without optional grants',()=>{
 const posted={id:'123',creationTime:new Date(NOW).toISOString(),state:'PUBLISHED',alternateLink:'https://classroom.google.com/c/abc'};
 const courses={
  list:()=>({courses:[{id:'a',name:'Art'}]}),
  CourseWork:{list:()=>({courseWork:[{...posted,title:'Sketch'}]}),StudentSubmissions:{list:()=>({})}},
  Announcements:{list:()=>({announcements:[{...posted,text:'Meet outdoors'},{...posted,id:'draft',state:'DRAFT'}]})},
  CourseWorkMaterials:{list:()=>({courseWorkMaterial:[{...posted,title:'Examples',description:'Reference drawings'}]})}
 };
 const context={Classroom:{Courses:courses}};
 vm.runInNewContext(appsScriptRuntime('q'.repeat(48)).source,context);
 const snapshot=context.classroomSnapshot_(),feed=snapshot.streams[0];
 assert.equal(feed.announcement.length,1);
 assert.equal(feed.announcement[0].body,'Meet outdoors');
 assert.equal(feed.material[0].body,'Reference drawings');
 assert.equal(feed.assignment[0].title,'Sketch');
 courses.Announcements.list=()=>{throw Error('insufficient authentication scopes')};
 delete courses.CourseWorkMaterials;
 const legacy=context.classroomSnapshot_();
 assert.equal(legacy.streams[0].announcement,undefined);
 assert.equal(legacy.assignments.length,1);
 assert.equal(legacy.streams[0].assignment.length,1);
});

test('Classroom attachments survive sync and unsafe or duplicate destinations are skipped',async t=>{
 const {db,env}=setup(t);await pair(db,env);
 const item={id:'1',creationTime:new Date(NOW).toISOString(),materials:[
  {driveFile:{driveFile:{title:'Notes',alternateLink:'https://drive.google.com/file/d/1'}}},
  {link:{title:'Read',url:'https://example.org/read'}},
  {youtubeVideo:{title:'Watch',id:'abc'}},
  {form:{title:'Quiz',formUrl:'https://docs.google.com/forms/1'}},
  {link:{url:'javascript:alert(1)'}},{link:{url:'https://user@example.org/'}},
  {link:{url:'https://example.org/read'}},{unknown:{}}
 ]};
 const context={Classroom:{Courses:{
  list:()=>({courses:[{id:'art',name:'Art'}]}),
  CourseWork:{list:()=>({courseWork:[item]}),StudentSubmissions:{list:()=>({})}},
  Announcements:{list:()=>({announcements:[item]})}
 }}};
 vm.runInNewContext(appsScriptRuntime('q'.repeat(48)).source,context);
 const sync=()=>importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom:context.classroomSnapshot_()},{now:NOW});
 await sync();
 const files=()=>assignmentViews(db,'demo-user').find(a=>a.course_id==='art').attachments;
 assert.deepEqual(files(),[
  {title:'Notes',url:'https://drive.google.com/file/d/1'},
  {title:'Read',url:'https://example.org/read'},
  {title:'Watch',url:'https://www.youtube.com/watch?v=abc'},
  {title:'Quiz',url:'https://docs.google.com/forms/1'}
 ]);
 const posts=readStream(db,'demo-user').data;
 assert.equal(posts.length,2);
 for(const post of posts)assert.deepEqual(post.attachments,files());
 context.Classroom.Courses.CourseWork.StudentSubmissions.list=()=>{throw Error('try again')};
 await sync();
 assert.equal(files().length,4);
 context.Classroom.Courses.CourseWork.StudentSubmissions.list=()=>({});
 const snapshot=context.classroomSnapshot_();
 snapshot.assignments[0].attachments=null;
 await importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom:snapshot},{now:NOW});
 assert.equal(files().length,4);
 item.materials=[];
 await sync();
 assert.deepEqual(files(),[]);
});

test('Classroom alerts stay private and dismissed across replacements, edits and partial reads',async t=>{
 const {db,env}=setup(t);await pair(db,env);
 const payload={email:'student@example.invalid',classroom:{courses:[{id:'demo-A',name:'Art'}],assignments:[]}};
 const sync=async feed=>{
  payload.classroom.streams=feed?[{courseId:'demo-A',...feed}]:undefined;
  await importAppsScriptCycle(db,env,payload,{now:NOW});
 };
 const posts=()=>readStream(db,'demo-user').data;
 const post={id:'1',body:'New',postedAt:new Date(NOW-60000).toISOString(),url:'https://notclassroom.invalid/'};
 await sync({announcement:[post],assignment:[{...post,postedAt:'2025-01-01T00:00:00Z'}],material:[]});
 assert.equal(posts().length,2);
 assert.equal(posts()[0].url,null);
 assert.equal(posts()[1].dismissed,true);
 assert.equal(posts()[0].dismissed,false);
 const first=posts()[0].id;
 assert.deepEqual(readStream(db,'demo-jamie').data,[]);
 assert.throws(()=>dismissStream(db,'demo-jamie',[first]),/no longer/);
 dismissStream(db,'demo-user',[first,'x'.repeat(43)]);
 assert.equal(posts()[0].dismissed,true);
 dismissStream(db,'demo-user',[first]);
 await sync({announcement:[{...post,body:'Updated'}],assignment:[],material:[post]});
 assert.equal(posts().find(p=>p.id===first).body,'Updated');
 assert.equal(posts().find(p=>p.id===first).dismissed,true);
 assert.equal(posts().filter(p=>!p.dismissed).length,1);
 await sync();
 assert.equal(posts().length,2);
 await sync({announcement:[],material:[{id:'bad'}]});
 assert.equal(posts().length,1);
 setCourseDisposition(db,'demo-user','demo-A','hidden');
 assert.equal(posts().length,0);
 setCourseDisposition(db,'demo-user','demo-A','removed');
 assert.equal(db.prepare('SELECT count(*) n FROM classroom_streams').get().n,0);
});

const NOW=Date.parse('2026-09-08T14:00:00Z');

test('Apps Script submits the validated Next Block callback, not the example destination',()=>{const context={PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'https://wick.example'})},HtmlService:{createHtmlOutput:html=>({html})}};vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);const state='v'.repeat(48),{html}=context.redirectPage_('https://wick.example/auth/apps-script/callback?state='+state);assert.match(html,/<form[^>]+id="wickcentral-return"[^>]+action="https:\/\/wick\.example\/auth\/apps-script\/callback"[^>]+method="get"[^>]+target="_top"/i);assert.match(html,new RegExp('<input[^>]+type="hidden"[^>]+name="state"[^>]+value="'+state+'"','i'));assert.match(html,/document\.getElementById\(['"]wickcentral-return['"]\)\.submit\(\)/);assert.doesNotMatch(html,/google\.com|location\.(?:assign|replace)|http-equiv=["']refresh/i);assert.throws(()=>context.redirectPage_('https://evil.example/auth/apps-script/callback?state='+state),/unsafe callback/);});
test('Apps Script authorization proves the first full sync before returning',()=>{
 const values={},properties={getProperty:key=>values[key]||null,setProperty:(key,value)=>values[key]=value,setProperties:value=>Object.assign(values,value),deleteProperty:key=>delete values[key]},created=[],events=[],triggers=[];
 const context={Date,Session:{getActiveUser:()=>({getEmail:()=> 'student@example.invalid'})},PropertiesService:{getUserProperties:()=>properties,getScriptProperties:()=>({getProperty:key=>key==='WICKCENTRAL_URL'?'https://wick.example':null})},ScriptApp:{AuthMode:{FULL:'FULL'},requireAllScopes:mode=>{assert.equal(mode,'FULL');events.push('authorize');},getProjectTriggers:()=>triggers,newTrigger:handler=>({timeBased:()=>({everyMinutes:minutes=>({create:()=>{const trigger={getHandlerFunction:()=>handler,getUniqueId:()=>handler};triggers.push(trigger);created.push({handler,minutes});events.push('recurring');return trigger;}}),after:delay=>({create:()=>{const trigger={getHandlerFunction:()=>handler,getUniqueId:()=>handler};triggers.push(trigger);created.push({handler,delay});events.push('once');return trigger;}})})}),deleteTrigger:trigger=>triggers.splice(triggers.indexOf(trigger),1)},HtmlService:{createHtmlOutput:html=>({html})}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);let posts=0;context.post_=()=>{posts++;return{callbackUrl:'https://wick.example/auth/apps-script/callback?state='+'q'.repeat(48)}};context.completeRepairSync_=()=>events.push('cycle');
 const result=context.doGet({parameter:{state:'q'.repeat(48)}});
 assert.equal(posts,1);assert.deepEqual(created,[{handler:'syncWickCentral',minutes:1}]);assert.deepEqual(events,['authorize','recurring','cycle']);assert.match(result.html,/returning to Next Block while background sync runs/i);assert.equal(values.SYNC_TRIGGER_SCHEMA,'9');assert.equal(values.SYNC_QUEUED_AT,undefined);
});
test('Apps Script reconnect always rotates the recurring trigger after authorization',()=>{
 const values={SYNC_TRIGGER_MINUTES:'1',SYNC_TRIGGER_SCHEMA:'9'},old={getHandlerFunction:()=> 'syncWickCentral',getUniqueId:()=> 'old'};let triggers=[old],created=0;
 const properties={getProperty:key=>values[key]||null,setProperty:(key,value)=>values[key]=value,setProperties:value=>Object.assign(values,value),deleteProperty:key=>delete values[key]};
 const context={Date,Session:{getActiveUser:()=>({getEmail:()=> 'student@example.invalid'})},PropertiesService:{getUserProperties:()=>properties,getScriptProperties:()=>({getProperty:key=>key==='WICKCENTRAL_URL'?'https://wick.example':null})},ScriptApp:{AuthMode:{FULL:'FULL'},requireAllScopes:()=>{},getProjectTriggers:()=>triggers,newTrigger:handler=>({timeBased:()=>({everyMinutes:()=>({create:()=>{created++;const trigger={getHandlerFunction:()=>handler,getUniqueId:()=> 'replacement'};triggers.push(trigger);return trigger;}}),after:()=>({create:()=>{const trigger={getHandlerFunction:()=>handler,getUniqueId:()=> 'once'};triggers.push(trigger);return trigger;}})})}),deleteTrigger:trigger=>{triggers=triggers.filter(item=>item!==trigger);}},HtmlService:{createHtmlOutput:html=>({html})}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);context.post_=()=>({callbackUrl:'https://wick.example/auth/apps-script/callback?state='+'q'.repeat(48)});
 context.doGet({parameter:{state:'q'.repeat(48)}});
 assert.equal(created,1);assert.deepEqual(triggers.map(trigger=>trigger.getUniqueId()),['replacement']);assert.equal(values.SYNC_TRIGGER_ID,'replacement');
});
test('Apps Script repair proves a full sync succeeds before returning to Next Block',()=>{
 const events=[];
 const context={
  Session:{getActiveUser:()=>({getEmail:()=> 'student@example.invalid'})},
  ScriptApp:{AuthMode:{FULL:'FULL'},requireAllScopes:()=>events.push('authorize')},
  HtmlService:{createHtmlOutput:html=>({html})}
 };
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);
 context.post_=()=>{events.push('pair');return{callbackUrl:'https://wick.example/auth/apps-script/callback?state='+'q'.repeat(48)};};
 context.installSyncTrigger_=force=>{assert.equal(force,true);events.push('trigger');};
 context.syncWickCentral=force=>{assert.equal(force,true);events.push('cycle');return{ok:true};};
 context.redirectPage_=()=>{events.push('redirect');return{html:'ok'};};
 assert.deepEqual(context.doGet({parameter:{state:'q'.repeat(48),mode:'sync'}}),{html:'ok'});
 assert.deepEqual(events,['authorize','pair','trigger','cycle','redirect']);

 context.syncWickCentral=()=>({ok:false,category:'authorization'});
 const failure=context.doGet({parameter:{state:'q'.repeat(48),mode:'sync'}});
 assert.match(failure.html,/could not connect or repair/i);
});
test('Apps Script removes one-shot setup triggers before running the full sync',()=>{
 const values={SYNC_QUEUED_AT:'123'},once={getHandlerFunction:()=> 'syncWickCentralOnce',getUniqueId:()=> 'once'},recurring={getHandlerFunction:()=> 'syncWickCentral',getUniqueId:()=> 'recurring'};let triggers=[once,recurring];
 const properties={getProperty:key=>values[key]||null,deleteProperty:key=>delete values[key]};
 const context={PropertiesService:{getUserProperties:()=>properties},ScriptApp:{getProjectTriggers:()=>triggers,deleteTrigger:trigger=>{triggers=triggers.filter(item=>item!==trigger);}}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);let installed=0,synced=0;context.installSyncTrigger_=()=>installed++;context.syncWickCentral=force=>{assert.equal(force,true);synced++;return{ok:true};};
 assert.deepEqual(context.syncWickCentralOnce(),{ok:true});assert.equal(installed,1);assert.equal(synced,1);assert.deepEqual(triggers,[recurring]);assert.equal(values.SYNC_QUEUED_AT,undefined);
});
test('Apps Script upgrades missing and outdated trigger settings once',()=>{
 for(const values of [{},{SYNC_TRIGGER_MINUTES:'1',SYNC_TRIGGER_SCHEMA:'1'}]){
  const trigger=(handler,id)=>({getHandlerFunction:()=>handler,getUniqueId:()=>id});
  let triggers=[trigger('syncWickCentral','old'),trigger('somethingElse','other')],created=0;
  const properties={
   getProperty:key=>values[key]||null,setProperty:(key,value)=>values[key]=value,
   setProperties:value=>Object.assign(values,value),deleteProperty:key=>delete values[key]
  };
  const context={PropertiesService:{getUserProperties:()=>properties},ScriptApp:{
   getProjectTriggers:()=>triggers,
   newTrigger:handler=>({timeBased:()=>({everyMinutes:minutes=>({create:()=>{
    assert.equal(handler,'syncWickCentral');
    assert.equal(minutes,1);
    created++;
    const replacement=trigger(handler,'new');
    triggers.push(replacement);
    return replacement;
   }})})}),
   deleteTrigger:item=>{triggers=triggers.filter(t=>t!==item);}
  }};
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);
  context.installSyncTrigger_();
  assert.equal(created,1);
  assert.equal(values.SYNC_TRIGGER_MINUTES,'1');
  assert.equal(values.SYNC_TRIGGER_SCHEMA,'9');
  assert.equal(values.SYNC_TRIGGER_ID,'new');
  assert.deepEqual(triggers.map(t=>t.getUniqueId()).sort(),['new','other']);
  context.installSyncTrigger_();
  assert.equal(created,1);
 }
});
test('Apps Script preserves the existing recurring trigger when replacement creation fails',()=>{
 const values={SYNC_TRIGGER_MINUTES:'1',SYNC_TRIGGER_SCHEMA:'6'},old={getHandlerFunction:()=> 'syncWickCentral',getUniqueId:()=> 'old'};let triggers=[old],deleted=0;
 const properties={getProperty:key=>values[key]||null,setProperty:(key,value)=>values[key]=value,setProperties:value=>Object.assign(values,value),deleteProperty:key=>delete values[key]};
 const context={PropertiesService:{getUserProperties:()=>properties},ScriptApp:{getProjectTriggers:()=>triggers,newTrigger:()=>({timeBased:()=>({everyMinutes:()=>({create:()=>{throw new Error('Trigger quota exceeded');}})})}),deleteTrigger:()=>deleted++}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);
 assert.throws(()=>context.installSyncTrigger_(),/Trigger quota exceeded/);assert.equal(deleted,0);assert.deepEqual(triggers,[old]);assert.equal(values.SYNC_TRIGGER_SCHEMA,'6');
});
test('Apps Script runtime does not request or read Gmail',()=>{const source=readFileSync(new URL('../google-apps-script/Runtime.gs',import.meta.url),'utf8'),manifest=readFileSync(new URL('../google-apps-script/appsscript.json',import.meta.url),'utf8');assert.doesNotMatch(source,/gmailSnapshot_|Gmail\./);assert.doesNotMatch(manifest,/gmail\.readonly|"Gmail"/);});
test('Apps Script reports a sync failure without sending Classroom data',()=>{const source=readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),report=source.match(/function reportSyncFailure_\(error, failure\) \{[\s\S]*?\n\}/)?.[0]||'';assert.match(report,/post_\('report'/);assert.match(report,/message:/);assert.match(report,/runtimeVersion:/);assert.doesNotMatch(report,/classroom|courses|assignments|calendarResult/i);assert.match(source,/catch \(error\) \{[\s\S]*?recordSyncFailure_[\s\S]*?reportSyncFailure_/);assert.doesNotMatch(source,/reportSyncFailure_\(error[^;]*;\s*throw error/);});
test('Apps Script retries temporary bridge failures with a fresh signed nonce',()=>{
 const source=readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),requests=[],sleeps=[];let uuid=0;
 const response=(status,body,headers={})=>({getResponseCode:()=>status,getContentText:()=>body,getHeaders:()=>headers});
 const replies=[response(502,'bad gateway'),response(503,'unavailable'),response(200,'{"ok":true}')];
 const context={Date,PropertiesService:{getScriptProperties:()=>({getProperty:key=>key==='WICKCENTRAL_URL'?'https://wick.example':key==='WICKCENTRAL_SHARED_SECRET'?'s'.repeat(48):null})},Utilities:{Charset:{UTF_8:'UTF_8'},getUuid:()=>String(++uuid).padStart(32,'0'),computeHmacSha256Signature:()=>[1],sleep:value=>sleeps.push(value)},UrlFetchApp:{fetch:(_url,options)=>{requests.push(JSON.parse(options.payload));return replies.shift();}}};
 vm.createContext(context);vm.runInContext(source,context);
 assert.equal(context.post_('cycle',{email:'student@example.invalid'}).ok,true);
 assert.equal(requests.length,3);assert.equal(new Set(requests.map(item=>item.nonce)).size,3);assert.deepEqual(sleeps,[500,1500]);
});
test('Apps Script backs off temporary sync failures instead of throwing every minute',()=>{
 const values={},properties={getProperty:key=>values[key]||null,setProperty:(key,value)=>values[key]=String(value),setProperties:items=>Object.assign(values,items),deleteProperty:key=>delete values[key]};let reports=0,releases=0;
 function FakeDate(value){return new Date(value);}FakeDate.now=()=>100000;FakeDate.prototype=Date.prototype;
 const context={Date:FakeDate,console:{warn:()=>{},error:()=>{}},PropertiesService:{getUserProperties:()=>properties},LockService:{getUserLock:()=>({tryLock:()=>true,releaseLock:()=>releases++})}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);
 context.hostedRuntime_=()=> 'function runSyncCycle_(){var error=new Error("Next Block unavailable after retries");error.retryable=true;error.category="temporary";error.attempts=4;throw error;}';
 context.reportSyncFailure_=()=>reports++;
 const result=context.syncWickCentral();
 assert.equal(result.ok,false);assert.equal(result.retryable,true);assert.equal(reports,1);assert.equal(releases,1);assert.equal(values.SYNC_FAILURE_COUNT,'1');assert.ok(Number(values.NEXT_SYNC_AT)>100000);
 const deferred=context.syncWickCentral();assert.equal(deferred.deferred,true);assert.equal(reports,1);
});
test('a running background trigger does not block its sync on trigger-schema repair',()=>{
 const values={SYNC_TRIGGER_SCHEMA:'8'},properties={getProperty:key=>values[key]||null,setProperty:(key,value)=>values[key]=String(value),setProperties:items=>Object.assign(values,items),deleteProperty:key=>delete values[key]};let released=0;
 const context={Date,PropertiesService:{getUserProperties:()=>properties},LockService:{getUserLock:()=>({tryLock:()=>true,releaseLock:()=>released++})}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);
 context.installSyncTrigger_=()=>{throw new Error('Authorization is required to create a trigger');};
 context.hostedRuntime_=()=> 'function runSyncCycle_(){return {ok:true};}';
 const result=context.syncWickCentral();assert.equal(result.ok,true);assert.equal(released,1);assert.ok(values.LAST_SUCCESS_AT);
});
test('hosted runtime retries transient Google read failures',()=>{
 let calls=0;const sleeps=[];const context={Utilities:{sleep:value=>sleeps.push(value)}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Runtime.gs',import.meta.url),'utf8'),context);
 const rows=context.paged_(()=>{calls++;if(calls===1)throw new Error('Service unavailable: Classroom backend');return{courses:[{id:'1'}]};},'courses');
 assert.equal(calls,2);assert.equal(rows.length,1);assert.equal(rows[0].id,'1');assert.deepEqual(sleeps,[500]);
});
function setup(t){const db=openDatabase(':memory:');seedDemo(db);t.after(()=>db.close());return{db,env:{origin:'https://wick.example',secure:true,key:randomBytes(32),domains:['example.invalid'],verifiedStudents:[],admins:[],appsScriptUrl:'https://script.google.com/macros/s/deployment/exec',appsScriptSecret:'s'.repeat(48),automation:true,llamaModel:'qwen3-4b-q4_k_m'}};}
function request(env,kind,payload,{nonce='n'.repeat(32),timestamp=NOW,signature}={}){const raw=JSON.stringify({version:1,timestamp,nonce,kind,payload}),signed=signature??createHmac('sha256',env.appsScriptSecret).update(raw).digest('hex'),req=Readable.from([raw]);req.headers={'content-type':'application/json','x-wickcentral-signature':signed};return req;}
async function pair(db,env,googleProfile={}){const start=beginAppsScriptPairing(db,env),payload=await authenticateAppsScriptRequest(db,env,request(env,'pair',{state:start.state,email:'student@example.invalid',name:'Alex Student',...googleProfile}), 'pair',{now:NOW});const result=pairAppsScriptUser(db,env,payload);return{start,result};}

test('Apps Script pairing is signed, browser-bound, and migrates the existing account without tokens',async t=>{const{db,env}=setup(t),{start,result}=await pair(db,env);assert.equal(result.paired,true);assert.match(result.callbackUrl,/\/auth\/apps-script\/callback\?state=/);assert.throws(()=>finishAppsScriptPairing(db,{state:start.state,browser:'wrong'}),/another browser/);assert.equal(finishAppsScriptPairing(db,{state:start.state,browser:start.browser}),'demo-user');assert.throws(()=>finishAppsScriptPairing(db,{state:start.state,browser:start.browser}),/expired/);const user=db.prepare("SELECT * FROM users WHERE id='demo-user'").get();assert.equal(user.google_sub,'apps-script:student@example.invalid');assert.equal(user.tokens,null);});
test('pairing records a verifying bridge lifecycle before the first cycle',async t=>{const{db,env}=setup(t);await pair(db,env);const row=db.prepare("SELECT paired_at,health_state,health_changed_at FROM apps_script_connections WHERE user_id='demo-user'").get();assert.equal(row.health_state,'verifying');assert.ok(row.paired_at>0);assert.equal(row.health_changed_at,row.paired_at);});

test('checking pairing status early does not consume the browser-bound state',async t=>{const{db,env}=setup(t),start=beginAppsScriptPairing(db,env);assert.throws(()=>finishAppsScriptPairing(db,{state:start.state,browser:start.browser}),error=>error.status===409);const payload=await authenticateAppsScriptRequest(db,env,request(env,'pair',{state:start.state,email:'student@example.invalid',name:'Alex Student'}),'pair',{now:NOW});pairAppsScriptUser(db,env,payload);assert.equal(finishAppsScriptPairing(db,{state:start.state,browser:start.browser}),'demo-user');});

test('Apps Script pairing defaults the display name to the Google first name',async t=>{const{db,env}=setup(t);await pair(db,env,{name:'Alexandra Student',photoUrl:'//lh3.googleusercontent.com/a/example=s96-c'});const user=db.prepare("SELECT * FROM users WHERE id='demo-user'").get();assert.equal(user.name,'Alexandra');assert.equal(user.google_name,'Alexandra Student');assert.equal(user.photo_url,'https://lh3.googleusercontent.com/a/example=s96-c');assert.equal(publicUser(user,env).photoUrl,user.photo_url);});

test('bridge envelopes reject bad signatures, stale messages, wrong kinds, and replay',async t=>{const{db,env}=setup(t),payload={email:'student@example.invalid'};await assert.rejects(authenticateAppsScriptRequest(db,env,request(env,'cycle',payload,{signature:'bad'}),'cycle',{now:NOW}),/signature/);await assert.rejects(authenticateAppsScriptRequest(db,env,request(env,'cycle',payload,{timestamp:NOW-600000}),'cycle',{now:NOW}),/Expired/);const req=request(env,'cycle',payload,{nonce:'r'.repeat(32)});await authenticateAppsScriptRequest(db,env,req,'cycle',{now:NOW});await assert.rejects(authenticateAppsScriptRequest(db,env,request(env,'cycle',payload,{nonce:'r'.repeat(32)}),'cycle',{now:NOW}),/already used/);});

test('a cycle atomically replaces Classroom data and returns desired calendar state',async t=>{const{db,env}=setup(t);await pair(db,env);const p=profile(db,env,'demo-user');saveProfile(db,env,'demo-user',{prefs:{...p.prefs,mirrorEnabled:true,scheduleConfirmed:true}});const result=await importAppsScriptCycle(db,env,{email:'student@example.invalid',name:'Alex Student',classroom:{courses:[{id:'course-1',name:'Math Block B',section:'B',room:'12',url:'https://classroom.google.com/c/one'}],assignments:[{courseId:'course-1',id:'work-1',title:'Problems',description:'1-10',dueAt:'2026-09-10T20:00:00Z',url:'https://evil.example/',state:'CREATED',late:false}],warnings:[]},calendarResult:{ok:true}},{now:NOW});assert.deepEqual(result.user,{courses:1,assignments:1});assert.equal(result.next.calendar.enabled,true);assert.ok(result.next.calendar.events.length>0);assert.equal(db.prepare('SELECT name FROM courses WHERE user_id=?').get('demo-user').name,'Math Block B');assert.equal(JSON.parse(db.prepare("SELECT settings FROM users WHERE id='demo-user'").get().settings).courseBlocks['course-1'],'B');const assignment=db.prepare('SELECT * FROM assignments WHERE user_id=?').get('demo-user');assert.equal(assignment.url,'https://classroom.google.com/');assert.equal(db.prepare("SELECT health_state FROM apps_script_connections WHERE user_id='demo-user'").get().health_state,'healthy');});

test('a cycle cannot forge an unpaired account',async t=>{const{db,env}=setup(t);await assert.rejects(importAppsScriptCycle(db,env,{email:'other@example.invalid',classroom:{courses:[],assignments:[],warnings:[]}}),/Pair/);});

test('Classroom snapshots replace only Classroom and respect locally removed courses',async t=>{const {db,env}=setup(t);await pair(db,env);db.prepare('INSERT INTO courses(user_id,id,name,section,room,url,verified_at,source,external_id) VALUES(?,?,?,?,?,?,?,?,?)').run('demo-user','canvas:tenant:1','Canvas Math','','','https://canvas.example/courses/1',NOW,'canvas','1');db.prepare("INSERT INTO course_preferences VALUES(?,?,?,?,?,?,?)").run('demo-user','old-course','classroom','old-course','Old course','removed',NOW);const result=await importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom:{courses:[{id:'old-course',name:'Old course',url:'https://classroom.google.com/'},{id:'new-course',name:'New course',url:'https://classroom.google.com/'}],assignments:[],warnings:[]},calendarResult:null},{now:NOW});assert.equal(result.suppressed,1);assert.ok(db.prepare("SELECT id FROM courses WHERE id='canvas:tenant:1'").get());assert.ok(db.prepare("SELECT id FROM courses WHERE id='new-course'").get());assert.equal(db.prepare("SELECT id FROM courses WHERE id='old-course'").get(),undefined);});

test('bridge failure reports set an actionable sync error and success clears it',async t=>{
 const {db,env}=setup(t);await pair(db,env);let reports=0;
 const result=reportAppsScriptFailure(db,env,{email:'student@example.invalid',message:'HTTP 502',stack:'',runtimeVersion:'1.4.0',category:'temporary',retryable:true,failureCount:1},{recordBridgeError:()=>{reports++;return'report-1';}});
 assert.equal(result.reported,true);assert.equal(reports,1);assert.match(db.prepare("SELECT sync_error FROM users WHERE id='demo-user'").get().sync_error,/retry automatically/i);
 assert.equal(db.prepare("SELECT health_state FROM apps_script_connections WHERE user_id='demo-user'").get().health_state,'error');
 await importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom:{courses:[],assignments:[],warnings:[]},calendarResult:null},{now:NOW});
 assert.equal(db.prepare("SELECT sync_error FROM users WHERE id='demo-user'").get().sync_error,null);
});

test('signed runtime updates both production URLs once and leaves other installations untouched',()=>{
 const runtime=appsScriptRuntime('q'.repeat(48));
 for(const host of ['wc.smke.gg','beta.nextblock.fyi','school.example']){
  const original='https://'+host;
  const props={WICKCENTRAL_URL:original+'/',WICKCENTRAL_SCRIPT_URL:original+'/bridge/v1/runtime',other:'keep'};
  let writes=0;
  const context={PropertiesService:{getScriptProperties:()=>({
   getProperty:key=>props[key],
   setProperties(values,drop){assert.equal(drop,false);writes++;Object.assign(props,values);}
  })}};
  vm.runInNewContext(runtime.source+'\nmigrateNextBlockOrigin_();migrateNextBlockOrigin_();',context);
  const migrate=host!=='school.example';
  assert.equal(writes,Number(migrate));
  assert.equal(props.WICKCENTRAL_URL,migrate?'https://nextblock.fyi':original+'/');
  assert.equal(props.WICKCENTRAL_SCRIPT_URL,(migrate?'https://nextblock.fyi':original)+'/bridge/v1/runtime');
  assert.equal(props.other,'keep');
 }
});

test('temporary Classroom failures preserve deadlines and estimates until a verified empty sync',async t=>{
 const {db,env}=setup(t);await pair(db,env);
 const prefs=profile(db,env,'demo-user').prefs;
 saveProfile(db,env,'demo-user',{prefs:{...prefs,mirrorEnabled:true,scheduleConfirmed:true,includeAssignments:true}});
 const courses={
  list:()=>({courses:[{id:'art',name:'Art Block A'}]}),
  CourseWork:{list:()=>({courseWork:[{id:'sketch',title:'Sketch',dueDate:{year:2026,month:9,day:10}}]}),StudentSubmissions:{list:()=>({})}}
 };
 const context={Classroom:{Courses:courses}};
 vm.runInNewContext(appsScriptRuntime('q'.repeat(48)).source,context);
 const sync=()=>importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom:context.classroomSnapshot_()},{now:NOW});
 await sync();
 db.prepare('INSERT INTO assignment_estimates VALUES(?,?,?,?)').run('demo-user','art','sketch',45);
 for(const fail of [true,false]){
  courses.CourseWork.StudentSubmissions.list=()=>{if(fail)throw Error('try again');return {}};
  const result=await sync();
  assert.equal(result.user.assignments,1);
  assert.equal(db.prepare("SELECT estimate_minutes FROM assignment_estimates WHERE assignment_id='sketch'").get().estimate_minutes,45);
  assert.ok(result.next.calendar.events.some(event=>event.body.summary.includes('Sketch')));
 }
 courses.CourseWork.list=()=>({});
 const incomplete=failedCourseIds=>importAppsScriptCycle(db,env,{email:'student@example.invalid',
  classroom:{...context.classroomSnapshot_(),failedCourseIds,warnings:['read failed','retry later']}},{now:NOW});
 await assert.rejects(incomplete(['art','art']),/Duplicate failed course/);
 await assert.rejects(incomplete(['art']),/Incomplete Classroom import/);
 await assert.rejects(incomplete(undefined),/Incomplete Classroom import/);
 assert.equal(db.prepare("SELECT estimate_minutes FROM assignment_estimates WHERE assignment_id='sketch'").get().estimate_minutes,45);
 assert.equal((await sync()).user.assignments,0);
 assert.equal(db.prepare("SELECT count(*) n FROM assignment_estimates WHERE assignment_id='sketch'").get().n,0);
});

test('incomplete and legacy warned snapshots preserve cache, calendar ledger and bridge success time',async t=>{
 const {db,env}=setup(t);await pair(db,env);const p=profile(db,env,'demo-user');saveProfile(db,env,'demo-user',{prefs:{...p.prefs,mirrorEnabled:true,scheduleConfirmed:true}});
 const complete={courses:[{id:'one',name:'Math',url:'https://classroom.google.com/'}],assignments:[{courseId:'one',id:'work',title:'Work',dueAt:'2026-09-10T20:00:00Z',url:'https://classroom.google.com/'}],warnings:[],complete:true};
 await importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom:complete},{now:NOW});
 assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE user_id='demo-user'").get().n,1);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM assignments WHERE user_id='demo-user'").get().n,1);
 assert.ok(db.prepare("SELECT COUNT(*) n FROM auto_events WHERE user_id='demo-user' AND status='confirmed'").get().n>0,'successful baseline cycle must create calendar events');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM auto_events WHERE user_id='demo-user' AND uid='assignment:one:work' AND status='confirmed'").get().n,1,'the cached assignment must have a live calendar event');
 const snapshot=()=>JSON.stringify({courses:db.prepare('SELECT * FROM courses ORDER BY id').all(),assignments:db.prepare('SELECT * FROM assignments ORDER BY id').all(),events:db.prepare('SELECT * FROM auto_events ORDER BY uid').all(),connection:db.prepare("SELECT * FROM apps_script_connections WHERE user_id='demo-user'").get()});
 const before=snapshot();
 for(const classroom of [{...complete,assignments:[],complete:false},{courses:complete.courses,assignments:[],warnings:['Course assignments unavailable']},{courses:[],assignments:[],warnings:['Provider unavailable']},{}]){
  await assert.rejects(importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom},{now:NOW+60000}),/incomplete|Incomplete/);assert.equal(snapshot(),before);
 }
 const result=await importAppsScriptCycle(db,env,{email:'student@example.invalid',classroom:{courses:[],assignments:[],warnings:[],complete:true}},{now:NOW+120000});assert.equal(result.user.assignments,0);assert.equal(result.user.courses,0);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM assignments WHERE user_id='demo-user'").get().n,0);
});

test('dated plans exclude history and never send a truncated legacy plan',async t=>{
 const {db,env}=setup(t);await pair(db,env);
 const p=profile(db,env,'demo-user');
 saveProfile(db,env,'demo-user',{prefs:{...p.prefs,mirrorEnabled:true,scheduleConfirmed:true}});
 const insert=db.prepare("INSERT INTO auto_events(user_id,uid,category,date,body,fingerprint,sequence,changed_at,status,epoch,google_id) VALUES(?,?,'class',?,'{}','fixture',0,?,'confirmed',0,?)");
 for(let index=0;index<2000;index++)insert.run('demo-user','old-'+index,'2025-09-10',NOW,'old-'+index);
 const payload={email:'student@example.invalid',classroom:{courses:[],assignments:[],complete:true}};
 const legacy=(await importAppsScriptCycle(db,env,payload,{now:NOW})).next.calendar;
 assert.equal(legacy.enabled,false);
 assert.deepEqual(legacy.events,[]);
 const current=(await importAppsScriptCycle(db,env,{...payload,calendarPlanVersion:2},{now:NOW})).next.calendar;
 assert.equal(current.enabled,true);
 assert.ok(current.events.length>0);
 assert.ok(current.events.every(event=>!event.id.startsWith('old-') && event.body.start.dateTime>=current.window.start && event.body.start.dateTime<current.window.end));
});

test('the runtime only deletes owned events that start inside its reconciliation window',()=>{
 const window={start:'2026-09-01T04:00:00.000Z',end:'2026-09-30T04:00:00.000Z'};
 const removed=[];
 let queried=0;
 const context=vm.createContext({
  PropertiesService:{getUserProperties:()=>({getProperty:()=> 'secondary'})},
  Calendar:{Calendars:{get:()=>({description:'Owner: synthetic-owner'})},Events:{
   list:(id,query)=>{
    queried++;
    assert.equal(id,'secondary');
    assert.equal(query.timeMin,window.start);
    assert.equal(query.timeMax,window.end);
    return {items:[
     {id:'historical',start:{dateTime:'2026-08-31T22:00:00Z'}},
     {id:'overlapping',start:{dateTime:'2026-09-01T03:59:00Z'}},
     {id:'stale',start:{dateTime:window.start}},
     {id:'future',start:{dateTime:window.end}},
     {id:'priorDay',start:{date:'2026-08-31'}},
     {id:'firstDay',start:{date:'2026-09-01'}},
     {id:'outside',start:{date:'2026-09-30'}},
    ]};
   },
   remove:(_,id)=>removed.push(id),
  }},
 });
 vm.runInContext(readFileSync(new URL('../google-apps-script/Runtime.gs',import.meta.url),'utf8'),context);
 assert.equal(context.syncCalendar_({enabled:true,ownerTag:'synthetic-owner',events:[]}).ok,false);
 assert.equal(queried,0);
 assert.equal(context.syncCalendar_({enabled:true,ownerTag:'synthetic-owner',window,events:[]}).ok,true);
 assert.deepEqual(removed,['stale','firstDay']);
});
