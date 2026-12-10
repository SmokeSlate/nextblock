import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openDatabase} from '../server/db.mjs';
import {parseSouthWeek,fetchSouthLunch,fetchSouthLunchHistory,replaceLunchRange,syncSouthLunch,backfillSouthLunch} from '../server/lunch.mjs';

const payload={days:[
 {date:'2026-09-08',menu_items:[{text:'Main Entrees',is_section_title:true,is_station_header:true},{food:{name:'Chicken Sandwich'}},{food:{name:'Smash Burgers'}},{food:{name:'Chicken Sandwich'}}]},
 {date:'2026-09-09',menu_items:[{text:'Rosh Hashanah',is_holiday:true}]},
 {date:'',menu_items:[{food:{name:'Ignored'}}]}
]};

test('South dining adapter keeps foods and holidays but drops station headings',()=>{
 assert.deepEqual(parseSouthWeek(payload),[
  {school:'south',date:'2026-09-08',items:['Chicken Sandwich','Smash Burgers']},
  {school:'south',date:'2026-09-09',items:['Rosh Hashanah']}
 ]);
});

test('South dining fetch is bounded to requested school weeks',async()=>{
 const urls=[];
 const fetchFn=async url=>{urls.push(url);return{ok:true,json:async()=>payload};};
 const result=await fetchSouthLunch({now:new Date('2026-09-09T12:00:00Z'),weeks:2,fetchFn});
 assert.equal(urls.length,2);
 assert.match(urls[0],/south\/menu-type\/lunch\/2026\/09\/07\/$/);
 assert.match(urls[1],/2026\/09\/14\/$/);
 assert.equal(result.start,'2026-09-07');
 assert.equal(result.end,'2026-09-20');
});

test('replacing one school menu never erases the other school',t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 replaceLunchRange(db,'north',[{date:'2026-09-08',items:['Pasta']}],'2026-09-08','2026-09-08',1);
 replaceLunchRange(db,'south',[{date:'2026-09-08',items:['Tacos']}],'2026-09-08','2026-09-08',2);
 replaceLunchRange(db,'south',[{date:'2026-09-08',items:['Soup']}],'2026-09-08','2026-09-08',3);
 const rows=db.prepare('SELECT school,items FROM lunch ORDER BY school').all().map(row=>({...row,items:JSON.parse(row.items)}));
 assert.deepEqual(rows,[{school:'north',items:['Pasta']},{school:'south',items:['Soup']}]);
});

test('legacy production lunch rows migrate to North without data loss',t=>{
 const directory=mkdtempSync(path.join(tmpdir(),'wickcentral-lunch-')),file=path.join(directory,'legacy.db');
 const legacy=new DatabaseSync(file);legacy.exec("CREATE TABLE lunch(date TEXT PRIMARY KEY,items TEXT NOT NULL,updated_at INTEGER NOT NULL); INSERT INTO lunch VALUES('2026-09-08','[\"Pasta\"]',123);");legacy.close();
 const db=openDatabase(file);t.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
 assert.deepEqual({...db.prepare('SELECT school,date,items,updated_at FROM lunch').get()},{school:'north',date:'2026-09-08',items:'["Pasta"]',updated_at:123});
 assert.deepEqual(db.prepare('PRAGMA table_info(lunch)').all().filter(column=>column.pk).map(column=>column.name),['school','date']);
});

test('syncing South lunch preserves past and same-day menus while updating future removals',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 replaceLunchRange(db,'south',[
  {date:'2026-09-07',items:['Old Monday Tacos']},
  {date:'2026-09-08',items:['Tuesday Ramen']},
  {date:'2026-09-09',items:['Today Pizza']},
  {date:'2026-09-10',items:['Canceled Future Curry']},
  {date:'2026-09-11',items:['Friday Burgers']}
 ],'2026-09-07','2026-09-13',100,{preserveThrough:'2026-09-07'});
 const fetchFn=async()=>({ok:true,json:async()=>({days:[
  {date:'2026-09-11',menu_items:[{food:{name:'Friday Burgers'}}]},
  {date:'2026-09-14',menu_items:[{food:{name:'Next Monday Pasta'}}]}
 ]})});
 await syncSouthLunch(db,{now:new Date('2026-09-09T18:00:00Z'),weeks:2,force:true,fetchFn});
 const rows=db.prepare('SELECT date,items,updated_at FROM lunch WHERE school=? ORDER BY date').all('south').map(row=>({date:row.date,items:JSON.parse(row.items),updated_at:row.updated_at}));
 assert.deepEqual(rows.map(row=>[row.date,row.items]),[
  ['2026-09-07',['Old Monday Tacos']],
  ['2026-09-08',['Tuesday Ramen']],
  ['2026-09-09',['Today Pizza']],
  ['2026-09-11',['Friday Burgers']],
  ['2026-09-14',['Next Monday Pasta']]
 ]);
 assert.equal(rows.find(row=>row.date==='2026-09-11').updated_at,100);
});

test('lunch range updates ignore empty item rows and keep existing menus intact',t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 replaceLunchRange(db,'north',[{date:'2026-09-08',items:['Chicken']}],'2026-09-08','2026-09-12',10,{preserveThrough:'2026-09-08'});
 replaceLunchRange(db,'north',[{date:'2026-09-08',items:['  ']},{date:'2026-09-09',items:['Soup']}],'2026-09-08','2026-09-12',20,{preserveThrough:'2026-09-08'});
 const rows=db.prepare('SELECT date,items FROM lunch WHERE school=? ORDER BY date').all('north').map(row=>[row.date,JSON.parse(row.items)]);
 assert.deepEqual(rows,[['2026-09-08',['Chicken']],['2026-09-09',['Soup']]]);
});

test('malformed or out-of-window South responses fail without erasing future menus or advancing last_success',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 replaceLunchRange(db,'south',[{date:'2026-09-11',items:['Friday Burgers']}],'2026-09-07','2026-09-13',100,{preserveThrough:'2026-09-09'});
 db.prepare("INSERT INTO feed_status VALUES('lunch-south',100,100,NULL)").run();
 const badDateFetch=async()=>({ok:true,json:async()=>({days:[{date:'2026-09-31',menu_items:[{food:{name:'Ghost Meal'}}]}]})});
 await assert.rejects(()=>syncSouthLunch(db,{now:new Date('2026-09-09T18:00:00Z'),weeks:1,force:true,fetchFn:badDateFetch}),/did not publish/);
 const outOfWindowFetch=async()=>({ok:true,json:async()=>({days:[{date:'2026-10-15',menu_items:[{food:{name:'Wrong Month'}}]}]})});
 await assert.rejects(()=>syncSouthLunch(db,{now:new Date('2026-09-09T18:00:00Z'),weeks:1,force:true,fetchFn:outOfWindowFetch}),/did not publish/);
 assert.deepEqual(db.prepare('SELECT date,items FROM lunch WHERE school=?').all('south').map(r=>[r.date,JSON.parse(r.items)]),[['2026-09-11',['Friday Burgers']]]);
 assert.equal(db.prepare("SELECT last_success FROM feed_status WHERE kind='lunch-south'").get().last_success,100);
});

test('overlapping South syncs serialize and roll back atomically if feed status fails',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 let releaseFirst;
 const firstGate=new Promise(resolve=>{releaseFirst=resolve;});
 const slowFetch=async()=>{await firstGate;return{ok:true,json:async()=>({days:[{date:'2026-09-11',menu_items:[{food:{name:'Stale Menu'}}]}]})};};
 const fastFetch=async()=>({ok:true,json:async()=>({days:[{date:'2026-09-11',menu_items:[{food:{name:'Fresh Menu'}}]}]})});
 const first=syncSouthLunch(db,{now:new Date('2026-09-09T18:00:00Z'),weeks:1,force:true,fetchFn:slowFetch});
 const second=syncSouthLunch(db,{now:new Date('2026-09-09T18:00:00Z'),weeks:1,force:true,fetchFn:fastFetch});
 releaseFirst();
 await Promise.all([first,second]);
 assert.deepEqual(JSON.parse(db.prepare("SELECT items FROM lunch WHERE school='south' AND date='2026-09-11'").get().items),['Fresh Menu']);
 const before=db.prepare("SELECT last_success FROM feed_status WHERE kind='lunch-south'").get().last_success;
 db.exec("CREATE TRIGGER block_status BEFORE UPDATE ON feed_status WHEN NEW.error IS NULL BEGIN SELECT RAISE(ABORT,'status write blocked'); END;");
 await assert.rejects(()=>syncSouthLunch(db,{now:new Date('2026-09-09T18:00:00Z'),weeks:1,force:true,fetchFn:async()=>({ok:true,json:async()=>({days:[{date:'2026-09-11',menu_items:[{food:{name:'Uncommitted Menu'}}]}]})})}),/status write blocked/);
 assert.deepEqual(JSON.parse(db.prepare("SELECT items FROM lunch WHERE school='south' AND date='2026-09-11'").get().items),['Fresh Menu']);
 assert.equal(db.prepare("SELECT last_success FROM feed_status WHERE kind='lunch-south'").get().last_success,before);
 assert.ok(db.prepare("SELECT last_attempt FROM feed_status WHERE kind='lunch-south'").get().last_attempt>before);
});

test('a malformed South week leaves that week intact even when another week succeeds',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 replaceLunchRange(db,'south',[{date:'2026-09-11',items:['Friday Burgers']}],'2026-09-07','2026-09-13',100,{preserveThrough:'2026-09-09'});
 const fetchFn=async url=>url.includes('2026/09/07')
  ?{ok:true,json:async()=>({days:[{date:'2026-09-31',menu_items:[{food:{name:'Invalid Day'}}]}]})}
  :{ok:true,json:async()=>({days:[{date:'2026-09-15',menu_items:[{food:{name:'Tuesday Pasta'}}]}]})};
 await syncSouthLunch(db,{now:new Date('2026-09-09T18:00:00Z'),weeks:2,force:true,fetchFn});
 assert.deepEqual(
  db.prepare('SELECT date,items FROM lunch WHERE school=? ORDER BY date').all('south').map(row=>[row.date,JSON.parse(row.items)]),
  [['2026-09-11',['Friday Burgers']],['2026-09-15',['Tuesday Pasta']]]
 );
});

test('South history backfill pulls past weeks once per school year without deleting existing menus',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 replaceLunchRange(db,'south',[{date:'2026-09-21',items:['Current Week Lunch']}],'2026-09-21','2026-09-27',100,{preserveThrough:'2026-09-22'});
 const urls=[];
 const fetchFn=async url=>{
  urls.push(url);
  if(url.includes('2026/09/07'))return{ok:true,json:async()=>({days:[{date:'2026-09-07',menu_items:[{text:'Labor Day',is_holiday:true}]},{date:'2026-09-08',menu_items:[{food:{name:'Opening Day Tacos'}}]}]})};
  if(url.includes('2026/09/14'))return{ok:true,json:async()=>({days:[{date:'2026-09-15',menu_items:[{food:{name:'Past Tuesday Soup'}}]}]})};
  return{ok:true,json:async()=>({days:[]})};
 };
 const first=await backfillSouthLunch(db,{startDate:'2026-09-08',now:new Date('2026-09-22T15:00:00Z'),fetchFn});
 assert.deepEqual(first,{count:2,weeksChecked:2,start:'2026-09-07',end:'2026-09-20'});
 assert.equal(urls.length,2);
 assert.deepEqual(
  db.prepare('SELECT date,items FROM lunch WHERE school=? ORDER BY date').all('south').map(row=>[row.date,JSON.parse(row.items)]),
  [['2026-09-08',['Opening Day Tacos']],['2026-09-15',['Past Tuesday Soup']],['2026-09-21',['Current Week Lunch']]]
 );
 const second=await backfillSouthLunch(db,{startDate:'2026-09-08',now:new Date('2026-09-22T16:00:00Z'),fetchFn});
 assert.deepEqual(second,{skipped:true,reason:'already-backfilled'});
 assert.equal(urls.length,2);
 const forced=await backfillSouthLunch(db,{startDate:'2026-09-08',now:new Date('2026-09-22T16:00:00Z'),force:true,fetchFn});
 assert.equal(forced.count,2);
 assert.equal(urls.length,4);
});

test('fetchSouthLunchHistory bounds lookback to maxWeeks',async()=>{
 const urls=[];
 const fetchFn=async url=>{urls.push(url);return{ok:true,json:async()=>({days:[]})};};
 const result=await fetchSouthLunchHistory({startDate:'2025-09-08',now:new Date('2026-12-09T15:00:00Z'),maxWeeks:3,fetchFn});
 assert.equal(result.weeksChecked,3);
 assert.equal(urls.length,3);
 assert.match(urls[0],/2026\/11\/16\/$/);
 assert.match(urls[2],/2026\/11\/30\/$/);
});
