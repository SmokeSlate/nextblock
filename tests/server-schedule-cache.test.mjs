import assert from 'node:assert/strict';
import test from 'node:test';
import {openDatabase, getConfig, getExceptions} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {seedPlannerCalendar} from '../server/seed-calendar.mjs';
import {apiV1Route} from '../server/public-api.mjs';
import {daySchedule} from '../public/core/schedule.js';

test('shared schedule days track lunch choices, personal labels and live calendar edits', async t=>{
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 seedDemo(db);
 seedPlannerCalendar(db);
 const start='2027-04-12';
 const load=async()=> (await apiV1Route({
  db,env:{},req:{method:'GET'},res:{},user:{id:'demo-user'},scope:'schedule:read',
  url:new URL('https://example.org/api/v1/schedule?start='+start+'&days=49'),
  json:(_,result)=>result
 })).data;
 const settings={grade:'10',lunchOrderDays:{},blockNames:{}};
 const save=()=>db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(settings),'demo-user');
 save();
 const days=await load();
 const config=getConfig(db),exceptions=getExceptions(db);
 for(const day of days)assert.deepEqual(day.slots,daySchedule(day.date,config,exceptions,settings).slots);
 assert.deepEqual(await load(),days);
 const lunch=rows=>rows[0].slots.find(s=>s.type==='lunch');
 settings.lunchOrderDays[start]='eat_then_meet';
 save();
 assert.notEqual(lunch(await load()).start,lunch(days).start);
 settings.lunchOrderDays={};
 settings.blockNames[lunch(days).pairedBlock]='Free';
 save();
 assert.ok((await load())[0].slots.some(s=>s.containsLunch));
 settings.blockNames={};
 save();
 assert.deepEqual(await load(),days);
 db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify({...config,verified:!config.verified}));
 assert.equal((await load())[0].verified,!config.verified);
 for(const label of ['Snow','Ice']){
  db.prepare('INSERT OR REPLACE INTO exceptions(date,value,updated_at) VALUES(?,?,1)').run(start,JSON.stringify({kind:'closed',label}));
  assert.equal((await load())[0].reason,label);
 }
 db.prepare('DELETE FROM exceptions WHERE date=?').run(start);
 assert.equal((await load())[0].open,true);
});
