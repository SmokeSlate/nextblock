import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { launchBrowser, withDemo, instant } from './gallery.mjs';
import { captureWeb, screenshot } from './visual-cases.mjs';
import { readPng, review } from './visual-diff.mjs';

const {values} = parseArgs({options:{
  update:{type:'boolean'}, probe:{type:'boolean'}, native:{type:'string'}, reference:{type:'string'},
}});
const nativeCases = {
  windows:['day-light','day-dark'], android:['day-light','day-dark'],
  macos:['day-light','work-dark','classes-light','lunch-dark'],
  ios:['day-light','work-dark','classes-light','lunch-dark'],
};
if (values.native !== undefined) assert.ok(Object.hasOwn(nativeCases, values.native), 'Unknown native target');
if (values.probe) assert.ok(!values.update && !values.native, 'Run the probe separately');
if (values.reference !== undefined)
  assert.ok(values.reference && values.update && !values.native, 'Use --reference only with visual:update for web');

async function probe(browser, origin) {
  const page = await browser.newPage({viewport:{width:390,height:844}, serviceWorkers:'block', reducedMotion:'reduce'});
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.clock.setFixedTime(instant);
  await page.goto(origin);
  const button = page.locator('#demoLogin');
  await button.waitFor();
  const clean = await screenshot(page);
  await review(browser, 'probe', true, async save => {
    await save('deliberate-change', clean);
    await save('restored', clean);
  });
  const failures = await review(browser, 'probe', false, async save => {
    try {
      await button.evaluate(el => el.style.setProperty('background', '#ff00ff', 'important'));
      await save('deliberate-change', await screenshot(page));
    } finally {
      await button.evaluate(el => el.style.removeProperty('background'));
    }
    await save('restored', await screenshot(page));
  });
  assert.deepEqual(failures.map(row => [row.id, row.status]), [['deliberate-change', 'changed']]);
  console.log('Probe passed. Only the deliberate change failed comparison.');
}

const browser = await launchBrowser({visual:true});
try {
  if (values.probe) {
    await withDemo(origin => probe(browser, origin));
  } else {
    const target = values.native ?? 'web';
    const failures = await review(browser, target, values.update, async save => {
      if (!values.native) return captureWeb(browser, save, values.reference);
      for (const id of nativeCases[target])
        await save(id, await readPng('test-results/visual/input/' + target + '/' + id + '.png'));
    });
    if (failures.length) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
