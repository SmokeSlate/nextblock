import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync,existsSync} from 'node:fs';
test('shipped executable scripts only import existing relative modules',()=>{
 const dir=new URL('../scripts/',import.meta.url);
 for(const name of readdirSync(dir).filter(name=>name.endsWith('.mjs'))){
  const file=new URL(name,dir), source=readFileSync(file,'utf8');
  for(const [,specifier] of source.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g))assert.ok(existsSync(new URL(specifier,file)),`${name}: ${specifier}`);
 }
});
