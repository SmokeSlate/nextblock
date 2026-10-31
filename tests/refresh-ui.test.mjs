import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('the visible refresh action reads saved data without opening Apps Script',()=>{
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const start=source.indexOf("if(action==='sync')"),end=source.indexOf("if(action==='week-prev'",start),action=source.slice(start,end);
 assert.ok(start>0&&end>start);
 assert.match(action,/refresh\(\{quiet:true\}\)/);
 assert.doesNotMatch(action,/openAppsScript|\/api\/sync/);
 assert.match(source,/aria-label="Refresh saved WickCentral data"/);
 assert.match(source,/Refresh saved data<\/button>/);
});

test('Apps Script links use a normal new tab instead of a scripted popup',()=>{
 const app=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 const automation=readFileSync(new URL('../public/automation.js',import.meta.url),'utf8');
 assert.doesNotMatch(app,/window\.open|openAppsScript/);
 assert.match(app,/href="\/auth\/apps-script\?newtab=1" target="_blank" rel="noopener noreferrer"/);
 assert.match(app,/searchParams\.set\('newtab','1'\)/);
 assert.match(automation,/searchParams\.set\('newtab','1'\)/);
 assert.match(automation,/setAttribute\('target','_blank'\)/);
});
