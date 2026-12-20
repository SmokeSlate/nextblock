import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('CI installs locked dependencies before supported npm checks',()=>{
 const workflow=read('.github/workflows/ci.yml');
 const scripts=JSON.parse(read('package.json')).scripts;
 assert.ok(workflow.indexOf('npm ci')>=0 && workflow.indexOf('npm ci')<workflow.indexOf('npm run test:unit'));
 for(const [,script] of workflow.matchAll(/npm run ([\w:-]+)/g))assert.ok(Object.hasOwn(scripts,script),`Missing script: ${script}`);
});
