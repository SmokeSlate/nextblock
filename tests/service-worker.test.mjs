import test from 'node:test';import assert from 'node:assert/strict';import vm from 'node:vm';import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8');
const appSource=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const indexSource=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
const presentationSource=readFileSync(new URL('../public/core/schedule-presentation.js',import.meta.url),'utf8');
function worker(){const handlers={},stored=new Map(),stores=new Map(),deleted=[],shown=[],opened=[];const key=value=>typeof value==='string'?value:value.url;const context={self:{skipWaiting:async()=>{},location:{origin:'https://wick.example'},registration:{showNotification:async(title,options)=>shown.push({title,options})},clients:{claim:async()=>{},matchAll:async()=>[],openWindow:async url=>opened.push(url)},addEventListener:(event,fn)=>handlers[event]=fn},URL,Response,fetch:async()=>{throw new Error('offline');},caches:{open:async name=>{if(!stores.has(name))stores.set(name,new Map());const cache=stores.get(name);return{addAll:async assets=>{for(const asset of assets){cache.set(asset,'asset:'+asset);stored.set(asset,'asset:'+asset);}},put:async(request,response)=>cache.set(key(request),response.clone()),match:async request=>cache.get(key(request))};},keys:async()=>['wickcentral-shell-old','unrelated-app',...stores.keys()],delete:async name=>{deleted.push(name);return stores.delete(name);},match:async request=>{for(const cache of stores.values())if(cache.has(key(request)))return cache.get(key(request));return stored.get(key(request));}}};vm.runInNewContext(source,context);return{handlers,stored,stores,deleted,shown,opened};}
test('service worker precaches only public assets, never accounts or personalized PWA metadata',async()=>{const{handlers,stored}=worker();let ready;handlers.install({waitUntil:p=>ready=p});await ready;const version=indexSource.match(/app\.js\?v=(\d+)/)?.[1];assert.ok(version);assert.ok(stored.has(`/app.js?v=${version}`));assert.ok(stored.has(`/style.css?v=${version}`));assert.ok(stored.has(`/core/schedule-presentation.js?v=${version}`));assert.ok(stored.has(`/core/student-tools.js?v=${version}`));assert.ok(stored.has(`/core/assignments.js?v=${version}`));assert.ok(stored.has(`/core/offline-data.js?v=${version}`));assert.ok(stored.has(`/core/release-notes.js?v=${version}`));assert.ok(stored.has(`/core/onboarding.js?v=${version}`));assert.ok(stored.has(`/core/admin-overview.js?v=${version}`));assert.ok(stored.has(`/core/lunch-menu.js?v=${version}`));assert.ok(!stored.has('/manifest.webmanifest'));assert.ok(![...stored.keys()].some(path=>path.startsWith('/pwa/')));assert.ok(![...stored.keys()].some(path=>path.includes('automation-panel')));assert.ok(stored.has('/index.html'));assert.ok([...stored.keys()].every(s=>!s.startsWith('/api/')&&!s.startsWith('/auth/')));});
test('service worker does not intercept API, authorization callbacks, off-origin or write requests',()=>{const{handlers}=worker();for(const [url,method] of [['https://wick.example/api/bootstrap','GET'],['https://wick.example/api/courses/c/disposition','GET'],['https://wick.example/auth/apps-script/callback?state=secret','GET'],['https://wick.example/api/canvas','POST'],['https://wick.example/calendar/secret/all.ics','GET'],['https://wick.example/automation.html','GET'],['https://other.example/','GET'],['https://wick.example/','POST']]){let intercepted=false;handlers.fetch({request:{url,method,mode:'navigate'},respondWith:()=>intercepted=true});assert.equal(intercepted,false,url);}});
test('offline navigation falls back to public shell only',async()=>{const{handlers}=worker();let ready;handlers.install({waitUntil:p=>ready=p});await ready;handlers.fetch({request:{url:'https://wick.example/',method:'GET',mode:'navigate'},respondWith:p=>ready=p});assert.equal(await ready,'asset:/index.html');});
test('activation removes only old WickCentral caches, not unrelated applications',async()=>{const{handlers,deleted}=worker();let ready;handlers.activate({waitUntil:p=>ready=p});await ready;assert.deepEqual(deleted,['wickcentral-shell-old']);});
test('private offline snapshot is written, read, and cleared only through explicit messages',async()=>{const{handlers}=worker();const send=data=>new Promise((resolve,reject)=>{let ready;handlers.message({data,ports:[{postMessage:resolve}],waitUntil:p=>ready=p});Promise.resolve(ready).catch(reject);});const snapshot={version:1,savedAt:123,assignments:[{title:'Essay'}],lunch:[]};assert.equal((await send({type:'SAVE_OFFLINE_SNAPSHOT',snapshot})).ok,true);assert.deepEqual((await send({type:'READ_OFFLINE_SNAPSHOT'})).snapshot,snapshot);assert.equal((await send({type:'CLEAR_OFFLINE_SNAPSHOT'})).ok,true);assert.equal((await send({type:'READ_OFFLINE_SNAPSHOT'})).snapshot,null);});
test('push displays a bounded notification and selecting it opens a same-origin app page',async()=>{const{handlers,shown,opened}=worker();let ready;handlers.push({data:{json:()=>({title:'Due soon',body:'Chemistry lab',url:'/#planner',tag:'assignment-1'})},waitUntil:p=>ready=p});await ready;assert.equal(shown[0].title,'Due soon');assert.equal(shown[0].options.data.url,'/#planner');let closed=false;handlers.notificationclick({notification:{data:{url:'/#planner'},close:()=>closed=true},waitUntil:p=>ready=p});await ready;assert.equal(closed,true);assert.deepEqual(opened,['https://wick.example/#planner']);});
test('schedule lunch card renders the server-provided summary',()=>{assert.match(appSource,/menu\.summary\|\|menu\.items\.join/);assert.match(appSource,/Menu summary/);});
test('lunch page renders past lunch archive and searches saved menus',()=>{assert.match(appSource,/id="lunch-history-title">Past lunches/);assert.match(appSource,/id="lunch-history-search"/);assert.match(appSource,/data-lunch-school=/);assert.match(appSource,/Past lunch/);assert.match(appSource,/if\(tab!==expectedTab\)return;/);assert.match(appSource,/min="1900-01-01" max="2099-12-31"/);assert.match(appSource,/data-action="backfill-lunches"/);});
test('stale Classroom sync offers a dedicated Apps Script repair action',()=>{assert.match(appSource,/data\.user\.syncStale/);assert.match(appSource,/href="\/auth\/apps-script\?mode=sync">Repair Google sync/);});
test('browser failures report automatically with a user privacy control',()=>{assert.match(appSource,/window\.addEventListener\('error'.*reportBrowserBug/);assert.match(appSource,/window\.addEventListener\('unhandledrejection'.*reportBrowserBug/);assert.match(appSource,/automaticBugReports===false/);assert.match(appSource,/data-setting="automaticBugReports"/);});
test('assignment details have a saved page preference and a dialog fallback',()=>{assert.match(appSource,/data\.settings\.fullAssignmentPage\?\?!!data\.beta/);assert.match(appSource,/function renderAssignmentDetail/);assert.match(appSource,/data-setting="fullAssignmentPage"/);assert.match(appSource,/openModal\(a\.title/);});
test('the app and its module dependencies use one release version',()=>{const version=indexSource.match(/app\.js\?v=(\d+)/)?.[1];assert.ok(version);for(const moduleSource of [appSource,presentationSource])for(const match of moduleSource.matchAll(/from ['"]([^'"]+\.js(?:\?v=\d+)?)['"]/g))assert.equal(new URL(match[1],'https://wick.example/'+(moduleSource===appSource?'':'core/')).searchParams.get('v'),version,match[1]);for(const path of ['/app.js','/core/device.js','/core/native-login.js','/icons.js','/core/schedule.js','/core/schedule-presentation.js','/core/student-tools.js','/core/assignments.js','/core/offline-data.js','/core/release-notes.js','/core/onboarding.js','/core/lunch-menu.js'])assert.ok(source.includes(`'${path}?v=${version}'`),path);});


test('sign-out mutes push even after offline coursework is cleared',async()=>{
 const {handlers,shown}=worker();
 const send=type=>new Promise(resolve=>handlers.message({data:{type},ports:[{postMessage:resolve}],waitUntil(){}}));
 const emit=()=>{let done;handlers.push({data:{json:()=>({title:'Assignment reminder'})},waitUntil:promise=>done=promise});return done;};
 assert.equal((await send('MUTE_PUSH')).ok,true);
 assert.equal((await send('CLEAR_OFFLINE_SNAPSHOT')).ok,true);
 await emit();
 assert.equal(shown.length,0);
 assert.equal((await send('UNMUTE_PUSH')).ok,true);
 await emit();
 assert.equal(shown.length,1);
});

test('deferred logout removes the stored endpoint before closing the session',async()=>{
 const calls=[],store=new Map([['wickcentral-pending-logout',JSON.stringify({endpoint:'https://push.example/device'})]]);
 const context=vm.createContext({
  localStorage:{getItem:key=>store.get(key),removeItem:key=>store.delete(key)},
  serviceWorkerRegistration:null,
  navigator:{serviceWorker:{getRegistration:async()=>({pushManager:{getSubscription:async()=>null}})}},
  api:async(path,options)=>{calls.push({path,options});return {csrf:'fixture'};},
  siteLogout:async(csrf,endpoint)=>calls.push({path:'logout',csrf,endpoint}),clearOffline:async()=>{},renderLogin(){},data:null,offline:true,
 });
 const start=appSource.indexOf('async function devicePushSubscription()');
 const end=appSource.indexOf('async function refresh(',start);
 vm.runInContext(appSource.slice(start,end),context);
 assert.equal(await vm.runInContext('honorPendingLogout()',context),true);
 assert.deepEqual(calls.map(call=>call.path),['/api/bootstrap','logout']);
 assert.equal(calls[1].endpoint,'https://push.example/device');
 assert.equal(store.has('wickcentral-pending-logout'),false);
});
