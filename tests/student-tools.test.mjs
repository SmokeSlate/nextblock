import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleShareText,outstandingWorkCount,navigationAccess,pastLunchHistory} from '../public/core/student-tools.js';

test('shared day plans include the useful schedule, work, and lunch details',()=>{
 const text=scheduleShareText({schoolName:'WickCentral School',dateLabel:'Monday, September 14',dayLabel:'Day 1',slots:[{time:'8:00 AM–8:45 AM',name:'Biology',room:'Lab 2'},{time:'8:55 AM–9:40 AM',name:'English',room:''}],assignmentCount:2,lunchSummary:'Tacos and rice'});
 assert.equal(text,'Monday, September 14 · Day 1\nWickCentral School\n\n8:00 AM–8:45 AM  Biology · Lab 2\n8:55 AM–9:40 AM  English\n\n2 assignments due\nLunch: Tacos and rice');
});

test('outstanding work count ignores completed learning-system and personal work',()=>{
 assert.equal(outstandingWorkCount([{state:'NEW',course_visibility:'visible'},{state:'TURNED_IN',course_visibility:'visible'},{state:'NEW',course_visibility:'hidden'}],[{done:0},{done:1}]),2);
});

test('clubs and chat navigation require admin-provided content',()=>{
 assert.deepEqual(navigationAccess({admin:false,clubs:[],courses:[]}),{clubs:false,chat:false});
 assert.deepEqual(navigationAccess({admin:false,clubs:[{id:'club-1'}],courses:[]}),{clubs:true,chat:false});
 assert.deepEqual(navigationAccess({admin:false,clubs:[],courses:[{id:'course-1',chatEnabled:true}]}),{clubs:false,chat:true});
 assert.deepEqual(navigationAccess({admin:true,clubs:[],courses:[]}),{clubs:true,chat:true});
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
 const all=pastLunchHistory(menus,{today:'2026-09-08'});
 assert.deepEqual(all.map(entry=>entry.date),['2026-09-04','2026-09-03']);
 assert.equal(all[0].north.items[0],'Margherita flatbread');
 assert.equal(all[0].south.items[0],'Cheese quesadillas');
 const onlySouth=pastLunchHistory(menus,{today:'2026-09-08',school:'south'});
 assert.equal(onlySouth[0].north,null);
 assert.equal(onlySouth[0].south.items[0],'Cheese quesadillas');
 const dishSearch=pastLunchHistory(menus,{today:'2026-09-08',query:'salmon rice'});
 assert.deepEqual(dishSearch.map(entry=>entry.date),['2026-09-03']);
 const dateSearch=pastLunchHistory(menus,{today:'2026-09-08',query:'september 4'});
 assert.deepEqual(dateSearch.map(entry=>entry.date),['2026-09-04']);
 assert.deepEqual(pastLunchHistory([{school:'south',date:'2026-09-31',items:['Legacy bad date']}],{today:'2026-10-05'}),[]);
});
