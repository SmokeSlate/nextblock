import test from 'node:test';
import assert from 'node:assert/strict';
import {createOfflineSnapshot,restoreOfflineSnapshot,OFFLINE_SNAPSHOT_MAX_AGE} from '../public/core/offline-data.js';

const NOW=Date.parse('2026-10-10T14:00:00Z');
const source=()=>({
 config:{schoolName:'School'},exceptions:{},settings:{grade:'10',fullAssignmentPage:true,theme:'dark',density:'compact',appName:'My School',courseBlocks:{secret:'A'},hiddenCourses:['secret'],discoverable:true,lunchOrderDays:{}},
 user:{id:'user-1',name:'Alex Student',email:'alex@example.invalid'},csrf:'secret',demo:false,serverNow:'2026-10-10T14:00:00Z',
 assignments:[
  {course_id:'course-a',id:'one',title:'Essay',description:'Draft two pages',due_at:'2026-10-11T20:00:00Z',url:'https://classroom.example/one',state:'CREATED',late:false,course_name:'English',source:'classroom',course_visibility:'visible',completion_url:'https://classroom.example/done'},
  {course_id:'course-b',id:'two',title:'Hidden work',description:'Private',url:'https://classroom.example/two',state:'CREATED',course_name:'Hidden',source:'classroom',course_visibility:'hidden'}
 ],
 lunch:[{school:'north',date:'2026-10-10',items:['Pasta'],summary:'Pasta',updated_at:NOW}],tasks:[{id:'personal',title:'Do not copy'}],courses:[{id:'course-a',name:'English'}]
});

test('offline snapshot whitelists schedule, visible assignments, and lunch',()=>{
 const snapshot=createOfflineSnapshot({data:source(),blockNames:{A:'English'},rooms:{A:'101'},now:NOW});
 assert.equal(snapshot.firstName,'Alex');
 assert.equal(snapshot.assignments.length,1);
 assert.equal(snapshot.assignments[0].description,'Draft two pages');
 assert.deepEqual(snapshot.lunch[0].items,['Pasta']);
 assert.deepEqual(snapshot.settings.courseBlocks,{});
 assert.equal(snapshot.settings.discoverable,undefined);
 const serialized=JSON.stringify(snapshot);
 for(const secret of ['alex@example.invalid','secret','Do not copy','Hidden work'])assert.ok(!serialized.includes(secret),secret);
});

test('offline snapshot restores the read-only client shape within 24 hours',()=>{
 const snapshot=createOfflineSnapshot({data:source(),blockNames:{A:'English'},rooms:{A:'101'},now:NOW});
 const restored=restoreOfflineSnapshot(snapshot,{now:NOW+OFFLINE_SNAPSHOT_MAX_AGE});
 assert.equal(restored.user.id,'offline');
 assert.equal(restored.assignments[0].title,'Essay');
 assert.equal(restored.lunch[0].summary,'Pasta');
 assert.equal(restored.settings.fullAssignmentPage,true);
 assert.equal(restored.settings.density,'compact');
 assert.deepEqual(restored.tasks,[]);
 assert.equal(restoreOfflineSnapshot(snapshot,{now:NOW+OFFLINE_SNAPSHOT_MAX_AGE+1}),null);
});

test('offline snapshot rejects incompatible and incomplete records',()=>{
 assert.equal(restoreOfflineSnapshot({version:99,savedAt:NOW},{now:NOW}),null);
 assert.equal(restoreOfflineSnapshot({version:1,savedAt:NOW,config:{},exceptions:{},settings:{},assignments:[]},{now:NOW}),null);
});
