import assert from 'node:assert/strict';
import {appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {performanceReport} from './performance-report.mjs';

function median(run){
  for(let i=0;i<20;i++)run();
  const samples=Array.from({length:151},()=>{
    const start=performance.now();
    run();
    return performance.now()-start;
  }).sort((a,b)=>a-b);
  return samples[75];
}

async function measure(root){
  const moduleUrl=file=>pathToFileURL(resolve(root,'server',file)).href;
  const {openDatabase,defaultSettings}=await import(moduleUrl('db.mjs'));
  const {assignmentPage,replaceAcademicSnapshot,setAssignmentCompletion}=await import(moduleUrl('academic-store.mjs'));
  const {listTasks,saveTask}=await import(moduleUrl('tasks.mjs'));
  const {parseIcal}=await import(moduleUrl('ical.mjs'));
  const {addDays,defaultConfig,daySchedule}=await import(moduleUrl('../public/core/schedule.js'));
  const {pastLunchHistory,lunchHistory}=await import(moduleUrl('../public/core/student-tools.js'));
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
      medians[status]=median(read);
    }

    for(let i=0;i<500;i++){
      saveTask(db,'a',{title:'Task '+i,done:i%3===0,due_date:addDays('2026-09-14',i%90),due_time:'14:30'});
    }
    const tasks=()=>listTasks(db,'a',{limit:25,offset:0});
    const page=tasks();
    assert.equal(page.meta.count,500);
    assert.equal(page.data.length,25);
    assert.ok(page.data.every(task=>!task.done));
    medians.tasks=median(tasks);

    const config=defaultConfig(2026);
    const dates=Array.from({length:7},(_,i)=>addDays('2027-04-12',i));
    const week=()=>dates.map(date=>daySchedule(date,config));
    assert.equal(week().filter(day=>day.slots.length).length,5);
    medians.schedule=median(week);

    const menus=Array.from({length:180},(_,i)=>{
      const date=addDays('2026-09-01',i);
      return [
        {date,school:'north',items:[i%5===0?'Chicken tacos':'Pasta']},
        {date,school:'south',items:['Salad']}
      ];
    }).flat();
    const search=lunchHistory
      ?()=>lunchHistory(menus,'2027-04-12').search({query:'chicken tacos'})
      :()=>pastLunchHistory(menus,{today:'2027-04-12',query:'chicken tacos'});
    assert.equal(search().length,36);
    medians.lunch=median(search);
    const index=lunchHistory?.(menus,'2027-04-12');
    const repeat=index?()=>index.search({query:'chicken tacos'}):search;
    assert.deepEqual(repeat(),search());
    medians.repeatLunch=median(repeat);

    const events=Array.from({length:100},(_,i)=>[
      'BEGIN:VEVENT','UID:event-'+i,'SUMMARY:School event '+i,
      'DTSTART;VALUE=DATE:'+addDays('2026-09-01',i).replaceAll('-',''),'END:VEVENT'
    ].join('\r\n'));
    const calendar=['BEGIN:VCALENDAR','VERSION:2.0',...events,'END:VCALENDAR'].join('\r\n');
    const parse=()=>parseIcal(calendar,{startDate:'2026-09-01',endDate:'2026-12-31'});
    const parsed=parse();
    assert.deepEqual(parsed.warnings,[]);
    assert.equal(parsed.events.length,100);
    medians.calendar=median(parse);
    const timed=calendar.replace(/;VALUE=DATE:(\d{8})/g,':$1T163000Z');
    const importTimed=()=>parseIcal(timed,{startDate:'2026-09-01',endDate:'2026-12-31'});
    assert.equal(importTimed().events.length,100);
    medians.timed=median(importTimed);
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
