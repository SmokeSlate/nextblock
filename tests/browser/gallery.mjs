import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

export const instant = new Date('2026-09-08T14:00:00Z');

export async function launchBrowser({visual = false} = {}) {
  const executablePath = process.env.CHROMIUM || chromium.executablePath();
  return chromium.launch({
    headless: true,
    // Keep text edges independent of monitor subpixel order and GPU availability.
    args: visual ? ['--disable-lcd-text', '--disable-gpu', '--force-color-profile=srgb'] : [],
    ...(process.env.CHROMIUM || existsSync(executablePath) ? {executablePath} : {channel:'chrome'}),
  });
}

export async function withDemo(run, customize = () => {}, checkout = '.') {
  // Use the same capture code on both sides, even if the base predates this suite.
  const load = name => import(pathToFileURL(resolve(checkout, 'server', name + '.mjs')));
  const [{createApp}, {openDatabase}, {seedDemo}, {createDiagnostics}] = await Promise.all(
    ['app','db','demo','diagnostics'].map(load));
  const db = openDatabase(':memory:');
  seedDemo(db);
  customize(db);
  const env = {
    demo:true, key:randomBytes(32), origin:'http://127.0.0.1', domains:['example.invalid'],
    admins:[], verifiedStudents:[], canvasReady:false, automation:false,
  };
  const diagnostics = createDiagnostics(db, {output:{log(){}, warn(){}, error:console.error}});
  const server = createApp(db, env, {diagnostics, providerFetch:async () => {
    throw Error('External providers are disabled in screenshot tests');
  }});
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  env.origin += ':' + server.address().port;
  try {
    await run(env.origin);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    db.close();
  }
}

const sections = {
  profile: '#accountSettings', appearance: '.themeChoice', colors: '[data-pref="blockA"]',
  schedule: '#full-assignment-page', classes: '#course-search', connections: '#classroom-sync',
  calendar: '#prefs', devices: '#pwa-form', privacy: '#automatic-bug-reports',
  access: '[data-action="new-api-token"]',
};

export async function visitGallery(context, shot) {
  const page = await context.newPage();
  await page.goto('/');
  await shot(page, 'login', '#demoLogin');
  for (const hash of ['settings','admin']) {
    await page.goto('/manage?login=' + hash + '#' + hash);
    await shot(page, 'login-' + hash, '.unlock button');
  }
  const login = await page.evaluate(async () => (await fetch('/api/demo', {method:'POST'})).status);
  assert.equal(login, 200);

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
    const content = {
      analytics: '#admin-analytics table',
      students: '#student-directory-results .student-admin-list article:has-text("Alex Student")',
    };
    for (const key of tabs) {
      const selector = `.admin-toolbar [data-admin-tab="${key}"]`;
      await tab.locator(selector).dispatchEvent('click');
      await shot(tab, 'admin-' + key, content[key] ?? selector + '.active');
    }
    await tab.close();
  }
  async function policies() {
    const tab = await context.newPage();
    for (const key of ['privacy','terms']) {
      await tab.goto('/' + key);
      await shot(tab, key, `header [aria-current="page"][href="/${key}"]`);
    }
    await tab.close();
  }
  await dashboard();
  await page.close();
  await admin();
  await policies();
}
