import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {detectAppsScriptHealth,appsScriptHealthSummary} from '../server/apps-script-health.mjs';

const NOW=Date.parse('2026-10-07T18:00:00Z');

function fixture(t){
 const db=openDatabase(':memory:');seedDemo(db);t.after(()=>db.close());
 return db;
}

test('a paired connection without a first cycle becomes silent once and recovers on success',t=>{
 const db=fixture(t),events=[],resolved=[];
 db.prepare(`INSERT INTO apps_script_connections(user_id,email,last_seen,last_success,revoked_at,paired_at,health_state,health_changed_at)
  VALUES(?,?,?,NULL,NULL,?,'verifying',?)`).run('demo-jamie','demo-jamie@example.invalid',NOW-6*60000,NOW-6*60000,NOW-6*60000);
 const diagnostics={
  recordBridgeHealth:(userId,state,context)=>events.push({userId,state,context}),
  resolveBridgeHealth:userId=>resolved.push(userId),
  log:()=>{}
 };
 assert.deepEqual(detectAppsScriptHealth(db,diagnostics,{now:NOW}),[{userId:'demo-jamie',from:'verifying',to:'silent'}]);
 assert.equal(db.prepare("SELECT health_state FROM apps_script_connections WHERE user_id='demo-jamie'").get().health_state,'silent');
 assert.equal(events.length,1);assert.equal(events[0].state,'silent');
 assert.deepEqual(detectAppsScriptHealth(db,diagnostics,{now:NOW+60000}),[]);assert.equal(events.length,1);
 db.prepare("UPDATE apps_script_connections SET last_seen=?,last_success=? WHERE user_id='demo-jamie'").run(NOW+2*60000,NOW+2*60000);
 assert.deepEqual(detectAppsScriptHealth(db,diagnostics,{now:NOW+2*60000}),[{userId:'demo-jamie',from:'silent',to:'healthy'}]);
 assert.deepEqual(resolved,['demo-jamie']);
});

test('a healthy connection with no signed heartbeat becomes stale and appears in the admin summary',t=>{
 const db=fixture(t),events=[];
 db.prepare(`INSERT INTO apps_script_connections(user_id,email,last_seen,last_success,revoked_at,paired_at,health_state,health_changed_at)
  VALUES(?,?,?,?,NULL,?,'healthy',?)`).run('demo-jamie','demo-jamie@example.invalid',NOW-16*60000,NOW-16*60000,NOW-60*60000,NOW-16*60000);
 const diagnostics={recordBridgeHealth:(userId,state)=>events.push({userId,state}),resolveBridgeHealth:()=>{},log:()=>{}};
 detectAppsScriptHealth(db,diagnostics,{now:NOW});
 assert.equal(events[0].state,'stale');
 assert.deepEqual(appsScriptHealthSummary(db),{total:1,healthy:0,verifying:0,error:0,silent:0,stale:1,revoked:0,attention:1});
});
