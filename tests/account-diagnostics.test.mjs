import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {runAccountDiagnostic} from '../server/account-diagnostics.mjs';
import {createApp} from '../server/app.mjs';
import {hash} from '../server/security.mjs';

const NOW=Date.parse('2026-10-07T16:00:00Z');
const env=()=>({demo:false,beta:false,secure:false,key:randomBytes(32),origin:'http://localhost:0',domains:['example.invalid'],admins:['student@example.invalid'],verifiedStudents:[],appsScriptUrl:'https://script.google.com/macros/s/example/exec',appsScriptSecret:'s'.repeat(48),schoolFeed:'',lunchFeed:''});

function connectedFixture(t){
 const db=openDatabase(':memory:');seedDemo(db);t.after(()=>db.close());
 db.prepare("UPDATE users SET google_sub='apps-script:'||email,last_sync=?,sync_error=NULL,account_status='active' WHERE id='demo-jamie'").run(NOW-60000);
 db.prepare('INSERT INTO apps_script_connections(user_id,email,last_seen,last_success,revoked_at) VALUES(?,?,?,?,NULL)').run('demo-jamie','demo-jamie@example.invalid',NOW-60000,NOW-60000);
 return {db,config:env()};
}

test('healthy account diagnostics pass without exposing course or assignment content',t=>{
 const {db,config}=connectedFixture(t),report=runAccountDiagnostic(db,config,'demo-jamie',{now:NOW});
 assert.equal(report.summary.status,'pass');
 assert.equal(report.evidence.bridge.connected,true);
 assert.equal(report.evidence.classroom.courses,3);
 assert.ok(report.checks.every(item=>item.status==='pass'));
 assert.ok(report.checks.every(item=>!item.action));
 assert.doesNotMatch(JSON.stringify(report),/English Literature|Honors Chemistry|private|token/i);
});

test('stale Classroom sync with no later bridge report is not masked by a fresh shared or Canvas timestamp',t=>{
 const {db,config}=connectedFixture(t);db.prepare("UPDATE users SET last_sync=? WHERE id='demo-jamie'").run(NOW);db.prepare("UPDATE apps_script_connections SET last_success=?,last_seen=? WHERE user_id='demo-jamie'").run(NOW-60*60000,NOW-60*60000);
 const report=runAccountDiagnostic(db,config,'demo-jamie',{now:NOW}),google=report.checks.find(item=>item.id==='google-start');
 assert.equal(report.summary.status,'fail');
 assert.equal(google.status,'unknown');
 assert.match(google.detail,/No signed sync cycle or error report/);
 assert.match(google.action,/Repair Google sync/);
});

test('authorization reports give the administrator a concrete student repair action',t=>{
 const {db,config}=connectedFixture(t);db.prepare("UPDATE users SET sync_error=? WHERE id='demo-jamie'").run('Google Classroom permission expired or was denied.');db.prepare("UPDATE apps_script_connections SET last_success=? WHERE user_id='demo-jamie'").run(NOW-60*60000);
 const report=runAccountDiagnostic(db,config,'demo-jamie',{now:NOW,bridgeReports:[{source:'apps-script',last_seen:NOW-1000,occurrences:2,context:{category:'authorization',retryable:false,runtimeVersion:'1.4.0'}}]}),google=report.checks.find(item=>item.id==='google-start');
 assert.equal(google.status,'fail');
 assert.match(google.detail,/expired or denied/);
 assert.match(report.summary.nextAction,/Repair Google sync/);
 assert.deepEqual(report.evidence.reports[0],{category:'authorization',retryable:false,runtimeVersion:'1.4.0',occurrences:2,lastSeen:NOW-1000});
});

test('a silent first cycle is detected without pretending Google returned an error',t=>{
 const {db,config}=connectedFixture(t);db.prepare("UPDATE apps_script_connections SET last_success=NULL,paired_at=?,last_seen=?,health_state='silent',health_changed_at=? WHERE user_id='demo-jamie'").run(NOW-10*60000,NOW-10*60000,NOW-5*60000);
 const report=runAccountDiagnostic(db,config,'demo-jamie',{now:NOW}),google=report.checks.find(item=>item.id==='google-start');
 assert.equal(google.status,'fail');assert.match(google.detail,/no first verified Classroom cycle/i);assert.equal(report.evidence.bridge.state,'silent');
});

test('the account diagnostic endpoint is admin-only and records the run',async t=>{
 const db=openDatabase(':memory:');seedDemo(db);const config=env(),server=createApp(db,config);server.listen(0,'127.0.0.1');await once(server,'listening');config.origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
 const session=id=>{const raw='diagnostic-'+id,csrf='csrf-'+id;db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(raw),id,csrf,Date.now()+3600000);return {cookie:'wickcentral_session='+raw,csrf};},admin=session('demo-user'),student=session('demo-jamie');
 const call=(who)=>fetch(config.origin+'/api/admin/students/demo-jamie/diagnostics',{method:'POST',headers:{Cookie:who.cookie,Origin:config.origin,'X-CSRF-Token':who.csrf,'Content-Type':'application/json'},body:'{}'});
 assert.equal((await call(student)).status,403);
 const response=await call(admin),body=await response.json();assert.equal(response.status,200,JSON.stringify(body));assert.equal(body.account.id,'demo-jamie');
 assert.equal(db.prepare("SELECT COUNT(*) n FROM audit WHERE action='student.diagnostics'").get().n,1);
});
