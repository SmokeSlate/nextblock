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

test('hidden account polls resume once without interrupting edits or offline recovery',async()=>{
 const {runInNewContext}=await import('node:vm');
 const source=readFileSync(new URL('../public/account-app.js',import.meta.url),'utf8');
 let resume,editing=false,reads=0,retries=0;
 const document={hidden:true,activeElement:{matches:()=>editing},addEventListener:(_,fn)=>resume=fn};
 const context={document,data:{},modal:{open:false},offline:false,tab:'today',
  refresh:async()=>{reads++;},retryOfflineRead:()=>retries++};
 const poll=runInNewContext(source.slice(source.indexOf('let missedPoll='),source.indexOf("window.addEventListener('online',reconnect)"))+'pollAccount',context);
 poll();poll();
 assert.equal(reads,0);
 document.hidden=false;
 editing=true;resume();
 editing=false;context.modal.open=true;resume();
 assert.equal(reads,0);
 context.modal.open=false;resume();resume();
 assert.equal(reads,1);
 context.offline=true;resume();
 assert.equal(retries,1);
 assert.equal(reads,1);
});
