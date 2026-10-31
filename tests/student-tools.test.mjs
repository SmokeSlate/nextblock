import test from 'node:test';
import assert from 'node:assert/strict';
import {scheduleShareText,outstandingWorkCount,navigationAccess} from '../public/core/student-tools.js';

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
