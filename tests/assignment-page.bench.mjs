import assert from 'node:assert/strict';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {performanceReport} from './performance-report.mjs';

async function measure(root){
  const moduleUrl=file=>pathToFileURL(resolve(root,'server',file)).href;
  const {openDatabase,defaultSettings}=await import(moduleUrl('db.mjs'));
  const {assignmentPage,replaceAcademicSnapshot,setAssignmentCompletion}=await import(moduleUrl('academic-store.mjs'));
  const db=openDatabase(':memory:');
  try{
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
    const medians={};
    for(const [status,count] of Object.entries({all:1200,upcoming:720,completed:480})){
      const read=()=>assignmentPage(db,'a',{status,limit:25,offset:0});
      const page=read();
      assert.equal(page.meta.count,count,status);
      assert.equal(page.data.length,25,status);
      for(let i=0;i<20;i++)read();
      const samples=Array.from({length:151},()=>{
        const start=performance.now();
        read();
        return performance.now()-start;
      }).sort((a,b)=>a-b);
      medians[status]=samples[75];
    }
    return medians;
  }finally{
    db.close();
  }
}

const base=process.env.PERF_BASE_DIR ? await measure(process.env.PERF_BASE_DIR) : null;
const {markdown,failed}=performanceReport(await measure(resolve(import.meta.dirname,'..')),base);
console.log(markdown);
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,markdown+'\n');
if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,`report<<EOF\n${markdown}\nEOF\n`);
if(failed)process.exitCode=1;
