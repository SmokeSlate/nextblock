import assert from 'node:assert/strict';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Ignore faint antialiasing noise. A changed small icon should still fail on desktop.
const channelTolerance = 16;
const fraction = 0.0001;
const maxPixels = 4_000_000;
const maxBytes = 16_000_000;

export async function readPng(file) {
  const chunks = [];
  let bytes = 0;
  // Read at most one byte beyond the cap, even for a growing file.
  for await (const chunk of createReadStream(file, {end:maxBytes})) {
    bytes += chunk.length;
    assert.ok(bytes <= maxBytes, 'PNG exceeds 16 MB: ' + file);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

function size(png) {
  assert.ok(png.length <= maxBytes && png.subarray(0, 16).toString('hex') === '89504e470d0a1a0a0000000d49484452'
    && png.subarray(-12).toString('hex') === '0000000049454e44ae426082', 'Expected a complete, bounded PNG');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  assert.ok(width > 0 && height > 0 && width * height <= maxPixels, 'Image exceeds pixel budget');
  return {width, height};
}

export async function compare(canvas, expected, actual) {
  const before = size(expected), after = size(actual);
  if (before.width !== after.width || before.height !== after.height)
    return {status:'resized', before, after};
  const limit = Math.floor(fraction * after.width * after.height);
  if (expected.equals(actual)) return {status:'passed', changed:0, limit};
  // Use Chromium's PNG decoder in an empty page, independent of the application.
  return canvas.evaluate(async ({images, tolerance, limit, width, height}) => {
    const surface = document.createElement('canvas');
    surface.width = width;
    surface.height = height;
    const ctx = surface.getContext('2d', {willReadFrequently:true});
    async function decode(base64) {
      const image = new Image();
      image.src = 'data:image/png;base64,' + base64;
      await image.decode();
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(image, 0, 0);
      return ctx.getImageData(0, 0, width, height);
    }
    const a = (await decode(images[0])).data;
    const diff = await decode(images[1]), b = diff.data;
    let changed = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]),
          Math.abs(a[i+2]-b[i+2]), Math.abs(a[i+3]-b[i+3])) > tolerance) {
        changed++;
        b[i] = 232;
        b[i+1] = 0;
        b[i+2] = 87;
      } else {
        b[i] = b[i+1] = b[i+2] = 170 + Math.round(b[i+1] / 3);
      }
      b[i+3] = 255;
    }
    if (changed <= limit) return {status:'passed', changed, limit};
    ctx.putImageData(diff, 0, 0);
    return {status:'changed', changed, limit, png:surface.toDataURL().split(',')[1]};
  }, {images:[expected, actual].map(png => png.toString('base64')), tolerance:channelTolerance, limit, ...after});
}

const validId = /^[a-z0-9-]{1,80}$/;
const good = status => ['recorded','passed'].includes(status);
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function html(label, rows, failures) {
  const cards = rows.map(({id,status,changed,limit,before,after}) => {
    const metric = before ? before.width+'×'+before.height+' to '+after.width+'×'+after.height :
      changed == null ? '' : changed+' pixels changed, limit '+limit;
    const files = ['recorded','missing'].includes(status) ? ['actual'] : status === 'removed' ? ['baseline'] :
      status === 'changed' ? ['baseline','actual','diff'] : ['baseline','actual'];
    return `<details ${good(status) ? '' : 'open'}><summary><b>${status}</b> ${id} <small>${metric}</small></summary>
      <div>${files.map(folder => `<a href="${folder}/${id}.png">${folder}<img loading="lazy" alt="${folder}" src="${folder}/${id}.png"></a>`).join('')}</div></details>`;
  });
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Next Block visual review</title><style>
body{margin:3vw;background:#faf9f6;color:#193e36;font:16px/1.6 system-ui}
details{border-top:1px solid #ccc;padding:.6rem}summary{cursor:pointer}small{color:#555}
b{display:inline-block;width:6rem}details[open] b{color:#af2041}
div{display:flex;gap:1rem}a{flex:1;min-width:0;color:inherit}img{display:block;width:100%}
@media(max-width:700px){div{display:block}}
</style><h1>Next Block visual review</h1><p>${escape(label)} · ${rows.length} checks · ${failures} failures</p>
<p>Pink pixels differ by more than ${channelTolerance} in an RGBA channel. Up to ${fraction*100}% of the image may change. Open an image at full size to inspect it.</p>
${cards.join('\n')}`;
}

export async function review(browser, target, update, capture) {
  const dir = 'test-results/visual/' + target;
  const baseline = dir + '/baseline';
  const manifest = baseline + '/manifest.json';
  const label = target + ' · ' + process.platform + ' ' + process.arch + ' · Chromium ' + browser.version();
  await Promise.all(['actual','diff','baseline'].map(folder => mkdir(dir + '/' + folder, {recursive:true})));
  let previous;
  if (!update) {
    try { previous = JSON.parse(await readFile(manifest, 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw Error('No baseline for ' + target + '. Record a reviewed checkout with npm run visual:update first.');
    }
    if (previous.incomplete) throw Error('Incomplete baseline update. Run visual:update again on the reviewed revision.');
    assert.equal(previous.label, label, 'Match the baseline OS and Chromium version');
    for (const id of previous.ids) assert.match(id, validId);
  }
  const canvas = await browser.newPage();
  const rows = [], ids = new Set();
  try {
    await capture(async (id, actual) => {
      assert.match(id, validId);
      assert.ok(!ids.has(id) && ids.size < 128, 'Duplicate or excessive capture: ' + id);
      ids.add(id);
      const dimensions = size(actual);
      if (target !== 'web' && target !== 'probe') {
        // External inputs must decode even on baseline creation and byte-identical reruns.
        await canvas.evaluate(async png => {
          const image = new Image();
          image.src = 'data:image/png;base64,' + png;
          await image.decode();
        }, actual.toString('base64'));
      }
      await writeFile(dir + '/actual/' + id + '.png', actual);
      let result = {status:update ? 'recorded' : 'missing'};
      if (previous?.ids.includes(id)) {
        const expected = await readPng(baseline + '/' + id + '.png');
        result = await compare(canvas, expected, actual);
        if (result.png) {
          await writeFile(dir + '/diff/' + id + '.png', Buffer.from(result.png, 'base64'));
          delete result.png;
        }
      }
      rows.push({id, ...dimensions, ...result});
    });
  } finally {
    await canvas.close();
  }
  assert.ok(ids.size, 'No screenshots captured');
  for (const id of previous?.ids ?? []) if (!ids.has(id)) rows.push({id, status:'removed'});
  if (update) {
    // Invalidate the old manifest before the first copy. A partial update cannot pass.
    await writeFile(manifest, JSON.stringify({incomplete:true}));
    for (const id of ids) await copyFile(dir + '/actual/' + id + '.png', baseline + '/' + id + '.png');
    await writeFile(manifest, JSON.stringify({label, ids:[...ids]}, null, 2));
  }
  rows.sort((a,b) => Number(good(a.status)) - Number(good(b.status)) || a.id.localeCompare(b.id));
  const failures = rows.filter(row => !good(row.status));
  await writeFile(dir + '/results.json', JSON.stringify({label, channelTolerance, fraction, rows}, null, 2));
  await writeFile(dir + '/index.html', html(label, rows, failures.length));
  console.log(label, rows.length, update ? 'recorded' : 'compared', failures.length, 'failed');
  console.log(resolve(dir + '/index.html'));
  for (const row of failures) console.error(row.id, row.status, row.changed ?? '');
  return failures;
}
