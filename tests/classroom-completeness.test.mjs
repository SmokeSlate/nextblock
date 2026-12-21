import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function runtime(failure){
 const context={Utilities:{sleep:()=>{}},Classroom:{Courses:{list:()=>{if(failure==='courses')throw new Error('service unavailable');return {courses:[{id:'one',name:'One'},{id:'two',name:'Two'}]};},CourseWork:{list:id=>{if(failure==='work'&&id==='two')throw new Error('service unavailable');return {courseWork:[{id:'a',title:'Assignment'}]};},StudentSubmissions:{list:id=>{if(failure==='submissions'&&id==='two')throw new Error('permission denied');return {studentSubmissions:[]};}}}}}};
 vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Runtime.gs',import.meta.url),'utf8'),context);return context;
}
test('a failed course list aborts before bridge and calendar writes',()=>{
 const context=runtime('courses');
 assert.throws(()=>context.classroomSnapshot_(),/service unavailable/);
});
for(const failure of ['work','submissions'])test(`failed ${failure} read preserves the successful course and flags the unavailable one`,()=>{
 const snapshot=runtime(failure).classroomSnapshot_();
 assert.equal(snapshot.complete,false);
 assert.deepEqual([...snapshot.failedCourseIds],['two']);
 assert.deepEqual(Array.from(snapshot.assignments,a=>a.courseId),['one']);
});
test('complete nonempty and genuine empty snapshots are explicitly complete',()=>{
 const context=runtime();let snapshot=context.classroomSnapshot_();assert.equal(snapshot.complete,true);assert.equal(snapshot.assignments.length,2);
 context.Classroom.Courses.list=()=>({courses:[]});snapshot=context.classroomSnapshot_();assert.equal(snapshot.complete,true);assert.equal(snapshot.courses.length,0);assert.equal(snapshot.assignments.length,0);
});

test('a failed second page identifies the course so the server keeps its saved work',()=>{
 const context=runtime();const pages=[];
 context.Classroom.Courses.CourseWork.list=(_id,{pageToken})=>{pages.push(pageToken||'first');if(pageToken)throw new Error('service unavailable on second page');return {courseWork:[{id:'first-page-work',title:'First page'}],nextPageToken:'second'};};
 const snapshot=context.classroomSnapshot_();
 assert.equal(snapshot.complete,false);
 assert.ok(snapshot.failedCourseIds.length);
 assert.equal(snapshot.assignments.length,0);
 assert.ok(pages.includes('second'));
});

test('oversized sync defers just enough attachment lists to fit the bridge',()=>{
 const context=runtime();
 context.Classroom.Courses.CourseWork.list=()=>({courseWork:[{
  id:'a',materials:[{link:{title:'Résumé',url:'https://example.org/'}}]
 }]});
 const bytes=context.jsonBytes_;
 assert.equal(bytes('Résumé'),Buffer.byteLength(JSON.stringify('Résumé')));
 context.jsonBytes_=value=>value.assignments?3800010:bytes(value);
 const snapshot=context.classroomSnapshot_();
 assert.equal(snapshot.assignments[0].attachments[0].title,'Résumé');
 assert.equal(snapshot.assignments[1].attachments,null);
 assert.equal(snapshot.warnings.length,0);
});
