import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readFile, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { openDatabase } from '../../server/db.mjs';
import { seedDemo } from '../../server/demo.mjs';
import { createApp } from '../../server/app.mjs';
import { issueApiToken, revokeApiToken } from '../../server/public-api.mjs';
import { hash } from '../../server/security.mjs';

const { chromium, webkit } = createRequire(import.meta.url)('playwright');
const db = openDatabase(':memory:');
seedDemo(db);
const env = {
  demo: true,
  key: randomBytes(32),
  origin: 'http://localhost:0',
  domains: ['example.invalid'],
  admins: [],
  verifiedStudents: [],
  canvasReady: false,
  automation: false,
};
const api = createApp(db, env);
api.listen(0, '127.0.0.1');
await once(api, 'listening');
env.origin = 'http://127.0.0.1:' + api.address().port;
const { token, record } = issueApiToken(db, 'demo-user', { name: 'Ephemeral beta test' });
const origin = process.env.BETA_TEST_ORIGIN || 'http://127.0.0.1:3215';
const sessionFile = join(tmpdir(), 'nextblock-' + randomBytes(16).toString('hex') + '.sqlite');
let host, browser;
async function stopHost() {
  if (!host || host.exitCode !== null || host.signalCode !== null) return;
  const exit = once(host, 'exit');
  host.kill();
  await exit;
}
async function startHost() {
  if (process.env.BETA_TEST_ORIGIN) return;
  host = spawn(process.execPath, ['beta/server.mjs'], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      BETA_TEST_ISSUER: env.origin,
      PORT: '3215',
      BETA_SESSION_DB: sessionFile,
    },
    stdio: 'inherit',
  });
  for (let n = 0; n < 30; n++) {
    try {
      if ((await fetch(origin + '/healthz')).ok) return;
    } catch {}
    await sleep(100);
  }
  throw Error('Test server did not start');
}
try {
  await startHost();
  browser = process.env.BETA_WEBKIT
    ? await webkit.launch({ headless: true })
    : await chromium.launch({ executablePath: process.env.BETA_CHROME || undefined, headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 } });
  const p = await context.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 130));
  });
  p.setDefaultTimeout(4000);
  if (!host) p.setDefaultNavigationTimeout(30000);
  await p.clock.setFixedTime(new Date('2026-09-08T13:50:00Z'));
  const longLunch = [
    'Protein Bowls: Grilled chicken, brown rice, avocado and roasted tomatoes',
    'Caesar salad',
    'Roasted carrots',
    'Vegetable soup',
    'Seasonal fruit',
    'Chili',
    'Steamed broccoli',
    'Cheese board',
    'Warm garlic bread',
    'Frozen yogurt',
    'Chocolate chip cookies',
  ];
  // Send only the ephemeral fixture's API calls to the in-memory app.
  const fixtureAPI = async (route) => {
    const req = route.request(),
      url = new URL(req.url());
    const result = await fetch(env.origin + url.pathname + url.search, {
      method: req.method(),
      headers: { authorization: req.headers().authorization || '', 'content-type': 'application/json' },
      body:
        process.env.BETA_LEGACY_TASKS && url.pathname.startsWith('/api/v1/tasks') && req.postData()
          ? JSON.stringify({ ...req.postDataJSON(), due_time: undefined })
          : req.postData() || undefined,
    });
    let body = await result.text();
    if (process.env.BETA_LEGACY_TASKS && result.ok && body && url.pathname.startsWith('/api/v1/tasks')) {
      const payload = JSON.parse(body);
      for (const task of Array.isArray(payload.data) ? payload.data : [payload.data]) delete task.due_time;
      body = JSON.stringify(payload);
    }
    // Model a seven-period day with a single free period spanning lunch.
    if (result.ok && url.pathname === '/api/v1/schedule') {
      const schedule = JSON.parse(body);
      const day = schedule.data.find((d) => d.date === '2026-09-10');
      if (day?.slots.length === 8) {
        day.slots.splice(5, 2, {
          type: 'free',
          label: 'Free',
          containsLunch: true,
          start: day.slots[5].start,
          end: day.slots[6].end,
        });
      }
      body = JSON.stringify(schedule);
    }
    if (result.ok && url.pathname === '/api/v1/lunch') {
      const lunch = JSON.parse(body);
      const record = lunch.data.find((m) => m.date === '2026-09-09' && m.school === 'north');
      if (record) record.items = longLunch;
      body = JSON.stringify(lunch);
    }
    await route.fulfill({
      status: result.status,
      headers: {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': 'Authorization,Content-Type',
        'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
      },
      body,
    });
  };
  await context.route('https://nextblock.fyi/api/v1/**', fixtureAPI);
  const anotherTab = async (selector) => {
    const tab = await p.context().newPage();
    tab.setDefaultTimeout(10000);
    await tab.goto(origin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await tab.waitForSelector(selector);
    return tab;
  };
  const click = (a) =>
    p
      .locator('[data-action="' + a + '"]:visible')
      .first()
      .click();
  const shot = async (name) => {
    if (!process.env.BETA_SHOTS) return;
    // Capture the resting UI without waiting for sustained indicators such as the loading mark.
    await p.evaluate(() =>
      Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect.getComputedTiming().endTime < 600)
          .map((a) => a.finished),
      ),
    );
    await p.screenshot({ path: process.env.BETA_SHOTS + '/' + name + '.png' });
  };
  for (const path of [
    '/oauth.mjs',
    '/sessions/oauth.sqlite',
    '/data/sidebar-account.js',
    '/.env',
    '/docs/design/next-block-personal.html',
    '/server.mjs',
  ]) {
    assert.equal((await fetch(origin + path)).status, 404);
  }
  let resumeSession;
  const sessionGate = new Promise((resolve) => {
    resumeSession = resolve;
  });
  await p.route(
    '**/auth/session',
    async (route) => {
      await sessionGate;
      await route.continue();
    },
    { times: 1 },
  );
  await p.goto(origin, { waitUntil: 'domcontentloaded' });
  await p.locator('.loadingMark').waitFor();
  await shot('startup');
  resumeSession();
  await p.waitForSelector('#oauthStart');
  await p.evaluate(() => document.fonts.ready);
  const checkFont = async () => {
    const exceptions = await p.locator('#app *').evaluateAll((els) =>
      els.filter((el) => el.getClientRects().length &&
        (el.matches('input, textarea, select') || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) &&
        !getComputedStyle(el).fontFamily.startsWith('NB,'))
        .map((el) => el.tagName + '.' + el.className),
    );
    assert.deepEqual(exceptions, []);
  };
  assert(await p.evaluate(() => [...document.fonts].some((f) => f.family === 'NB' && f.status === 'loaded')));
  await checkFont();
  await shot('signin');
  assert.equal(
    (
      await fetch(origin + '/auth/start', {
        method: 'POST',
        headers: { 'x-next-block': 'beta', origin: 'https://example.invalid' },
      })
    ).status,
    403,
  );
  await p.click('#oauthStart');
  await p.waitForSelector('#approvalLink', { timeout: 15000 });
  const approvalUrl = new URL(await p.getAttribute('#approvalLink', 'href'));
  assert.equal(approvalUrl.origin, host ? env.origin : 'https://nextblock.fyi');
  assert.equal(approvalUrl.pathname, '/oauth/native/connect');
  assert.equal(
    await p.innerText('.approval strong'),
    approvalUrl.searchParams.get('id').slice(0, 6).toUpperCase(),
  );
  await shot('approval');
  await p.click('#cancelApproval');
  await p.waitForSelector('#oauthStart');
  if (host) {
    const session = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(
      hash(session),
      'demo-user',
      'test-csrf',
      Date.now() + 60000,
    );
    await p.context().addCookies([{ name: 'wickcentral_session', value: session, url: env.origin }]);
    for (const decision of ['deny', 'allow']) {
      await p.click('#oauthStart');
      const [approval] = await Promise.all([p.context().waitForEvent('page'), p.click('#approvalLink')]);
      await approval.waitForLoadState();
      assert.equal(await approval.innerText('.code'), await p.innerText('.approval strong'));
      await Promise.all([
        approval.waitForResponse((response) => response.request().method() === 'POST', { timeout: 5000 }),
        approval.click('button[value="' + decision + '"]'),
      ]);
      await approval.close();
      if (decision === 'deny') await p.locator('.error:not(:empty)').waitFor({ timeout: 10000 });
    }
    await p.waitForSelector('.dashboard.kit', { timeout: 10000 });
    assert(
      !(await p.evaluate(() =>
        /wc_o(at|rt)_/.test(JSON.stringify([localStorage, sessionStorage, document.cookie])),
      )),
    );
    const cookie = (await p.context().cookies(origin)).find((c) => c.name === 'nbTest');
    assert(cookie.httpOnly && cookie.expires > 0);
    await stopHost();
    const persisted = await readFile(sessionFile);
    assert(
      !persisted.includes(cookie.value) && !persisted.includes('wc_oat_') && !persisted.includes('wc_ort_'),
    );
    await startHost();
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('.dashboard.kit');
    const other = await anotherTab('.dashboard.kit');
    await click('notices');
    await p.getByText('A shorter Friday').waitFor();
    await p.keyboard.press('Escape');
    await click('go:settings');
    await p.getByText('Next Block · OAuth').waitFor();
    await p.locator('a[href="/manage#admin"]:visible').waitFor();
    assert.equal(await p.locator('.blockSettings summary').count(),0);
    await p.fill('#blockSettings [name="room-A"]','Lab 4');
    const mode = await p.inputValue('[data-pref=mode]');
    await p.selectOption('[data-pref=mode]', mode === 'Dark' ? 'Light' : 'Dark');
    assert.equal(await p.inputValue('#blockSettings [name="room-A"]'), 'Lab 4');
    await p.selectOption('[data-pref=mode]', mode);
    await p.click('#blockSettings button[type=submit]');
    await p.getByText('Classes and blocks saved').waitFor();
    assert.equal(JSON.parse(db.prepare("SELECT settings FROM users WHERE id='demo-user'").get().settings).rooms.A,'Lab 4');
    await p.fill('#accountSettings input[name="displayName"]','Beta test student');
    await p.selectOption('#accountSettings select[name="grade"]','11');
    await p.click('#accountSettings button[type="submit"]');
    await p.getByText('Account settings saved').waitFor();
    const saved = db.prepare("SELECT name, settings FROM users WHERE id='demo-user'").get();
    assert.equal(saved.name,'Beta test student');
    assert.equal(JSON.parse(saved.settings).grade,'11');
    await click('logout');
    await p.waitForSelector('#oauthStart:enabled');
    await other.waitForSelector('#oauthStart');
    await other.close();
    assert.equal(db.prepare('SELECT count(*) AS n FROM oauth_grants WHERE revoked_at IS NULL').get().n, 0);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#oauthStart');
  }
  await p.click('#tokenMode summary');
  await p.fill('#token', 'not-a-token');
  await p.click('#login button');
  await p.locator('.error:not(:empty)').waitFor();
  const useToken = async (remember) => {
    if (!(await p.locator('#token').isVisible())) await p.click('#tokenMode summary');
    await p.fill('#token', token);
    await p.setChecked('#remember', remember, { timeout: 12000 });
    await p.click('#login button');
    await p.waitForSelector('.dashboard.kit');
  };
  assert(await p.isChecked('#remember'));
  await useToken(false);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#oauthStart');
  const openTab = await anotherTab('#oauthStart');
  await p.bringToFront();
  await useToken(false);
  await click('go:settings');
  await click('rememberLogin');
  await openTab.waitForSelector('.dashboard.kit');
  await openTab.close();
  const restoredTab = await anotherTab('.dashboard.kit');
  await restoredTab.click('[data-action="profile"]');
  await restoredTab.click('#profileMenu [data-action="logout"]');
  await p.waitForSelector('#oauthStart', { timeout: 10000 });
  await restoredTab.close();
  await useToken(true);
  await p.locator('.kitGrid').waitFor();
  const headingFont = () => p.locator('.pagehead h1').evaluate((el) => getComputedStyle(el).fontFamily);
  assert.match(await headingFont(), /^NB,/);
  await checkFont();
  await click('go:settings');
  await checkFont();
  assert(await p.isChecked('[data-pref=modern]'));
  await p.uncheck('[data-pref=modern]');
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.locator('.kitGrid').waitFor();
  assert.match(await headingFont(), /^Georgia,/);
  await click('go:settings');
  await click('reset');
  assert(await p.isChecked('[data-pref=modern]'));
  assert.match(await headingFont(), /^NB,/);
  assert.equal(await p.inputValue('[data-pref=layout]'), 'Tile Kit');
  await p.selectOption('[data-pref=layout]', 'Timeline');
  await click('go:day');
  await p.waitForSelector('.timeitem');
  await click('profile');
  await p.locator('#profileMenu:popover-open').waitFor();
  await shot('profile');
  await click('connections');
  await p.locator('dialog').getByText('Google Classroom').waitFor();
  await shot('connections');
  await click('close');
  await click('profile');
  await p.keyboard.press('Escape');
  await p.locator('#profileMenu').waitFor({ state: 'hidden' });
  await shot('schedule');
  assert.equal(await p.locator('.schoolLunch').count(), 2);
  const pageMotion = (route) =>
    p.evaluate((route) => {
      document.querySelector('.iconrail [data-action="go:' + route + '"]').click();
      return document.getAnimations().filter((a) => a.id === 'next-block').length;
    }, route);
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  assert((await pageMotion('classes')) > 0);
  await p.emulateMedia({ reducedMotion: 'reduce' });
  // WebKit notifies existing MediaQueryLists on the next rendering cycle.
  await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await pageMotion('work'), 0);
  await click('profile');
  assert.equal(await p.locator('#profileMenu').evaluate((el) => el.getAnimations().length), 0);
  await p.keyboard.press('Escape');
  await p.emulateMedia({ reducedMotion: 'no-preference' });
  await click('go:settings');
  await p.check('[data-pref=reduceMotion]');
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.timeitem');
  assert.equal(await pageMotion('settings'), 0);
  assert(await p.isChecked('[data-pref=reduceMotion]'));
  await p.uncheck('[data-pref=reduceMotion]');
  assert((await pageMotion('day')) > 0);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(
    await p.evaluate(() => document.getAnimations().filter((a) => a.id === 'next-block').length),
    0,
  );
  await p.locator('.iconrail [data-action="profile"]').focus();
  await p.keyboard.press('Enter');
  await p.locator('#profileMenu:popover-open').waitFor();
  await p.keyboard.press('Escape');
  await p.locator('#profileMenu').waitFor({ state: 'hidden' });
  assert(
    !(await p.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, document.cookie]).includes('wc_pat_'),
    )),
  );
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('.timeitem');
  await click('go:lunch');
  assert.equal(await p.locator('button.menuline').first().locator(':scope > *').count(), 3);
  await shot('lunch');
  assert.equal(await p.locator('.diningcard').count(), 2);
  assert.equal(await p.locator('.lunchPeriod').count(), 8);
  assert.equal(await p.locator('.lunchDay .foodline:visible').count(), 6);
  await click('lunchDate:2026-09-09');
  const fullMenu = p.locator('.diningcard').first();
  const allDishes = async (card) => (await card.locator('.maincourse,.foodline').allTextContents()).sort();
  assert.deepEqual(await allDishes(fullMenu), [...longLunch].sort());
  await shot('longLunch');
  await p.locator('.lunchPeriod.soft').click();
  assert.deepEqual(await allDishes(p.locator('dialog .diningcard').first()), [...longLunch].sort());
  await shot('longPopup');
  const order = (day, value, scope = '.workarea') =>
    p.locator(scope + ' [data-action="lunchOrder:2026-09-' + day + ':' + value + '"]');
  const selectedOrder = (day, value) => order(day, value).and(p.locator('[aria-pressed="true"]')).waitFor();
  await order('09', 'eat_then_meet', 'dialog').click();
  await selectedOrder('09', 'eat_then_meet');
  await click('date:2026-09-10');
  await selectedOrder('10', 'regular');
  await order('10', 'meet_then_eat').click();
  await selectedOrder('10', 'meet_then_eat');
  await click('date:2026-09-09');
  await selectedOrder('09', 'eat_then_meet');
  await order('09', 'regular').click();
  await selectedOrder('09', 'regular');
  await click('menuView:full');
  assert.equal(
    await p.locator('.menuline.soft .weekDishes').first().locator('small').count(),
    longLunch.length,
  );
  await p.setViewportSize({ width: 320, height: 660 });
  assert(await p.locator('.workarea').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await p.locator('.lunchPeriod.soft').click();
  await p.locator('dialog .foodline').last().scrollIntoViewIfNeeded();
  assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  await click('close');
  await p.setViewportSize({ width: 1280, height: 844 });
  await click('menuView:highlights');
  await click('date:2026-09-10');
  await selectedOrder('10', 'meet_then_eat');
  await order('10', 'regular').click();
  await selectedOrder('10', 'regular');
  assert.equal(await p.locator('.lunchPeriod').count(), 7);
  assert.match(await p.locator('.lunchPeriod.soft').innerText(), /Includes lunch/);
  await click('date:2026-09-07');
  assert.equal(await p.locator('.lunchPeriod').count(), 0);
  assert.equal(await p.locator('.lunchOrder').count(), 0);
  await click('today');
  await click('menu:2026-09-08:0');
  assert((await p.locator('.mealentry').count()) > 0);
  await click('close');
  await click('go:classes');
  assert.equal(await p.locator('.boardcard').count(), 7);
  const original = JSON.parse(db.prepare("SELECT settings FROM users WHERE id='demo-user'").get().settings);
  const custom = structuredClone(original);
  delete custom.courseBlocks['demo-F'];
  custom.blockNames.F = 'Independent study';
  custom.blockNames.G = 'Advanced Computer Science and Data Structures Seminar';
  custom.rooms.F = 'Library';
  const updateSettings = db.prepare("UPDATE users SET settings=? WHERE id='demo-user'");
  updateSettings.run(JSON.stringify(custom));
  await click('refresh');
  const unlinked = p.locator('.boardcard').filter({ hasText: 'Independent study' });
  await unlinked.waitFor();
  await shot('unlinked');
  assert.equal(await p.locator('.boardcard').count(), 8);
  assert.match(await unlinked.innerText(), /Library/);
  await unlinked.click();
  assert(await p.locator('dialog [data-action^="day:"]').count());
  assert.equal(await p.locator('dialog .workItem').count(), 0);
  await click('close');
  await click('go:search');
  await p.fill('#query', 'Independent study');
  assert.equal(await p.locator('.results .panel').first().locator('.item').count(), 1);
  await click('go:day');
  await click('date:2026-09-09');
  await p.locator('.timeitem').filter({ hasText: 'Independent study' }).click();
  assert.match(await p.locator('dialog').innerText(), /Next meetings/);
  await click('close');
  await click('today');
  const longPreview = p.locator('.previewClass').filter({ hasText: custom.blockNames.G });
  await longPreview.hover();
  await longPreview.locator('.previewInfo').waitFor();
  await shot('longPreview');
  assert(
    await longPreview
      .locator('.previewCopy')
      .evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight && el.scrollWidth <= el.clientWidth),
  );
  updateSettings.run(JSON.stringify(original));
  await click('refresh');
  await p.locator('.timeitem').filter({ hasText: 'Honors Chemistry' }).waitFor();
  await p.locator('#app.refreshing').waitFor({ state: 'hidden' });
  await click('go:classes');
  assert.equal(await p.locator('.boardcard').count(), 7);
  const chemistry = p.locator('.boardcard').filter({hasText:'Honors Chemistry'});
  assert.match(await chemistry.innerText(), /Now/);
  for (const [step,selected] of [[7,'2026-10-20'],[-7,'2026-07-28']]) {
    await click('go:day');
    for(let i=0;i<6;i++) {
      await click('shift:'+step);
      await p.locator('#app.refreshing').waitFor({state:'hidden'});
    }
    await click('go:classes');
    assert.match(await chemistry.innerText(),/Now/);
    await chemistry.click();
    assert.equal(await p.locator('dialog [data-action^="day:"]').first().getAttribute('data-action'),'day:2026-09-08');
    await click('close');
    await click('go:day');
    assert.equal(await p.locator('.daybutton.active').getAttribute('data-action'),'date:'+selected);
    await click('today');
    await p.locator('.daybutton.active.today').waitFor();
    await click('go:classes');
  }
  await click('go:search');
  await p.fill('#query', 'chemistry');
  assert.equal(await p.locator('.results .panel').first().locator('.item').count(), 1);
  assert(await p.locator('.results .workItem').count());
  await p.fill('#query', '');
  await click('go:work');
  await click('add');
  await p.fill('#taskname', 'Beta test item');
  await checkFont();
  await p.fill('#newtask [name=notes]', 'Bring notebook');
  await p.check('#newtask [name=notify]');
  await p.fill('#taskMinutes', '20');
  await p.fill('#dueTime', '09:15');
  await shot('addTimedTask');
  await p.click('#newtask button.primary');
  const personal = p.locator('.workItem').filter({ hasText: 'Beta test item' });
  await personal.waitFor();
  assert.match(await personal.innerText(), /Overdue.*9:15\sAM/);
  const editDeadline = async () => {
    await personal.locator('.clicktext').click();
    await p.locator('#dueDate').waitFor();
  };
  const saveDeadline = async () => {
    await p.click('#estimate button.primary');
    await p.locator('dialog[open]').waitFor({ state: 'hidden' });
    await p.getByText('Task updated', { exact: true }).waitFor();
    await p.locator('#app.refreshing').waitFor({ state: 'hidden' });
  };
  // Finish a refresh with a personal task or imported estimate draft open.
  for (const editing of ['new','edit','estimate']) {
    let release;
    const waiting = new Promise(resolve=>{release=resolve;});
    await p.route('**/api/v1/tasks?*',async route=>{await waiting;await fixtureAPI(route);},{times:1});
    const started=p.waitForRequest('**/api/v1/tasks?*');
    await click('refresh');
    await started;
    if(editing==='edit') await editDeadline();
    else if(editing==='estimate') await p.locator('.workItem .clicktext').filter({hasText:'Lab reflection'}).click();
    else await click('add');
    const [field,draft]=editing==='estimate'?['#estimate input[name=minutes]','43']:['#taskname','Unsaved draft'];
    await p.fill(field,draft);
    release();
    await p.locator('#app.refreshing').waitFor({state:'hidden'});
    assert.equal(await p.inputValue(field),draft);
    const retried=p.waitForResponse('**/api/v1/tasks?*');
    await p.keyboard.press('Escape');
    await retried;
    await p.locator('#app.refreshing').waitFor({state:'hidden'});
  }
  await editDeadline();
  assert.equal(await p.inputValue('#taskname'), 'Beta test item');
  assert.equal(await p.inputValue('#estimate [name=notes]'), 'Bring notebook');
  assert(await p.isChecked('#estimate [name=notify]'));
  await p.fill('#taskname', '   ');
  await p.click('#estimate button.primary');
  assert(await p.locator('#taskname').evaluate((el) => !el.validity.valid));
  const renamed = 'Beta test item <study> & "practice"';
  await p.fill('#taskname', renamed);
  await click('deleteTask');
  assert.equal(await p.locator('.deleteTitle').innerText(), 'Beta test item');
  await p.keyboard.press('Escape');
  assert.equal(await p.inputValue('#taskname'), renamed);
  await p.press('#taskname', 'Enter');
  await personal.getByText(renamed, { exact: true }).waitFor();
  assert.equal(db.prepare('SELECT count(*) n FROM tasks WHERE title=?').get(renamed).n, 1);
  await editDeadline();
  assert.equal(await p.inputValue('#taskname'), renamed);
  assert.equal(await p.inputValue('#dueTime'), '09:15');
  await p.fill('#taskname', 'Beta test item');
  await p.fill('#dueDate', '2026-09-09');
  await p.fill('#dueTime', '14:35');
  await shot('editDeadline');
  await saveDeadline();
  assert.match(await personal.innerText(), /Sep 9.*2:35\sPM/);
  assert.doesNotMatch(await personal.innerText(), /Overdue/);
  if (process.env.BETA_LEGACY_TASKS) {
    await editDeadline();
    await p.fill('#dueDate', '2026-09-10');
    await saveDeadline();
    await editDeadline();
    assert.equal(await p.inputValue('#dueTime'), '14:35');
    await p.fill('#dueDate', '2026-09-09');
    await saveDeadline();
  }
  await editDeadline();
  await click('clearDue:dueTime');
  assert.equal(await p.inputValue('#dueDate'), '2026-09-09');
  await saveDeadline();
  assert.doesNotMatch(await personal.innerText(), /2:35/);
  await editDeadline();
  await p.fill('#dueTime', '00:00');
  await click('clearDue:due');
  assert.equal(await p.inputValue('#dueTime'), '');
  assert(await p.isDisabled('#dueTime'));
  assert(await p.isDisabled('#estimate [name=notify]'));
  assert(!await p.isChecked('#estimate [name=notify]'));
  await saveDeadline();
  assert.match(await personal.innerText(), /No date/);
  await editDeadline();
  await p.fill('#dueDate', '2026-09-08');
  await p.fill('#dueTime', '16:30');
  await saveDeadline();
  if (!process.env.BETA_LEGACY_TASKS) {
    const { id } = db.prepare("SELECT id FROM tasks WHERE title='Beta test item'").get();
    const key = 'nextblock.beta.due.demo-user.' + id;
    const currentTime = () =>
      db.prepare('SELECT due_time FROM task_details WHERE task_id=?').get(id)?.due_time;
    assert.equal(currentTime(), '16:30');
    await editDeadline();
    db.prepare("UPDATE tasks SET due_date='2026-09-10' WHERE id=?").run(id);
    await p.fill('#dueTime','13:45');
    await saveDeadline();
    await editDeadline();
    assert.equal(await p.inputValue('#dueDate'),'2026-09-10');
    assert.equal(await p.inputValue('#dueTime'),'13:45');
    db.prepare("UPDATE task_details SET due_time='16:30' WHERE task_id=?").run(id);
    await p.fill('#dueDate','2026-09-08');
    await saveDeadline();
    assert.equal(currentTime(), '16:30');
    // Simulate the date-only backend and a deadline set in this browser before the upgrade.
    db.prepare('UPDATE task_details SET due_time=NULL WHERE task_id=?').run(id);
    await p.evaluate((key) => localStorage.setItem(key, '2026-09-08T14:55'), key);
    let failures = 3;
    await p.route('**/api/v1/tasks/'+id,async route=>{
      if (route.request().postDataJSON()?.if_time_unset_on && failures>0) {
        failures--;
        return route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},json:{error:'Temporary failure'}});
      }
      await fixtureAPI(route);
    });
    await click('refresh');
    await personal.getByText(/2:55\sPM/).waitFor();
    await editDeadline();
    await p.fill('#taskMinutes','25');
    await p.click('#estimate button.primary');
    await p.locator('#app.refreshing').waitFor({state:'hidden'});
    assert.equal(currentTime(), null);
    assert.equal(await p.evaluate(key=>localStorage.getItem(key),key),'2026-09-08T14:55');
    await editDeadline();
    await p.fill('#dueDate','2026-09-09');
    await saveDeadline();
    assert.equal(await p.evaluate(key=>localStorage.getItem(key),key),'2026-09-09T14:55');
    await editDeadline();
    await p.fill('#taskMinutes','20');
    await p.fill('#dueDate','2026-09-08');
    await saveDeadline();
    assert.equal(currentTime(), '14:55');
    assert.equal(await p.evaluate((key) => localStorage.getItem(key), key), null);

    const other = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await other.route('https://nextblock.fyi/api/v1/**', fixtureAPI);
    const phone = await other.newPage();
    phone.setDefaultTimeout(9000);
    await phone.clock.setFixedTime(new Date('2026-09-08T13:50:00Z'));
    await phone.goto(origin, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await phone.click('#tokenMode summary');
    await phone.fill('#token', token);
    await phone.setChecked('#remember', false);
    await phone.click('#login button');
    await phone.click('[data-action="go:work"]:visible');
    await phone.locator('.workItem .clicktext').filter({ hasText: 'Beta test item' }).click();
    assert.equal(await phone.inputValue('#dueTime'), '14:55');
    assert.equal(await phone.inputValue('#taskMinutes'), '20');
    await phone.fill('#taskMinutes', '30');
    await phone.fill('#dueTime', '16:30');
    await phone.click('#estimate button.primary');
    await phone.getByText('Task updated', { exact: true }).waitFor();
    await phone.locator('.workItem .clicktext').filter({ hasText: 'Lab reflection' }).click();
    await phone.fill('#estimate input[name=minutes]', '15');
    await phone.click('#estimate button');
    await phone.getByText('Estimate saved', { exact: true }).waitFor();
    await other.close();
    assert.equal(currentTime(), '16:30');
    await p.evaluate((key) => localStorage.setItem(key, '2026-09-08T12:15'), key);
    await click('refresh');
    await personal.getByText(/4:30\sPM/).waitFor();
    assert.equal(currentTime(), '16:30');
    assert.equal(await p.evaluate((key) => localStorage.getItem(key), key), null);
  }
  await click('go:day');
  assert.equal(await p.locator('.pagehead [data-action="layouts"]').count(), 0);
  await click('go:settings');
  await click('layouts');
  await shot('layouts');
  await click('layout:0');
  await click('go:day');
  await p.locator('.kitGrid').waitFor();
  assert.equal(await p.locator('.kitDish').count(), 2);
  const agenda = p.locator('.kitGrid > .kitBlocks > .kitPeriod');
  assert.equal(await p.locator('.kitGrid .panel, .kitGrid h2').count(), 0);
  assert.equal(await agenda.count(), 8);
  assert.deepEqual(await agenda.first().locator('time').allTextContents(), ['7:45', '8:00']);
  assert.equal(await agenda.last().locator('time').last().textContent(), '2:40');
  assert.equal(await p.locator('.kitPeriod.live b').textContent(), 'Honors Chemistry');
  assert.equal(await p.locator('.kitPeriod.live .kitSymbol').textContent(), 'B');
  assert.equal(await p.locator('.kitPeriod.paint').count(), 8);
  assert.equal(await p.locator('.kitPeriod.live small').textContent(), 'Science 112');
  const currentBar = p.locator('.featured .ruler[role=progressbar]');
  assert.equal(await currentBar.getAttribute('aria-label'), 'Honors Chemistry progress');
  const progress = Number(await currentBar.getAttribute('aria-valuenow'));
  assert(progress > 0 && progress < 100);
  assert.equal(await currentBar.getAttribute('aria-valuenow'), await agenda.locator('.ruler').getAttribute('aria-valuenow'));
  assert((await p.locator('.featured .kitInfo').innerText()).includes(await currentBar.getAttribute('aria-valuetext')));
  await p.clock.setFixedTime(new Date('2026-09-08T13:51:00Z'));
  await click('today');
  assert(Number(await currentBar.getAttribute('aria-valuenow')) > progress);
  await p.clock.setFixedTime(new Date('2026-09-08T13:50:00Z'));
  await click('today');
  await p.locator('.kitPeriod.live').click();
  await p.locator('dialog[open]').waitFor();
  await click('close');
  assert.equal(
    await p.locator('.assignments .item').filter({ hasText: 'Lab reflection' }).locator('.check').count(),
    0,
  );
  assert.deepEqual(
    await p.locator('.gridweek button').evaluateAll((els) => els.map((el) => el.dataset.action)),
    Array.from({ length: 7 }, (_, i) => 'date:2026-09-' + String(6 + i).padStart(2, '0')),
  );
  await p.locator('.assignments .clicktext').filter({ hasText: 'Lab reflection' }).click();
  await p.locator('dialog[open]').waitFor();
  assert.equal(await p.locator('dialog #taskname, dialog .removeTask').count(), 0);
  if (!process.env.BETA_LEGACY_TASKS) {
    assert.equal(await p.inputValue('#estimate input[name=minutes]'), '15');
    await p.fill('#estimate input[name=minutes]', '');
    await p.click('#estimate button');
    await p.getByText('Estimate removed', { exact: true }).waitFor();
    assert.equal(db.prepare('SELECT count(*) n FROM assignment_estimates').get().n, 0);
  } else await click('close');
  await click('assignmentView:tomorrow');
  assert.equal(await p.locator('.assignmentList .item').count(), 0);
  await click('date:2026-09-09');
  assert((await p.locator('.assignmentList .item').count()) > 0);
  await click('today');
  await click('assignmentView:day');
  await p.locator('.assignments .clicktext').filter({ hasText: 'Beta test item' }).click();
  assert.equal(await p.inputValue('#dueTime'), '16:30');
  assert.equal(await p.inputValue('#taskMinutes'), process.env.BETA_LEGACY_TASKS ? '20' : '30');
  await p.fill('#estimate input[name=minutes]', '25');
  await p.click('#estimate button.primary');
  await p.getByText(/25 min estimated/).waitFor();
  await p.locator('.assignments .item').filter({ hasText: 'Beta test item' }).locator('.check').click();
  await p.locator('.assignments .item.done').filter({ hasText: 'Beta test item' }).waitFor();
  assert.equal(await p.locator('.toast').innerText(), 'Task completed');
  assert.equal(db.prepare("SELECT done FROM tasks WHERE title='Beta test item'").get().done, 1);
  const reopen = p.locator('.assignments .item.done').filter({hasText:'Beta test item'}).locator('.check');
  let finishReopen;
  const heldReopen = new Promise(resolve=>{finishReopen=resolve;});
  const taskRoute = '**/api/v1/tasks/'+db.prepare("SELECT id FROM tasks WHERE title='Beta test item'").get().id;
  await p.route(taskRoute,async route=>{await heldReopen;await fixtureAPI(route);},{times:1});
  await reopen.click();
  await p.locator('.check[aria-busy=true]').waitFor();
  await click('add');
  await p.fill('#taskname','Draft during checkbox save');
  finishReopen();
  await p.locator('.check[aria-busy=true]').waitFor({state:'hidden'});
  assert.equal(await p.inputValue('#taskname'),'Draft during checkbox save');
  await click('close');
  await p.locator('.assignments .item:not(.done)').filter({ hasText: 'Beta test item' }).waitFor();
  await click('assignmentView:upcoming');
  const tilePositions = () =>
    p
      .locator('.kitGrid button')
      .evaluateAll(async (els) => {
        // WebKit can still be releasing the button's pressed scale after the dialog opens.
        await Promise.allSettled(els.flatMap((el) => el.getAnimations().map((a) => a.finished)));
        return els.map((el) => [el.className, el.getBoundingClientRect().toJSON()]);
      });
  await shot('beforeTiles');
  const before = await tilePositions();
  const previews = p.locator('.previewClass');
  const expanded = p.locator('.previewClass[aria-expanded="true"]');
  assert.equal(await previews.count(), 7);
  assert.deepEqual(await p.locator('.previewMark').allTextContents(), ['', 'F', 'G', 'A', 'B', '', 'C']);
  assert.equal(await p.locator('.previewMark svg').count(), 2);
  const previewRect = await p.locator('.nextPreview').boundingBox();
  const period = previews.nth(2);
  const marker = period.locator('.previewMark');
  const restingY = (await marker.boundingBox()).y;
  const settlePreview = () =>
    p
      .locator('.previewClasses')
      .evaluate((el) =>
        Promise.allSettled(el.getAnimations({ subtree: true }).map((animation) => animation.finished)).then(
          () => {},
        ),
      );
  await period.evaluate((el) => {
    el.addEventListener('transitionrun', (event) => {
      el.dataset.transitions = (el.dataset.transitions || '') + ' ' + event.propertyName;
    });
  });
  await period.hover();
  await expanded.locator('.previewInfo').waitFor();
  await settlePreview();
  const transitions = ((await period.getAttribute('data-transitions')) || '').split(' ');
  for (const property of ['flex-basis', 'width', 'clip-path'])
    assert(transitions.includes(property), property);
  assert(Math.abs((await marker.boundingBox()).y - restingY) < 0.5);
  await shot('previewHover');
  assert.match(await expanded.innerText(), /Computer Science/);
  assert.match(await expanded.innerText(), /10:10 AM.*11:00 AM/);
  assert.deepEqual(await tilePositions(), before);
  assert.deepEqual(await p.locator('.nextPreview').boundingBox(), previewRect);
  await previews.nth(3).hover();
  await previews.nth(3).locator('.previewInfo').waitFor();
  await settlePreview();
  assert.equal(await expanded.count(), 1);
  assert(Math.abs((await marker.boundingBox()).y - restingY) < 0.5);
  await p.mouse.move(1, 1);
  assert.equal(await expanded.count(), 0);
  await p.locator('.previewDate').focus();
  await p.keyboard.press('Tab');
  assert.match(await expanded.innerText(), /Advisory/);
  await p.keyboard.press('Escape');
  assert.equal(await expanded.count(), 0);
  for (const selector of [
    '.kit-lunch',
    '.kit-current',
    '.kit-next',
    '.kit-due',
    '.kitBlocks .kitPeriod:nth-child(7)',
  ]) {
    await p.locator(selector).click();
    await p.locator('dialog[open]').waitFor();
    if (selector === '.kit-lunch' || selector.includes('nth-child')) {
      assert.equal(await p.locator('dialog .menuPair .diningcard').count(), 2);
      assert.equal(await p.locator('dialog .foodline:visible').count(), 6);
      assert.match(await p.locator('dialog').innerText(), /North Campus/);
      assert.match(await p.locator('dialog').innerText(), /South Campus/);
      await shot('blockMenu');
    }
    assert.deepEqual(await tilePositions(), before);
    await p.keyboard.press('Escape');
    assert.deepEqual(await tilePositions(), before);
  }
  await p.locator('.kit-bell').click();
  await p.locator('dialog .kitPeriod').first().waitFor();
  assert.equal(await p.locator('dialog .kitPeriod').count(), 8);
  await click('close');
  await p.setViewportSize({ width: 1360, height: 985 });
  await click('date:2026-09-09');
  await previews.nth(3).hover();
  await expanded.locator('.previewInfo').waitFor();
  await shot('previewAssembly');
  assert.match(await expanded.innerText(), /Assembly/);
  assert.match(await previews.nth(5).getAttribute('aria-label'), /Free.*Lunch/);
  await click('date:2026-09-10');
  assert.equal(await agenda.count(), 7);
  const lastBlock = await agenda.last().boundingBox();
  const blockGrid = await p.locator('.kitBlocks').boundingBox();
  const cards = await p.locator('.kitOther').boundingBox();
  assert(Math.abs(lastBlock.width - blockGrid.width) < 1);
  assert(Math.abs(lastBlock.y + lastBlock.height - cards.y - cards.height) < 1);
  await shot('sevenBlocks');
  await click('today');
  await p.setViewportSize({ width: 390, height: 844 });
  await previews.last().dispatchEvent('click', { pointerType: 'touch' });
  await expanded.locator('.previewInfo').waitFor();
  await shot('previewPhone');
  assert.match(await expanded.innerText(), /Precalculus/);
  await previews.last().dispatchEvent('click', { pointerType: 'touch' });
  assert.equal(await expanded.count(), 0);
  await p.locator('.kit-lunch').click();
  const mobileScroll = await p.locator('.workarea').evaluate((el) => el.scrollTop);
  await shot('menusMobile');
  await click('close');
  assert.equal(await p.locator('.workarea').evaluate((el) => el.scrollTop), mobileScroll);
  assert(await p.locator('.kit-current.featured').count());
  await click('profile');
  await shot('profilePhone');
  await p.locator('#profileMenu [data-action=appearance]').click();
  await p.locator('.appearance').waitFor();
  await click('go:day');
  await p.setViewportSize({ width: 1280, height: 820 });
  await click('date:2026-09-09');
  await p.getByRole('heading', { name: 'Wednesday, September 9' }).waitFor();
  await p.setViewportSize({ width: 850, height: 820 });
  await p.waitForFunction(() => {
    const date = document.querySelector('.dateHeading');
    return (
      date &&
      date.getBoundingClientRect().right <=
        document.querySelector('.pagehead > .flex').getBoundingClientRect().left &&
      date.innerText !== date.dataset.full
    );
  });
  await shot('shortMonth');
  await p.setViewportSize({ width: 1280, height: 820 });
  await p.getByRole('heading', { name: 'Wednesday, September 9' }).waitFor();
  await shot('longMonth');
  await click('today');
  const dayPositions = async () =>
    p.evaluate(() => {
      const geometry = (selector) => {
        const { x, y, width, height } = document.querySelector(selector).getBoundingClientRect();
        return [x, y, width, height];
      };
      return {
        nav: geometry('.pagehead > .flex'),
        days: geometry('.gridweek'),
        sidebar: geometry('.assignments'),
        filters: geometry('.assignments .switch'),
        footer: geometry('.assignmentFooter'),
      };
    });
  for (const [name, selector] of [
    ['Tile Kit', '.kitGrid'],
    ['Home Base', '.homeSchedule'],
  ]) {
    await click('go:settings');
    await p.selectOption('[data-pref=layout]', name);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector(selector);
    for (const width of [320, 390, 768, 825, 1024, 1280, 1536]) {
      await p.setViewportSize({ width, height: 844 });
      const bar = await p.locator('.kit-current .ruler').boundingBox();
      assert(bar && bar.width > 50 && bar.height >= 4, 'Visible class progress in ' + name + ' at ' + width);
      if (name === 'Tile Kit') {
        assert.equal(await agenda.count(), 8);
        const [first, second, third] = await agenda.evaluateAll((cards) =>
          cards.slice(0, 3).map((card) => {
            const { x, y } = card.getBoundingClientRect();
            return { x, y, color: getComputedStyle(card).backgroundColor };
          }),
        );
        assert(first.y === second.y && first.x < second.x && third.y > first.y);
        assert.notEqual(first.color, second.color);
        if (width > 730) {
          const left = await p.locator('.kitOther').boundingBox();
          const last = await agenda.last().boundingBox();
          assert(
            Math.abs(left.y + left.height - last.y - last.height) < 1,
            'Schedule and adjacent tiles should end together at ' + width,
          );
        }
        assert(await agenda.last().isVisible());
        assert.equal(await p.locator('dialog[open]').count(), 0);
        if (width === 390 || width >= 1280) {
          const last = await agenda.last().boundingBox();
          const bottom = width === 390 ? (await p.locator('.iconrail').boundingBox()).y : 844;
          assert(last.y + last.height <= bottom, 'Last period below the visible area at ' + width);
        }
      }
      if ([390, 1280, 1536].includes(width)) await shot(name.replace(' ', '') + width);
      const dock = await p.locator('.nextPreview').boundingBox();
      const edge = width <= 820 ? (await p.locator('.iconrail').boundingBox()).y : 844;
      assert(
        dock.y + dock.height <= edge && dock.y + dock.height > edge - 40,
        'pinned at ' + width + ' ' + JSON.stringify({ edge, dock }),
      );
      if (width === 390) {
        await p.locator('.workarea').evaluate((el) => (el.scrollTop = el.scrollHeight));
        assert(Math.abs((await p.locator('.nextPreview').boundingBox()).y - dock.y) < 2);
        await p.locator('.workarea').evaluate((el) => (el.scrollTop = 0));
      }
      const overflow = await p.locator('.workarea').evaluate((el) => el.scrollWidth - el.clientWidth);
      assert(overflow <= 2, name + ' overflow at ' + width + ' by ' + overflow);
    }
    if (name === 'Tile Kit') {
      for (const [width, height] of [
        [1360, 985],
        [1600, 1100],
        [2000, 1448],
        [1280, 720],
        [1366, 768],
        [1440, 900],
        [1920, 1080],
      ]) {
        await p.setViewportSize({ width, height });
        const last = await agenda.last().boundingBox();
        await shot('laptop' + width);
        const next = await p.locator('.nextPreview').boundingBox();
        const assignments = await p.locator('.assignments').boundingBox();
        assert(
          Math.abs(assignments.y + assignments.height - next.y - next.height) < 2 &&
            next.x + next.width <= assignments.x,
          'Assignment alignment at ' + width + ' ' + JSON.stringify({ last, next, assignments }),
        );
        assert(next.y >= last.y + last.height - 1);
        if (height >= 900)
          assert(
            Math.abs(height - next.y - next.height) < 40,
            'Footer should use the available height at ' +
              width +
              'x' +
              height +
              ' actual ' +
              (next.y + next.height),
          );
        assert(
          last.y + last.height <= height,
          'Last block ends at ' + (last.y + last.height) + ' on ' + width + 'x' + height,
        );
      }
      await p.setViewportSize({ width: 1536, height: 844 });
    }
    if (name === 'Home Base') {
      const target = p.locator('.homePeriod:not(.selected)').first();
      const subject = await target.locator('.grow').innerText();
      await target.click();
      assert.equal(await p.locator('.homeHero .kitTitle').innerText(), subject);
      assert.equal(await p.locator('.homeHero .ruler').count(), 0);
      assert(await p.locator('.homePeriod .ruler').isVisible());
      assert.equal(await p.locator('.schoolLunch').count(), 2);
    }
    const weekdayPositions = await dayPositions();
    await click('date:2026-09-06');
    await p.locator('.noSchool').waitFor();
    const weekendPositions = await dayPositions();
    assert.deepEqual(weekendPositions.nav, weekdayPositions.nav);
    assert.deepEqual(weekendPositions.days, weekdayPositions.days);
    assert.deepEqual(weekendPositions.filters, weekdayPositions.filters);
    if (name === 'Tile Kit') {
      assert.deepEqual(weekendPositions, weekdayPositions);
      assert.equal(await p.locator('.dashAside .schoolLunch').count(), 0);
    }
    assert.equal(await agenda.count(), 0);
    assert.equal(await p.locator('.previewDate').getAttribute('data-action'), 'day:2026-09-08');
    await shot(name.replace(' ', '') + 'Weekend');
    if (name === 'Tile Kit') {
      await p.clock.setFixedTime(new Date('2026-09-06T17:00:00Z'));
      await p.reload({ waitUntil: 'domcontentloaded' });
      await p.locator('.noSchool').waitFor();
      assert.equal(await p.locator('.daybutton.active').getAttribute('data-action'), 'date:2026-09-06');
      await p.locator('.previewDate').click();
      assert.equal(await p.locator('.daybutton.active').getAttribute('data-action'), 'date:2026-09-08');
    }
    await p.clock.setFixedTime(new Date('2026-09-08T21:00:00Z'));
    await click('today');
    assert.equal(await p.locator('.kit-current .ruler').count(), 0);
    assert.equal(await p.locator('.previewDate').getAttribute('data-action'), 'day:2026-09-09');
    await shot(name.replace(' ', '') + 'AfterHours');
    await p.clock.setFixedTime(new Date('2026-09-08T13:50:00Z'));
    await click('today');
    await p.waitForSelector(selector);
    await click('go:settings');
    await p.selectOption('[data-pref=mode]', 'Dark');
    await p.check('[data-pref=compact]');
    await p.check('[data-pref=lightRail]');
    await click('go:day');
    await p.setViewportSize({ width: 390, height: 844 });
    assert(await p.locator('.iconrail.skin .square[aria-current=page]').count());
    await shot(name.replace(' ', '') + 'Compact');
    await p.setViewportSize({ width: 1536, height: 844 });
    await click('go:settings');
    await p.uncheck('[data-pref=compact]');
    await p.uncheck('[data-pref=lightRail]');
    for (const key of ['meal', 'due', 'earlier']) await p.uncheck('[data-pref=' + key + ']');
    await click('go:day');
    assert.equal(
      await p.locator('.assignments,.kit-lunch,.schoolLunch,.homePeriod.past,.kitPeriod.past').count(),
      0,
    );
    if (name === 'Tile Kit') assert.equal(await agenda.count(), 6);
    await click('go:settings');
    for (const key of ['meal', 'due', 'earlier']) await p.check('[data-pref=' + key + ']');
    await click('go:day');
    await shot(name.replace(' ', '') + 'Dark');
    await click('go:settings');
    await p.selectOption('[data-pref=mode]', 'System');
    await click('go:day');
    await click('go:week');
    await p.locator('.timetable').waitFor();
    await click('go:day');
  }
  const longTitle = 'X'.repeat(285);
  db.prepare('UPDATE tasks SET title=? WHERE title=?').run(longTitle, 'Beta test item');
  await p.setViewportSize({ width: 390, height: 844 });
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.getByText(longTitle, { exact: true }).waitFor();
  assert(await p.locator('.workarea').evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.equal(await p.locator('.pagehead [data-action="layouts"]').count(), 0);
  await click('go:settings');
  await click('layouts');
  await shot('layouts');
  await click('layout:0');
  await click('go:day');
  assert(await p.locator('.workarea').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await click('go:work');
  await p.locator('.workItem .clicktext').filter({ hasText: longTitle }).click();
  await p.setViewportSize({ width: 320, height: 600 });
  await p.emulateMedia({ colorScheme: 'dark' });
  assert.equal(await p.inputValue('#taskname'), longTitle);
  const fitsDialog = () => p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth);
  assert(await fitsDialog());
  await shot('longTaskEditor');
  await click('deleteTask');
  assert(await fitsDialog());
  await click('close');
  assert.equal(await p.inputValue('#taskname'), longTitle);
  await click('close');
  await p.emulateMedia({ colorScheme: 'light' });
  await p.setViewportSize({ width: 390, height: 844 });
  db.prepare('UPDATE tasks SET title=? WHERE title=?').run('Beta test item', longTitle);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.locator('.kitGrid').waitFor();
  await click('go:settings');
  await p.selectOption('[data-pref=layout]', 'Timeline');
  await click('go:work');
  await editDeadline();
  assert.equal(await p.inputValue('#dueTime'), '16:30');
  assert(await p.locator('dialog').evaluate((el) => el.scrollWidth <= el.clientWidth));
  assert.equal(await p.inputValue('#taskMinutes'), '25');
  await shot('phoneDeadline');
  await click('deleteTask');
  await shot('phoneDelete');
  await click('keepTask');
  await p.check('.completion input');
  await p.click('#estimate button.primary');
  await personal.waitFor({ state: 'hidden' });
  assert.equal(db.prepare("SELECT done FROM tasks WHERE title='Beta test item'").get().done, 1);
  await click('filter:Done');
  await editDeadline();
  assert(await p.isChecked('.completion input'));
  await click('deleteTask');
  await p.route(
    'https://nextblock.fyi/api/v1/tasks/*',
    (route) => route.fulfill({ status: 503, headers: { 'access-control-allow-origin': '*' } }),
    { times: 1 },
  );
  await click('confirmDelete');
  await p.getByText(/Could not delete this task/).waitFor();
  assert.equal(db.prepare("SELECT count(*) n FROM tasks WHERE title='Beta test item'").get().n, 1);
  await click('confirmDelete');
  await p.getByText('Task deleted', { exact: true }).waitFor();
  await personal.waitFor({ state: 'hidden' });
  assert.equal(db.prepare("SELECT count(*) n FROM tasks WHERE title='Beta test item'").get().n, 0);
  await click('filter:Open');
  const checkWeek = async (rows = false) => {
    const sizes = await p.locator('.weekDay').evaluateAll((days) =>
      days.map((d) => {
        const box = d.getBoundingClientRect();
        return [box.height, d.lastElementChild.getBoundingClientRect().bottom - box.top];
      }),
    );
    assert.equal(sizes.length, 5);
    for (const [height, bottom] of sizes) {
      assert(Math.abs(height - sizes[0][0]) < 1, 'Week day heights differ');
      assert(Math.abs(bottom - height) < 1, 'Last period should reach the bottom');
    }
    assert.equal(await p.locator('.closedDay').count(), 1);
    assert.equal(await p.locator('.weekRows').count(), Number(rows));
    if (rows) {
      const widths = await p
        .locator('.weekDay')
        .evaluateAll((days) => days.map((day) => day.lastElementChild.getBoundingClientRect().right));
      assert(Math.max(...widths) - Math.min(...widths) < 1, 'Rows end at different positions');
      if (p.viewportSize().width >= 1280)
        assert(
          await p.locator('.weekRows').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          'Week cropped at desktop width',
        );
    }
  };
  const checkSize = async (page, width) => {
    if (page === 'week') await checkWeek();
    const overflow = await p.locator('.workarea').evaluate((el) => el.scrollWidth - el.clientWidth);
    assert(overflow <= 2, 'Overflow on ' + page + ' at ' + width + ' by ' + overflow);
    if (page === 'week' || page === 'Planner') {
      const now = await p.locator('.tile.live .tag').first().boundingBox();
      assert(now.height < 26, 'Now should stay on one line at ' + width);
    }
    if ([390, 1280].includes(width)) await shot(page + width);
  };
  for (const width of [320, 390, 768, 1120, 1280, 1536]) {
    await p.setViewportSize({ width, height: 844 });
    for (const layout of ['Daybook', 'Focus', 'Planner', 'Ledger', 'Timeline']) {
      await click('go:settings');
      await p.selectOption('[data-pref=layout]', layout);
      await click('go:day');
      await checkSize(layout, width);
      assert(await p.locator('.ruler').first().isVisible(), 'Current class progress in ' + layout + ' at ' + width);
    }
    for (const page of ['day', 'week', 'lunch', 'classes', 'work', 'settings', 'search']) {
      await click('go:' + (page === 'week' ? 'day' : page));
      if (page === 'week') await click('go:week');
      await checkSize(page, width);
    }
  }
  await click('go:settings');
  assert.equal(await p.locator('.themeChoice').count(), 9);
  const appearance = () =>
    p
      .locator('#app')
      .evaluate((el) =>
        ['--paper', '--green', '--tile-sky'].map((name) => getComputedStyle(el).getPropertyValue(name)),
      );
  const pine = await appearance();
  await click('color:Plum');
  const plum = await appearance();
  assert(pine.every((v, i) => v !== plum[i]));
  await click('style:Stripe');
  await p.fill('[data-pref=blockA]', '#335599');
  await p.fill('[data-pref=accent]', '#ffee55');
  await p.fill('[data-pref=tilelime]', '#d5aaed');
  await p.reload({ waitUntil: 'domcontentloaded' });
  await click('go:settings');
  assert.equal(await p.inputValue('[data-pref=accent]'), '#ffee55');
  assert.equal(await p.inputValue('[data-pref=tilelime]'), '#d5aaed');
  await click('color:Lagoon');
  assert.equal(await p.inputValue('[data-pref=blockA]'), '#335599');
  await p.selectOption('[data-pref=mode]', 'Dark');
  await p.selectOption('[data-pref=layout]', 'Tile Kit');
  await p.setViewportSize({ width: 1280, height: 844 });
  await shot('settingsDark');
  await click('go:day');
  await shot('lagoonDay');
  await click('go:week');
  await checkWeek();
  await shot('stripeWeek');
  await click('go:settings');
  await click('resetBlocks');
  assert.notEqual(await p.inputValue('[data-pref=blockA]'), '#335599');
  await click('reset');
  assert.equal(await p.inputValue('[data-pref=layout]'), 'Tile Kit');
  assert.deepEqual(await appearance(), pine);
  await click('color:Graphite');
  await p.selectOption('[data-pref=mode]', 'Dark');
  const grey = await p.inputValue('[data-pref=blockA]');
  await p.check('[data-pref=vivid]');
  assert.notEqual(await p.inputValue('[data-pref=blockA]'), grey);
  const colors = {
    blockA: '#ffcc00',
    blockB: '#281077',
    tilesky: '#00ff88',
    accent: '#ffe100',
    paperDark: '#181721',
  };
  for (const [key, value] of Object.entries(colors)) await p.fill('[data-pref=' + key + ']', value);
  const submitTheme = async (name) => {
    await p.fill('#themeName', name);
    await p.click('#themeForm button.primary');
  };
  await click('saveTheme');
  await p.fill('#themeName', 'After dark');
  await shot('themeDialog');
  await p.click('#themeForm button.primary');
  const saved = p.locator('.savedChoice');
  await saved.first().waitFor();
  await shot('vividSettings');
  await click('go:day');
  await shot('vividDay');
  const swatch = (selector) =>
    p
      .locator(selector)
      .first()
      .evaluate((el) => {
        const style = getComputedStyle(el);
        return [style.backgroundColor, style.color];
      });
  assert.deepEqual(await swatch('.kitPeriod:has(.kitSymbol:text-is("A"))'), [
    'rgb(255, 204, 0)',
    'rgb(0, 0, 0)',
  ]);
  assert.deepEqual(await swatch('.kitPeriod.live'), ['rgb(40, 16, 119)', 'rgb(255, 255, 255)']);
  await click('go:week');
  await checkWeek();
  await shot('vividWeek');
  await click('go:settings');
  await click('reset');
  assert.equal(await saved.count(), 1);
  await p.reload({ waitUntil: 'domcontentloaded' });
  await click('go:settings');
  await saved.first().click();
  assert.equal(await p.inputValue('[data-pref=mode]'), 'Dark');
  assert(await p.isChecked('[data-pref=vivid]'));
  for (const [key, value] of Object.entries(colors))
    assert.equal(await p.inputValue('[data-pref=' + key + ']'), value);
  await p.setViewportSize({ width: 390, height: 844 });
  await shot('vivid390');
  await click('saveTheme');
  await submitTheme('AFTER DARK');
  assert.match(await p.textContent('#themeForm .error'), /already/);
  await submitTheme('Second');
  assert.equal(await saved.count(), 2);
  await p.fill('[data-pref=blockA]', '#dd4400');
  await p.locator('[data-action^="saveTheme:"]').click();
  const longName = 'My <favorite> & ' + 'X'.repeat(24);
  await submitTheme(longName);
  assert.equal(await saved.first().textContent(), longName);
  await p.setViewportSize({ width: 320, height: 844 });
  await saved.last().click();
  assert.equal(await p.inputValue('[data-pref=blockA]'), colors.blockA);
  await saved.first().click();
  assert.equal(await p.inputValue('[data-pref=blockA]'), '#dd4400');
  await shot('saved320');
  await checkSize('settings', 320);
  const remove = p.locator('[data-action^="removeTheme:"]');
  await remove.click();
  await p.locator('#themeForm [data-action=close]').click();
  assert.equal(await saved.count(), 2);
  for (let i = 2; i > 0; i--) {
    await saved.first().click();
    await remove.click();
    await p.click('#themeForm button.danger');
    assert.equal(await saved.count(), i - 1);
  }
  await click('reset');
  await p.setViewportSize({ width: 1280, height: 844 });
  for (const [key, value] of Object.entries({
    weekLayout: 'Rows',
    workLayout: 'By class',
    classLayout: 'List',
    mealLayout: 'Week first',
    mode: 'Dark',
    layout: 'Planner',
  })) {
    await p.selectOption('[data-pref=' + key + ']', value);
  }
  assert(await p.locator('#app.dark').count());
  await click('go:classes');
  assert.equal(await p.locator('.boardcard').count(), 0);
  await click('go:day');
  await click('go:week');
  assert.equal(await p.locator('.timetable').count(), 0);
  for (const width of [320, 390, 768, 1280, 1536]) {
    await p.setViewportSize({ width, height: 844 });
    await checkWeek(true);
    await checkSize('rows', width);
  }
  await click('go:lunch');
  assert(await p.locator('.menutable').count());
  await click('menuView:full');
  await click('lunchDate:2026-09-09');
  assert((await p.locator('.lunchDay').boundingBox()).y < 400);
  const picker = await p.locator('.lunchDay .lunchOrder').boundingBox();
  assert(picker.y >= 0 && picker.y + picker.height <= p.viewportSize().height);
  await click('go:work');
  assert(await p.locator('.clicktext').count());
  await click('go:day');
  await p.waitForSelector('.timetable');
  revokeApiToken(db, 'demo-user', record.id);
  await click('refresh');
  await p.waitForSelector('#login');
  assert(!(await p.evaluate(() => JSON.stringify(sessionStorage).includes('wc_pat_'))));
  await p.setViewportSize({ width: 390, height: 844 });
  await shot('mobile-login');
  await p.waitForSelector('#oauthStart:enabled');
  await p.reload({ waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#oauthStart');
  assert.deepEqual(errors, []);
  console.log(
    'Token, schedule, lunches, classes, task writes, layouts, revocation and responsive checks passed.',
  );
} finally {
  await browser?.close();
  await stopHost();
  if (host) await rm(sessionFile, { force: true });
  api.closeAllConnections();
  api.close();
  db.close();
}
