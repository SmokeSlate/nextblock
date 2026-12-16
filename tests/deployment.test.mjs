import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('host-local production origin defaults to loopback with explicit replica override',async()=>{
 const compose=await readFile(new URL('../compose.mb1.yml',import.meta.url),'utf8');
 assert.match(compose,/network_mode: host/);
 const binding=compose.match(/HOST: \u0024\{(WICKCENTRAL_BIND_HOST):-([^}]+)\}/);
 assert.ok(binding);
 assert.equal(binding[2],'127.0.0.1');
 // Compose's :- form uses the default for both unset and empty values.
 const resolve=value=>value||binding[2];
 assert.equal(resolve(undefined),'127.0.0.1');
 assert.equal(resolve(''),'127.0.0.1');
 assert.equal(resolve('10.0.0.5'),'10.0.0.5');
 assert.equal(resolve('0.0.0.0'),'0.0.0.0');
 const tunnel=await readFile(new URL('../compose.tunnel.yml',import.meta.url),'utf8');
 assert.match(tunnel,/HOST: 127\.0\.0\.1/);
});
test('beta remote-replica topology is unchanged',async()=>{
 const compose=await readFile(new URL('../compose.beta.yml',import.meta.url),'utf8');
 assert.match(compose,/HOST: 0\.0\.0\.0/);
});
