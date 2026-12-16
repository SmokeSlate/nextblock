import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('one locked-down Tauri shell targets desktop and mobile builds',()=>{
 const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
 const config=JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json',import.meta.url),'utf8'));
 assert.equal(config.identifier,'gg.smke.wickcentral');
 assert.equal(config.build.frontendDist,'https://nextblock.fyi');
 assert.deepEqual(config.app.security.capabilities,[]);
 for(const script of ['native:desktop','native:android:init','native:android','native:ios:init','native:ios'])assert.ok(pkg.scripts[script],script);
});
