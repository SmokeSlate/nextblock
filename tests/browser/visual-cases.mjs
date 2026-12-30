import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { instant, visitGallery, withDemo } from './gallery.mjs';

const devices = [
  ['phone', 390, 844, 'light', { workLayout:'List', classLayout:'List' }],
  ['tablet', 820, 1180, 'dark', { workLayout:'By class', weekLayout:'Rows', mealLayout:'Week first' }],
  ['desktop', 1440, 900, 'light', {}],
];

// Rotate the other palettes through the day layouts instead of a full Cartesian product.
const variants = [
  ['phone', 'Home Base', 'Indigo', 'Dark', '.dashboard.home'],
  ['tablet', 'Timeline', 'Cobalt', 'Light', '.timeline'],
  ['desktop', 'Daybook', 'Plum', 'Dark', '.workarea .item[data-action^="class:"]'],
  ['phone', 'Focus', 'Clay', 'Light', '.focusHero'],
  ['tablet', 'Planner', 'Ink', 'Dark', '.timetable, .weekDay'],
  ['desktop', 'Ledger', 'Lagoon', 'Light', '.ledger'],
  ['phone', 'Daybook', 'Rose', 'Dark', '.workarea .item[data-action^="class:"]'],
  ['desktop', 'Tile Kit', 'Graphite', 'Dark', '.dashboard.kit'],
];
const title = 'Lab reflection on reaction rates and temperature changes in three experimental conditions with an unusually long appendix';

function seed(db) {
  const result = db.prepare("UPDATE assignments SET title=? WHERE user_id='demo-user' AND title LIKE 'Lab reflection%'").run(title);
  assert.equal(result.changes, 1);
}

async function prepare(page) {
  await page.waitForFunction(async () => {
    const faces = await document.fonts.load('16px NB');
    if (!faces.length) throw Error('Missing bundled font');
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, image => image.decode()));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return true;
  }, null, {timeout:8000});
}

export async function screenshot(page) {
  await prepare(page);
  return page.screenshot({ animations:'disabled', caret:'hide', scale:'css', timeout:8000 });
}

async function deviceCases(browser, origin, save, [name, width, height, colorScheme, layout]) {
  const context = await browser.newContext({
    baseURL:origin, viewport:{width,height}, isMobile:name !== 'desktop', hasTouch:name !== 'desktop',
    locale:'en-US', timezoneId:'America/New_York', reducedMotion:'reduce', colorScheme,
    deviceScaleFactor:1, serviceWorkers:'block',
  });
  context.setDefaultTimeout(8000);
  const errors = [];
  context.on('weberror', event => errors.push(event.error().message));
  await context.clock.setFixedTime(instant);
  await context.addInitScript(prefs => {
    // A blocked registration leaves navigator.serviceWorker.ready pending forever.
    delete Navigator.prototype.serviceWorker;
    if (location.protocol !== 'http:') return;
    if (!localStorage.getItem('nextblock.beta.preferences'))
      localStorage.setItem('nextblock.beta.preferences', JSON.stringify(prefs));
  }, layout);
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) {
      errors.push('Blocked ' + url.origin);
      return route.abort();
    }
    if (url.pathname === '/api/admin/analytics') return route.fulfill({json:{
      end:'2026-09-08', activeAccounts:3, accounts:{new:1,total:5,opted_in:2},
      activity:[{day:'2026-09-08',active:3}],
      traffic:[{day:'2026-09-08',channel:'web',requests:24,errors:1,elapsed_ms:240}],
    }});
    return route.continue();
  });
  async function shot(page, key, ready) {
    const id = name + '-' + key;
    try {
      await page.locator(ready).first().waitFor({state:'attached'});
      assert.equal(await page.locator('[data-retry]').count(), key === 'calendar-error' ? 1 : 0);
      if (key === 'settings-schedule') {
        for (const [pref, value] of Object.entries(layout))
          assert.equal(await page.locator('[data-pref="' + pref + '"]').inputValue(), value);
      }
      if (key === 'settings-appearance') assert.equal(await page.locator('.themeChoice').count(), 9);
      await save(id, await screenshot(page));
    } catch (error) {
      throw new Error(id + ': ' + error.message + ' ' + errors.join(', '));
    }
  }
  try {
    if (name === 'desktop') {
      const shell = await context.newPage();
      await shell.addInitScript(() => Object.defineProperty(navigator, 'userAgent', {value:'WickCentralTauri'}));
      await shell.route(origin + '/api/public/config', route => route.fulfill({json:{appsScriptReady:true}}));
      await shell.route(origin + '/oauth/native/start', route => route.fulfill({json:{
        browser_url:origin + '/oauth/native/connect', display_code:'482-316', expires_in:60,
      }}));
      await shell.route(origin + '/oauth/native/poll', route => route.fulfill({json:{status:'pending'}}));
      await shell.goto('/');
      await shell.getByRole('button', {name:'Connect Google Classroom'}).click();
      await shot(shell, 'tauri-approval', 'dialog[open] a');
      await shell.close();
    }
    await visitGallery(context, shot);
    const page = await context.newPage();
    await page.goto('/#classes/course/demo-B');
    await shot(page, 'course', '#classQuery');
    await page.getByText(title, {exact:true}).first().dispatchEvent('click');
    await shot(page, 'assignment-long', 'dialog[open] #estimate');
    assert.ok((await page.locator('dialog[open]').innerText()).includes(title));
    await page.keyboard.press('Escape');
    await page.locator('.iconrail [data-action="go:search"]').dispatchEvent('click');
    await page.locator('#query').fill('nonexistent zebrafish');
    await page.getByText('No classes found.', {exact:true}).waitFor();
    await page.getByText('No work in this view.', {exact:true}).waitFor();
    await shot(page, 'search-empty', '#query');
    await page.route(origin + '/api/automation', r => r.fulfill({status:503,json:{error:'Calendar unavailable. Try again later.'}}));
    await page.goto('/#settings/calendar');
    await shot(page, 'calendar-error', '[data-retry]');
    assert.equal(await page.locator('[data-account-content] [role=alert]').innerText(), 'Calendar unavailable. Try again later.');
    for (const [device, day, color, mode, ready] of variants) {
      if (name !== device) continue;
      await page.evaluate(prefs => localStorage.setItem('nextblock.beta.preferences', JSON.stringify(prefs)),
        {layout:day, color, mode, compact:color === 'Ink', vivid:color === 'Graphite'});
      await page.goto('/');
      await page.locator(ready).first().waitFor();
      assert.equal(await page.locator('#app').evaluate(app => app.classList.contains('dark')), mode === 'Dark');
      await shot(page, (day + '-' + color + '-' + mode).toLowerCase().replaceAll(' ', '-'), ready);
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

export async function captureWeb(browser, save, checkout) {
  // Node's mock Date leaves real network timers and Playwright timeouts running.
  mock.timers.enable({apis:['Date'], now:instant});
  try {
    await withDemo(async origin => {
      for (const device of devices) {
        await deviceCases(browser, origin, save, device);
        console.log('Captured ' + device[0]);
      }
    }, seed, checkout);
  } finally {
    mock.timers.reset();
  }
}
