import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {deleteTask,readTask,saveTask} from '../server/tasks.mjs';

const owner='demo-user', peer='demo-jamie';
const draft={client_id:'abcdef01-2345-4678-9abc-0123456789ab',title:'Review notes',notes:'Page 4'};

test('only a UUID v4 can supply a task ID and legacy creates remain independent',t=>{
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 seedDemo(db);
 for(const client_id of [null,false,1,'',{},[draft.client_id],'demo-task',draft.client_id+' ',
  draft.client_id.replace('-4','-1'),draft.client_id.replace('-9','-7')]){
  assert.throws(()=>saveTask(db,owner,{...draft,client_id}),{status:400});
 }
 const first=saveTask(db,owner,{title:'Same'});
 const second=saveTask(db,owner,{title:'Same'});
 assert.notEqual(first.id,second.id);
 assert.deepEqual(saveTask(db,owner,{...draft,client_id:first.id}),first);
 assert.throws(()=>saveTask(db,peer,{...draft,client_id:first.id}),{status:409});
});

test('retries survive restart and deleted IDs expire with their account',t=>{
 const dir=mkdtempSync(join(tmpdir(),'task-retry-'));
 const file=join(dir,'tasks.sqlite');
 let db=openDatabase(file);
 t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
 seedDemo(db);
 const task=saveTask(db,owner,draft);
 db.close();
 db=openDatabase(file);
 assert.deepEqual(saveTask(db,owner,draft),task);
 assert.throws(()=>saveTask(db,peer,draft),{status:409});
 assert.throws(()=>deleteTask(db,peer,task.id),{status:404});
 assert.deepEqual(readTask(db,owner,task.id),task);
 deleteTask(db,owner,task.id);
 db.close();
 db=openDatabase(file);
 for(const user of [owner,peer]) assert.throws(()=>saveTask(db,user,draft),{status:409});
 db.prepare('DELETE FROM users WHERE id=?').run(owner);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM deleted_task_ids').get().n,0);
});

test('replaying at capacity and completing a detailed task avoid redundant writes',t=>{
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 seedDemo(db);
 const task=saveTask(db,owner,draft);
 db.prepare(`WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<998)
  INSERT INTO tasks(id,user_id,title,created_at) SELECT i,?,'Fill',0 FROM n`).run(owner);
 assert.throws(()=>saveTask(db,owner,{title:'Overflow'}),{status:400});
 const changes=()=>db.prepare('SELECT total_changes() n').get().n;
 const before=changes();
 assert.deepEqual(saveTask(db,owner,draft),task);
 assert.equal(changes(),before);
 saveTask(db,owner,{done:true},task.id);
 assert.equal(changes(),before+1);
 saveTask(db,owner,{done:true},task.id);
 assert.equal(changes(),before+1);
 assert.deepEqual(readTask(db,owner,task.id),{...task,done:true});
});

test('failure to record a deleted ID rolls back the task and its details',t=>{
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 seedDemo(db);
 const task=saveTask(db,owner,draft);
 db.exec("CREATE TRIGGER fail_delete BEFORE INSERT ON deleted_task_ids BEGIN SELECT RAISE(ABORT,'write failed'); END");
 assert.throws(()=>deleteTask(db,owner,task.id),/write failed/);
 assert.deepEqual(readTask(db,owner,task.id),task);
});
