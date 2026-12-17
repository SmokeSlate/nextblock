import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,defaultSettings,cleanExpired} from '../server/db.mjs';
import {createDiagnostics,scrubDiagnostic,diagnosticRoute} from '../server/diagnostics.mjs';

test('diagnostics scrub personal data, secrets and URL query strings',()=>{
 const input='student@north.example failed https://wc.smke.gg/api/x?token=abc Bearer abcdefghijklmnopqrstuvwxyz123456';
 const clean=scrubDiagnostic(input);
 assert.doesNotMatch(clean,/student@|token=|abcdefghijklmnopqrstuvwxyz/);
 assert.match(clean,/\[email\]/);assert.match(clean,/https:\/\/wc\.smke\.gg\/api\/x/);
});

test('diagnostic routes hide feed secrets and learning-system identifiers',()=>{
 assert.equal(diagnosticRoute('/calendar/super-secret-token/all.ics'),'/calendar/[secret]/[category].ics');
 assert.equal(diagnosticRoute('/api/assignments/course-123/work-456/completion'),'/api/assignments/[course]/[assignment]/completion');
 assert.equal(diagnosticRoute('/api/courses/classroom-123/disposition'),'/api/courses/[course]/disposition');
});

test('repeated failures deduplicate without storing a raw user id',()=>{
 const db=openDatabase(':memory:'),lines=[],diagnostics=createDiagnostics(db,{clock:()=>1000,output:{log:value=>lines.push(value),warn:value=>lines.push(value),error:value=>lines.push(value)}});
 try{
  const error=Object.assign(new Error('Sync failed for student@example.org at https://wc.smke.gg/x?key=secret'),{stack:'Error: failed\n at https://wc.smke.gg/app.js?token=private:20:1'});
  const first=diagnostics.recordServerError(error,{route:'/bridge/v1/cycle',requestId:'11111111-1111-4111-8111-111111111111'},'real-user-id');
  const second=diagnostics.recordServerError(error,{route:'/bridge/v1/cycle',requestId:'22222222-2222-4222-8222-222222222222'},'real-user-id');
  assert.equal(first,second);const row=db.prepare('SELECT * FROM bug_reports').get();assert.equal(row.occurrences,2);assert.equal(row.actor_hash.length,16);assert.notEqual(row.actor_hash,'real-user-id');assert.doesNotMatch(JSON.stringify(row),/student@example|token=private|real-user-id/);
  assert.equal(JSON.parse(lines[0]).event,'bug_report');
 }finally{db.close();}
});

test('the same bridge failure stays attributable to each affected account',()=>{
 const db=openDatabase(':memory:'),diagnostics=createDiagnostics(db,{clock:()=>1000,output:{log:()=>{},warn:()=>{},error:()=>{}}});
 try{
  const first=diagnostics.recordBridgeError('student-one',{message:'Trigger heartbeat stopped',category:'stale',retryable:false,failureCount:1});
  const second=diagnostics.recordBridgeError('student-two',{message:'Trigger heartbeat stopped',category:'stale',retryable:false,failureCount:1});
  assert.notEqual(first,second);
  assert.equal(diagnostics.forActor('student-one').length,1);
  assert.equal(diagnostics.forActor('student-two').length,1);
 }finally{db.close();}
});

test('resolved reports expire after 30 days while current open reports remain',()=>{
 const db=openDatabase(':memory:');try{
  db.prepare("INSERT INTO bug_reports VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run('resolved','r','server','error','x','','{}','',1,1,1,'resolved',1,null);
  db.prepare("INSERT INTO bug_reports VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run('open','o','browser','error','x','','{}','',Date.now(),Date.now(),1,'open',null,null);
  cleanExpired(db);assert.equal(db.prepare("SELECT id FROM bug_reports WHERE id='resolved'").get(),undefined);assert.equal(db.prepare("SELECT id FROM bug_reports WHERE id='open'").get().id,'open');
 }finally{db.close();}
});

test('automatic bug reports are enabled by default',()=>assert.equal(defaultSettings().automaticBugReports,true));
