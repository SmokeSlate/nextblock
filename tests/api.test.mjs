import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';import {createHmac,randomBytes} from 'node:crypto';import {readFileSync} from 'node:fs';
import {openDatabase} from '../server/db.mjs';import {createApp} from '../server/app.mjs';import {seedDemo} from '../server/demo.mjs';import {hash} from '../server/security.mjs';
const png192=readFileSync(new URL('../public/icons/icon-192.png',import.meta.url)),png512=readFileSync(new URL('../public/icons/icon-512.png',import.meta.url));
const pngData=png=>`data:image/png;base64,${png.toString('base64')}`;
test('old saved defaults display Next Block in the app settings and install manifest',async t=>{
 const {db,call}=await start(t);
 for(const name of ['WickCentral','Wick Central']){
  db.prepare("UPDATE users SET settings=json_set(settings,'$.appName',?) WHERE id='demo-user'").run(name);
  assert.equal((await (await call('/api/bootstrap')).json()).pwa.appName,'Next Block');
  const manifest=await (await call('/manifest.webmanifest')).json();
  assert.equal(manifest.name,'Next Block');
  assert.equal(manifest.short_name,'Next Block');
 }
});
async function start(t,{demo=true,canvas=null,notifications=null,envOverrides={}}={}){const db=openDatabase(':memory:');seedDemo(db);const env={demo,secure:false,key:randomBytes(32),origin:'http://localhost:0',domains:['north.example'],admins:['student@example.invalid'],verifiedStudents:[],clientId:'',clientSecret:'',schoolFeed:'',lunchFeed:'',...envOverrides};const server=createApp(db,env,{canvas,notifications});server.listen(0,'127.0.0.1');await once(server,'listening');env.origin='http://127.0.0.1:'+server.address().port;t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();});function session(id){const raw='session-'+id;db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(raw),id,'csrf-'+id,Date.now()+3600000);return{cookie:'wickcentral_session='+raw,csrf:'csrf-'+id};}const auth=session('demo-user');const call=async(path,{method='GET',body,who=auth,csrf=true,origin=env.origin,headers={}}={})=>fetch(env.origin+path,{method,headers:{...(who?{Cookie:who.cookie}:{}),...(!['GET','HEAD'].includes(method)?{Origin:origin,...(csrf&&who?{'X-CSRF-Token':who.csrf}:{})}:{}),...(body!==undefined?{'Content-Type':'application/json'}:{}),...headers},body:body===undefined?undefined:JSON.stringify(body),redirect:'manual'});return{db,env,call,session};}
test('anonymous requests cannot read private bootstrap, assignments or exports',async t=>{const {call}=await start(t);for(const path of ['/api/bootstrap','/api/account/export'])assert.equal((await call(path,{who:null})).status,401);assert.equal((await call('/healthz',{who:null})).status,200);});
test('Apps Script runtime endpoint serves the versioned source with a valid bridge signature',async t=>{const secret='s'.repeat(48),{call}=await start(t,{envOverrides:{appsScriptSecret:secret}}),response=await call('/bridge/v1/runtime',{who:null}),source=await response.text();assert.equal(response.status,200);const version=response.headers.get('x-wickcentral-runtime-version');assert.match(version,/^\d+\.\d+\.\d+$/);assert.ok(source.startsWith('/* WICKCENTRAL_RUNTIME:'+version+' */'));assert.match(source,/function runSyncCycle_\(\)/);assert.equal(response.headers.get('x-wickcentral-runtime-signature'),createHmac('sha256',secret).update(source).digest('hex'));assert.equal(response.headers.get('cache-control'),'no-store');});
test('demo bootstrap contains own data but no Google tokens or peer email addresses',async t=>{const {call}=await start(t);const r=await call('/api/bootstrap'),b=await r.json();assert.equal(b.courses.length,7);assert.equal(b.assignments.length,3);assert.equal(b.user.name,'Alex Student');assert.ok(!JSON.stringify(b).includes('demo-jamie@'));assert.ok(!('tokens'in b.user));assert.equal(r.headers.get('cache-control'),'no-store');const classroom=b.assignments.find(a=>a.source==='classroom'&&a.completion_url);assert.equal(classroom.completion_url,'https://classroom.google.com/c/demo-B/a/MQ/details?mad=true');});
test('PWA name and icons are saved per user and served outside the shared cache',async t=>{const{call,db,session}=await start(t),peer=session('demo-jamie');let response=await call('/api/pwa',{method:'PUT',body:{appName:'Alex School Day',icon192:pngData(png192),icon512:pngData(png512)}}),saved=await response.json();assert.equal(response.status,200,JSON.stringify(saved));assert.equal(saved.pwa.appName,'Alex School Day');assert.equal(saved.pwa.hasCustomIcon,true);assert.equal(db.prepare("SELECT COUNT(*) n FROM user_pwa_icons WHERE user_id='demo-user'").get().n,1);response=await call('/manifest.webmanifest');const manifest=await response.json();assert.equal(manifest.name,'Alex School Day');assert.ok(manifest.icons.every(entry=>entry.src.startsWith('/pwa/')));assert.equal(response.headers.get('cache-control'),'private, no-store');assert.match(response.headers.get('vary'),/Cookie/i);response=await call('/pwa/icon-192.png');assert.deepEqual(Buffer.from(await response.arrayBuffer()),png192);const peerManifest=await(await call('/manifest.webmanifest',{who:peer})).json();assert.equal(peerManifest.name,'Next Block');assert.ok(peerManifest.icons.every(entry=>entry.src.startsWith('/icons/')));const anonymousManifest=await(await call('/manifest.webmanifest',{who:null})).json();assert.equal(anonymousManifest.name,'Next Block');});
test('PWA customization validates both icon sizes before changing the account',async t=>{const{call,db}=await start(t);const response=await call('/api/pwa',{method:'PUT',body:{appName:'Half saved',icon192:pngData(png512),icon512:pngData(png512)}});assert.equal(response.status,400);assert.equal(JSON.parse(db.prepare("SELECT settings FROM users WHERE id='demo-user'").get().settings).appName,'Next Block');assert.equal(db.prepare("SELECT COUNT(*) n FROM user_pwa_icons WHERE user_id='demo-user'").get().n,0);});
test('resetting preferences restores stock PWA branding',async t=>{const{call,db}=await start(t);await call('/api/pwa',{method:'PUT',body:{appName:'My Classes',icon192:pngData(png192),icon512:pngData(png512)}});assert.equal((await call('/api/settings/reset',{method:'POST',body:{}})).status,200);const bootstrap=await(await call('/api/bootstrap')).json();assert.equal(bootstrap.settings.appName,'Next Block');assert.equal(bootstrap.pwa.hasCustomIcon,false);assert.equal(db.prepare("SELECT COUNT(*) n FROM user_pwa_icons WHERE user_id='demo-user'").get().n,0);});
test('notification APIs are authenticated, CSRF-protected, and device-scoped',async t=>{const calls=[];const notifications={view:userId=>({available:true,publicKey:'public',deviceCount:1,preferences:{assignments:true,announcements:true},userId}),subscribe:async(userId,body)=>{calls.push(['subscribe',userId,body.endpoint]);return{subscribed:true,deviceCount:1};},unsubscribe:(userId,endpoint)=>{calls.push(['unsubscribe',userId,endpoint]);return{removed:true,deviceCount:0};},updatePreferences:(userId,body)=>{calls.push(['preferences',userId,body]);return body;},sendTest:async userId=>{calls.push(['test',userId]);return{sent:1,removed:0};}};const{call}=await start(t,{notifications});assert.equal((await call('/api/notifications',{who:null})).status,401);let r=await call('/api/notifications');assert.equal(r.status,200);assert.equal((await r.json()).userId,'demo-user');assert.equal((await call('/api/notifications/subscriptions',{method:'POST',body:{endpoint:'https://push.example/1'},csrf:false})).status,403);assert.equal((await call('/api/notifications/subscriptions',{method:'POST',body:{endpoint:'https://push.example/1'}})).status,201);assert.equal((await call('/api/notifications/preferences',{method:'PATCH',body:{assignments:false,announcements:true}})).status,200);assert.equal((await call('/api/notifications/test',{method:'POST',body:{}})).status,200);assert.equal((await call('/api/notifications/subscriptions',{method:'DELETE',body:{endpoint:'https://push.example/1'}})).status,200);assert.deepEqual(calls.map(item=>item[0]),['subscribe','preferences','test','unsubscribe']);});
test('browser bug reports are private, optional, deduplicated and visible to administrators',async t=>{const{call,db}=await start(t);const report={message:'Crash for student@example.org',stack:'Error at https://wc.smke.gg/app.js?token=private:20',route:'/classes',appVersion:'1.5.0',browser:'Test Browser'};let response=await call('/api/diagnostics/client-error',{method:'POST',body:report});assert.equal(response.status,201);assert.match(response.headers.get('x-request-id'),/^[0-9a-f-]{36}$/);response=await call('/api/diagnostics/client-error',{method:'POST',body:report});assert.equal(response.status,201);const row=db.prepare('SELECT * FROM bug_reports').get();assert.equal(row.source,'browser');assert.equal(row.occurrences,2);assert.doesNotMatch(JSON.stringify(row),/student@example|token=private/);let state=await(await call('/api/admin/state')).json();assert.equal(state.bugReports.length,1);assert.equal(state.bugReports[0].occurrences,2);assert.equal((await call('/api/admin/bug-reports/'+row.id,{method:'PATCH',body:{status:'resolved'}})).status,200);state=await(await call('/api/admin/state')).json();assert.equal(state.bugReports.length,0);await call('/api/settings',{method:'PATCH',body:{automaticBugReports:false}});response=await call('/api/diagnostics/client-error',{method:'POST',body:{...report,message:'different'}});assert.equal((await response.json()).disabled,true);assert.equal(db.prepare('SELECT COUNT(*) n FROM bug_reports').get().n,1);});
test('signed Apps Script failures become scrubbed bridge reports',async t=>{const secret='s'.repeat(48),{call,db}=await start(t,{envOverrides:{appsScriptSecret:secret,domains:['example.invalid']}});db.prepare('INSERT INTO apps_script_connections(user_id,email,last_seen,revoked_at) VALUES(?,?,?,NULL)').run('demo-user','student@example.invalid',Date.now());const envelope={version:1,timestamp:Date.now(),nonce:'n'.repeat(32),kind:'report',payload:{email:'student@example.invalid',message:'origin is not defined for student@example.invalid',stack:'at https://script.google.com/macros/s/id/exec?token=private',runtimeVersion:'1.0.0'}},raw=JSON.stringify(envelope),signature=createHmac('sha256',secret).update(raw).digest('hex'),response=await call('/bridge/v1/report',{method:'POST',who:null,body:envelope,headers:{'X-WickCentral-Signature':signature}});assert.equal(response.status,200,await response.text());const row=db.prepare("SELECT * FROM bug_reports WHERE source='apps-script'").get();assert.ok(row);assert.doesNotMatch(JSON.stringify(row),/student@example|token=private/);});
test('mutations require exact Origin AND session CSRF token',async t=>{const {call}=await start(t);assert.equal((await call('/api/tasks',{method:'POST',body:{title:'X'},csrf:false})).status,403);assert.equal((await call('/api/tasks',{method:'POST',body:{title:'X'},origin:'https://evil.example'})).status,403);assert.equal((await call('/api/tasks',{method:'POST',body:{title:'X'},headers:{'X-CSRF-Token':'wrong'}})).status,403);});
test('personal task add, edit, complete and delete are persisted and owner-isolated',async t=>{const {call,session}=await start(t);const peer=session('demo-jamie');const response=await call('/api/tasks',{method:'POST',body:{title:'Practice',due_date:'2026-09-10'}});assert.equal(response.status,201);const{id}=await response.json();assert.equal((await call('/api/tasks/'+id,{method:'PATCH',body:{done:true},who:peer})).status,404);assert.equal((await call('/api/tasks/'+id,{method:'PATCH',body:{done:true,title:'Practiced'}})).status,200);let data=await(await call('/api/bootstrap')).json();assert.equal(data.tasks.find(t=>t.id===id).done,1);assert.equal((await call('/api/tasks/'+id,{method:'DELETE'})).status,200);data=await(await call('/api/bootstrap')).json();assert.ok(!data.tasks.find(t=>t.id===id));});

test('assignment page opt-in is account-scoped and analytics show only aggregates to admins',async t=>{
 const {call,session}=await start(t),peer=session('demo-jamie');
 assert.equal((await call('/api/admin/analytics',{who:null})).status,401);
 assert.equal((await call('/api/admin/analytics',{who:peer})).status,403);
 assert.equal((await call('/api/settings',{method:'PATCH',body:{fullAssignmentPage:'yes'}})).status,400);
 assert.equal((await call('/api/settings',{method:'PATCH',body:{fullAssignmentPage:true}})).status,200);
 for(const [who,enabled] of [[undefined,true],[peer,false]]){
  const bootstrap=await(await call('/api/bootstrap',{who})).json();
  assert.equal(!!bootstrap.settings.fullAssignmentPage,enabled);
 }
 const response=await call('/api/admin/analytics');assert.equal(response.status,200);
 const metrics=await response.json();
 assert.equal(metrics.accounts.opted_in,1);
 assert.equal(metrics.activeAccounts,2);
 assert.equal(metrics.activity.at(-1).active,2);
 assert.equal(metrics.traffic[0].channel,'web');
 assert.doesNotMatch(JSON.stringify(metrics),/demo-user|demo-jamie|@/);
});
test('unowned courses cannot be mapped',async t=>{const {call}=await start(t);assert.equal((await call('/api/settings',{method:'PATCH',body:{courseBlocks:{unowned:'A'}}})).status,403);});
test('owned Canvas courses can be mapped to schedule blocks',async t=>{const {call,db}=await start(t);const id='canvas:CEwTU9oMTkry:3533';db.prepare('INSERT INTO courses(user_id,id,name,section,room,url,verified_at,source,external_id) VALUES(?,?,?,?,?,?,?,?,?)').run('demo-user',id,'Canvas Mathematics','','','https://school.instructure.com/courses/3533',Date.now(),'canvas','3533');const response=await call('/api/settings',{method:'PATCH',body:{courseBlocks:{'demo-A':'A',[id]:'B'}}}),payload=await response.json();assert.equal(response.status,200,JSON.stringify(payload));assert.equal(payload.settings.courseBlocks[id],'B');assert.equal(JSON.parse(db.prepare("SELECT settings FROM users WHERE id='demo-user'").get().settings).courseBlocks[id],'B');assert.equal((await call('/api/settings',{method:'PATCH',body:{courseBlocks:{'canvas:CEwTU9oMTkry:9999':'C'}}})).status,403);});
test('opening an existing database clears matching preferences and keeps course mappings',t=>{
 const dir=mkdtempSync(join(tmpdir(),'next-block-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const file=join(dir,'app.db');
 const db=openDatabase(file);
 try{
  seedDemo(db);
  db.prepare("UPDATE users SET settings=? WHERE id='demo-user'").run(JSON.stringify({discoverable:true,hiddenCourses:['demo-A'],courseBlocks:{'demo-A':'A'}}));
 }finally{db.close();}
 const reopened=openDatabase(file);
 try{
  const row=reopened.prepare("SELECT settings FROM users WHERE id='demo-user'").get();
  assert.deepEqual(JSON.parse(row.settings),{courseBlocks:{'demo-A':'A'}});
 }finally{reopened.close();}
});

test('the classmate lookup route is gone',async t=>{
 const {call}=await start(t);
 assert.equal((await call('/api/courses/demo-A/classmates')).status,404);
});
test('ordinary users cannot administer schedules or elevate their account',async t=>{const {call,session}=await start(t);const who=session('demo-jamie');assert.equal((await call('/api/admin/state',{who})).status,403);assert.equal((await call('/api/settings',{method:'PATCH',who,body:{admin:true,email:'student@example.invalid'}})).status,200);assert.equal((await call('/api/admin/state',{who})).status,403);});
test('Canvas server URL is returned only to administrators',async t=>{const canvas={view:()=>({configured:true,connected:true,name:'Canvas User',origin:'https://private.instructure.com',lastSync:1,error:null}),connect:()=>{},syncNow:()=>{},disconnect:()=>{}};const {call,session}=await start(t,{canvas});const admin=await(await call('/api/bootstrap')).json(),student=await(await call('/api/bootstrap',{who:session('demo-jamie')})).json();assert.equal(admin.canvas.origin,'https://private.instructure.com');assert.equal(student.canvas.origin,undefined);assert.equal(student.canvas.connected,true);});
test('Canvas keys use a user endpoint and stay scoped to the signed-in account',async t=>{const calls=[],canvas={view:()=>({configured:true,connected:false,name:null,origin:'https://private.instructure.com',lastSync:null,error:null}),connect:async(userId,input)=>{calls.push([userId,input.accessToken]);return{courses:1,assignments:2};},syncNow:async()=>({courses:1}),disconnect:()=>({ok:true})};const {call,session}=await start(t,{canvas}),student=session('demo-jamie');const response=await call('/api/canvas',{method:'POST',who:student,body:{accessToken:'student-specific-key'}});assert.equal(response.status,200,await response.text());assert.deepEqual(calls,[['demo-jamie','student-specific-key']]);});
test('admin changes appear in the dashboard schedule',async t=>{
 const {call}=await start(t);
 const save=async body=>assert.equal((await call('/api/admin/exceptions',{method:'POST',body})).status,200);
 const schedule=async (start,days=1)=>{
  const res=await call('/api/site/v1/schedule?start='+start+'&days='+days,{headers:{'X-CSRF-Token':'csrf-demo-user'}});
  assert.equal(res.status,200);
  return (await res.json()).data;
 };
 await save({date:'2026-09-09',endDate:'2026-09-10',kind:'closed',label:'Break'});
 const [first,second,next]=await schedule('2026-09-09',3);
 assert.equal(first.open,false);
 assert.equal(second.open,false);
 assert.equal(next.rotationIndex,1);
 await save({date:'2026-09-11',kind:'special',label:'No C',omittedBlocks:['C']});
 const [shortened]=await schedule('2026-09-11');
 assert.ok(!shortened.blocks.includes('C'));
 assert.ok(!shortened.slots.some(slot=>slot.block==='C'));
 await save({date:'2026-09-08',kind:'special',label:'Early',dismissal:'11:30'});
 assert.equal((await schedule('2026-09-08'))[0].slots.at(-1).end,'11:30');
 assert.equal((await call('/api/admin/exceptions/2026-09-08',{method:'DELETE'})).status,200);
 assert.equal((await schedule('2026-09-08'))[0].slots.at(-1).end,'14:40');
});
test('calendar review workflow does not publish before approval and covers multi-day events',async t=>{const {call}=await start(t);const ical='BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:break\r\nDTSTART;VALUE=DATE:20261125\r\nDTEND;VALUE=DATE:20261130\r\nSUMMARY:Break\r\nEND:VEVENT\r\nEND:VCALENDAR';assert.equal((await call('/api/admin/import',{method:'POST',body:{kind:'school',ical}})).status,200);let b=await(await call('/api/admin/state')).json();assert.equal(b.candidates.length,1);assert.ok(!b.exceptions['2026-11-25']);const id=b.candidates[0].id;assert.equal((await call('/api/admin/candidates/'+id,{method:'POST',body:{action:'closed'}})).status,200);b=await(await call('/api/admin/state')).json();assert.equal(b.exceptions['2026-11-29'].kind,'closed');assert.ok(!b.exceptions['2026-11-30']);assert.equal(b.candidates.length,0);});
test('invalid schedules, excessively large windows and request bodies return client errors',async t=>{const {call}=await start(t);assert.equal((await call('/api/site/v1/schedule?days=9999',{headers:{'X-CSRF-Token':'csrf-demo-user'}})).status,400);assert.equal((await call('/api/export.ics?start=2026-09-08&end=2027-05-01')).status,400);assert.equal((await call('/api/admin/exceptions',{method:'POST',body:{date:'2026-09-08',kind:'special',label:'Bad',slots:[{start:'99:00',end:'11:00',label:'A',type:'class'}]}})).status,400);assert.equal((await call('/api/tasks',{method:'POST',body:{title:'x'.repeat(70000)}})).status,413);});
test('export matches mapped and unmapped block details shown in the schedule',async t=>{const {call}=await start(t);await call('/api/settings',{method:'PATCH',body:{blockNames:{},rooms:{},courseBlocks:{'demo-A':'A'}}});const r=await call('/api/export.ics?start=2026-09-08&end=2026-09-08');assert.equal(r.status,200);const body=await r.text();assert.match(body,/SUMMARY:English Literature/);assert.match(body,/LOCATION:English 204/);assert.match(body,/SUMMARY:Block B/);assert.match(r.headers.get('content-type'),/text\/calendar/);});
test('the default host serves the dashboard and exposes only public assets',async t=>{
 const {call}=await start(t);
 const home=await call('/');
 assert.equal(home.status,200);
 assert.match(home.headers.get('content-security-policy'),/script-src 'self'/);
 assert.equal(home.headers.get('x-frame-options'),'DENY');
 const html=await home.text();
 assert.match(html,/<title>Next Block<\/title>/);
 assert.match(html,/href="\/site\.css"/);
 assert.equal(await (await call('/index.html')).text(),html);
 assert.equal((await call('/api/site/session')).status,200);
 for(const path of ['/.env','/server/config.mjs','/package.json','/manage.html','/beta/index.html']){
  assert.equal((await call(path)).status,404,path);
 }
 assert.equal((await call('/sw.js')).headers.get('cache-control'),'no-cache, no-transform');
});
test('notices can be published and deleted by app administrators',async t=>{const{call}=await start(t);const r=await call('/api/admin/announcements',{method:'POST',body:{title:'Testing notice',body:'Details',start_date:'2026-09-08',end_date:'2026-09-09',severity:'info'}});assert.equal(r.status,201);const{id}=await r.json();assert.ok((await(await call('/api/bootstrap')).json()).announcements.some(n=>n.id===id));assert.equal((await call('/api/admin/announcements/'+id,{method:'DELETE'})).status,200);});
test('disconnect removes imported data but retains personal tasks',async t=>{const{call,db}=await start(t);assert.equal((await call('/api/account/disconnect',{method:'POST',body:{}})).status,200);assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE user_id='demo-user'").get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM assignments WHERE user_id='demo-user'").get().n,0);assert.equal(db.prepare("SELECT COUNT(*) n FROM tasks WHERE user_id='demo-user'").get().n,1);});
test('course hide, local removal, and restore are owner-scoped and provider-safe',async t=>{const{call,db,session}=await start(t);assert.equal((await call('/api/courses/demo-A/disposition',{method:'PATCH',body:{disposition:'hidden'}})).status,200);let bootstrap=await(await call('/api/bootstrap')).json();assert.equal(bootstrap.courses.find(c=>c.id==='demo-A').visibility,'hidden');assert.equal(bootstrap.assignments.find(a=>a.course_id==='demo-A').course_visibility,'hidden');assert.equal((await call('/api/courses/demo-G/disposition',{method:'PATCH',body:{disposition:'removed'},who:session('demo-jamie')})).status,404);assert.equal((await call('/api/courses/demo-A/disposition',{method:'PATCH',body:{disposition:'removed'}})).status,200);assert.equal(db.prepare("SELECT id FROM courses WHERE user_id='demo-user' AND id='demo-A'").get(),undefined);bootstrap=await(await call('/api/bootstrap')).json();assert.equal(bootstrap.removedCourses.find(c=>c.id==='demo-A').name,'English Literature');const restored=await(await call('/api/courses/demo-A/disposition',{method:'PATCH',body:{disposition:'visible'}})).json();assert.equal(restored.restored,true);});
test('logout invalidates server session and clears cookie',async t=>{const{call}=await start(t);const r=await call('/api/logout',{method:'POST',body:{}});assert.match(r.headers.get('set-cookie'),/Max-Age=0/);assert.equal((await call('/api/bootstrap')).status,401);});
test('real account deletion requires confirmation and clears own records only',async t=>{const{call,db}=await start(t,{demo:false});assert.equal((await call('/api/account',{method:'DELETE',body:{confirm:'no'}})).status,400);assert.equal((await call('/api/account',{method:'DELETE',body:{confirm:'DELETE'}})).status,200);assert.equal(db.prepare("SELECT id FROM users WHERE id='demo-user'").get(),undefined);assert.ok(db.prepare("SELECT id FROM users WHERE id='demo-jamie'").get());assert.equal((await call('/api/bootstrap')).status,401);});
test('demo login is unavailable in non-demo deployments',async t=>{const{call}=await start(t,{demo:false});assert.equal((await call('/api/demo',{method:'POST',body:{},who:null})).status,404);});
test('Apps Script authorization redirects directly to the deployed script',async t=>{const{call,db}=await start(t,{demo:false,envOverrides:{appsScriptUrl:'https://script.google.com/macros/s/deployment/exec',appsScriptSecret:'s'.repeat(48)}});const started=await call('/auth/apps-script',{who:null}),cookies=started.headers.get('set-cookie'),destination=new URL(started.headers.get('location')),state=destination.searchParams.get('state'),pair=cookies.match(/wickcentral_pair=[^;,]+/)[0];assert.equal(started.status,302);assert.equal(destination.origin,'https://script.google.com');assert.equal(destination.pathname,'/macros/s/deployment/exec');assert.equal(destination.searchParams.get('mode'),'pair');assert.match(state,/^[A-Za-z0-9_-]{32,}$/);assert.equal(await started.text(),'');db.prepare('UPDATE apps_script_pairings SET user_id=? WHERE id=?').run('demo-user',hash(state));const completed=await call('/auth/apps-script/callback?state='+state,{who:{cookie:pair}});assert.equal(completed.status,302);assert.equal(completed.headers.get('location'),'/');assert.match(completed.headers.get('set-cookie'),/wickcentral_session=/);});
test('Apps Script new-tab authorization reports completion to the original app tab',async t=>{const{call,db}=await start(t,{demo:false,envOverrides:{appsScriptUrl:'https://script.google.com/macros/s/deployment/exec',appsScriptSecret:'s'.repeat(48)}});const started=await call('/auth/apps-script?mode=sync&newtab=1',{who:null}),cookies=started.headers.get('set-cookie'),destination=new URL(started.headers.get('location')),state=destination.searchParams.get('state'),pair=cookies.match(/wickcentral_pair=[^;,]+/)[0],popup=cookies.match(/wickcentral_pair_popup=[^;,]+/)[0];assert.equal(started.status,302);assert.equal(destination.searchParams.get('mode'),'sync');assert.equal(popup,'wickcentral_pair_popup=1');db.prepare('UPDATE apps_script_pairings SET user_id=? WHERE id=?').run('demo-user',hash(state));const completed=await call('/auth/apps-script/callback?state='+state,{who:{cookie:pair+'; '+popup}}),completeHtml=await completed.text();assert.equal(completed.status,200);assert.match(completeHtml,/data-pairing-result="success"/);assert.match(completeHtml,/pairing-complete\.js\?v=12/);assert.match(completeHtml,/close automatically/);assert.equal(completed.headers.get('location'),null);assert.match(completed.headers.get('set-cookie'),/wickcentral_session=/);});

test('manual classes and private names survive imports without changing school records',async t=>{
 const {call,db,session}=await start(t);
 const {replaceAcademicSnapshot}=await import('../server/academic-store.mjs');
 const manual={id:'manual:ab22ed94-a38b-4f51-bede-71bf1cd1af67',name:'Studio',block:'B',room:'101'};
 const save=(body,path='/api/settings')=>call(path,{method:'PATCH',body});
 assert.equal((await save({courseNames:{'demo-A':'Writing'}})).status,200);
 assert.equal((await save({manualClasses:[manual]},'/api/site/v1/settings')).status,200);
 assert.equal((await save({courseNames:{'another-account':'Math'}})).status,403);
 assert.equal((await save({manualClasses:[manual,manual]})).status,400);
 assert.equal((await save({manualClasses:[{...manual,block:'Z'}]})).status,400);
 assert.equal((await save({manualClasses:[{...manual,name:'  '}]})).status,400);
 const schoolCourse={id:'demo-A',externalId:'demo-A',name:'English 10',section:'A',url:'https://classroom.google.com/'};
 replaceAcademicSnapshot(db,'demo-user','classroom',{courses:[schoolCourse],assignments:[]});
 replaceAcademicSnapshot(db,'demo-user','canvas',{courses:[],assignments:[]});
 const courses=async who=>(await (await call('/api/site/v1/courses',{who,headers:{'X-CSRF-Token':who?.csrf??'csrf-demo-user'}})).json()).data;
 const items=await courses();
 assert.equal(items.find(c=>c.id==='demo-A').name,'Writing');
 assert.equal(items.find(c=>c.id===manual.id).room,'101');
 assert.equal(db.prepare("SELECT name FROM courses WHERE user_id='demo-user' AND id='demo-A'").get().name,'English 10');
 assert.equal((await courses(session('demo-jamie'))).some(c=>c.name==='Writing'||c.id===manual.id),false);
 assert.equal((await save({courseNames:{'demo-A':''},manualClasses:[]})).status,200);
 assert.deepEqual((await courses()).map(c=>c.name),['English 10']);
});
