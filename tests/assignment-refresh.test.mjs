import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings,openDatabase} from '../server/db.mjs';
import {assignmentPage,assignmentViews,replaceAcademicSnapshot,setAssignmentCompletion} from '../server/academic-store.mjs';

function fixture(t) {
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 const courses=['art','math'].map(id=>({id,externalId:id,name:id,url:'https://canvas.example/'+id}));
 const assignments=courses.map(({id})=>({courseId:id,id:'1',title:id,url:'https://canvas.example/'+id+'/1',manualCompletionAllowed:true}));
 const snapshot={courses,assignments};
 for(const user of ['a','b']){
  db.prepare('INSERT INTO users(id,google_sub,email,domain,name,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?)')
   .run(user,user,user+'@example.org','example.org',user,JSON.stringify(defaultSettings()),1,1);
  replaceAcademicSnapshot(db,user,'canvas',snapshot,{now:1});
 }
 setAssignmentCompletion(db,'a','art','1',true,{now:5});
 setAssignmentCompletion(db,'b','math','1',true,{now:7});
 return {db,snapshot};
}

test('Canvas refresh preserves the original completion time only while manual completion is allowed',t=>{
 const {db,snapshot}=fixture(t);
 replaceAcademicSnapshot(db,'a','canvas',snapshot,{now:10});
 const times=user=>Object.fromEntries(assignmentViews(db,user).map(row=>[row.course_id,row.manual_completed_at]));
 assert.deepEqual(times('a'),{art:5,math:null});
 snapshot.assignments[0].manualCompletionAllowed=false;
 replaceAcademicSnapshot(db,'a','canvas',snapshot,{now:20});
 assert.deepEqual(times('a'),{art:null,math:null});
 assert.deepEqual(times('b'),{art:null,math:7});
});

test('equal deadlines and assignment IDs keep their page across reordered imports',t=>{
 const {db,snapshot}=fixture(t);
 const page=(status,offset=0,courseId)=>assignmentPage(db,'a',{status,limit:1,offset,courseId});
 const first=page('all').data[0].course_id;
 snapshot.assignments.reverse();
 replaceAcademicSnapshot(db,'a','canvas',snapshot);
 assert.notEqual(page('all',1).data[0].course_id,first);
 assert.equal(page('all').meta.count,2);
 assert.equal(page('all',0,'art').meta.count,1);
 assert.equal(page('completed').meta.count,1);
 assert.equal(page('completed').data[0].course_id,'art');
 assert.equal(page('upcoming').data[0].course_id,'math');
 assert.equal(page('upcoming',0,'art').meta.count,0);
});
