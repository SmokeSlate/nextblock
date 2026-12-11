/* Public app shell only. Never intercept or cache authentication or API data. */
const CACHE='wickcentral-shell-v53';
const PRIVATE_CACHE='wickcentral-private-v1';
const PRIVATE_SNAPSHOT='/__wickcentral_private_snapshot__';
const ASSETS=['/','/index.html','/app.js?v=53','/style.css?v=53','/pairing.js?v=12','/icons.js?v=53','/core/schedule.js?v=53','/core/schedule-presentation.js?v=53','/core/student-tools.js?v=53','/core/assignments.js?v=53','/core/offline-data.js?v=53','/core/release-notes.js?v=53','/core/onboarding.js?v=53','/core/admin-overview.js?v=53','/core/lunch-menu.js?v=53','/icons/icon.svg?v=3','/icons/brand-mark.svg','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png','/icons/next-block-wordmark.svg','/icons/google-sign-in.png','/icons/canvas-sign-in.svg','/fonts/NextBlockDisplay-Regular.woff2','/fonts/Inter-Variable.woff2'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('wickcentral-shell-')&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);
 if(event.request.method!=='GET'||url.origin!==self.location.origin||url.pathname.startsWith('/api/')||url.pathname.startsWith('/auth/')||url.pathname.startsWith('/oauth/'))return;
 if(event.request.mode==='navigate'&&['/','/privacy','/index.html'].includes(url.pathname)){
  event.respondWith(fetch(event.request).catch(()=>caches.match('/index.html')));return;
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
   reply({ok:false,error:'Unknown offline request'});
  }catch(error){reply({ok:false,error:String(error?.message||error)});}
 })());
});
self.addEventListener('push',event=>{
 let payload={};try{payload=event.data?.json()||{};}catch{}
 const title=String(payload.title||'WickCentral').slice(0,110),body=String(payload.body||'You have a new update.').slice(0,180),url=typeof payload.url==='string'&&payload.url.startsWith('/')?payload.url:'/';
 event.waitUntil(self.registration.showNotification(title,{body,icon:'/pwa/icon-192.png',badge:'/icons/icon-192.png',tag:String(payload.tag||'wickcentral-update').slice(0,160),renotify:false,data:{url},...(payload.urgent?{requireInteraction:true}: {})}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();
 event.waitUntil((async()=>{const target=new URL(event.notification.data?.url||'/',self.location.origin);if(target.origin!==self.location.origin)return;const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows){if(new URL(client.url).origin!==target.origin)continue;if('navigate'in client)await client.navigate(target.href);return client.focus();}return self.clients.openWindow(target.href);})());
});
