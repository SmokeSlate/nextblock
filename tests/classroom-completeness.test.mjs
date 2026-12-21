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
 const full=context.classroomSnapshot_();
 const budget=bytes({...full,streams:[]})-10;
 context.jsonBytes_=value=>bytes(value)+(value.assignments?3800000-budget:0);
 const snapshot=context.classroomSnapshot_();
 assert.equal(snapshot.assignments[0].attachments[0].title,'Résumé');
 assert.equal(snapshot.assignments[1].attachments,null);
 assert.equal(snapshot.warnings.length,0);
});

test('a large course keeps its announcement even when repeated coursework cannot fit',()=>{
 const context=runtime(),courses=context.Classroom.Courses;
 courses.list=()=>({courses:[{id:'one',name:'One'}]});
 const creationTime='2026-12-20T12:00:00Z';
 courses.CourseWork.list=()=>({courseWork:Array.from({length:350},(_,i)=>({
  id:String(i),creationTime,description:'x'.repeat(9600),
  materials:[{link:{url:'https://example.org/'+ 'a'.repeat(900)}}]
 }))});
 courses.Announcements={list:()=>({announcements:[{id:'news',text:'Room change',creationTime}]})};
 courses.CourseWorkMaterials={list:()=>({courseWorkMaterial:[]})};
 const snapshot=context.classroomSnapshot_();
 assert.equal(snapshot.streams[0]?.announcement?.[0].body,'Room change');
 assert.equal(snapshot.streams[0].material.length,0);
 assert.equal(snapshot.streams[0].assignment,undefined);
 assert.ok(snapshot.assignments.every(item=>item.attachments?.length===1));
 assert.ok(Buffer.byteLength(JSON.stringify(snapshot))<3800000);
});

test('announcements in later courses take priority over earlier files and repeated posts',()=>{
 const context=runtime(),courses=context.Classroom.Courses;
 const creationTime='2026-12-20T12:00:00Z';
 courses.CourseWork.list=()=>({courseWork:[{
  id:'a',creationTime,materials:[{link:{url:'https://example.org/'+'x'.repeat(1000)}}]
 }]});
 courses.Announcements={list:id=>({announcements:id==='two'?[{id:'news',creationTime,text:'Room change'}]:[]})};
 const bytes=context.jsonBytes_;
 context.jsonBytes_=value=>value.assignments?3800000-500:bytes(value);
 const snapshot=context.classroomSnapshot_();
 assert.equal(snapshot.streams.find(s=>s.courseId==='two').announcement[0].body,'Room change');
 assert.ok(snapshot.assignments.every(item=>item.attachments===null));
 assert.ok(snapshot.streams.every(stream=>stream.assignment===undefined));
});
