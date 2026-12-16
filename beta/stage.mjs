import { assets } from './assets.mjs';
// Copy only the files served by the beta and its container entry point.
import { mkdir, copyFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
const out = process.argv[2];
if (!out) throw Error('Provide a fresh staging directory');
await mkdir(out);
await mkdir(resolve(out, 'beta'));
await copyFile('beta/compose.yml', resolve(out, 'beta/compose.yml'));
for (const file of [
  'beta/Dockerfile',
  'beta/server.mjs',
  'beta/guides.mjs',
  'docs/site/guide.css',
  'docs/site/privacy.html',
  'docs/site/terms.html',
  'beta/oauth.mjs',
  'beta/assets.mjs',
  'beta/private.mjs',
  ...Object.values(assets),
]) {
  const target = resolve(out, file);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(file, target);
}
