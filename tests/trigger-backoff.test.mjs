import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('only explicit true bypasses the scheduled sync deadline',()=>{
 for(const force of [undefined,false,null,{triggerUid:'synthetic',hour:8,minute:1},'true',1,true]){
  const values={NEXT_SYNC_AT:String(Date.now()+900000)};let locks=0,runs=0,releases=0;
  const properties={getProperty:key=>values[key],deleteProperty:key=>delete values[key],setProperty:(key,value)=>values[key]=value};
  const context={Date,PropertiesService:{getUserProperties:()=>properties},LockService:{getUserLock:()=>{locks++;return {tryLock:()=>true,releaseLock:()=>releases++};}},run:()=>runs++};
  vm.createContext(context);vm.runInContext(readFileSync(new URL('../google-apps-script/Code.gs',import.meta.url),'utf8'),context);
  context.hostedRuntime_=()=> 'function runSyncCycle_(){run();return {ok:true};}';
  const result=context.syncWickCentral(force);
  assert.equal(locks,force===true?1:0);assert.equal(runs,force===true?1:0);assert.equal(releases,force===true?1:0);
  assert.equal(force===true?result.ok:result.deferred,true);
  values.NEXT_SYNC_AT='1';assert.equal(context.syncWickCentral(force).ok,true);
 }
});
