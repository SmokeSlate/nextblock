import test from 'node:test';
import assert from 'node:assert/strict';
import {outstandingWorkCount,lunchHistory} from '../public/core/student-tools.js';

test('outstanding work count ignores completed learning-system and personal work',()=>{
 assert.equal(outstandingWorkCount([{state:'NEW',course_visibility:'visible'},{state:'TURNED_IN',course_visibility:'visible'},{state:'NEW',course_visibility:'hidden'}],[{done:0},{done:1}]),2);
});


test('past lunch history groups prior days newest-first and filters by school and search terms',()=>{
 const menus=[
  {school:'north',date:'2026-09-03',items:['Grilled salmon','Wild rice']},
  {school:'south',date:'2026-09-03',items:['Teriyaki tofu bowl']},
  {school:'north',date:'2026-09-04',items:['Margherita flatbread']},
  {school:'south',date:'2026-09-04',items:['Cheese quesadillas']},
  {school:'north',date:'2026-09-08',items:['Lemon herb chicken']},
  {school:'north',date:'2026-09-09',items:['Pasta']}
 ];
 const index=lunchHistory(menus,'2026-09-08');
 assert.equal(index.count,2);
 assert.equal(index.search({query:'salmon tofu'}).length,1);
 assert.equal(index.search({school:'south',query:'salmon'}).length,0);
 assert.equal(index.search({school:'north',query:'salmon'})[0].south,null);
 assert.equal(index.search({query:'tofu'}).length,1);
 const all=index.search({});
 assert.deepEqual(all.map(entry=>entry.date),['2026-09-04','2026-09-03']);
 assert.equal(all[0].north.items[0],'Margherita flatbread');
 assert.equal(all[0].south.items[0],'Cheese quesadillas');
 const onlySouth=index.search({school:'south'});
 assert.equal(onlySouth[0].north,null);
 assert.equal(onlySouth[0].south.items[0],'Cheese quesadillas');
 const dishSearch=index.search({query:'salmon rice'});
 assert.deepEqual(dishSearch.map(entry=>entry.date),['2026-09-03']);
 const dateSearch=index.search({query:'september 4'});
 assert.deepEqual(dateSearch.map(entry=>entry.date),['2026-09-04']);
 assert.deepEqual(lunchHistory([{school:'south',date:'2026-09-31',items:['Legacy bad date']}],'2026-10-05').search(),[]);
});
