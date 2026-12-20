import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Apps Script links use a normal new tab instead of a scripted popup',()=>{
 const app=readFileSync(new URL('../public/account-app.js',import.meta.url),'utf8');
 const automation=readFileSync(new URL('../public/automation.js',import.meta.url),'utf8');
 assert.doesNotMatch(app,/window\.open|openAppsScript/);
 assert.match(app,/searchParams\.set\('newtab','1'\)/);
 assert.match(automation,/searchParams\.set\('newtab','1'\)/);
 assert.match(automation,/setAttribute\('target','_blank'\)/);
});
