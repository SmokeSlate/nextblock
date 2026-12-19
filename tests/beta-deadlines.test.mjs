import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync, cpSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {assets} from '../beta/assets.mjs';

test('a malformed deadline does not block the beta schedule and other work', async t => {
  const root = mkdtempSync(join(tmpdir(), 'beta-deadlines-'));
  t.after(() => {delete globalThis.window; delete globalThis.document; rmSync(root, {recursive:true,force:true});});
  for (const [route, file] of Object.entries(assets)) {
    if (route.startsWith('/core/') || ['/api.js','/remember.js'].includes(route))
      cpSync(new URL('../'+file,import.meta.url),join(root, route));
  }
  globalThis.window = new EventTarget();
  globalThis.document = {documentElement:{dataset:{},hasAttribute:()=>true}};
  const {Account} = await import(pathToFileURL(join(root,'api.js')));
  const account = new Account({csrf:'test'});
  account.request = async route => ({data: route.startsWith('schedule?') ? [{date:'2026-09-22'}] : {}});
  account.list = async route => {
    if (route === 'courses') return [{id:'math'}];
    if (!route.startsWith('assignments?')) return [];
    return ['broken','2026-02-30','2026-09-22','2026-09-23T01:00:00Z'].map((due_at,id) =>
      ({id,course_id:'math',title:'Exercise '+id,due_at}));
  };
  const {days,work} = await account.load('2026-09-22');
  assert.ok(days.has('2026-09-22'));
  assert.deepEqual(work.map(({id,date,dueMinute,time})=>[id,date,dueMinute,time]), [
    [3,'2026-09-22',1260,'9:00 PM'], [2,'2026-09-22',null,''], [0,null,null,''], [1,null,null,''],
  ]);
});
