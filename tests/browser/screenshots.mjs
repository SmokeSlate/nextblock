import { createDiagnostics } from '../../server/diagnostics.mjs';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, readdir, unlink } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createApp } from '../../server/app.mjs';
import { openDatabase } from '../../server/db.mjs';
import { seedDemo } from '../../server/demo.mjs';

const output = 'test-results/screenshots';
const sections = {
  profile: '#accountSettings', appearance: '.themeChoice', colors: '[data-pref="blockA"]',
  schedule: '#full-assignment-page', classes: '#course-search', connections: '#classroom-sync',
  calendar: '#prefs', devices: '#pwa-form', privacy: '#automatic-bug-reports',
  access: '[data-action="new-api-token"]',
};

async function capture(browser, origin, device, viewport) {
  const mobile = device === 'mobile';
  const context = await browser.newContext({
    baseURL: origin, viewport, isMobile: mobile, hasTouch: mobile,
    reducedMotion: 'reduce', timezoneId: 'America/New_York',
  });
  // Match the school day seeded with assignments and lunch menus.
  await context.clock.setFixedTime(new Date('2026-09-08T14:00:00Z'));
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on('weberror', event => errors.push(event.error().message));
  const names = [];
  async function shot(page, name, ready) {
    assert.match(name, /^[a-z0-9-]+$/);
    await page.locator(ready).first().waitFor({state:'attached'});
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.locator('[data-retry]').count(), 0, name);
    await page.screenshot({
      path: `${output}/${name}-${device}.jpg`, quality: 84, animations: 'disabled', fullPage: true,
    });
    names.push(name);
  }

  const page = await context.newPage();
  await page.goto('/');
  await shot(page, 'login', '#demoLogin');
  for (const hash of ['settings','admin']) {
    await page.goto('/manage?login=' + hash + '#' + hash);
    await shot(page, 'login-' + hash, '.unlock button');
  }
  const login = await context.request.post('/api/demo', {headers:{Origin:origin}});
  assert.equal(login.status(), 200);

  async function dashboard() {
    await page.goto('/');
    await shot(page, 'schedule', '.dashboard.kit');
    await page.locator('[data-action="go:week"]').first().dispatchEvent('click');
    await shot(page, 'week', '.weekDay, .timetable, .weekRows');
    const nav = await page.locator('.iconrail .square[data-action^="go:"]').evaluateAll(
      buttons => buttons.map(b => b.dataset.action.slice(3)));
    for (const key of ['day','work','classes','lunch','search','settings']) assert.ok(nav.includes(key), key);
    for (const key of nav.filter(key => !['day','settings'].includes(key))) {
      const selector = `.iconrail [data-action="go:${key}"]`;
      await page.locator(selector).dispatchEvent('click');
      if (key === 'work') {
        const study = page.locator('#study');
        await study.locator('.examList h2').waitFor();
        await shot(page,'work-overview','#study .workList');
        await study.locator('.pagehead [data-study=new]').click();
        const form = study.locator('[data-command="add"]');
        const topic=mobile?'Cell structure':'Data structures';
        if (mobile) await form.locator('[name=course]').selectOption({label:'Honors Chemistry'});
        await form.locator('[name="title"]').fill(topic);
        await shot(page,'work-create','#study .examEditor');
        await form.locator('[name="date"]').fill(new Date(Date.now()+5*86400000).toISOString().slice(0,10));
        await form.locator('button').click();
        const exam = study.locator('[data-exam]').filter({hasText:topic});
        await exam.locator('.examHero').waitFor();
        const subtask=mobile?'Draw a cell':'Trace a binary search';
        await exam.locator('[name="title"]').fill(subtask);
        await exam.locator('[data-command="step"] button').click();
        await exam.getByRole('checkbox',{name:subtask}).check();
        await exam.locator('input[checked]').waitFor();
        await study.locator('[data-study=work]').click();
        assert.ok(await study.locator('.workList').isVisible());
        await study.locator('[data-study=plans]').click();
        assert.ok(await exam.locator('input[checked]').isChecked());
        if (!mobile) {
          await exam.locator('.examLink').click();
          await page.locator('.classHero').waitFor();
          await page.goBack();
          await exam.locator('input[checked]').waitFor();
        }
        assert.ok(await study.locator('.studySources').isVisible());
        assert.ok(await study.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
      await shot(page, key, selector + '[aria-current="page"]');
    }
    await page.locator('[data-action="go:settings"]').dispatchEvent('click');
    const links = await page.locator('.settingsLinks a').evaluateAll(list => list.map(a => a.hash.split('/')[1]));
    assert.deepEqual(links.sort(), Object.keys(sections).sort());
    for (const [key, ready] of Object.entries(sections)) {
      await page.evaluate(id => { location.hash = 'settings/' + id; }, key);
      await shot(page, 'settings-' + key, ready);
    }
  }
  async function admin() {
    const tab = await context.newPage();
    await tab.goto('/manage#admin');
    const buttons = tab.locator('.admin-toolbar [data-admin-tab]');
    await buttons.first().waitFor();
    const tabs = await buttons.evaluateAll(list => list.map(b => b.dataset.adminTab));
    assert.ok(tabs.length >= 8, 'Missing admin tabs');
    for (const key of tabs) {
      const selector = `.admin-toolbar [data-admin-tab="${key}"]`;
      await tab.locator(selector).dispatchEvent('click');
      await shot(tab, 'admin-' + key, selector + '.active');
    }
  }
  async function policies() {
    const tab = await context.newPage();
    for (const key of ['privacy','terms']) {
      await tab.goto('/' + key);
      await shot(tab, key, `header [aria-current="page"][href="/${key}"]`);
    }
  }
  await Promise.all([dashboard(), admin(), policies()]);
  assert.deepEqual(errors, []);
  await context.close();
  return names.sort();
}

console.time('Screenshots');
await mkdir(output, {recursive:true});
for (const file of await readdir(output)) {
  if (/^[a-z0-9-]+-(desktop|mobile)\.jpg$/.test(file)) await unlink(output + '/' + file);
}
const db = openDatabase(':memory:');
seedDemo(db);
const env = {
  demo:true, key:randomBytes(32), origin:'http://127.0.0.1', domains:['example.invalid'],
  admins:[], verifiedStudents:[], canvasReady:false, automation:false,
};
const diagnostics = createDiagnostics(db, {output:{log(){}, warn(){}, error:console.error}});
const server = createApp(db, env, {diagnostics});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
env.origin += ':' + server.address().port;
let browser;
try {
  const executablePath = process.env.CHROMIUM || chromium.executablePath();
  browser = await chromium.launch(process.env.CHROMIUM || existsSync(executablePath) ? {executablePath} : {channel:'chrome'});
  const [desktop, mobile] = await Promise.all([
    capture(browser, env.origin, 'desktop', {width:1440, height:900}),
    capture(browser, env.origin, 'mobile', {width:390, height:844}),
  ]);
  assert.deepEqual(desktop, mobile);
  console.log(desktop.length, 'pages per viewport:', desktop.join(', '));
} finally {
  await browser?.close();
  server.close();
  db.close();
  console.timeEnd('Screenshots');
}
