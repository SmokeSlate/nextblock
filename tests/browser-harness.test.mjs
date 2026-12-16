import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const harness=readFileSync(new URL('./browser/render.py',import.meta.url),'utf8');
const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
test('offline harness service-worker mock supports app event registration',()=>{
 const shim=harness.match(/shim="""([\s\S]*?)"""\.replace/)[1].replace('__FIXTURE__','{}');
 const ctx={window:{},navigator:{},Map,Response};vm.runInNewContext(shim,ctx);
 assert.doesNotThrow(()=>ctx.navigator.serviceWorker.addEventListener('message',()=>{}));
 assert.doesNotThrow(()=>ctx.navigator.serviceWorker.removeEventListener('message',()=>{}));
});
test('offline bundle contains every app module and module dependency',()=>{
 const paths=[...harness.match(/module_paths=\[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
 for(const [file,text] of [['public/app.js',app],...paths.map(path=>[path,readFileSync(new URL('../'+path,import.meta.url),'utf8')])]){
  for(const match of text.matchAll(/^import .*? from ['"](.+?)['"]/gm)){
   const resolved=new URL(match[1].split('?')[0],new URL('../'+file,import.meta.url)).pathname;
   const relative=resolved.slice(new URL('../',import.meta.url).pathname.length);
   assert.ok(paths.includes(relative),`${relative} required by ${file}`);
  }
 }
});
test('lunch interaction expands the panel before choosing an order',()=>{
 const expand=harness.indexOf("page.locator('[data-action=\"toggle-lunch-order\"]')");
 const select=harness.indexOf("page.locator('[data-action=\"set-lunch-order\"]");
 assert.ok(expand>=0&&expand<select);
});
