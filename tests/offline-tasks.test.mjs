import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingTasks, queueTask, setTaskConsent, syncTasks} from '../public/core/offline-data.js';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {deleteTask, listTasks, readTask, saveTask} from '../server/tasks.mjs';

function device(t) {
 const entries=new Map([['wickcentral-offline-consent','1']]);
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:key=>entries.get(key), setItem:(key,value)=>entries.set(key,value), removeItem:key=>entries.delete(key)
 }});
 t.after(()=>delete globalThis.localStorage);
}

test('a schedule opt-in alone cannot queue tasks or replay another account',async t=>{
 device(t);
 await assert.rejects(queueTask('student','POST',null,{title:'Draft'}));
 setTaskConsent('student');
 await queueTask('student','POST',null,{title:'Draft'});
 assert.deepEqual((await syncTasks('other',[],assert.fail)).tasks,[]);
 assert.equal(pendingTasks('student').length,1);
 setTaskConsent(null);
 setTaskConsent('student');
 assert.deepEqual(pendingTasks('student'),[]);
});

test('a lost response retries with the same UUID before dependent edits',async t=>{
 device(t);
 setTaskConsent('student');
 const {id}=await queueTask('student','POST',null,{title:'Draft'});
 await queueTask('student','PATCH',id,{done:true});
 const requests=[];
 const lost=await syncTasks('student',[],async(_method,_key,fields)=>{
  requests.push(fields.client_id);
  throw new TypeError('offline');
 });
 assert.equal(lost.pending,2);
 assert.equal(lost.tasks[0].done,true);
 const synced=await syncTasks('student',[{id,title:'Draft'}],async(method,key,fields)=>{
  if(method==='POST')requests.push(fields.client_id);
  return {id:key,...fields};
 });
 assert.deepEqual(requests,[id,id]);
 assert.equal(synced.pending,0);
 assert.equal(synced.tasks.length,1);
 assert.equal(synced.tasks[0].done,true);
});

test('offline reads render queued changes without waiting on another tab’s network lock',async t=>{
 device(t);
 setTaskConsent('student');
 await queueTask('student','POST',null,{title:'Draft'});
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{
  request(){assert.fail('offline reads must not acquire the sync lock');}
 }}});
 t.after(()=>original?Object.defineProperty(globalThis,'navigator',original):delete globalThis.navigator);
 const state=await syncTasks('student',[],null);
 assert.equal(state.pending,1);
 assert.equal(state.tasks[0].title,'Draft');
});

test('a remote delete leaves an edit pending while a title-only PATCH preserves newer notes',async t=>{
 device(t);
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 seedDemo(db);
 const owner='demo-user';
 setTaskConsent(owner);
 const removed=saveTask(db,owner,{title:'Deleted elsewhere'});
 const kept=saveTask(db,owner,{title:'Original'});
 await queueTask(owner,'PATCH',removed.id,{done:true});
 await queueTask(owner,'PATCH',kept.id,{title:'Offline title'});
 deleteTask(db,owner,removed.id);
 const added=saveTask(db,owner,{title:'Added elsewhere'});
 saveTask(db,owner,{title:'Online title',notes:'Other device'},kept.id);
 const result=await syncTasks(owner,listTasks(db,owner),async(method,id,fields)=>{
  assert.equal(method,'PATCH');
  return saveTask(db,owner,fields,id);
 });
 assert.match(result.failure,/404/);
 assert.deepEqual(pendingTasks(owner).map(edit=>edit.id),[removed.id]);
 assert.ok(result.tasks.some(task=>task.id===added.id));
 const saved=readTask(db,owner,kept.id);
 assert.equal(saved.notes,'Other device');
 // Same-field edits currently use the last write, even if it was queued first.
 assert.equal(saved.title,'Offline title');
});

test('a forbidden edit stays queued without blocking other tasks',async t=>{
 device(t);
 setTaskConsent('student');
 await queueTask('student','PATCH','first',{done:true});
 await queueTask('student','DELETE','second');
 const result=await syncTasks('student',[{id:'first'},{id:'second'}],async method=>{
  if(method==='PATCH')throw Object.assign(Error(),{status:403});
 });
 assert.equal(result.pending,1);
 assert.deepEqual(result.tasks.map(t=>t.id),['first']);
});

test('a conflict stays pending while unrelated deletes can finish',async t=>{
 device(t);
 setTaskConsent('student');
 const {id}=await queueTask('student','POST',null,{title:'Conflict'});
 await queueTask('student','PATCH',id,{done:true});
 await queueTask('student','DELETE','gone');
 const result=await syncTasks('student',[{id:'gone'}],async method=>{
  assert.notEqual(method,'PATCH');
  throw Object.assign(Error(),{status:method==='DELETE'?404:409});
 });
 assert.equal(result.pending,2);
 assert.match(result.failure,/409/);
 assert.deepEqual(result.tasks.map(task=>task.id),[id]);
});

test('a second dashboard sees edits acknowledged while it waited for the sync lock',async t=>{
 device(t);
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 let tail=Promise.resolve();
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{
  request(name,run){
   if (!name.endsWith('-sync')) return run();
   return tail=tail.then(run);
  }
 }}});
 t.after(()=>original?Object.defineProperty(globalThis,'navigator',original):delete globalThis.navigator);
 setTaskConsent('student');
 const {id}=await queueTask('student','POST',null,{title:'Draft'});
 await queueTask('student','PATCH',id,{done:true});
 await queueTask('student','DELETE','old');
 const sync=()=>syncTasks('student',[{id:'old'}],async(_method,id,fields)=>({id,...fields}));
 const [first,second]=await Promise.all([sync(),sync()]);
 for(const state of [first,second]){
  assert.equal(state.pending,0);
  assert.deepEqual(state.tasks.map(t=>[t.id,t.title,t.done]),[[id,'Draft',true]]);
 }
});
