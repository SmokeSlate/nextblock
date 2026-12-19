import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,NOW,ID,prefs} from './automation-fixture.mjs';
import {profile,saveProfile} from '../server/automation/store.mjs';
import {desiredEvents,reconcileLocal,calendarIcs,fold} from '../server/automation/calendar.mjs';
import {createAutomationWorker} from '../server/automation/engine.mjs';
import {replaceAcademicSnapshot,setCourseDisposition} from '../server/academic-store.mjs';
import {readiness} from '../server/automation/validation.mjs';

import {getConfig,getExceptions} from '../server/db.mjs';
import {daySchedule} from '../public/core/schedule.js';

test('calendar publication refuses unverified setup',t=>{const{db,env}=fixture(t);prefs(db,env,{scheduleConfirmed:false});assert.throws(()=>desiredEvents(db,env,ID,{now:NOW}),/Confirm/);prefs(db,env,{scheduleConfirmed:true});const config=getConfig(db);config.verified=false;db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(config));assert.throws(()=>desiredEvents(db,env,ID,{now:NOW}),/administrator/);});

test('calendar profile ignores removed mailbox credentials and bus choices',t=>{const{db,env}=fixture(t),stored=profile(db,env,ID);saveProfile(db,env,ID,{prefs:{...stored.prefs,imapEnabled:true,automatic:true,trips:[{id:'old-bus'}]},secrets:{appPassword:'old-password',feedToken:'keep-feed'}});const current=profile(db,env,ID);assert.equal('imapEnabled' in current.prefs,false);assert.equal('automatic' in current.prefs,false);assert.equal('trips' in current.prefs,false);assert.equal('appPassword' in current.secrets,false);assert.equal(current.secrets.feedToken,'keep-feed');});

test('calendar generation contains classes, lunch and assignments but no bus events',t=>{const{db,env}=fixture(t),events=desiredEvents(db,env,ID,{now:NOW,days:7}).events;assert.ok(events.some(event=>event.category==='class'));assert.ok(events.some(event=>event.category==='lunch'));assert.ok(events.some(event=>event.category==='assignment'));assert.equal(events.some(event=>event.category==='bus'),false);});

test('calendar ledger is idempotent and category feeds stay separate',t=>{const{db,env}=fixture(t);reconcileLocal(db,env,ID,{now:NOW,days:2});assert.equal(reconcileLocal(db,env,ID,{now:NOW+1000,days:2}).changed,0);const lunch=calendarIcs(db,env,ID,'lunch',{now:NOW});assert.match(lunch,/BEGIN:VCALENDAR/);assert.doesNotMatch(lunch,/CATEGORIES:CLASS/);assert.throws(()=>calendarIcs(db,env,ID,'bus',{now:NOW}),/not found/);for(const line of fold('DESCRIPTION:'+('🍎'.repeat(100))).split('\r\n'))assert.ok(Buffer.byteLength(line)<=74);});

test('calendar worker only reconciles local calendar state',async t=>{const{db,env}=fixture(t),worker=createAutomationWorker(db,env);await worker.tick();assert.equal(profile(db,env,ID).status.calendar.ok,true);assert.ok(db.prepare('SELECT COUNT(*) n FROM auto_events').get().n>0);assert.equal(worker.busy,false);await worker.stop();});

test('calendar checks manual blocks against other manual and linked classes',()=>{
 const check=(courseBlocks,manual)=>readiness({verified:true},{
  lunchVariant:'early',courseBlocks,manualClasses:manual.map(block=>({block})),
 },{scheduleConfirmed:true},Object.keys(courseBlocks).map(id=>({id})));
 assert.deepEqual(check({math:'A'},['B','','']),[]);
 assert.match(check({math:'A'},['A']).join(),/multiple courses/);
 assert.match(check({},['B','B']).join(),/multiple courses/);
});

test('imports reserve manual blocks and calendar publication only counts visible courses',t=>{
 const {db,env}=fixture(t);
 const settings=JSON.parse(db.prepare('SELECT settings FROM users WHERE id=?').get(ID).settings);
 const save=()=>db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(settings),ID);
 settings.manualClasses=[{id:'manual:studio',name:'Art studio',block:'A',room:''}];
 settings.courseBlocks={};
 settings.blockNames={};
 save();
 replaceAcademicSnapshot(db,ID,'classroom',{courses:[{id:'new',name:'English',section:'Block A',url:'',externalId:'new'}]},{now:NOW});
 assert.equal(JSON.parse(db.prepare('SELECT settings FROM users WHERE id=?').get(ID).settings).courseBlocks.new,undefined);
 const publish=()=>desiredEvents(db,env,ID,{now:NOW,days:8});
 assert.ok(publish().events.some(event=>event.body.summary.includes('Art studio')));
 settings.courseBlocks={new:'A'};
 save();
 assert.throws(publish,/multiple courses/);
 setCourseDisposition(db,ID,'new','hidden');
 assert.ok(publish().events.some(event=>event.body.summary.includes('Art studio')));
 setCourseDisposition(db,ID,'new','visible');
 assert.throws(publish,/multiple courses/);
});

test('assignment calendar deadlines use the course name independently of the schedule label',t=>{
 const {db,env}=fixture(t);
 const settings=JSON.parse(db.prepare('SELECT settings FROM users WHERE id=?').get(ID).settings);
 settings.blockNames.B='Science';
 for(const name of ['Chem lab','']){
  settings.courseNames=name?{'demo-B':name}:{};
  db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(settings),ID);
  const event=desiredEvents(db,env,ID,{now:NOW,days:7}).events.find(e=>e.uid==='assignment:demo-B:1');
  const expected=name||'Honors Chemistry';
  assert.equal(event.body.description.split('\n')[1],expected);
  reconcileLocal(db,env,ID,{now:NOW,days:7});
  const feed=calendarIcs(db,env,ID,'assignment',{now:NOW}).replaceAll('\r\n ','');
  assert.ok(feed.includes(expected));
  if(!name)assert.ok(!feed.includes('Chem lab'));
 }
});
test('combined Study Hall and lunch appears in the lunch feed with its menu',t=>{
 const {db,env}=fixture(t),date='2026-09-08';
 const {settings:raw}=db.prepare('SELECT settings FROM users WHERE id=?').get(ID);
 const settings=JSON.parse(raw);
 settings.lunchOrderDays={[date]:'eat_then_meet'};
 const day=daySchedule(date,getConfig(db),getExceptions(db),settings);
 settings.blockNames[day.blocks[3]]='Study Hall';
 db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(settings),ID);
 const event=desiredEvents(db,env,ID,{now:NOW}).events.find(event=>event.date===date&&event.body.summary==='Free');
 assert.equal(event.category,'lunch');
 assert.match(event.body.description,/Lemon herb chicken/);
 reconcileLocal(db,env,ID,{now:NOW});
 assert.match(calendarIcs(db,env,ID,'lunch',{now:NOW}),/SUMMARY:Free/);
});

test('date-only assignments stay all-day in the mirror and subscribed calendar',t=>{
 const {db,env}=fixture(t);
 const setDue=db.prepare("UPDATE assignments SET due_at=? WHERE user_id=? AND course_id='demo-B' AND id='1'");
 setDue.run('2026-09-08',ID);
 const sync=()=>reconcileLocal(db,env,ID,{now:NOW,days:7});
 const read=()=>db.prepare("SELECT * FROM auto_events WHERE user_id=? AND uid='assignment:demo-B:1'").get(ID);
 sync();
 const row=read(),body=JSON.parse(row.body);
 assert.equal(row.date,'2026-09-08');
 assert.deepEqual(body.start,{date:'2026-09-08'});
 assert.deepEqual(body.end,{date:'2026-09-09'});
 assert.equal(body.transparency,'transparent');
 assert.match(calendarIcs(db,env,ID,'assignment',{now:NOW}),/DTSTART;VALUE=DATE:20260908\r\nDTEND;VALUE=DATE:20260909/);
 assert.equal(sync().changed,0);
 setDue.run('2026-09-08T01:00:00Z',ID);
 sync();
 const updated=read();
 assert.equal(updated.date,'2026-09-07');
 assert.equal(updated.google_id,row.google_id);
 assert.equal(updated.sequence,row.sequence+1);
 assert.match(calendarIcs(db,env,ID,'assignment',{now:NOW}),/DTSTART:20260908T010000Z\r\nDTEND:20260908T010100Z/);
});

test('assignment opt-out hides details in both feeds even before the next worker run',t=>{
 const {db,env}=fixture(t);
 reconcileLocal(db,env,ID,{now:NOW,days:7});
 const feed=category=>calendarIcs(db,env,ID,category,{now:NOW});
 assert.match(feed('assignment'),/SUMMARY:Due:/);
 prefs(db,env,{includeAssignments:false});
 for(const category of ['all','assignment'])assert.equal(feed(category).includes('SUMMARY:Due:'),false);
 reconcileLocal(db,env,ID,{now:NOW,days:7});
 assert.equal(feed('assignment').includes('SUMMARY:Due:'),false);
 assert.match(feed('all'),/CATEGORIES:CLASS/);
 prefs(db,env,{includeAssignments:true});
 const cancelled=feed('assignment');
 assert.match(cancelled,/STATUS:CANCELLED/);
 assert.doesNotMatch(cancelled,/SUMMARY:Due:|DESCRIPTION:.+/);
 reconcileLocal(db,env,ID,{now:NOW,days:7});
 assert.match(feed('assignment'),/SUMMARY:Due:/);
});
