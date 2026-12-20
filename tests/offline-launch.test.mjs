import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../public/account-app.js',import.meta.url),'utf8');
const api=source.slice(source.indexOf('async function api('),source.indexOf('async function reportBrowserBug('));
const start=source.slice(source.indexOf('async function start(){'),source.indexOf('function renderLogin('));

async function launch(error,{online=true,pending=false}={}){
 const events=[];
 const context={
  URL,navigator:{onLine:online},location:{href:'https://nextblock.fyi/'},
  AbortSignal,embedded:false,
  fetch:async url=>{
   if(url==='/api/public/config')return {ok:true,json:async()=>({})};
   if(error.status)return {ok:false,status:error.status};
   throw error;
  },
  clearOffline:async()=>events.push('clear'),
  honorPendingLogout:async()=>{if(pending)throw error;return false;},
  refresh:()=>context.api('/api/bootstrap'),readSnapshot:async()=>{events.push('snapshot');return true;},
  applyTheme(){},applyPwaBranding(){},render(){events.push('render');},renderLogin(){events.push('login');},
 };
 await vm.runInNewContext(api+start+'\nstart()',context);
 return events;
}

test('load saved schedule when a network failure leaves the OS reporting online',async()=>{
 assert.deepEqual(await launch(new TypeError('Failed to fetch')),['snapshot','render']);
});
test('do not restore offline data after a rejected session or pending logout',async()=>{
 assert.deepEqual(await launch(Object.assign(new Error('Unauthorized'),{status:401}),{online:false}),['clear','login']);
 assert.deepEqual(await launch(new TypeError('Failed to fetch'),{online:false,pending:true}),['login']);
});

test('the disconnected account shell loads installed modules without network attempts',async()=>{
 const handlers={};
 let fetches=0;
 const self={navigator:{onLine:false},location:{origin:'https://nextblock.fyi'},
  addEventListener:(name,handler)=>handlers[name]=handler};
 const worker=file=>readFileSync(new URL(file,import.meta.url),'utf8');
 vm.runInNewContext(worker('../public/sw.js'),{self,importScripts(){}});
 vm.runInNewContext(worker('../public/worker-shared.js'),{
  self,URL,caches:{match:async key=>key},fetch:async()=>{fetches++;throw new Error('offline');},
 });
 for(const path of self.accountShell){
  const request={method:'GET',url:self.location.origin+path};
  let reply;
  handlers.fetch({request,respondWith:p=>reply=p,waitUntil(){}});
  assert.equal(await reply,path==='/manage'?path:request);
 }
 assert.equal(fetches,0);
});

test('a failed navigation uses cached modules only for that offline document',async()=>{
 const handlers={};
 const attempts=[];
 const self={navigator:{onLine:true},location:{origin:'https://nextblock.fyi'},
  accountShell:['/manage','/account-app.js'],addEventListener:(name,handler)=>handlers[name]=handler};
 vm.runInNewContext(readFileSync(new URL('../public/worker-shared.js',import.meta.url),'utf8'),{
  self,URL,caches:{match:async key=>key},fetch:async request=>{attempts.push(request.url);throw Error('disconnected');},
 });
 async function request(path,clientId,resultingClientId){
  let response;
  handlers.fetch({clientId,resultingClientId,request:{method:'GET',url:self.location.origin+path,mode:resultingClientId?'navigate':'cors'},
   respondWith:p=>response=p,waitUntil(){}});
  return response;
 }
 assert.equal(await request('/','','offline'),'/manage');
 await request('/account-app.js','offline');
 assert.equal(attempts.length,1);
 await request('/account-app.js','another-tab');
 assert.equal(attempts.length,2);
 assert.equal(await request('/api/bootstrap','offline'),undefined);
});
