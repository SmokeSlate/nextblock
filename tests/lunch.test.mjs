import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {openDatabase} from '../server/db.mjs';
import {parseSouthWeek,fetchSouthLunch,replaceLunchRange} from '../server/lunch.mjs';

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
