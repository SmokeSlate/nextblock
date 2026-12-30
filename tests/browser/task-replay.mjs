import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright';
import { createApp } from '../../server/app.mjs';
import { openDatabase } from '../../server/db.mjs';
import { seedDemo } from '../../server/demo.mjs';
import { readTask, saveTask } from '../../server/tasks.mjs';

async function fixture(t) {
  const db = openDatabase(':memory:');
  seedDemo(db);
  const env = {demo:true, key:randomBytes(32), origin:'http://127.0.0.1:0',
    domains:['example.invalid'], admins:[], verifiedStudents:[], canvasReady:false, automation:false};
  const server = createApp(db, env);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  env.origin = 'http://127.0.0.1:' + server.address().port;
  t.after(() => { server.closeAllConnections(); server.close(); db.close(); });
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM});
  t.after(() => browser.close());
  const context = await browser.newContext();
  context.setDefaultTimeout(10000);
  await context.route(url => url.origin !== env.origin, route => route.abort());
  return {db, context, page:await context.newPage(), origin:env.origin};
}

test('editing only the title offline preserves newer notes, date and reminder from another device', async t => {
  const {db, context, page, origin} = await fixture(t);
  const owner = 'demo-user';
  const {id} = saveTask(db, owner, {title:'Reading', notes:'Page 1', due_date:'2026-09-09'});
  const clear = saveTask(db, owner, {title:'Clear me', notes:'Old', due_date:'2026-09-09', notify:true});
  await page.goto(origin);
  await page.click('#demoLogin');
  await page.waitForSelector('.dashboard.kit');
  await page.goto(origin + '/#settings/privacy');
  await page.check('#offline-schedule');
  await page.check('#offline-tasks');
  await page.waitForFunction(async id => {
    const entry = await caches.match('/__wickcentral_private_snapshot__');
    return (await entry?.json())?.tasks?.some(task => task.id === id);
  }, id);
  await context.setOffline(true);
  await page.goto(origin + '/?offline#reminders');
  await page.click('[aria-label="Edit Reading"]');
  assert.equal(await page.inputValue('#task-notes'), 'Page 1');
  // An untouched form must not add a replay request.
  await page.click('#task-form [type=submit]');
  await page.waitForSelector('#task-form',{state:'hidden'});
  const queue = () => page.evaluate(() => JSON.parse(localStorage.getItem('wickcentral-task-changes') || '[]'));
  assert.deepEqual(await queue(), []);
  await page.click('[aria-label="Edit Reading"]');
  const remote = {notes:'Page 2', due_date:'2026-09-10', notify:true};
  saveTask(db, owner, remote, id);
  await page.fill('#task-title', 'Read chapter');
  await page.click('#task-form [type=submit]');
  await page.waitForSelector('[aria-label="Edit Read chapter"]');
  assert.deepEqual((await queue()).map(change => change.fields), [{title:'Read chapter'}]);
  await page.click('[aria-label="Edit Clear me"]');
  await page.fill('#task-notes','');
  await page.fill('#task-due','');
  await page.click('#task-form [type=submit]');
  await page.waitForSelector('#task-form',{state:'hidden'});
  assert.deepEqual((await queue())[1].fields, {notes:'', due_date:'', notify:false});
  await page.close();
  await context.setOffline(false);
  const dashboard = await context.newPage();
  await dashboard.goto(origin);
  await dashboard.waitForSelector('.dashboard.kit');
  await dashboard.waitForFunction(() => !localStorage.getItem('wickcentral-task-changes'));
  const {title, notes, due_date, notify} = readTask(db, owner, id);
  assert.equal(title, 'Read chapter');
  assert.deepEqual({notes, due_date, notify}, remote);
  const cleared = readTask(db, owner, clear.id);
  assert.deepEqual([cleared.notes, cleared.due_date, cleared.notify], ['', null, false]);
});
