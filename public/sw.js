/* Public app shell only. Never intercept or cache authentication or API data. */
const CACHE=self.accountShell?'nextblock-shell-v10':'nextblock-shell-classic-v77';
const PRIVATE_CACHE='wickcentral-private-v1';
const PUSH_STATE_CACHE='wickcentral-push-state-v1';
const PUSH_MUTED='/__wickcentral_push_muted__';
const PRIVATE_SNAPSHOT='/__wickcentral_private_snapshot__';
const ASSETS=self.accountShell||['/','/index.html','/core/device.js?v=71','/core/native-login.js?v=71','/app.js?v=71','/style.css?v=71','/pairing.js?v=12','/icons.js?v=71','/core/schedule.js?v=71','/core/schedule-presentation.js?v=71','/core/student-tools.js?v=71','/core/assignments.js?v=71','/core/offline-data.js?v=71','/core/release-notes.js?v=71','/core/onboarding.js?v=71','/core/admin-overview.js?v=71','/core/lunch-menu.js?v=71','/icons/icon.svg?v=3','/icons/brand-mark.svg','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png','/icons/next-block-wordmark.svg','/icons/google-sign-in.png','/icons/canvas-sign-in.svg','/fonts/Inter-Variable.woff2','/fonts/NextBlockDisplay-Regular.woff2','/icons/campus.svg'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if((key.startsWith('wickcentral-shell-')||key.startsWith('nextblock-shell-'))&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
// One offline navigation should not cause a network timeout for every import.
const offlineDocuments=new Map();
function cachedShell(event,key){
 const id=event.resultingClientId;
 if(self.accountShell&&id){
  if(offlineDocuments.size>=32)offlineDocuments.delete(offlineDocuments.keys().next().value);
  offlineDocuments.set(id,Date.now()+60000);
 }
 return caches.match(key);
}
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/auth/')||url.pathname.startsWith('/oauth/'))return;
 if(event.request.mode==='navigate'&&['/','/index.html'].includes(url.pathname)){
  event.respondWith(fetch(event.request).catch(()=>cachedShell(event,self.accountShell?'/manage':'/index.html')));return;
 }
 if(self.accountShell && (url.pathname==='/manage'||ASSETS.includes(url.pathname+url.search))){
  const key=url.pathname==='/manage'?'/manage':event.request;
  // Skip a failed request per installed module when the WebView is offline.
  if(self.navigator?.onLine===false||offlineDocuments.get(event.clientId)>Date.now()){
   event.respondWith(caches.match(key).then(hit=>hit||fetch(event.request)));
   return;
  }
  // Return modules to the browser as soon as they arrive. Slow storage must not block imports.
  const response=fetch(event.request).then(result=>{
    const copy=result.ok?result.clone():null;
    return {result,copy};
  },async()=>({result:await cachedShell(event,key)}));
  event.respondWith(response.then(({result})=>result));
  event.waitUntil(response.then(({copy})=>copy&&caches.open(CACHE).then(cache=>cache.put(key,copy))).catch(()=>{}));
  return;
 }
 if(ASSETS.includes(url.pathname+url.search))event.respondWith(caches.match(event.request).then(hit=>hit||fetch(event.request)));
});
self.addEventListener('message',event=>{
 const reply=value=>event.ports?.[0]?.postMessage(value);
 event.waitUntil((async()=>{
  try{
   if(event.data?.type==='SAVE_OFFLINE_SNAPSHOT'){
    const serialized=JSON.stringify(event.data.snapshot);if(serialized.length>5*1024*1024)throw new Error('Offline snapshot is too large');
    const cache=await caches.open(PRIVATE_CACHE);await cache.put(PRIVATE_SNAPSHOT,new Response(serialized,{headers:{'Content-Type':'application/json'}}));reply({ok:true});return;
   }
   if(event.data?.type==='READ_OFFLINE_SNAPSHOT'){
    const response=await (await caches.open(PRIVATE_CACHE)).match(PRIVATE_SNAPSHOT);reply({ok:true,snapshot:response?await response.json():null});return;
   }
   if(event.data?.type==='CLEAR_OFFLINE_SNAPSHOT'){
    await caches.delete(PRIVATE_CACHE);reply({ok:true});return;
   }
   if(event.data?.type==='MUTE_PUSH'){
    const cache=await caches.open(PUSH_STATE_CACHE);await cache.put(PUSH_MUTED,new Response('1'));
    const visible=await self.registration.getNotifications?.();
    visible?.forEach(notification=>notification.close());
    reply({ok:true});return;
   }
   if(event.data?.type==='UNMUTE_PUSH'){
    await caches.delete(PUSH_STATE_CACHE);reply({ok:true});return;
   }
   if(event.data?.type==='PUSH_IS_MUTED'){
    reply({ok:true,muted:!!await caches.match(PUSH_MUTED)});return;
   }
   reply({ok:false,error:'Unknown service worker request'});
  }catch(error){reply({ok:false,error:String(error?.message||error)});}
 })());
});
self.addEventListener('push',event=>{
 let payload={};try{payload=event.data?.json()||{};}catch{}
 const title=String(payload.title||'Next Block').slice(0,110),body=String(payload.body||'You have a new update.').slice(0,180),url=typeof payload.url==='string'&&payload.url.startsWith('/')?payload.url:'/';
 event.waitUntil((async()=>{
  if(await caches.match(PUSH_MUTED))return;
  await self.registration.showNotification(title,{body,icon:'/pwa/icon-192.png',badge:'/icons/icon-192.png',tag:String(payload.tag||'wickcentral-update').slice(0,160),renotify:false,data:{url},...(payload.urgent?{requireInteraction:true}: {})});
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const target=new URL(event.notification.data?.url||'/',self.location.origin);if(target.origin!==self.location.origin)return;const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows){if(new URL(client.url).origin!==target.origin)continue;if('navigate'in client)await client.navigate(target.href);return client.focus();}return self.clients.openWindow(target.href);})());
});
