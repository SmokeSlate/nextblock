// Run against the in-memory school and the real beta routes. No live credentials.
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { openDatabase } from '../../server/db.mjs';
import { seedDemo } from '../../server/demo.mjs';
import { createApp } from '../../server/app.mjs';
import { hash } from '../../server/security.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const db = openDatabase(':memory:');
seedDemo(db);
const env = {
  demo: true, key: randomBytes(32), origin: 'http://localhost:0',
  domains: ['example.invalid'], admins: [], verifiedStudents: [], canvasReady: false, automation: false,
};
const api = createApp(db, env);
api.listen(0,'127.0.0.1');
await once(api, 'listening');
env.origin = 'http://127.0.0.1:' + api.address().port;
const origin = 'http://127.0.0.1:3217';
const server = spawn(process.execPath,['beta/server.mjs'], {
  env: {...process.env, HOST:'127.0.0.1', PORT:'3217', BETA_TEST_ISSUER:env.origin, BETA_SESSION_DB:':memory:'},
  stdio:'inherit',
});
let browser;
try {
  for (let n=0;n<50;n++) {
    try { if ((await fetch(origin+'/healthz')).ok) break; } catch {}
    await sleep(100);
  }
  const session = randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(session),'demo-user','test-csrf',Date.now()+120000);
  assert.equal((await fetch(origin+'/api/admin/state',{headers:{cookie:'wickcentral_session='+session}})).status,401);
  assert.equal((await fetch(origin+'/oauth/native/start',{method:'POST',headers:{origin:'https://example.invalid'}})).status,403);
  browser = await chromium.launch({executablePath:process.env.BETA_CHROME,headless:true});
  const context = await browser.newContext({ viewport: {width:1280,height:820} });
  await context.addCookies([{ name:'wickcentral_session',value:session,url:env.origin }]);
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', e=>{console.log('Page error',e.message); errors.push(e.message);});
  p.on('console',msg=>{if(msg.type()==='error')console.log(msg.text().slice(0,145));});
  p.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname);});
  p.setDefaultTimeout(6000);
  const shot = async name => {if(process.env.BETA_SHOTS) await p.screenshot({path:process.env.BETA_SHOTS+'/'+name+'.png'});};
  await p.goto(origin+'/manage#admin');
  await p.click('[data-action="native-sign-in"]');
  const [approval] = await Promise.all([context.waitForEvent('page'),p.click('dialog a')]);
  await approval.waitForLoadState();
  assert.equal(await approval.innerText('.code'),await p.innerText('dialog strong'));
  await Promise.all([approval.waitForNavigation(),approval.click('button[value="allow"]')]);
  await approval.close();
  await p.waitForSelector('.admin-toolbar');
  await shot('admin20');
  await p.click('.admin-toolbar [data-admin-tab="notices"]');
  await p.fill('#notice-title','Fixture notice');
  await p.fill('#notice-body','Private test school');
  await p.click('#notice-form button');
  await p.getByText('Fixture notice', {exact:true}).waitFor();
  assert(db.prepare("SELECT id FROM announcements WHERE title='Fixture notice'").get());
  assert((await context.cookies()).find(c=>c.name==='nbManage')?.httpOnly);
  assert.equal(await p.evaluate(async()=> (await fetch('/api/admin/config',{method:'PUT',body:'{}'})).status),403);
  for(const width of [1280,390]){
    await p.setViewportSize({width,height:840});
    await p.goto(origin+'/manage#admin');
    for(const id of ['calendar','year','imports','students','clubs','chats','notices','diagnostics','analytics','overview']){
      await p.click('.admin-toolbar [data-admin-tab="'+id+'"]');
      if(id==='students')await p.waitForSelector('#admin-search');
      if(id==='analytics')await p.waitForFunction(()=>!document.querySelector('#admin-analytics')?.textContent.includes('Loading'));
      if(width===390&&id==='students')await shot('students20');
      const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert(overflow<=1, id+' overflow '+overflow);
    }
    for(const [section,selector] of Object.entries({connections:'#classroom-sync',devices:'#pwa-form',privacy:'#offline-schedule',profile:'#profile-form',developer:'[data-action="new-api-token"]',blocks:'#blocks-form'})){
      await p.goto(origin+'/manage?section='+section+'#settings');
      await p.waitForSelector(selector);
      if(section==='connections')await shot('connections'+width);
      const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert(overflow<=1, section+' overflow '+overflow);
    }
  }
  await p.fill('#name-A','Testing block');
  await p.click('#blocks-form button');
  await p.waitForFunction(()=>document.querySelector('#name-A')?.defaultValue==='Testing block');
  await p.goto(origin+'/manage#classes');
  await p.waitForSelector('#main .course-card');
  await p.goto(origin+'/automation.html');
  await p.waitForSelector('#prefs');
  await p.goto(origin+'/manage?section=developer#settings');
  await p.click('[data-action="new-api-token"]');
  await p.waitForSelector('dialog[open] form');
  await p.keyboard.press('Escape');
  await p.goto(origin+'/manage?section=privacy#settings');
  await p.waitForSelector('#offline-schedule');
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.check('#offline-schedule');
  await p.waitForFunction(async()=> (await caches.keys()).includes('wickcentral-private-v1'));
  await context.setOffline(true);
  await p.goto(origin+'/');
  await p.waitForSelector('.manageBar a[href="#today"]');
  await context.setOffline(false);
  env.demo = false;
  await p.goto(origin+'/manage#admin');
  await p.waitForSelector('.accountNav');
  assert.equal(await p.locator('a[href="#admin"]').count(),0);
  assert.equal(await p.evaluate(async()=> (await fetch('/api/admin/state')).status),403);
  await p.click('#lock');
  await p.waitForURL(origin+'/');
  assert.equal(await p.evaluate(async()=> (await fetch('/api/bootstrap')).status),401);
  assert.deepEqual(errors,[]);
  console.log('Management approval, all ten admin sections, settings, writes, role enforcement, lock passed');
} finally {
  await browser?.close();
  server.kill();
  api.close();
  db.close();
}
