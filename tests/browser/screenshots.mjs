import assert from 'node:assert/strict';
import { mkdir, readdir, unlink } from 'node:fs/promises';
import { instant, launchBrowser, visitGallery, withDemo } from './gallery.mjs';

const output = 'test-results/screenshots';
async function capture(browser, origin, device, viewport) {
  const mobile = device === 'mobile';
  const context = await browser.newContext({
    baseURL: origin, viewport, isMobile: mobile, hasTouch: mobile,
    reducedMotion: 'reduce', timezoneId: 'America/New_York',
  });
  // Match the school day seeded with assignments and lunch menus.
  await context.clock.setFixedTime(instant);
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

  await visitGallery(context, shot);
  assert.deepEqual(errors, []);
  await context.close();
  return names.sort();
}

console.time('Screenshots');
await mkdir(output, {recursive:true});
for (const file of await readdir(output)) {
  if (/^[a-z0-9-]+-(desktop|mobile)\.jpg$/.test(file)) await unlink(output + '/' + file);
}
const browser = await launchBrowser();
try {
  await withDemo(async origin => {
    const [desktop, mobile] = await Promise.all([
      capture(browser, origin, 'desktop', {width:1440, height:900}),
      capture(browser, origin, 'mobile', {width:390, height:844}),
    ]);
    assert.deepEqual(desktop, mobile);
    console.log(desktop.length, 'pages per viewport:', desktop.join(', '));
  });
} finally {
  await browser.close();
  console.timeEnd('Screenshots');
}
