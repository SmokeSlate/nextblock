// Opt-in defect reproductions. Both tests fail on the revision in docs/PARITY-v1.md.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { chromium } from 'playwright';
import { createApp } from '../../server/app.mjs';
import { openDatabase } from '../../server/db.mjs';
import { seedDemo } from '../../server/demo.mjs';
import { readTask, saveTask } from '../../server/tasks.mjs';

async function fixture(t, serviceWorkers) {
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
  const context = await browser.newContext({serviceWorkers});
  context.setDefaultTimeout(10000);
  await context.route(url => url.origin !== env.origin, route => route.abort());
  return {db, context, page:await context.newPage(), origin:env.origin};
}

test('school notice outages cannot masquerade as an empty inbox', async t => {
  const {page, origin} = await fixture(t, 'block');
  const file = 'https://files.example.invalid/lab.pdf';
  const stream = '**/api/site/v1/stream';
  await page.route(stream, route => route.fulfill({json:{feeds:[], data:[{
    id:'fixture', kind:'material', courseId:'demo-B', title:'Lab', body:'',
    postedAt:'2026-09-08T13:00:00Z', attachments:[{title:'Lab sheet', url:file}]
  }]}}));
  await page.goto(origin);
  await page.click('#demoLogin');
  const open = async () => {
    await page.click('[data-action="notices"]');
    return page.locator('dialog[open] .streamList');
  };
  const posts = await open();
  assert.equal(await posts.locator('.attachments a').getAttribute('href'), file);
  await page.unroute(stream);
  await page.route(stream, route => route.fulfill({json:{data:[], feeds:[]}}));
  let status = 200;
  await page.route('**/api/site/v1/announcements?*', route => route.fulfill({
    status, json:status === 200 ? {data:[], meta:{count:0}} : {error:'Unavailable'}
  }));
  await page.reload();
  assert.match(await (await open()).innerText(), /No new alerts/i);
  status = 503;
  const failed = page.waitForResponse(r => r.url().includes('/announcements?') && r.status() === 503);
  await page.reload();
  await failed;
  const text = await (await open()).innerText();
  assert.doesNotMatch(text, /No new alerts/i);
  assert.match(text, /unavailable|could not|couldn.t|retry|refresh/i);
});

test('editing only the title offline preserves newer notes, date and reminder from another device', async t => {
  const {db, context, page, origin} = await fixture(t, 'allow');
  const owner = 'demo-user';
  const {id} = saveTask(db, owner, {title:'Reading', notes:'Page 1', due_date:'2026-09-09'});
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
  const remote = {notes:'Page 2', due_date:'2026-09-10', notify:true};
  saveTask(db, owner, remote, id);
  await page.fill('#task-title', 'Read chapter');
  await page.click('#task-form [type=submit]');
  await page.waitForSelector('[aria-label="Edit Read chapter"]');
  await page.close();
  await context.setOffline(false);
  const dashboard = await context.newPage();
  await dashboard.goto(origin);
  await dashboard.waitForSelector('.dashboard.kit');
  await dashboard.waitForFunction(() => !localStorage.getItem('wickcentral-task-changes'));
  const {title, notes, due_date, notify} = readTask(db, owner, id);
  assert.equal(title, 'Read chapter');
  assert.deepEqual({notes, due_date, notify}, remote);
});
