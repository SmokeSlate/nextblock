import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, study, matchMaterials } from '../server/study.mjs';
import { openDatabase } from '../server/db.mjs';
import { seedDemo } from '../server/demo.mjs';
import { addDays, schoolDate } from '../public/core/schedule.js';

const today = schoolDate();
const courses = [{id:'bio',name:'Biology'}];
const input = {courses,assignments:[],tasks:[],posts:[]};
const exam = {id:'a',course_id:'bio',title:'Cell test',due_at:addDays(today,7)};
const blank = {manual:[],entries:{}};

test('detection skips reviews, finished and expired work and separates competing sessions',()=>{
  const assignments = [exam,{...exam,id:'b',title:'Quiz 2'},
    {...exam,id:'c',title:'Test corrections'}, {...exam,id:'d',state:'RETURNED'},
    {...exam,id:'e',due_at:new Date(Date.now()-60000).toISOString()}];
  const tasks = [{due_date:addDays(today,3),estimate_minutes:240}];
  const board = plan({...input,assignments,tasks},blank);
  assert.deepEqual(board.exams.map(e=>e.kind).sort(),['Quiz','Test']);
  const dates = board.exams.flatMap(e=>e.steps.map(s=>s.date));
  assert.equal(new Set(dates).size,5);
  assert.ok(dates.every(d=>d>=today && d<exam.due_at && d!==tasks[0].due_date));
});

test('manual quiz and custom steps survive replanning, stay private and cascade on deletion',async t=>{
  const db=openDatabase(':memory:');
  t.after(()=>db.close());
  seedDemo(db);
  const run = command=>study(db,'demo-user',input,command,{});
  const add={action:'add',title:'Cells',kind:'Quiz',date:addDays(today,2),course:'bio'};
  await assert.rejects(run({...add,course:'other'}),/Invalid class/);
  const {id,steps}= (await run(add)).exams[0];
  assert.equal(steps.length,2);
  const step=(await run({action:'step',id,title:'Draw a cell'})).exams[0].steps.at(-1);
  await run({action:'check',id,step:step.id,done:'true'});
  assert.equal((await run()).exams[0].steps.at(-1).done,true);
  assert.equal((await study(db,'other',input)).exams.length,0);
  await run({action:'remove',id});
  assert.equal((await run()).exams.length,0);
  db.prepare('DELETE FROM users WHERE id=?').run('demo-user');
  assert.equal(db.prepare('SELECT count(*) n FROM study_plans').get().n,0);
});

test('model sees only class material and returns only links from matching source rows',async t=>{
  const posts = [{courseId:'bio',title:'Cell notes',url:'https://school.example/cells'},
    {courseId:'other',title:'Private'}, {courseId:'bio',title:'Diagram',url:'javascript:alert(1)'}];
  t.mock.method(globalThis,'fetch',async (_,options)=>{
    assert.ok(!options.body.includes('Private'));
    assert.ok(options.body.includes('Focus on mitochondria'));
    return Response.json({choices:[{message:{content:'{"tasks":[["Diagram mitochondria",60,[0,1,99]],["Invalid",5,[100]]]}'}}]});
  });
  const result=await matchMaterials({courseId:'bio',source:'a',title:'Cells'},
    {posts,assignments:[{...exam,description:'Focus on mitochondria'}]}, {llamaUrl:'http://localhost'});
  assert.equal(result.sessions.length,1);
  assert.equal(result.sessions[0].minutes,40);
  assert.equal(result.sessions[0].sources.length,2);
  assert.deepEqual(result.materials.map(m=>m.url),[posts[0].url,null]);
});

test('cumulative searches keep the entire course even when AI selects only one post',async t=>{
  const posts = ['Lab notes','Unit 2 slides','Midterm Prep','Review worksheet'].map(title=>({title,courseId:'bio'}));
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:'{"tasks":[["Review notes",10,[0]]]}'}}]}));
  const {materials:result}=await matchMaterials({courseId:'bio',title:'Science exam · All units'},
    {posts,assignments:[]},{llamaUrl:'http://localhost'});
  assert.deepEqual(result.map(m=>m.title),['Midterm Prep','Review worksheet','Unit 2 slides','Lab notes']);
  assert.ok(result.every(m=>!('body' in m)));
});

test('short deadlines spread source-specific tasks across available days without AI',()=>{
  const posts=['Osmosis worksheet','Transport slides','Cell notes','Microscope practice','Lab packet'].map(title=>({courseId:'bio',title}));
  const state={manual:[{id:'manual',title:'All units',course:'bio',date:addDays(today,2),kind:'Test'}],entries:{}};
  const {steps,materials}=plan({...input,posts},state).exams[0];
  assert.equal(new Set(steps.map(s=>s.date)).size,2);
  assert.equal(steps.length,5);
  for(const step of steps) assert.ok(step.title.includes(materials.find(m=>m.id===step.sources[0]).title));
});
