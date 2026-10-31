import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

test('successful callback notifies WickCentral and closes its script-opened window',()=>{
 const source=readFileSync(new URL('../public/pairing-complete.js',import.meta.url),'utf8'),timers=[],messages=[];let stored='',closed=0,click;
 class Channel{postMessage(value){messages.push(value);}close(){}}
 const button={hidden:true,addEventListener:(type,fn)=>{if(type==='click')click=fn;}},page={dataset:{pairingResult:'success',message:'Synced.'}};
 const context={document:{querySelector:selector=>selector==='.pairing-page'?page:button},crypto:{randomUUID:()=> 'result-1'},localStorage:{setItem:(key,value)=>stored=key+'='+value},BroadcastChannel:Channel,window:{close:()=>closed++},setTimeout:(fn,delay)=>timers.push({fn,delay}),Date};
 vm.runInNewContext(source,context);assert.match(stored,/^wickcentral-apps-script-result=/);assert.equal(messages[0].ok,true);assert.equal(messages[0].message,'Synced.');timers.find(timer=>timer.delay===250).fn();assert.equal(closed,1);timers.find(timer=>timer.delay===1000).fn();assert.equal(button.hidden,false);click();assert.equal(closed,2);
});
