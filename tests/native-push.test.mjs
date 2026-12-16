import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {createNativePush,createProviders,payload,validWnsChannel} from '../server/native-push.mjs';
const now=Date.parse('2026-09-08T12:00:00Z');
const input={installationId:'12345678-1234-4234-8234-123456789abc',provider:'fcm',token:'token_abcdefghijklmnopqrstuvwxyz'};
function fixture(t,send){
 const db=openDatabase(':memory:');seedDemo(db);t.after(()=>db.close());
 db.prepare("INSERT INTO oauth_grants VALUES('grant','demo-user','wickcentral-native','api',?,NULL)").run(now);
 db.prepare("INSERT INTO oauth_refresh_tokens VALUES('refresh','grant',?,NULL)").run(now+86400000);
 return {db,service:createNativePush(db,{}, {providers:{fcm:send},clock:()=>now,logger:{warn(){}}})};
}
test('native delivery honors preferences and dedupes concurrent ticks, rotation and toggles',async t=>{
 const sent=[];const {db,service}=fixture(t,async(row,key)=>{sent.push(key);return 'sent';});
 service.register('demo-user','grant',input);
 db.prepare('INSERT OR REPLACE INTO notification_preferences(user_id,assignments,announcements,lunch,updated_at) VALUES(?,?,?,?,?)').run('demo-user',1,0,1,now);
 assert.equal(await service.tick(),0);
 db.prepare('UPDATE notification_preferences SET announcements=1 WHERE user_id=?').run('demo-user');
 await Promise.all([service.tick(),service.tick()]);
 assert.equal(sent.length,1);assert.match(sent[0],/^announcement:/);
 service.register('demo-user','grant',{...input,token:input.token+'2'});
 assert.equal(await service.tick(),0);
 service.unregister('demo-user','grant',input);
 service.register('demo-user','grant',input);
 assert.equal(await service.tick(),0);
 db.prepare("UPDATE oauth_grants SET revoked_at=? WHERE id='grant'").run(now);
 assert.equal(await service.tick(),0);
});
test('native registration validates owning grant and provider',t=>{
 const {service}=fixture(t,async()=> 'sent');
 assert.throws(()=>service.register('demo-jamie','grant',input),/sign-in/);
 assert.throws(()=>service.register('demo-user','grant',{...input,token:'short'}),/Invalid/);
 assert.throws(()=>service.register('demo-user','grant',{...input,provider:'wns',token:'https://localhost/'}),/Invalid/);
 assert.throws(()=>service.register('demo-user','grant',{...input,provider:'apns',token:'a'.repeat(64)}),/not configured/);
});
test('unknown transport outcome is not retried',async t=>{
 let count=0;const {db,service}=fixture(t,async()=>{count++;throw Error('unknown');});
 service.register('demo-user','grant',input);
 await service.tick();await service.tick();
 assert.equal(count,1);assert.equal(db.prepare('SELECT state FROM native_push_deliveries').get().state,'uncertain');
});
test('invalid token is disabled',async t=>{
 const {db,service}=fixture(t,async()=> 'invalid');
 service.register('demo-user','grant',input);await service.tick();
 assert.deepEqual({...db.prepare('SELECT enabled,token FROM native_push_devices').get()},{enabled:0,token:null});
});
test('generic stable payload and WNS allowlist',()=>{
 for(const p of ['apns','apns-sandbox','fcm','wns']){
  const s=JSON.stringify(payload(p,'announcement:private-id'));
  assert.match(s,/school alert/);assert.doesNotMatch(s,/private-id/);
  assert.equal(s,JSON.stringify(payload(p,'announcement:private-id')));
 }
 assert.equal(validWnsChannel('https://dm3p.notify.windows.com/?token=abc'),true);
 for(const u of ['http://dm3p.notify.windows.com/','https://notify.windows.com.evil.test/','https://a.notify.windows.com:444/','https://user@a.notify.windows.com/'])assert.equal(validWnsChannel(u),false);
});

test('disabled providers never accept devices and APNs requires a matching app topic',async t=>{
 const {db}=fixture(t,async()=> 'sent');
 const disabled=createNativePush(db,{}, {clock:()=>now});
 assert.throws(()=>disabled.register('demo-user','grant',input),/not configured/);
 assert.equal(await disabled.tick(),0);
 assert.equal(db.prepare('SELECT count(*) AS n FROM native_push_devices').get().n,0);
 const apns={teamId:'team',keyId:'key',privateKey:'placeholder'};
 assert.deepEqual(Object.keys(createProviders({apns})),[]);
 assert.deepEqual(Object.keys(createProviders({apns:{...apns,topic:'org.example.app'}})),['apns','apns-sandbox']);
});
