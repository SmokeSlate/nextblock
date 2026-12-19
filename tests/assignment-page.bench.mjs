import {openDatabase,defaultSettings} from '../server/db.mjs';
import {assignmentPage,replaceAcademicSnapshot,setAssignmentCompletion} from '../server/academic-store.mjs';
import {performance} from 'node:perf_hooks';

const db=openDatabase(':memory:');
const courses=Array.from({length:8},(_,i)=>({id:'c'+i,externalId:i,name:'Course '+i,url:'https://canvas.example/'+i}));
const assignments=Array.from({length:1200},(_,i)=>({
 courseId:courses[i%8].id,id:String(i),title:'Assignment '+i,description:'x'.repeat(250),
 url:'https://canvas.example/a/'+i,state:i%3?'NEW':'TURNED_IN',manualCompletionAllowed:true,
 dueAt:i%10?new Date(Date.UTC(2026,8,1+Math.floor(i/8))).toISOString():null
}));
for(const user of ['a','b']){
 db.prepare('INSERT INTO users(id,google_sub,email,domain,name,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?)')
  .run(user,user,user+'@example.org','example.org',user,JSON.stringify(defaultSettings()),1,1);
 replaceAcademicSnapshot(db,user,'canvas',{courses,assignments});
 for(let i=1;i<assignments.length;i+=10)setAssignmentCompletion(db,user,assignments[i].courseId,assignments[i].id,true);
}
for(const status of ['all','upcoming','completed']){
 const read=()=>assignmentPage(db,'a',{status,limit:25,offset:0});
 for(let i=0;i<20;i++)read();
 const samples=Array.from({length:151},()=>{
  const start=performance.now();
  read();
  return performance.now()-start;
 }).sort((a,b)=>a-b);
 console.log(status,read().meta.count,'median ms',samples[75].toFixed(3));
}
db.close();
