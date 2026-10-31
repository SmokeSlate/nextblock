import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('production and beta origins accept traffic from every tunnel replica',async()=>{
 for(const file of ['compose.mb1.yml','compose.beta.yml']){
  const compose=await readFile(new URL('../'+file,import.meta.url),'utf8');
  assert.match(compose,/\n\s+HOST: 0\.0\.0\.0\s*\n/,`${file} must not bind a multi-replica tunnel origin to loopback`);
 }
});
