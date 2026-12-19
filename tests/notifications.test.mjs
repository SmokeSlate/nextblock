import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {createNotificationService} from '../server/notifications.mjs';
import {saveTask} from '../server/tasks.mjs';
import {environment} from '../server/config.mjs';
import {randomBytes} from 'node:crypto';
import webpush from 'web-push';

const NOW=Date.parse('2026-09-08T12:00:00Z');
const env={origin:'https://wick.example',pushPublicKey:'public-key',pushPrivateKey:'private-key',pushSubject:'https://wick.example'};
const subscription=(endpoint='https://fcm.googleapis.com/fcm/send/device-1')=>({endpoint,expirationTime:null,keys:{p256dh:'A'.repeat(87),auth:'B'.repeat(22)}});

function fixture(t,{send=async()=>{},now=NOW}={}){
 const db=openDatabase(':memory:');seedDemo(db);t.after(()=>db.close());
 return {db,service:createNotificationService(db,env,{send,clock:()=>now})};
}

test('notification subscriptions are private, device-scoped, and validated',async t=>{
 const {db,service}=fixture(t);
 assert.deepEqual(service.view('demo-user'),{available:true,publicKey:'public-key',deviceCount:0,preferences:{assignments:true,announcements:true,lunch:true}});
 await service.subscribe('demo-user',subscription());
 assert.equal(service.view('demo-user').deviceCount,1);
 assert.equal(db.prepare('SELECT endpoint FROM push_subscriptions').get().endpoint,'https://fcm.googleapis.com/fcm/send/device-1');
 await assert.rejects(service.subscribe('demo-user',subscription('http://push.example/insecure')),/HTTPS/);
 await assert.rejects(service.subscribe('demo-user',subscription('https://internal.example/push')),/Unsupported/);
 await assert.rejects(service.subscribe('demo-user',{endpoint:'https://fcm.googleapis.com/fcm/send/bad',keys:{p256dh:'short',auth:'short'}}),/subscription keys/);
 assert.equal(service.unsubscribe('demo-user','https://fcm.googleapis.com/fcm/send/device-1').removed,true);
 assert.equal(service.view('demo-user').deviceCount,0);
});

test('background delivery sends each due assignment and active school alert once per device',async t=>{
 const sent=[];const {db,service}=fixture(t,{send:async(subscription,payload)=>sent.push({subscription,payload})});
 db.prepare("UPDATE users SET settings=json_set(settings,'$.courseNames.demo-B','Chem lab') WHERE id='demo-user'").run();
 db.prepare("UPDATE assignments SET due_at='2026-09-08T18:00:00Z' WHERE user_id='demo-user' AND id='1'").run();
 db.prepare("UPDATE assignments SET due_at='2026-09-08T19:00:00Z',state='TURNED_IN' WHERE user_id='demo-user' AND id='2'").run();
 await service.subscribe('demo-user',subscription());
 assert.equal(await service.tick(),2);
 assert.deepEqual(sent.map(item=>item.payload.kind).sort(),['announcement','assignment']);
 const assignment=sent.find(item=>item.payload.kind==='assignment').payload;
 assert.match(assignment.body,/Chem lab/);
 assert.ok(assignment.body.includes(' · '));assert.ok(assignment.body.length<=180);
 assert.equal(assignment.url,'/#planner');
 assert.equal(await service.tick(),0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM notification_deliveries').get().n,2);
});

test('preferences suppress categories and expired endpoints are removed',async t=>{
 const expired=Object.assign(new Error('gone'),{statusCode:410});
 const {db,service}=fixture(t,{send:async()=>{throw expired;}});
 db.prepare("UPDATE assignments SET due_at='2026-09-08T18:00:00Z' WHERE user_id='demo-user' AND id='1'").run();
 await service.subscribe('demo-user',subscription());
 assert.deepEqual(service.updatePreferences('demo-user',{assignments:false,announcements:true}),{assignments:false,announcements:true,lunch:true});
 assert.equal(await service.tick(),0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM push_subscriptions').get().n,0);
});

test('one morning lunch notification summarizes both published menus',async t=>{
 const sent=[],now=Date.parse('2026-09-08T14:15:00Z');
 const {db,service}=fixture(t,{now,send:async(_subscription,payload)=>sent.push(payload)});
 db.prepare("UPDATE lunch SET items=? WHERE school='north' AND date='2026-09-08'").run(JSON.stringify(['Soup of the Day','Curry Chicken','Basmati Rice','Build Your Own Salad: Greens']));
 await service.subscribe('demo-user',subscription());
 service.updatePreferences('demo-user',{assignments:false,announcements:false,lunch:true});
 assert.equal(await service.tick(),1);
 assert.equal(await service.tick(),0);
 assert.equal(sent[0].kind,'lunch');
 assert.equal(sent[0].title,'Lunch today');
 assert.equal(sent[0].url,'/#lunch');
 assert.match(sent[0].body,/North: Curry Chicken/);
 assert.match(sent[0].body,/South Campus:/);
 assert.ok(sent[0].body.length<=180);
});

test('lunch notification skips school-closed menu markers',async t=>{
 const sent=[],now=Date.parse('2026-09-08T14:15:00Z');
 const {db,service}=fixture(t,{now,send:async(_subscription,payload)=>sent.push(payload)});
 db.prepare("UPDATE lunch SET items=? WHERE school='north' AND date='2026-09-08'").run(JSON.stringify(['SCHOOL CLOSED']));
 db.prepare("DELETE FROM lunch WHERE school='south' AND date='2026-09-08'").run();
 await service.subscribe('demo-user',subscription());
 service.updatePreferences('demo-user',{assignments:false,announcements:false,lunch:true});
 assert.equal(await service.tick(),0);
 assert.equal(sent.length,0);
});

test('due-day personal reminders go once per enabled device without including notes',async t=>{
 const sent=[],{db,service}=fixture(t,{send:async(_subscription,payload)=>sent.push(payload)});
 const due_date='2026-09-08';
 saveTask(db,'demo-user',{title:'Pack shoes',due_date,notes:'Private note',notify:true});
 saveTask(db,'demo-user',{title:'Already done',due_date,notify:true,done:true});
 saveTask(db,'demo-user',{title:'Tomorrow',due_date:'2026-09-09',notify:true});
 saveTask(db,'demo-jamie',{title:'Different account',due_date,notify:true});
 await service.subscribe('demo-user',subscription());
 service.updatePreferences('demo-user',{assignments:false,announcements:false,lunch:false});
 assert.equal(await service.tick(),1);
 assert.equal(await service.tick(),0);
 assert.equal(sent[0].kind,'task');
 assert.equal(sent[0].title,'Pack shoes');
 assert.equal(sent[0].url,'/#reminders');
 assert.doesNotMatch(JSON.stringify(sent[0]),/Private note/);
});

test('test notification reaches every current device without creating a delivery record',async t=>{
 const sent=[];const {db,service}=fixture(t,{send:async(subscription,payload)=>sent.push({subscription,payload})});
 await service.subscribe('demo-user',subscription('https://fcm.googleapis.com/fcm/send/one'));
 await service.subscribe('demo-user',subscription('https://fcm.googleapis.com/fcm/send/two'));
 assert.deepEqual(await service.sendTest('demo-user'),{sent:2,removed:0});
 assert.equal(sent.length,2);assert.ok(sent.every(item=>item.payload.kind==='test'));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM notification_deliveries').get().n,0);
});

test('VAPID configuration requires a complete valid key pair and contact subject',()=>{
 const keys=webpush.generateVAPIDKeys(),base={DEMO_MODE:'false',APP_ORIGIN:'https://wick.example',TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),VAPID_PUBLIC_KEY:keys.publicKey,VAPID_PRIVATE_KEY:keys.privateKey,VAPID_SUBJECT:'https://wick.example/'};
 const configured=environment(base);assert.equal(configured.pushPublicKey,keys.publicKey);assert.equal(configured.pushPrivateKey,keys.privateKey);
 assert.throws(()=>environment({...base,VAPID_PRIVATE_KEY:''}),/both VAPID/);
 assert.throws(()=>environment({...base,VAPID_SUBJECT:'javascript:alert(1)'}),/mailto: address or HTTPS/);
});

test('cutover silences unconfirmed and old-origin devices, logout preserves other confirmed devices',async t=>{
 const {db,service:legacy}=fixture(t),sent=[];
 const current=createNotificationService(db,{...env,origin:'https://nextblock.fyi'},{
  clock:()=>NOW,send:async sub=>sent.push(sub.endpoint)
 });
 const device=name=>subscription('https://fcm.googleapis.com/fcm/send/'+name);
 await legacy.subscribe('demo-user',device('unknown'));
 db.prepare('UPDATE push_subscriptions SET origin=NULL').run();
 await legacy.subscribe('demo-user',device('old'));
 await current.subscribe('demo-user',device('here'));
 await current.subscribe('demo-user',device('other'));
 assert.equal(current.view('demo-user').deviceCount,2);
 assert.equal(current.hasDevice('demo-user',device('unknown').endpoint),false);
 current.unsubscribe('demo-user',device('here').endpoint);
 assert.ok(await current.tick()>0);
 await current.sendTest('demo-user');
 assert.deepEqual([...new Set(sent)],[device('other').endpoint]);
 await current.subscribe('demo-user',device('unknown'));
 assert.equal(current.hasDevice('demo-user',device('unknown').endpoint),true);
});

test('sign-out during a delivery stops the rest of the batch',async t=>{
 let deliveries=0;
 const {db,service}=fixture(t,{send:async sub=>{
  deliveries++;
  service.unsubscribe('demo-user',sub.endpoint);
 }});
 db.prepare("UPDATE assignments SET due_at='2026-09-08T18:00:00Z' WHERE user_id='demo-user' AND id='1'").run();
 await service.subscribe('demo-user',subscription());
 await service.tick();
 assert.equal(deliveries,1);
 assert.equal(service.view('demo-user').deviceCount,0);
 assert.equal(db.prepare('SELECT count(*) n FROM notification_deliveries').get().n,0);
});
test('background delivery reaches devices beyond its first batch',async t=>{
 const reached=new Set(),{service}=fixture(t,{send:async device=>reached.add(device.endpoint)});
 service.updatePreferences('demo-user',{assignments:false,lunch:false});
 for(let index=0;index<501;index++)await service.subscribe('demo-user',subscription('https://fcm.googleapis.com/fcm/send/device-'+index));
 assert.equal(await service.tick(),501);
 assert.equal(reached.size,501);
 assert.equal(await service.tick(),0);
});

test('assignment pushes distinguish a date alone from an explicit midnight UTC deadline',async t=>{
 const sent=[];
 const {db,service}=fixture(t,{send:async(_,payload)=>sent.push(payload.body)});
 await service.subscribe('demo-user',subscription());
 service.updatePreferences('demo-user',{assignments:true,announcements:false,lunch:false});
 const update=db.prepare("UPDATE assignments SET due_at=? WHERE user_id='demo-user' AND id='1'");
 update.run('2026-09-09');
 await service.tick();
 assert.deepEqual(sent,[]);
 update.run('2026-09-09T00:00:00Z');
 assert.equal(await service.tick(),1);
 assert.match(sent[0],/Due today at 8:00 PM/);
});

test('a late 410 cannot unregister the next account on the same device',async t=>{
 const {service}=fixture(t,{send:async()=>{
  await service.subscribe('demo-jamie',subscription());
  throw Object.assign(new Error('gone'),{statusCode:410});
 }});
 await service.subscribe('demo-user',subscription());
 await service.tick();
 assert.equal(service.hasDevice('demo-jamie',subscription().endpoint),true);
});

test('a late test push failure preserves refreshed device keys',async t=>{
 const refreshed=subscription();
 refreshed.keys.auth='C'.repeat(22);
 const {service}=fixture(t,{send:async()=>{
  await service.subscribe('demo-user',refreshed);
  throw Object.assign(new Error('gone'),{statusCode:404});
 }});
 await service.subscribe('demo-user',subscription());
 assert.deepEqual(await service.sendTest('demo-user'),{sent:0,removed:0});
 assert.equal(service.hasDevice('demo-user',refreshed.endpoint),true);
});

test('assignment pushes use an exclusive start and inclusive 24-hour limit across offsets',async t=>{
 const {db,service}=fixture(t);
 await service.subscribe('demo-user',subscription());
 service.updatePreferences('demo-user',{announcements:false,lunch:false});
 const update=db.prepare("UPDATE assignments SET due_at=? WHERE user_id='demo-user' AND id='1'");
 for(const [due,count] of [
  ['2026-09-08T12:00:00Z',0],
  ['2026-09-08T00:00:00.001-12:00',1],
  ['2026-09-10T02:00:00+14:00',1],
  ['2026-09-10T02:00:00.001+14:00',0]
 ]){
  update.run(due);
  assert.equal(await service.tick(),count,due);
 }
});

test('a successful push using old keys does not mark a replacement as notified',async t=>{
 const refreshed=subscription();
 refreshed.keys.auth='D'.repeat(22);
 const keys=[];
 const {db,service}=fixture(t,{send:async device=>{
  keys.push(device.keys.auth);
  if(keys.length===1)await service.subscribe('demo-user',refreshed);
 }});
 await service.subscribe('demo-user',subscription());
 assert.equal(await service.tick(),0);
 assert.equal(db.prepare('SELECT count(*) n FROM notification_deliveries').get().n,0);
 assert.equal(await service.tick(),2);
 assert.deepEqual(keys,[subscription().keys.auth,refreshed.keys.auth,refreshed.keys.auth]);
});
