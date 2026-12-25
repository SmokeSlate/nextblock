import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { openDatabase } from '../../server/db.mjs';

import { seedDemo } from '../../server/demo.mjs';
import { createApp } from '../../server/app.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const db = openDatabase(':memory:');
seedDemo(db);
const origin = 'http://127.0.0.1:3294';
const env = {
  demo:true,  key:randomBytes(32), origin, domains:['example.invalid'],
  admins:[], verifiedStudents:[], canvasReady:false, automation:false,
};
const api = createApp(db,env);
api.listen(3294,'127.0.0.1');
await once(api,'listening');
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM,headless:true});
  const context = await browser.newContext();
  context.setDefaultTimeout(8000);
  const errors=[];
  context.on('page',page => page.on('pageerror',e=>errors.push(e.message)));
  const p=await context.newPage();
  await p.goto(origin+'/');
  await p.click('#demoLogin');
  await p.waitForSelector('.dashboard.kit');
  await p.goto(origin+'/#settings/privacy');
  await p.check('#offline-schedule');
  const initial=await p.waitForFunction(async()=>{
    const entry=await caches.match('/__wickcentral_private_snapshot__');
    return entry && await entry.json();
  });
  assert.equal((await initial.jsonValue()).tasks,undefined);
  await p.check('#offline-tasks');
  await p.waitForFunction(async()=>!!(await (await caches.match('/__wickcentral_private_snapshot__'))?.json())?.taskOwner);
  await context.setOffline(true);
  await p.goto(origin+'/?offline#today');
  await p.waitForSelector('.daybook');
  await p.click('a[href="#reminders"]');
  await p.click('[data-action="new-task"]');
  await p.fill('#task-title','Offline draft');
  await p.click('#task-form [type=submit]');
  await p.click('[aria-label="Edit Offline draft"]');
  await p.fill('#task-title','Saved offline');
  await p.click('#task-form [type=submit]');
  await p.click('[aria-label="Complete Saved offline"]');
  await p.waitForSelector('[aria-label="Reopen Saved offline"]');
  await p.reload();
  await p.waitForSelector('[aria-label="Reopen Saved offline"]');
  await p.click('[data-action="new-task"]');
  await p.fill('#task-title','Discard me');
  await p.click('#task-form [type=submit]');
  await p.click('[aria-label="Delete Discard me"]');
  await p.click('[data-action="confirm-delete-task"]');
  await p.waitForSelector('[aria-label="Delete Discard me"]',{state:'detached'});
  await p.close();
  await context.setOffline(false);
  const root=await context.newPage();
  await root.goto(origin);
  await root.waitForSelector('.dashboard.kit',{timeout:8000});
  await root.waitForFunction(()=>!localStorage.getItem('wickcentral-task-changes'),null,{timeout:5000});
  assert.equal(db.prepare("SELECT count(*) n FROM tasks WHERE title='Saved offline' AND done=1").get().n,1);
  assert.equal(db.prepare("SELECT count(*) n FROM tasks WHERE title='Discard me'").get().n,0);
  await context.setOffline(true);
  await root.click('[data-action="add"]');
  await root.fill('#taskname','Open dashboard edit');
  await root.click('#newtask button.primary');
  await root.getByText(/waiting to sync/).first().waitFor({timeout:4000});
  await context.setOffline(false);
  await root.waitForFunction(()=>!localStorage.getItem('wickcentral-task-changes'),null,{timeout:5000});
  assert.equal(db.prepare("SELECT count(*) n FROM tasks WHERE title='Open dashboard edit'").get().n,1);
  await root.waitForFunction(async()=> (await (await caches.match('/__wickcentral_private_snapshot__'))?.json())
    ?.tasks?.some(task=>task.title==='Open dashboard edit'));
  await context.setOffline(true);
  await root.goto(origin+'/?offline#reminders');
  await root.click('[aria-label="Complete Open dashboard edit"]');
  await root.waitForSelector('[aria-label="Reopen Open dashboard edit"]');
  await context.setOffline(false);
  // A document opened offline can miss the online event. Allow one 10s retry tick.
  await root.waitForFunction(()=>!localStorage.getItem('wickcentral-task-changes'),null,{timeout:15000});
  assert.equal(db.prepare("SELECT done FROM tasks WHERE title='Open dashboard edit'").get().done,1);
  await root.waitForSelector('#offline-schedule, .dashboard.kit, .settingsMenu');
  await context.setOffline(true);
  await root.goto(origin+'/?offlineLogout#reminders');
  await root.click('[aria-label="Reopen Saved offline"]');
  await root.waitForSelector('[aria-label="Complete Saved offline"]');
  root.once('dialog',dialog=>dialog.accept());
  await root.click('[data-action="logout"]');
  await root.waitForURL(origin+'/');
  await root.waitForFunction(()=>!localStorage.getItem('wickcentral-task-owner'));
  assert.equal(await root.evaluate(()=>localStorage.getItem('wickcentral-task-changes')),null);
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  api.close();
  db.close();
}
