import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
test('fresh Docker setup installs locked dependencies before importing web-push',()=>{
 const wrapper=readFileSync(join(root,'scripts/setup.sh'),'utf8');
 assert.match(wrapper,/npm ci --ignore-scripts --omit=dev/);
 assert.ok(wrapper.indexOf('npm ci')<wrapper.lastIndexOf('node scripts/setup.mjs'));
 assert.match(wrapper,/npm ci[^\n]+&& node scripts\/setup.mjs/);
 for(const doc of ['README.md','DEPLOY.md','docs/OPERATIONS.md']){
  const text=readFileSync(join(root,doc),'utf8');
  assert.match(text,/npm ci --ignore-scripts --omit=dev/);
  assert.doesNotMatch(text,/No package installation is required|No npm dependencies are installed/);
 }
});
test('installed setup runs only in disposable cwd and refuses replacement',()=>{
 const dir=mkdtempSync(join(tmpdir(),'wick-setup-'));
 try{
  const first=spawnSync(process.execPath,[join(root,'scripts/setup.mjs')],{cwd:dir,encoding:'utf8'});
  assert.equal(first.status,0,first.stderr);assert.ok(existsSync(join(dir,'.env')));
  const before=readFileSync(join(dir,'.env'));
  const second=spawnSync(process.execPath,[join(root,'scripts/setup.mjs')],{cwd:dir,encoding:'utf8'});
  assert.equal(second.status,1);assert.deepEqual(readFileSync(join(dir,'.env')),before);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
