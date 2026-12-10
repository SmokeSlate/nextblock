import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {formatNextLunchMonth,lunchSummary,lunchView} from '../server/lunch-ai.mjs';

const NOW=Date.parse('2026-09-13T16:00:00Z');
const env={llamaUrl:'http://127.0.0.1:11435',llamaModel:'qwen3-4b-q4_k_m',aiTimeout:5};
function add(db,school,date,items){db.prepare('INSERT INTO lunch VALUES(?,?,?,?)').run(school,date,JSON.stringify(items),NOW);}
function response(codes){return{ok:true,status:200,text:async()=>JSON.stringify({choices:[{message:{content:JSON.stringify({codes})}}]})};}

test('one model request formats every lunch in a school month and caches the result',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 add(db,'north','2026-09-14',['chicken sandwich','salad bar']);
 add(db,'north','2026-09-15',['pasta primavera']);
 const requests=[];
 const fetcher=async(_url,options)=>{requests.push(JSON.parse(options.body));return response('CSP');};
 assert.deepEqual(await formatNextLunchMonth(db,env,{fetcher,now:NOW}),{formatted:true,school:'north',month:'2026-09',days:2});
 assert.equal(requests.length,1);
 assert.equal(requests[0].chat_template_kwargs.enable_thinking,false);
 assert.equal(requests[0].response_format.json_schema.schema.properties.codes.minLength,3);
 assert.equal(requests[0].response_format.json_schema.schema.properties.codes.maxLength,3);
 assert.equal(JSON.parse(requests[0].messages[1].content).items.length,3);
 assert.deepEqual(lunchView(db).find(row=>row.school==='north'&&row.date==='2026-09-14').items,['🍗 Chicken Sandwich','🥗 Salad Bar']);
 assert.deepEqual(await formatNextLunchMonth(db,env,{fetcher,now:NOW}),{skipped:true,reason:'up-to-date'});
 assert.equal(requests.length,1);
});

test('a changed source invalidates formatted text until the month is processed again',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 add(db,'north','2026-09-14',['Pizza']);
 let calls=0;
 const fetcher=async()=>{calls++;return response('X');};
 await formatNextLunchMonth(db,env,{fetcher,now:NOW});
 assert.deepEqual(lunchView(db)[0].items,['🍕 Pizza']);
 db.prepare('UPDATE lunch SET items=?,updated_at=? WHERE school=? AND date=?').run(JSON.stringify(['Soup']),NOW+1,'north','2026-09-14');
 assert.deepEqual(lunchView(db)[0].items,['Soup']);
 const refreshed=async()=>{calls++;return response('U');};
 await formatNextLunchMonth(db,env,{fetcher:refreshed,now:NOW+1});
 assert.equal(calls,2);assert.deepEqual(lunchView(db)[0].items,['🍲 Soup']);
});

test('missing model entries get a safe dining emoji without dropping menu items',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 add(db,'north','2026-09-14',['Pizza','Salad']);
 const result=await formatNextLunchMonth(db,env,{now:NOW,fetcher:async()=>response('X')});
 assert.equal(result.formatted,true);
 assert.deepEqual(lunchView(db)[0].items,['🍕 Pizza','🍽️ Salad']);
});

test('an unusable model response is rejected and raw menu text remains available',async t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());
 add(db,'north','2026-09-14',['Pizza','Salad']);
 const result=await formatNextLunchMonth(db,env,{now:NOW,fetcher:async()=>response('')});
 assert.equal(result.formatted,false);assert.match(result.error,/no valid menu categories/);
 assert.deepEqual(lunchView(db)[0].items,['Pizza','Salad']);
});

test('daily lunch summaries stay short and show how many items were omitted',()=>{
 assert.equal(lunchSummary(['🍗 Chicken','🥗 Salad','🍚 Rice','🍎 Fruit'],{maxItems:2,maxLength:40}),'🍗 Chicken, 🥗 Salad +2 more');
 assert.ok(lunchSummary(['🍗 A very long chicken entree','🥗 An equally long salad','🍚 Rice'],{maxItems:2,maxLength:30}).length<=30);
 const boundary=lunchSummary([
  '🍲 Soup of the Day',
  '🍝 PROTEIN BOWLS: Char Siu Pork, Jasmine Rice, Bok Choy, Snap Peas, Spring Roll, Bao Bun',
  '🥪 Build Your Own Salad: Assorted Greens, Tomatoes, Cucumbers',
  '🌮 Seasonal Fruit, Yogurt, Granola',
  '🍗 Pasta with Marinara'
 ]);
 assert.ok(boundary.isWellFormed(),'lunch summary must not split a UTF-16 surrogate pair');
 assert.ok(boundary.length<=120);
 assert.ok(!/\\ud[89a-f][0-9a-f]{2}/i.test(JSON.stringify(boundary)));
});
