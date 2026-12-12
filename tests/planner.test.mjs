import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,getConfig,getExceptions} from '../server/db.mjs';
import {seedReferenceCalendar,seedPlannerCalendar} from '../server/seed-calendar.mjs';
import {plannerConfig,plannerExceptions,plannerAnnouncements} from '../server/planner-2026-27.mjs';
import {exception as validateException} from '../server/validation.mjs';
import {daySchedule} from '../public/core/schedule.js';

const indexed=()=>Object.fromEntries(plannerExceptions.map(item=>[item.date,item]));

test('every transcribed planner exception is unique and passes schedule validation',()=>{
 const dates=plannerExceptions.map(item=>item.date);
 assert.equal(new Set(dates).size,dates.length);
 for(const item of plannerExceptions)assert.doesNotThrow(()=>validateException(item),item.date);
});

test('planner seed publishes the verified school year once and supersedes review warnings',()=>{
 const db=openDatabase(':memory:');try{
  seedReferenceCalendar(db);
  assert.equal(seedPlannerCalendar(db),true);
  assert.equal(seedPlannerCalendar(db),false);
  assert.deepEqual(getConfig(db),plannerConfig);
  assert.equal(Object.keys(getExceptions(db)).length,plannerExceptions.length);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM announcements WHERE id LIKE 'planner-%'").get().n,plannerAnnouncements.length);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM announcements WHERE id LIKE 'reference-early-%'").get().n,0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM feed_candidates WHERE status!='approved'").get().n,0);
 }finally{db.close();}
});

test('planner closures pause the cycle and the January reset resumes at Day 1',()=>{
 const exceptions=indexed();
 const expected={
  '2026-09-14':0,
  '2026-09-22':5,
  '2026-11-30':1,
  '2027-01-04':2,
  '2027-01-20':0,
  '2027-02-16':2,
  '2027-03-22':2,
  '2027-05-17':5,
  '2027-05-24':3
 };
 for(const [date,index] of Object.entries(expected))assert.equal(daySchedule(date,plannerConfig,exceptions).rotationIndex,index,date);
 for(const date of ['2026-09-21','2026-11-26','2027-01-18','2027-03-15','2027-05-31'])assert.equal(daySchedule(date,plannerConfig,exceptions).open,false,date);
});

test('planner grade groups get their exact regular lunch windows',()=>{
 const monday9=daySchedule('2026-09-14',plannerConfig,{}, {grade:'9'}).slots.find(slot=>slot.type==='lunch');
 const monday12=daySchedule('2026-09-14',plannerConfig,{}, {grade:'12'}).slots.find(slot=>slot.type==='lunch');
 const wednesday9=daySchedule('2026-09-16',plannerConfig,{}, {grade:'9'}).slots.find(slot=>slot.type==='lunch');
 const wednesday12=daySchedule('2026-09-16',plannerConfig,{}, {grade:'12'}).slots.find(slot=>slot.type==='lunch');
 assert.deepEqual([monday9.start,monday9.end],['13:05','13:30']);
 assert.deepEqual([monday12.start,monday12.end],['11:55','12:20']);
 assert.deepEqual([wednesday9.start,wednesday9.end],['13:00','13:30']);
 assert.deepEqual([wednesday12.start,wednesday12.end],['12:00','12:30']);
});

test('planner import includes the audited special days and dated student events',()=>{
 const exceptions=indexed();
 assert.deepEqual(exceptions['2026-10-16'].omittedBlocks,['C']);
 for(const grade of ['9','12']){const day=daySchedule('2026-10-16',plannerConfig,exceptions,{grade});assert.deepEqual(day.blocks,['F','G','A','B']);assert.ok(!day.slots.some(slot=>slot.block==='C'));}
 assert.equal(daySchedule('2026-10-19',plannerConfig,exceptions).rotationIndex,2);
 assert.equal(exceptions['2026-10-30'].label,'Upper School Arts Assembly');
 assert.equal(exceptions['2026-10-30'].variants.variant1[0].start,'08:10');
 assert.equal(exceptions['2026-10-30'].variants.variant1.at(-1).end,'14:10');
 for(const date of ['2026-11-02','2026-11-09'])assert.ok(exceptions[date].variants.variant1.some(slot=>slot.label==='Advisory'),date);
 const ids=new Set(plannerAnnouncements.map(item=>item.id));
 for(const id of ['planner-2026-09-15-picture-day','planner-2026-10-16-homecoming','planner-2026-11-19-south-musical','planner-2027-ap-exams','planner-2027-05-17-senior-events','planner-2027-06-08-junior-prom'])assert.ok(ids.has(id),id);
 assert.equal(plannerAnnouncements.length,53);
});

test('November 12 follows the film announcement for both lunch groups',()=>{
 const exceptions=indexed();
 for(const grade of ['9','12']){
  const slots=daySchedule('2026-11-12',plannerConfig,exceptions,{grade}).slots;
  assert.deepEqual(slots.slice(0,4).map(({label,start,end})=>[label,start,end]),[
   ['Attendance in the auditorium · swipe in at kiosk','08:30','08:35'],
   ['North Trust Film in the auditorium and overflow spaces','08:35','10:35'],
   ['Debrief in Advisories','10:40','10:55'],
   ['E','11:05','11:55']
  ]);
  assert.deepEqual(slots.filter(slot=>slot.block).map(slot=>slot.block),['E','F','G']);
 }
});

test('planner v4 upgrades an existing first-pass import',()=>{
 const db=openDatabase(':memory:');try{
  db.prepare('INSERT INTO settings VALUES(?,?)').run('planner-calendar-2026-27-v1','imported');
  assert.equal(seedPlannerCalendar(db),true);
  assert.equal(db.prepare("SELECT value FROM settings WHERE key='planner-calendar-2026-27-v4'").get().value,'imported');
  assert.ok(db.prepare("SELECT id FROM announcements WHERE id='planner-2027-06-08-junior-prom'").get());
 }finally{db.close();}
});

test('planner v3 patches only October 16 on an existing v2 database',()=>{
 const db=openDatabase(':memory:');try{
  const custom={date:'2026-10-30',label:'Operator correction',kind:'special',slots:[]};
  db.prepare('INSERT INTO settings VALUES(?,?)').run('planner-calendar-2026-27-v2','imported');
  db.prepare('INSERT INTO exceptions VALUES(?,?,?)').run(custom.date,JSON.stringify(custom),1);
  assert.equal(seedPlannerCalendar(db),true);
  assert.deepEqual(getExceptions(db)['2026-10-16'].omittedBlocks,['C']);
  assert.equal(getExceptions(db)['2026-10-30'].label,'Operator correction');
  assert.equal(seedPlannerCalendar(db),false);
 }finally{db.close();}
});

test('planner v4 replaces only the original November 12 entry',()=>{
 const db=openDatabase(':memory:');try{
  const corrected=plannerExceptions.find(item=>item.date==='2026-11-12');
  const old=structuredClone(corrected);
  old.label='North Film Trust · adjusted schedule';
  for(const key of ['variant1','variant2'])old.variants[key].splice(0,3,
   {label:'Advisory',start:'07:45',end:'08:00',type:'advisory'},
   {label:'North Film Trust',start:'08:00',end:'11:00',type:'assembly'});
  const custom={date:'2026-10-30',label:'Operator correction',kind:'special',slots:[]};
  db.prepare('INSERT INTO settings VALUES(?,?)').run('planner-calendar-2026-27-v3','imported');
  db.prepare('INSERT INTO exceptions VALUES(?,?,?)').run(old.date,JSON.stringify(validateException(old)),1);
  db.prepare('INSERT INTO exceptions VALUES(?,?,?)').run(custom.date,JSON.stringify(custom),1);
  assert.equal(seedPlannerCalendar(db),true);
  assert.deepEqual(getExceptions(db)[old.date],validateException(corrected));
  assert.deepEqual(getExceptions(db)[custom.date],custom);
  assert.equal(seedPlannerCalendar(db),false);
  db.prepare('DELETE FROM settings WHERE key=?').run('planner-calendar-2026-27-v4');
  const customFilm={...custom,date:old.date};
  db.prepare('UPDATE exceptions SET value=? WHERE date=?').run(JSON.stringify(customFilm),old.date);
  assert.equal(seedPlannerCalendar(db),true);
  assert.deepEqual(getExceptions(db)[old.date],customFilm);
 }finally{db.close();}
});
