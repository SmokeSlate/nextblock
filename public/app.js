import {siteLogout} from './core/device.js?v=68';
import {icon} from './icons.js?v=68';
import {BLOCKS,ROTATION,isInstructional,daySchedule,addDays,schoolDate,schoolMinutes,currentSlot,minutes,timeLabel,startOfWeek,validDate,weekday,ZONE} from './core/schedule.js?v=68';
import {schedulePresentation} from './core/schedule-presentation.js?v=68';
import {assignmentGroups,assignmentCounts,COMPLETE_ASSIGNMENT_STATES} from './core/assignments.js?v=68';
import {createOfflineSnapshot,restoreOfflineSnapshot} from './core/offline-data.js?v=68';
import {APP_VERSION,RELEASES} from './core/release-notes.js?v=68';
import {structureNorthMenu,northHighlightItems,adjacentMenuDate,isClosedMenu} from './core/lunch-menu.js?v=68';
const accountSite=document.documentElement.dataset.accountSite;
const insideSettings = document.documentElement.hasAttribute('data-first-party') && !accountSite;
// The settings pane uses the host's navigation and badge. It doesn't need the admin or setup pages.
const [tools, admin, setup] = insideSettings ? [{}, {}, {}] : await Promise.all([
  import('./core/student-tools.js?v=68'), import('./core/admin-overview.js?v=68'), import('./core/onboarding.js?v=68'),
]);
const {outstandingWorkCount,navigationAccess,pastLunchHistory}=tools;
const {adminOverview}=admin;
const {onboardingPhase,ONBOARDING_PHASES}=setup;
if (!insideSettings) await mountAccount(document, accountSite ? await import('./manage.js') : null);

// The school settings, admin and standalone clients share forms and the same CSRF-protected handlers.
// Keep panel events local. Disposing a panel also disconnects its provider callbacks.
export async function mountAccount(ui, management) {
const embedded = ui !== document;
const root=ui.querySelector(embedded?'[data-account-content]':'#app'),modal=ui.querySelector('#modal');
const favicon=document.querySelector('link[rel="icon"]'),defaultFaviconHref=favicon?.href;
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const initials=s=>String(s||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
const fmt=(date,opts={})=>new Date(date+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',...opts});
const safeDate=value=>validDate(value)&&value>='1900-01-01'&&value<='2099-12-31';
const phoneLayout=matchMedia('(max-width:760px)');
const weekStart=startOfWeek;
const mondayOf=date=>addDays(date,-((weekday(date)+6)%7));
const dateLong=d=>fmt(d,{weekday:'long',month:'long',day:'numeric'});
const nav=[
 {id:'today',icon:'calendar',label:'Today',mobile:'Today'},
 {id:'planner',icon:'tasks',label:'Work',mobile:'Work'},
 {id:'reminders',icon:'bell',label:'Reminders'},
 {id:'classes',icon:'book',label:'Classes',mobile:'Classes'},
 {id:'lunch',icon:'food',label:'Lunch',mobile:'Lunch'}
];
const legacyNav=[
 {id:'clubs',icon:'users',label:'Clubs'},
 {id:'chat',icon:'chat',label:'Class chat'}
];
let data=null,publicConfig=null,tab=hashTab(),selected=schoolDate(),mode='day',filter='upcoming',busy=false,offline=false,adminState=null,adminTab='overview',adminLoadedAt=0,installPrompt=null,toastTimer,searchTimer,courseSearch='',clubSearch='',adminSearch='',lunchHistorySearch='',lunchHistorySchool='all',lunchHistoryLimit=12,pendingCourseId='',profileMenuOpen=false,notificationState=null,notificationDeviceEnabled=false,serviceWorkerRegistration=null,setupStep=0,setupStarted=false,setupSyncTimer=null,activeChatCourseId='',chatRefreshTimer=null,expandedLunchDate='',assignmentDetail=null;
let lastAppsScriptResult='',reportingBug=false,pwaPreviewUrl='';
let includeWeekends=false,earlierDate=null;
let timeOffset=0,searchEntries=[],searchResults=[];
function hashTab(){return location.hash.slice(1).split('?')[0]||'today';}
const fullAssignmentPage=()=>data.settings.fullAssignmentPage??!!data.beta;
const now=()=>new Date(Date.now()+timeOffset);
const canToggleLocalCompletion=assignment=>assignment.manual_completion_allowed&&(assignment.manual_completed_at||!COMPLETE_ASSIGNMENT_STATES.has(assignment.state));
const today=()=>schoolDate(now());
const displayDay=date=>{const day=daySchedule(date,data.config,data.exceptions,data.settings);return {...day,slots:scheduleView().displaySlots(day.slots)};};
const selectedDay=()=>displayDay(selected);
const visibleCourses=()=>data.courses.filter(c=>c.visibility!=='hidden');
const visibleAssignments=()=>data.assignments.filter(a=>a.course_visibility!=='hidden');
const availableLegacyNav=()=>{
 const access=navigationAccess({admin:data.user.admin,clubs:data.clubs||[],courses:data.courses||[]});
 return legacyNav.filter(item=>access[item.id]);
};
const scheduleView=()=>schedulePresentation(data.settings,visibleCourses());
const courseForBlock=b=>scheduleView().courseForBlock(b);
const blockName=b=>scheduleView().nameForBlock(b);
const roomFor=b=>scheduleView().roomForBlock(b);
const slotName=s=>s.block?blockName(s.block):s.label;
const disabled=()=>offline?'disabled':'';
const avatar=(size='')=>`<span class="avatar ${size}"><span aria-hidden="true">${h(initials(data.user.name))}</span>${data.user.photoUrl?`<img class="avatar-photo" src="${h(data.user.photoUrl)}" alt="" referrerpolicy="no-referrer">`:''}</span>`;
function hydrateProfilePhoto(){
 if(!data.user.photoUrl)return;
 for(const host of ui.querySelectorAll('.account-card > .avatar')){
  const image=document.createElement('img');image.className='avatar-photo';image.alt='';image.referrerPolicy='no-referrer';image.src=data.user.photoUrl;host.append(image);
 }
}
function toast(message){if(embedded)return management.notify(message);const el=ui.querySelector('#toast');el.textContent=message;el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),5000);}
const embeddedApp=navigator.userAgent.includes('WickCentralTauri');
const externalBrowser=destination=>'/auth/external?next='+encodeURIComponent(destination);
function configureAppsScriptLinks(container=root){
 for(const link of container.querySelectorAll('a[href^="/auth/apps-script"]')){
  if(embeddedApp){link.href=externalBrowser('/#settings');link.removeAttribute('target');continue;}
  const destination=new URL(link.getAttribute('href'),location.origin);destination.searchParams.set('newtab','1');
  link.setAttribute('href',destination.pathname+destination.search);link.setAttribute('target','_blank');link.setAttribute('rel','noopener noreferrer');
 }
}
async function handleAppsScriptResult(result){
 if(!result||result.id===lastAppsScriptResult)return;lastAppsScriptResult=result.id;
 if(result.ok===false){toast(result.message||'Google Classroom could not connect.');return;}
 try{await refresh({quiet:true});if(!data)throw new Error('Session was not created');selected=today();render();toast(result.message||'Google Classroom sync finished.');}
 catch{location.reload();}
}
const appsScriptChannel='BroadcastChannel'in window?new BroadcastChannel('wickcentral-apps-script'):null;
appsScriptChannel?.addEventListener('message',event=>void handleAppsScriptResult(event.data));
async function api(url,{method='GET',body,raw=false}={}){
 const options={method,credentials:'same-origin',headers:{}};
 if(embedded&&method==='GET')options.signal=AbortSignal.any([management.signal,AbortSignal.timeout(12000)]);
 if(body!==undefined){options.body=JSON.stringify(body);options.headers['Content-Type']='application/json';}
 if(!['GET','HEAD'].includes(method)&&data?.csrf)options.headers['X-CSRF-Token']=data.csrf;
 const response=await fetch(url,options);
 if(!response.ok){let result;try{result=await response.json();}catch{}const error=new Error(result?.error||`Request failed (${response.status})`);error.status=response.status;throw error;}
 if(management&&!['GET','HEAD'].includes(method)&&url!=='/api/notifications/device')management.updated();
 return raw?response:response.json();
}
async function nativeSignIn(provider){
 const login=await import('./core/native-login.js?v=68');
 return login.nativeSignIn(provider,{modal,openModal,h,accountSite});
}
async function reportBrowserBug(error){
 if(reportingBug||offline||!data?.csrf||data.settings?.automaticBugReports===false)return;
 reportingBug=true;try{await fetch('/api/diagnostics/client-error',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-CSRF-Token':data.csrf},body:JSON.stringify({message:String(error?.message||error||'Browser error').slice(0,500),stack:String(error?.stack||'').slice(0,4000),route:location.pathname,appVersion:APP_VERSION,browser:navigator.userAgent.slice(0,200)})});}catch{}finally{reportingBug=false;}
}
function applyTheme(theme=data?.settings?.theme||'system'){if(embedded)return;
 const dark=theme==='dark'||theme==='system'&&matchMedia('(prefers-color-scheme: dark)').matches;
 const root=document.documentElement;
 root.dataset.theme=dark?'dark':'light';
 root.dataset.palette=data?.settings?.palette||'evergreen';
 root.dataset.density=data?.settings?.density==='compact'?'compact':'comfortable';
 document.querySelector('meta[name=theme-color]').content=getComputedStyle(root).getPropertyValue('--chrome-color').trim();
}
function applyPwaBranding(){
 const appName=data?.pwa?.appName||data?.settings?.appName||'Next Block',revision=encodeURIComponent(`${appName}:${data?.pwa?.revision||'default'}`);
 // The host page owns the tab title when these forms are used in Settings.
 if(!embedded&&!accountSite)document.title=appName;
 const manifest=document.querySelector('link[rel="manifest"]');if(manifest){manifest.href=`/manifest.webmanifest?v=${revision}`;manifest.crossOrigin='use-credentials';}
 if(favicon){
  const hasCustomIcon=data?.pwa?.hasCustomIcon;
  favicon.href=hasCustomIcon?`/pwa/icon-192.png?v=${revision}`:defaultFaviconHref;
  favicon.type=hasCustomIcon?'image/png':'image/svg+xml';
 }
 const appleIcon=document.querySelector('link[rel="apple-touch-icon"]');if(appleIcon)appleIcon.href=`/pwa/icon-192.png?v=${revision}`;
}
async function pwaIconDataUrl(file,size){
 if(file.type!=='image/png')throw new Error('Choose a PNG image.');if(file.size>5*1024*1024)throw new Error('Use a PNG smaller than 5 MB.');
 const image=await createImageBitmap(file);try{if(image.width!==image.height||image.width<192)throw new Error('Use a square PNG that is at least 192x192 pixels.');const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;canvas.getContext('2d').drawImage(image,0,0,size,size);return canvas.toDataURL('image/png');}finally{image.close();}
}
function deviceOfflineConsent(){try{return localStorage.getItem('wickcentral-offline-consent')==='1';}catch{return false;}}
async function serviceWorkerSnapshot(type,snapshot){
 const worker=serviceWorkerRegistration?.active||navigator.serviceWorker?.controller||(await navigator.serviceWorker?.ready)?.active;if(!worker)throw new Error('The service worker is unavailable.');
 return new Promise((resolve,reject)=>{const channel=new MessageChannel(),timer=setTimeout(()=>reject(new Error('The service worker did not respond.')),1500);channel.port1.onmessage=event=>{clearTimeout(timer);event.data?.ok?resolve(event.data.muted??event.data.snapshot):reject(new Error(event.data?.error||'Offline storage failed.'));};worker.postMessage({type,snapshot},[channel.port2]);});
}
async function clearOffline(){try{localStorage.removeItem('wickcentral-offline');localStorage.removeItem('wickcentral-offline-consent');}catch{}try{await serviceWorkerSnapshot('CLEAR_OFFLINE_SNAPSHOT');}catch{}}
async function persistSnapshot(){
 try{
  if(!data?.settings.offlineSchedule||!deviceOfflineConsent()){try{localStorage.removeItem('wickcentral-offline');}catch{}await serviceWorkerSnapshot('CLEAR_OFFLINE_SNAPSHOT').catch(()=>{});return;}
  const snapshot=createOfflineSnapshot({data,blockNames:Object.fromEntries(BLOCKS.map(b=>[b,blockName(b)])),rooms:Object.fromEntries(BLOCKS.map(b=>[b,roomFor(b)]))});
  await serviceWorkerSnapshot('SAVE_OFFLINE_SNAPSHOT',snapshot);try{localStorage.removeItem('wickcentral-offline');}catch{}
  }catch{toast('Offline saving is unavailable on this device. Your server data is unchanged.');}
 }
async function readSnapshot(){
 try{if(!deviceOfflineConsent())return false;const snapshot=await serviceWorkerSnapshot('READ_OFFLINE_SNAPSHOT'),restored=restoreOfflineSnapshot(snapshot);if(!restored){await serviceWorkerSnapshot('CLEAR_OFFLINE_SNAPSHOT');return false;}data=restored;offline=true;timeOffset=data.demo&&data.serverNow?Date.parse(data.serverNow)-Date.now():0;selected=today();return true;}catch{return false;}
}
async function devicePushSubscription(){
 const registration=serviceWorkerRegistration??await navigator.serviceWorker?.getRegistration();
 return await registration?.pushManager?.getSubscription()??null;
}
async function honorPendingLogout(){
 let pending;try{pending=localStorage.getItem('wickcentral-pending-logout');}catch{}
 if(!pending)return false;
 let endpoint;
 try{endpoint=JSON.parse(pending)?.endpoint;}catch{}
 try{const b=await api('/api/bootstrap');data={csrf:b.csrf};await siteLogout(data.csrf,endpoint);}catch(e){if(e.status!==401)throw e;}
 try{localStorage.removeItem('wickcentral-pending-logout');}catch{}await clearOffline();
 data=null;offline=false;renderLogin();return true;
}
let workerReady=Promise.resolve(null);
async function loadNotificationState(session){
 const [state,registration]=await Promise.all([api('/api/notifications').catch(()=>null),workerReady]);
 let subscription;
 try{subscription=await registration?.pushManager?.getSubscription();}catch{}
 if(data!==session||offline)return;
 const device=subscription&&state?.available ? await api('/api/notifications/device',{method:'POST',body:{endpoint:subscription.endpoint}}).catch(()=>null) : null;
 if(data!==session||offline)return;
 const enabled=!!device?.enabled&&!await serviceWorkerSnapshot('PUSH_IS_MUTED').catch(()=>false);
 if(data!==session||offline)return;
 notificationState=state;
 notificationDeviceEnabled=enabled;
 const card=root.querySelector('.notification-card');
 if(card&&!card.contains(document.activeElement))card.outerHTML=notificationSettingsCard();
}
async function refresh({quiet=false}={}){
 const next=await api('/api/bootstrap');
 if(embedded && management.signal.aborted)return;
 if(embedded && next.csrf!==management.csrf)throw new Error('The signed-in account changed. Reload Next Block to continue.');
 data=next;offline=false;
 const oauthReturn=new URL(location.href).searchParams.get('oauth_return');
 if(!new URL(location.href).searchParams.has('auth_error')&&(oauthReturn?.startsWith('/oauth/authorize?')||oauthReturn?.startsWith('/oauth/native/connect?'))){location.replace(oauthReturn);return;}
 if(!embedded||management.section==='devices')void loadNotificationState(next);
 data.settings.offlineSchedule=deviceOfflineConsent();
 timeOffset=data.demo?Date.parse(data.serverNow)-Date.now():0;
 if(!embedded||deviceOfflineConsent())void persistSnapshot();
 if(!embedded)applyTheme();
 applyPwaBranding();
 void updateAppBadge();
 if(!quiet&&(!embedded||!management.signal.aborted))render();
}
async function updateAppBadge(){
 if(embedded)return;
 const count=data?outstandingWorkCount(data.assignments||[],data.tasks||[]):0;
 try{if(count&&navigator.setAppBadge)await navigator.setAppBadge(count);else if(navigator.clearAppBadge)await navigator.clearAppBadge();}catch{}
}
async function start(){

 if('serviceWorker'in navigator){navigator.serviceWorker.addEventListener('controllerchange',()=>{if(data&&!offline)void persistSnapshot();});workerReady=navigator.serviceWorker.register('/sw.js?v=68').then(r=>serviceWorkerRegistration=r).catch(()=>null);}
 const configReady=api('/api/public/config').then(config=>publicConfig=config).catch(()=>null);
 const signInUrl=new URL(location.href),authError=signInUrl.searchParams.get('auth_error');
 if(authError&&signInUrl.searchParams.has('oauth_return')){await configReady;renderLogin();return;}
 try{if(!await honorPendingLogout()){await Promise.all([refresh({quiet:true}),configReady]);selected=today();render();if(authError){signInUrl.searchParams.delete('auth_error');history.replaceState({},'',signInUrl);toast(authError);}}}
 catch(e){if(!navigator.onLine&&await readSnapshot()){applyTheme();applyPwaBranding();render();}else{await configReady;renderLogin(e.message);}}
}
function renderLogin(message){
 if(management)return management.login(message);
 applyTheme();applyPwaBranding();
 const url=new URL(location.href),authError=url.searchParams.get('auth_error'),returnTo=url.searchParams.get('oauth_return')||(url.hash==='#settings'?'/#settings':'');
 const providers=publicConfig?.providers||{},demo=publicConfig?.demo;
 const query=returnTo?'?'+new URLSearchParams({return:returnTo}):'';
 const choices=[['google','Continue with Google','google-sign-in.png'],['canvas','Continue with Canvas','canvas-sign-in.svg']].map(([id,label,asset])=>{
  const content=`<img src="/icons/${asset}" width="18" height="18" alt=""><span>${label}</span>${icon('chevron')}`;
  if(!providers[id])return '';
  if(embeddedApp)return `<button class="btn provider-button" data-action="native-sign-in" data-id="${id}">${content}</button>`;
  return `<a class="btn provider-button" href="/auth/${id}/start${h(query)}">${content}</a>`;
 }).filter(Boolean);
 if(publicConfig?.appsScriptReady)choices.push(embeddedApp?`<button class="btn" data-action="native-sign-in">Continue through Apps Script ${icon('arrow')}</button>`:`<a class="btn" href="/auth/apps-script?newtab=1" target="_blank" rel="noopener noreferrer">Continue through Apps Script ${icon('arrow')}</a>`);
 const signInOptions=!demo&&choices.length?`<div class="login-providers">${choices.join('')}</div>`:'';
 const title=demo?'Try the beta':'Sign in';
 const description=demo?'Explore a school day with fictional classes and assignments.':choices.length?'Use your school account to open your schedule.':'School sign-in is currently unavailable.';
 const demoAction=demo?`<button class="btn primary demo-button" data-action="demo">Explore the demo ${icon('arrow')}</button><div class="login-school-status">School sign-in is unavailable in the demo.</div>`:'';
 root.innerHTML=`<main class="next-block-login" id="main">
 <div class="login-layout">
  <header class="login-intro">
   <h1 class="login-brand" aria-label="Next Block"><span class="brand-mark" aria-hidden="true"></span><span class="next-block-wordmark"></span></h1>
   <p class="next-block-schools">For students at both campuses</p>
  </header>
  <section class="login-access" aria-labelledby="login-access-title">
   <h2 id="login-access-title">${title}</h2>
   <p>${description}</p>
   ${authError?`<div class="banner urgent" role="alert">${icon('info')}<p>${h(authError)}</p></div>`:''}
   ${demoAction}${signInOptions}
   <footer><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of use</a></footer>
  </section>
  <section class="login-agenda" aria-label="Sample schedule">
   <div class="hero daybook"><div class="hero-top"><span class="eyebrow">Up next · In 8 min</span></div><h2>Biology</h2><p>10:15 AM · Room 204</p></div>
   <ol class="card">
    <li><time datetime="09:20">9:20</time><span class="block" data-block="B">B</span><strong>Algebra II</strong><small>Room 116</small></li>
    <li><time datetime="10:15">10:15</time><span class="block" data-block="C">C</span><strong>Biology</strong><small>Room 204</small></li>
   </ol>
  </section>
 </div>
 </main>`;
 configureAppsScriptLinks();
}
function accountMenu(){const dark=document.documentElement.dataset.theme==='dark';return `<div class="account-menu" role="menu" aria-label="Account menu"><div class="account-menu-profile">${avatar('large')}<div><strong>${h(data.user.name)}</strong><span>${h(data.user.email||'Offline profile')}</span></div></div><div class="account-menu-status"><span class="status-dot"></span>${offline?'Offline schedule':data.user.studentVerified?'Verified student':'Verification pending'}</div><div class="account-menu-items"><button role="menuitem" data-tab="settings">${icon('settings')}<span><strong>Settings</strong><small>Profile, blocks, connections</small></span>${icon('chevron')}</button><button role="menuitem" data-tab="help">${icon('info')}<span><strong>Help & updates</strong><small>Setup guide, instructions, version history</small></span>${icon('chevron')}</button><button role="menuitem" data-action="sync" aria-label="Refresh saved Next Block data" ${disabled()} ${busy?'disabled':''}>${icon('sync',busy?'rotate':'')}<span><strong>${busy?'Refreshing':'Refresh data'}</strong><small>Load the latest saved information</small></span></button><button role="menuitem" data-action="toggle-theme" ${disabled()}>${icon(dark?'sun':'moon')}<span><strong>Use ${dark?'light':'dark'} appearance</strong><small>Change it for this account</small></span></button>${data.user.admin?`<button role="menuitem" data-tab="admin">${icon('shield')}<span><strong>Administration</strong><small>School calendar controls</small></span>${icon('chevron')}</button>`:''}<button role="menuitem" data-action="logout">${icon('logout')}<span><strong>Sign out</strong><small>End this browser session</small></span></button></div></div>`;}
function frame(body,scheduleControls=''){
 if(management)return management.frame(body,data,tab,offline);
 const period=tab==='today'?schedulePeriod():null;
 const previous=period&&!matchMedia('(prefers-reduced-motion: reduce)').matches
  ?root.querySelector('main[data-schedule-view]'):null;
 const viewChanged=previous&&previous.dataset.scheduleView!==mode;
 const periodChanged=previous&&previous.dataset.schedulePeriod!==period;
 const previousThumb=viewChanged?scheduleThumbBounds(root):null;
 const tabs=nav.filter(item=>item.mobile).map(item=>`<button class="nav-item ${tab===item.id?'active':''}" data-tab="${item.id}" ${tab===item.id?'aria-current="page"':''}>${icon(item.icon)}<span>${item.label}</span></button>`).join('');
 root.innerHTML=`<div class="app-header"><header class="topbar">
 <button class="login-brand" data-action="home" aria-label="Next Block home"><span class="brand-mark" aria-hidden="true"></span><span class="next-block-wordmark"></span></button>
 ${data.demo?'<span class="demo-flag" title="Fictional demo data">Demo</span>':''}
 <nav class="desktop-tabs" aria-label="Main navigation">${tabs}</nav>
 <div class="topbar-actions">
 ${tab==='today'&&mode==='day'&&phoneLayout.matches&&data.settings.density!=='compact'?`<button class="icon-btn" data-action="new-task" aria-label="Add task" ${disabled()}>${icon('plus')}</button>`:''}
 <button class="icon-btn search-trigger" data-action="open-search" aria-label="Search Next Block" aria-keyshortcuts="Control+k Meta+k">${icon('search')}</button>
 <button class="icon-btn reminder-shortcut" data-tab="reminders" aria-label="Personal reminders" ${tab==='reminders'?'aria-current="page"':''}>${icon('bell')}</button>
 <div class="account-menu-wrap"><button class="profile-trigger" data-action="profile-menu" aria-label="Open account menu" aria-haspopup="menu" aria-expanded="${profileMenuOpen}">${avatar()}</button>${profileMenuOpen?accountMenu():''}</div></div></header>${scheduleControls}</div><div class="main-wrap"><main class="content" id="main"${period?` data-schedule-view="${mode}" data-schedule-period="${period}"`:''}>${scheduleControls?`<h1 class="schedule-print-title">${h(dateLong(selected))}</h1>`:''}${offline?`<div class="banner">${icon('wifi')}<p><strong>You’re offline</strong>Saved schedule from ${h(new Date(data.savedAt).toLocaleString())}. Changes, learning-system sync, and classmate matching require a connection.</p></div>`:''}${!offline&&data.user.syncStale?`<div class="banner urgent">${icon('info')}<p><strong>Google Classroom sync stopped</strong>Your saved assignments are still here, but Google needs you to renew permission once.<a class="btn small" href="/auth/apps-script?mode=sync&amp;newtab=1" target="_blank" rel="noopener noreferrer">Repair Google sync</a></p></div>`:''}${!data.config.verified?`<div class="banner">${icon('info')}<p><strong>This school-year schedule is not verified</strong>Bell times use the source app’s baseline. An administrator must confirm this year’s dates, rotation anchor, holidays, and grade/lunch rules.</p></div>`:''}${!offline&&!data.user.studentVerified&&!data.demo?`<div class="banner info">${icon('shield')}<p><strong>School account confirmed; student enrollment still pending</strong>Sync an active Classroom or Canvas course, or ask the operator to verify your enrollment. Classmate discovery stays unavailable until then.</p></div>`:''}${body}</main></div><nav class="mobile-nav" aria-label="Mobile navigation">${nav.filter(item=>item.mobile).map(item=>`<button data-tab="${item.id}" class="${tab===item.id?'active':''}" ${tab===item.id?'aria-current="page"':''}>${icon(item.icon)}<span>${item.mobile}</span></button>`).join('')}</nav>`;
 configureAppsScriptLinks();
 hydrateProfilePhoto();tick();
 if(period)lastMinute=today()+':'+Math.floor(schoolMinutes(now()));
 if(viewChanged||periodChanged){
  const easing='cubic-bezier(.22,1,.36,1)';
  const offset=viewChanged?0:period>previous.dataset.schedulePeriod?8:-8;
  root.querySelector('.dashboard,.week-overview,.calendar-scroll')?.animate?.([
   {opacity:.88,transform:`translateX(${offset}px)`},{opacity:1,transform:'none'}
  ],{duration:190,easing});
  const currentThumb=previousThumb?scheduleThumbBounds(root):null;
  if(currentThumb){
   const distance=previousThumb.left-currentThumb.left;
   const scale=previousThumb.width/currentThumb.width;
   root.querySelector('.schedule-view-thumb').animate?.([
    {transform:`translateX(${distance}px) scaleX(${scale})`},{transform:'none'}
   ],{duration:220,easing});
  }
 }
}
function heading(title,description,actions=''){return `<div class="page-heading"><div><h1>${h(title)}</h1><p>${h(description)}</p></div>${actions?`<div class="heading-actions">${actions}</div>`:''}</div>`;}
function dateStrip(){const start=mondayOf(selected);return `<div class="date-strip"><button class="icon-btn" data-action="week-prev" aria-label="Previous week">${icon('left')}</button><div class="week-days">${Array.from({length:7},(_,i)=>{const d=addDays(start,i),day=daySchedule(d,data.config,data.exceptions,data.settings),personal=!!data.settings.lunchOrderDays?.[d];return `<button class="week-day ${d===selected?'selected':''} ${!day.open?'closed':''} ${day.exception?'special':''} ${personal?'personal-lunch':''} ${d===today()?'is-today':''}" data-date="${d}" aria-label="${h(dateLong(d))}${day.reason?', '+h(day.reason):''}${personal?', personal lunch order':''}" aria-pressed="${d===selected}"><span>${fmt(d,{weekday:'short'})}</span><strong>${Number(d.slice(-2))}</strong><span class="day-dot" aria-hidden="true"></span></button>`;}).join('')}</div><button class="icon-btn" data-action="week-next" aria-label="Next week">${icon('chevron')}</button></div>`;}
function schedulePeriod(){
 if(mode==='month')return selected.slice(0,7);
 return mode==='week'?mondayOf(selected):selected;
}
function scheduleThumbBounds(container){
 const thumb=container.querySelector('.schedule-view-thumb')?.getBoundingClientRect();
 if(!thumb?.width)return null;
 const track=container.querySelector('.schedule-view').getBoundingClientRect();
 return {left:thumb.left-track.left,width:thumb.width};
}
function scheduleViewSwitch(){
 const modes=[['day','Day'],['week','Week'],['month','Month']];
 const views=modes.map(([id,label])=>`<button data-mode="${id}" class="${mode===id?'active':''}" aria-pressed="${mode===id}">${mode===id?'<span class="schedule-view-thumb" aria-hidden="true"></span>':''}<span class="schedule-view-label">${label}</span></button>`).join('');
 return `<div class="segmented schedule-view" role="group" aria-label="Schedule view">${views}</div>`;
}
function monthNavigation(){
 return `<div class="month-navigation"><button class="icon-btn" data-action="month-prev" aria-label="Previous month">${icon('left')}</button><button class="icon-btn" data-action="month-next" aria-label="Next month">${icon('chevron')}</button></div>`;
}
function scheduleHeader(){
 const title=mode==='month'?fmt(selected,{month:'long',year:'numeric'}):mode==='week'?'Week of '+fmt(mondayOf(selected),{month:'short',day:'numeric'}):fmt(selected,{weekday:'short',month:'short',day:'numeric'});
 const jumpToday=mode!=='day'||selected!==today()?'<button class="btn small" data-action="jump-today">Today</button>':'';
 return `<div class="schedule-controls"><div class="schedule-date-controls"><h1><button class="schedule-date-button" data-action="date-picker" aria-label="Choose a date, ${h(title)}">${h(title)} ${icon('chevron')}</button></h1>
 ${mode==='month'?monthNavigation():mode==='week'?weekNavigation():''}</div>${mode==='day'?dateStrip():''}<div class="schedule-view-actions">${scheduleViewSwitch()}${jumpToday}</div></div>`;
}
function scheduleDayActions(size=''){
 return `<button class="btn primary ${size}" data-action="new-task" ${disabled()}>${icon('plus')} Add task</button>`;
}
function scheduleDateActions(withMonth=false){
 return `<button class="btn" data-action="jump-today">Today</button><button class="${withMonth?'btn month-picker':'icon-btn border'}" data-action="date-picker" aria-label="Choose a date">${icon('calendar')}${withMonth?h(fmt(selected,{month:'short',year:'numeric'}))+icon('down'):''}</button>`;
}
function comfortableScheduleHeading(){
 if(phoneLayout.matches){
  const shortDate=fmt(selected,{weekday:'short',month:'short',day:'numeric'});
  return `<div class="page-heading day-heading"><h1><button class="phone-date" data-action="date-picker" aria-label="Choose a date, ${h(dateLong(selected))}">${h(shortDate)} ${icon('down')}</button></h1>${scheduleViewSwitch()}</div>`+dateStrip();
 }
 const live=selected===today(),firstName=data.user.name.split(' ')[0],hour=schoolMinutes(now())/60;
 const title=live?`${hour<12?'Good morning':hour<17?'Good afternoon':'Good evening'}, ${firstName}`:dateLong(selected);
 return `<div class="page-heading day-heading"><h1>${h(title)}</h1><div class="heading-actions">${scheduleDayActions()}${scheduleDateActions(true)}</div></div>`+dateStrip();
}

function empty(title,message,i='calendar',action=''){return `<div class="empty"><div class="empty-icon">${icon(i)}</div><h2>${h(title)}</h2><p>${h(message)}</p>${action}</div>`;}
function upcomingAssignments(){return visibleAssignments().filter(a=>!COMPLETE_ASSIGNMENT_STATES.has(a.state)).sort((a,b)=>(a.due_at||'z').localeCompare(b.due_at||'z'));}
function dueText(a){if(!a.due_at)return 'No due date';const date=schoolDate(new Date(a.due_at));const day=date===today()?'Today':date===addDays(today(),1)?'Tomorrow':fmt(date,{month:'short',day:'numeric'});return `${day}, ${new Date(a.due_at).toLocaleTimeString('en-US',{timeZone:ZONE,hour:'numeric',minute:'2-digit'})}`;}
function activeNotices(date=selected){return data.announcements.filter(n=>n.start_date<=date&&n.end_date>=date);}
function shiftMonth(date,amount){const value=new Date(date+'T12:00:00Z');return new Date(Date.UTC(value.getUTCFullYear(),value.getUTCMonth()+amount,1)).toISOString().slice(0,10);}
function renderMonthCalendar(){
 const first=selected.slice(0,7)+'-01',start=weekStart(first),compact=data.settings.density==='compact';
 const cells=Array.from({length:42},(_,index)=>{const date=addDays(start,index),day=displayDay(date),assignments=visibleAssignments().filter(a=>a.due_at&&schoolDate(new Date(a.due_at))===date),inMonth=date.slice(0,7)===first.slice(0,7);return `<button class="calendar-day ${inMonth?'':'outside'} ${date===selected?'selected':''} ${date===today()?'is-today':''} ${!day.open?'closed':''}" data-date="${date}" aria-pressed="${date===selected}" aria-label="${h(dateLong(date))}${assignments.length?`, ${assignments.length} due`:''}"><span class="calendar-day-number">${Number(date.slice(-2))}</span>${day.exception?`<span class="calendar-note">${h(day.reason)}</span>`:day.open?`<span class="calendar-rotation">Day ${day.rotationIndex+1} · ${h(day.blocks.join(' '))}</span>`:''}${day.slots.filter(slot=>slot.block).slice(0,3).map(slot=>`<span class="calendar-event">${h(slot.block)} · ${h(slotName(slot))}</span>`).join('')}${assignments.length?`<span class="calendar-assignment">${assignments.length} due</span>`:''}</button>`;}).join('');
 const header=compact?'':heading(fmt(first,{month:'long',year:'numeric'}),'Your complete rotating schedule and due work.',scheduleDateActions())+
  `<div class="month-toolbar">${monthNavigation()}${scheduleViewSwitch()}</div>`;
 frame(header+`<div class="calendar-scroll"><div class="calendar-weekdays">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(day=>`<span>${day}</span>`).join('')}</div><div class="calendar-grid">${cells}</div></div>`,compact?scheduleHeader():'');
}
function lunchOrderPicker(day){
 if(!day.open)return '';
 const chosen=data.settings.lunchOrderDays?.[selected]||'',effective=chosen||day.exception?.lunchOrder||'';
 const button=(value,label)=>`<button class="lunch-order-option ${chosen===value||!chosen&&!value?'active':''}" data-action="set-lunch-order" data-order="${value}" aria-pressed="${chosen===value}" ${disabled()}>${h(label)}</button>`;
 return `<section class="lunch-order-panel" id="lunch-order-panel" aria-labelledby="lunch-order-title"><div class="lunch-order-copy"><div><h2 id="lunch-order-title">Lunch order for ${h(fmt(selected,{weekday:'long'}))}</h2><p>${chosen?'Your personal choice controls this date.':effective?"The school's special-day order is selected.":'Use your regular grade or profile choice.'} This also updates your calendar.</p></div></div><div class="lunch-order-options" role="group" aria-label="Personal lunch order for ${h(dateLong(selected))}">${button('','Regular order')}${button('meet_then_eat','Meet then eat')}${button('eat_then_meet','Eat then meet')}</div></section>`;
}
function scheduleNotices(day,examWeek=false){
 const live=selected===today();
 return activeNotices().filter(n=>n.severity==='urgent').map(n=>`<div class="banner ${n.severity==='urgent'?'urgent':'info'}">${icon('bell')}<p><strong>${h(n.title)}</strong>${h(n.body)}</p></div>`).join('')+(live&&data.exceptions[addDays(today(),1)]?`<div class="banner">${icon('info')}<p><strong>Tomorrow: ${h(data.exceptions[addDays(today(),1)].label)}</strong>Check the published schedule before your next school day.</p></div>`:'')+(examWeek?`<div class="banner">${icon('clock')}<p>Midterms · The rotation pauses for exam week.</p></div>`:day.exception&&day.open&&!day.exception.midterms?`<div class="banner">${icon('clock')}<p><strong>${h(day.exception.label)}</strong>This date uses adjusted periods. ${day.exception.countsForRotation===false?'The rotation does not advance.':'The rotation advances normally.'}</p></div>`:'');
}
function campusNotes(){
 return activeNotices().filter(n=>n.severity!=='urgent').map(n=>`<section class="campus-note"><h3>${icon('bell')} ${h(n.title)}</h3><p>${h(n.body)}</p></section>`).join('');
}
function weekNavigation(){
 return `<div class="month-navigation"><button class="icon-btn" data-action="week-prev" aria-label="Previous week">${icon('left')}</button><button class="icon-btn" data-action="week-next" aria-label="Next week">${icon('chevron')}</button></div>`;
}
function workPreview(week=false){
 const start=week?mondayOf(selected):selected,end=addDays(start,week?6:phoneLayout.matches?0:7);
 const work=[];
 let overdue=0;
 const showOverdue=!week&&!phoneLayout.matches&&selected===today();
 for(const item of visibleAssignments()){
  if(!item.due_at||COMPLETE_ASSIGNMENT_STATES.has(item.state))continue;
  const due=new Date(item.due_at);
  if(!Number.isFinite(+due))continue;
  const date=schoolDate(due);
  if(showOverdue&&(date<start||item.late))overdue++;
  if(date>=start&&date<=end)work.push({item,date,due});
 }
 for(const item of data.tasks||[]){
  const date=item.due_date;
  if(!item.done&&date>=start&&date<=end)work.push({item,date});
 }
 work.sort((a,b)=>a.date.localeCompare(b.date)||(a.due?.getTime()??Infinity)-(b.due?.getTime()??Infinity));
 const row=({item,due})=>{
  const attrs=`data-id="${h(item.id)}" ${due?`data-course="${h(item.course_id)}"`:''}`;
  const check=(!due||canToggleLocalCompletion(item))?`<button class="task-check" data-action="${due?'toggle-assignment':'toggle-task'}" ${attrs} aria-label="Complete ${h(item.title)}" ${disabled()}></button>`:icon('book');
  const detail=due?`${item.course_name} · ${due.toLocaleTimeString('en-US',{timeZone:ZONE,hour:'numeric',minute:'2-digit'})}`:'Reminder';
  return `<div class="mini-task">${check}<button data-action="${due?'assignment':'edit-task'}" ${attrs} ${due?'':disabled()}><strong>${h(item.title)}</strong><small>${h(detail)}</small></button></div>`;
 };
 const grouped=items=>items.map((entry,i)=>{
  const {date}=entry;
  const dateLink=`<button class="work-date" data-date="${date}" data-open-day>${h(fmt(date,{weekday:'long',day:'numeric',month:'short'}))} ${icon('chevron')}</button>`;
  return (date!==items[i-1]?.date?dateLink:'')+row(entry);
 }).join('');
 const missing=overdue?`<button class="overdue-link" data-action="all-work">${overdue} overdue ${overdue===1?'assignment':'assignments'} ${icon('arrow')}</button>`:'';
 const rows=week?grouped(work):work.filter(x=>x.date===start).map(row).join('');
 const later=week?[]:work.filter(x=>x.date>start);
 const preview=later.length?`<div class="upcoming-work"><h3>Coming up</h3>${grouped(later.slice(0,4))}${later.length>4?`<button class="more-work" data-action="all-work">View all work ${icon('arrow')}</button>`:''}</div>`:'';
 return `<section class="card day-work"><div class="section-head"><h2>${week?'Work':selected===today()?'Due today':'Due '+h(fmt(selected,{month:'short',day:'numeric'}))}</h2><button class="icon-btn" data-action="all-work" aria-label="All assignments">${icon('arrow')}</button></div>${missing}${rows||'<p class="small-note">Nothing due '+(week?'this week.':'on this day.')+'</p>'}${preview}${!week&&!phoneLayout.matches&&!later.length?schoolLinks():''}</section>`;
}

function nextSchoolDate(){
 const {startDate,endDate}=data.config;
 let date=selected<startDate?startDate:addDays(selected,1);
 for(;date<=endDate&&safeDate(date);date=addDays(date,1)){
  if(isInstructional(date,data.config,data.exceptions))return date;
 }
 return '';
}

function weekAhead(first){
 if(!first)return '';
 const rows=[];
 for(let i=0;i<7;i++){
  const date=addDays(first,i);
  if(date>data.config.endDate||!safeDate(date))break;
  const day=displayDay(date);
  if(!day.open&&!day.exception&&[0,6].includes(weekday(date)))continue;
  const last=day.slots.at(-1);
  const label=day.exception?.midterms?'':day.open?`Day ${day.rotationIndex+1}${last?' · Ends '+timeLabel(last.end):''}`:'No classes';
  rows.push(`<button data-date="${date}" data-open-day><time datetime="${date}">${h(fmt(date,{weekday:'short'})+' '+Number(date.slice(-2)))}</time><span>${label}${day.reason&&day.exception?`<small>${h(day.reason)}</small>`:''}</span>${icon('chevron')}</button>`);
 }
 return `<section class="week-ahead"><h2>Week ahead</h2>${rows.join('')}</section>`;
}

function schoolLinks(){
 const links=(data.config.resourceLinks||[]).filter(link=>/^https:\/\//i.test(link.url)).slice(0,4);
 if(!links.length||offline)return '';
 return `<div class="school-links"><h3>School links</h3>${links.map(link=>`<a href="${h(link.url)}" target="_blank" rel="noopener noreferrer">${h(link.title)} ${icon('external')}</a>`).join('')}</div>`;
}

function closedDay(day,nextDate){
 const label=day.exception?.label||'No classes';
 const detail=nextDate?`Next school day · ${dateLong(nextDate)}`:'No later dates on the school calendar.';
 return `<section class="hero daybook"><div class="hero-top"><span class="eyebrow">${h(dateLong(selected))}</span></div><h2>${h(label)}</h2><p>${h(detail)}</p></section>`;
}

function nextDayPreview(){
 const date=nextSchoolDate();
 if(!date)return '';
 const day=displayDay(date),first=day.slots[0],last=day.slots.at(-1);
 const label=date===addDays(today(),1)?'Tomorrow':fmt(date,{weekday:'long',month:'short',day:'numeric'});
 const hours=first?` · ${timeLabel(first.start)} – ${timeLabel(last.end)}`:'';
 const classes=day.slots.filter(s=>s.block).map(s=>`<li><span class="block" data-block="${h(s.block)}">${h(s.block)}</span><span>${h(slotName(s))}</span><time datetime="${s.start}">${timeLabel(s.start).replace(/ (AM|PM)$/,'')}</time></li>`).join('');
 return `<section class="next-day">
  <div class="section-head"><h2>${h(label)}</h2><button class="icon-btn" data-date="${date}" data-open-day aria-label="Open schedule for ${h(dateLong(date))}">${icon('arrow')}</button></div>
  ${day.exception?.midterms?'':`<p>Day ${day.rotationIndex+1}${hours}</p>`}
  ${day.reason?`<p class="next-exception">${h(day.reason)}</p>`:''}
  ${classes?`<ul>${classes}</ul>`:first?`<p>${h(slotName(first))}</p>`:''}
 </section>`;
}

function daySummary(day,live){
 if(!day.slots.length)return '';
 const end=day.slots.at(-1).end,minute=live?schoolMinutes(now()):0;
 const classes=day.slots.filter(s=>s.block&&minutes(s.end)>minute).length;
 const count=`${classes} ${classes===1?'class':'classes'}${live?' left':''}`;
 const dismissal=live&&minute>=minutes(end)?'Ended':'Ends';
 return `<div class="day-summary"><span>Day ${day.rotationIndex+1}</span><span>${count}</span><span>${dismissal} at ${timeLabel(end)}</span></div>`;
}
function renderWeekCalendar(){
 const start=mondayOf(selected),compact=data.settings.density==='compact';
 const dates=Array.from({length:7},(_,i)=>addDays(start,i));
 const days=dates.map(displayDay);
 const weekend=includeWeekends||dates.indexOf(selected)>4||days.slice(5).some(day=>day.open);
 const regularStarts=Array.from({length:Math.max(...days.map(day=>day.slots.length))},(_,i)=>{
  const starts=days.map(day=>day.slots[i]?.start).filter(Boolean);
  const count=value=>starts.filter(t=>t===value).length;
  return starts.sort((a,b)=>count(b)-count(a))[0];
 });
 const clock=start=>timeLabel(start).replace(/ (AM|PM)$/,'');
 const times=regularStarts.map(time=>`<time>${h(clock(time))}</time>`).join('');
 const columns=days.map((day,index)=>{
  const date=dates[index],current=date===today()?currentSlot(day.slots,schoolMinutes(now())):null;
  const exams=day.exception?.midterms;
  const events=exams?exams.map(({label,time})=>`<button class="planner-slot exam-slot${label==='Conflicts'?' conflict':''}" data-date="${date}" data-open-day><small>${h(time)}</small><strong>${h(label)}</strong></button>`).join(''):day.slots.map((slot,row)=>{
   const room=slot.block?roomFor(slot.block):'';
   const label=[slot.start!==regularStarts[row]?clock(slot.start):'',slot.block,(room||'').replace(/^[a-z]+ (\d+[a-z]?)$/i,'$1')].filter(Boolean).join(' · ');
   const detail=[slotName(slot),timeLabel(slot.start),timeLabel(slot.end),room].filter(Boolean).join(' · ');
   return `<button class="planner-slot" data-date="${date}" data-open-day data-block="${h(slot.block||'')}" title="${h(detail)}" aria-label="${h(detail)}" ${slot===(current?.next||current?.current)?'data-focus':''}>
    <strong>${h(slotName(slot))}</strong>${label?`<small>${h(label)}</small>`:''}</button>`;
  }).join('');
  const label=day.reason||day.exception?.label;
  return `<section class="week-column ${date===selected?'selected':''}" ${index>4&&!weekend?'hidden':''}>
   <h2><button data-date="${date}" data-open-day aria-label="Open ${h(dateLong(date))}${label?', '+h(label):''}" title="${h(label||dateLong(date))}">${h(fmt(date,{weekday:'short'}))} <b>${Number(date.slice(-2))}</b></button>${day.open?`<span class="planner-day-detail">${exams?'Midterms':'Day '+(day.rotationIndex+1)}${day.slots.length?' · Ends '+timeLabel(day.slots.at(-1).end):''}</span>`:''}</h2>
   ${day.open?events:'<p>'+h(label||'No school')+'</p>'}</section>`;
 }).join('');
 const header=compact?'':phoneLayout.matches?`<div class="page-heading day-heading"><h1><button class="phone-date" data-action="date-picker" aria-label="Choose a date">${h(fmt(selected,{month:'long'}))} ${icon('down')}</button></h1>${scheduleViewSwitch()}</div><div class="phone-week-nav">${weekNavigation()}<button class="btn small" data-action="jump-today">Today</button>${scheduleDayActions('small')}</div>`:`<div class="page-heading planner-heading"><h1>${h(fmt(selected,{month:'long',year:'numeric'}))}</h1>${weekNavigation()}<div class="heading-actions">${scheduleDateActions()}${scheduleViewSwitch()}${scheduleDayActions()}</div></div>`;
 const toggle=dates.indexOf(selected)<5&&!days.slice(5).some(day=>day.open)?`<button class="weekends" data-action="weekends" aria-pressed="${weekend}">${weekend?'Hide':'Show'} weekends</button>`:'';
 const examWeek=days.some(day=>day.exception?.midterms);
 frame(header+scheduleNotices(selectedDay(),examWeek)+`<div class="planner-layout"><div class="week-board"><div class="week-overview ${weekend?'all-days':''}" tabindex="0" aria-label="Weekly schedule"><div class="week-times" aria-hidden="true"><span></span>${times}</div>${columns}</div>${toggle}</div><aside>${workPreview(true)}${campusNotes()}</aside></div>`,compact?scheduleHeader():'');
 const grid=root.querySelector('.week-overview'),column=grid.querySelector('.selected');
 grid.style.setProperty('--rows',Math.max(examWeek?3:2,regularStarts.length+1));
 const timeWidth=grid.querySelector('.week-times').offsetWidth;
 grid.scrollLeft=column.offsetLeft-timeWidth-(grid.clientWidth-timeWidth-column.offsetWidth)/2;
}
function renderToday(){
 if(mode==='month'){renderMonthCalendar();return;}
 if(mode==='week'){renderWeekCalendar();return;}
 const day=selectedDay(),live=selected===today(),current=live?currentSlot(day.slots,schoolMinutes(now())):{current:null,next:day.slots[0]},focus=current.next||current.current,lunchOrderOpen=expandedLunchDate===selected;
 const compact=data.settings.density==='compact';
 const header=compact?'':comfortableScheduleHeading();
 const lineupActions=compact?`<div class="schedule-day-actions">${scheduleDayActions('small')}</div>`:phoneLayout.matches?(!live?'<button class="btn small" data-action="jump-today">Today</button>':''):scheduleViewSwitch();
 const previewClosed=!phoneLayout.matches&&!day.open;
 const nextDate=previewClosed?nextSchoolDate():'';
 const lineup=nextDate?displayDay(nextDate):day;
 let title=dateLong(selected);
 if(previewClosed)title=nextDate?dateLong(nextDate):'Schedule';
 else if(phoneLayout.matches&&live)title='Today';
 else if(!phoneLayout.matches&&!live&&!compact)title='Schedule';
 const exams=day.exception?.midterms;
 const hero=exams?`<section class="hero daybook"><div class="hero-top"><span class="eyebrow">Midterms · Morning</span></div>
 <h2>${h(exams[0].label)}</h2><p>${h(exams[0].time)}</p></section>`:day.open?`<section class="hero daybook"><div class="hero-top"><span class="eyebrow">${!focus?'Day '+(day.rotationIndex+1):!live?'First period':current.next?'Up next':'In class'}${focus?.block?' · Block '+h(focus.block):''}</span>${focus&&live?'<span id="hero-countdown"></span>':''}</div>
 <h2>${focus?h(slotName(focus)):day.slots.length?'School’s out':'Schedule pending'}</h2>
 <p>${focus?`${timeLabel(focus.start)}${focus.block&&roomFor(focus.block)?' · '+h(roomFor(focus.block)):''}`:day.slots.length?'No more classes today.':'Check your school’s updates.'}</p>
 </section>`:previewClosed?closedDay(day,nextDate):empty(day.reason||'A day to recharge.',day.exception?'This date is marked as a non-instructional day. The rotation pauses.':'No regular classes are scheduled for this date.','sun',`<button class="btn" data-action="next-school">Find next school day ${icon('arrow')}</button>`);
 const elapsed=live&&focus?day.slots.filter(slot=>minutes(slot.end)<=schoolMinutes(now())).length:0;
 const earlier=elapsed?`<button class="earlier" data-action="earlier" aria-expanded="${earlierDate===selected}">${earlierDate===selected?'Hide earlier periods':'Earlier · '+elapsed} ${icon('down')}</button>`:'';
 const timeline=lineup.exception?.midterms?.map(({label,time})=>`<article class="exam-row"><span>${h(time)}</span><strong>${h(label)}</strong></article>`).join('')||lineup.slots.slice(earlierDate===selected?0:elapsed).map(s=>{const past=!previewClosed&&live&&minutes(s.end)<=schoolMinutes(now()),isNow=live&&s===current.current,lunch=s.type==='lunch'||s.containsLunch;
  const lunchControl=lunch&&!previewClosed;
  const detail=s.block?roomFor(s.block)||'Add a room in Settings':lunchControl?(lunchOrderOpen?'Choose your lunch order below':'Choose lunch order'):s.type==='advisory'?'Check in and get ready':'';
  const content=`<div class="period-time" title="${timeLabel(s.start)} to ${timeLabel(s.end)}"><span>${timeLabel(s.start).replace(/ (AM|PM)$/,'')}</span>${s.transition?`<span class="period-transition" title="Scheduled changeover"><span class="visually-hidden">Changeover at </span>${timeLabel(s.transition)}</span>`:''}<span>${timeLabel(s.end)}</span></div><div class="block" ${s.block?`data-block="${s.block}"`:''}>${s.block||icon(lunch?'food':s.type==='assembly'?'users':s.type==='advisory'?'sun':'clock')}</div><div class="period-info"><h3>${h(slotName(s))}</h3><p>${h(detail)}</p></div><div class="period-end">${lunchControl?`${isNow?'<span class="chip">NOW</span>':''}${icon('chevron',`lunch-chevron ${lunchOrderOpen?'open':''}`)}`:isNow?'<span class="chip">NOW</span>':past?icon('check'):s.block?`<button class="icon-btn" data-action="block-details" data-block="${s.block}" aria-label="Details for ${h(slotName(s))}">${icon('chevron')}</button>`:''}</div>`;
  if(!lunchControl)return `<article class="period ${past?'past':''} ${isNow?'now':''}" data-start="${s.start}" data-end="${s.end}">${content}</article>`;
  return `<div class="lunch-period-group"><button type="button" class="period lunch-period ${past?'past':''} ${isNow?'now':''}" data-start="${s.start}" data-end="${s.end}" data-action="toggle-lunch-order" aria-expanded="${lunchOrderOpen}" aria-controls="lunch-order-panel">${content}</button>${lunchOrderOpen?lunchOrderPicker(day):''}</div>`;
 }).join('');
 const menu=data.lunch.find(x=>x.school==='north'&&x.date===selected&&!isClosedMenu(x.items));
 const lunchPanel=`<section class="card day-lunch" aria-label="Menu summary"><div class="section-head"><h2>${icon('food')} Lunch</h2><button class="icon-btn" data-tab="lunch" aria-label="All lunch menus">${icon('arrow')}</button></div>
 ${menu?`<p>${h(menu.summary||menu.items.join(' · '))}</p><small>North</small>`:`<p>${day.open?'Menu pending':'No lunch service'}</p>`}</section>`;
 const campus=previewClosed?weekAhead(nextDate):lunchPanel+(phoneLayout.matches?'':nextDayPreview());
 const right=`<aside class="secondary-col">${workPreview()}<div class="campus-column">${campus}${campusNotes()}</div></aside>`;
 const jump=nextDate?`<button class="open-next" data-date="${nextDate}" data-open-day>Open this day ${icon('arrow')}</button>`:'';
 const emptyLineup=previewClosed?'':'<p class="small-note">No periods scheduled.</p>';
 const primary=`<div class="primary-col">${hero}<section class="daily-section">
  <div class="section-head"><h2>${h(title)}</h2>${lineupActions}${phoneLayout.matches&&day.open&&!exams?`<span class="rotation-day">Day ${day.rotationIndex+1}</span>`:''}</div>
  ${daySummary(lineup,live&&!previewClosed)}
  <div class="timeline">${timeline||emptyLineup}</div>${earlier}${jump}
 </section></div>`;
 frame(header+scheduleNotices(day)+`<div class="dashboard">${primary}${right}</div>`,compact?scheduleHeader():'');
}
if(!embedded)phoneLayout.addEventListener('change',()=>{if(data&&tab==='today')renderToday();});
function tick(){
 if(!data||tab!=='today'||mode!=='day'||selected!==today())return;
 const counter=root.querySelector('#hero-countdown');
 if(!counter)return;
 const min=schoolMinutes(now()),{current,next}=currentSlot(selectedDay().slots,min);
 const target=next?.start||current?.end;
 counter.textContent=target?(next?'In ':'Ends in ')+Math.max(1,Math.ceil(minutes(target)-min))+' min':'';
}
function assignmentDescription(text,fallback){
 if(!text?.trim())return h(fallback);
 const links=/(?:https?:\/\/|www\.)[^\s<>"']+/gi;
 let output='',cursor=0;
 for(const match of text.matchAll(links)){
  if(/[\w@]/.test(text[match.index-1]||''))continue;
  const raw=match[0];
  let link=raw.replace(/[.,!?;:]+$/,'');
  while(link.endsWith(')')&&(link.match(/\)/g)||[]).length>(link.match(/\(/g)||[]).length)link=link.slice(0,-1);
  let url;
  try{url=new URL(/^https?:\/\//i.test(link)?link:'https://'+link);}catch{continue;}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)continue;
  output+=h(text.slice(cursor,match.index))+`<a href="${h(url.href)}" target="_blank" rel="noopener noreferrer">${h(link)}</a>`;
  cursor=match.index+link.length;
 }
 return output+h(text.slice(cursor));
}
function renderAssignmentDetail(a){
 const provider=a.source==='canvas'?'Canvas':'Google Classroom',complete=COMPLETE_ASSIGNMENT_STATES.has(a.state),state=a.late?'Marked late':a.state.replaceAll('_',' ').toLowerCase();
 const sourceAction=offline?`<button class="btn primary wide" disabled>${icon('wifi')} Reconnect to open ${provider}</button>`:`<a class="btn primary wide" href="${h(a.url)}" target="_blank" rel="noopener noreferrer">Open in ${provider} ${icon('external')}</a>`;
 const completionAction=offline?'':canToggleLocalCompletion(a)?`<button class="btn wide" data-action="toggle-assignment" data-course="${h(a.course_id)}" data-id="${h(a.id)}">${icon('check')} ${complete?'Mark incomplete':'Mark done'}</button>`:a.completion_url?`<a class="btn wide" href="${h(a.completion_url)}" target="_blank" rel="noopener noreferrer">${icon('check')} Mark done in Classroom</a>`:'';
 frame(`<button class="assignment-detail-back" data-action="assignment-back">${icon('left')} Back to assignments</button><div class="assignment-detail-layout"><article class="assignment-detail-main"><header class="assignment-detail-header"><span class="assignment-detail-mark">${icon('book')}</span><div><span class="eyebrow green">${h(provider)} assignment</span><h1 tabindex="-1">${h(a.title)}</h1><p>${h(a.course_name)} · ${h(dueText(a))}</p></div></header><div class="assignment-detail-rule"></div><section class="assignment-detail-description"><h2>Instructions</h2><p>${assignmentDescription(a.description,'No instructions were provided for this assignment.')}</p></section></article><aside class="assignment-work-card"><div><span class="eyebrow">Your work</span><span class="chip ${a.late?'red':complete?'neutral':''}">${h(state)}</span></div><dl><div><dt>Due</dt><dd>${h(dueText(a))}</dd></div><div><dt>Class</dt><dd>${h(a.course_name)}</dd></div></dl>${sourceAction}${completionAction}<p>Submissions and teacher feedback stay in ${h(provider)}.</p></aside></div>`);
}
function renderPlanner(){
 if(fullAssignmentPage()&&assignmentDetail){
  const a=visibleAssignments().find(item=>item.id===assignmentDetail.id&&item.course_id===assignmentDetail.course);
  if(a){renderAssignmentDetail(a);return;}
 }
 const groups=assignmentGroups(visibleAssignments(),today(),now()),counts=assignmentCounts(groups);
 const keys=filter==='done'?['completed']:filter==='week'?['missing','today','tomorrow','week']:filter==='all'?['missing','today','tomorrow','week','later','completed']:['missing','today','tomorrow','week','later'];
 const labels={missing:['Missing','Past due and still incomplete'],today:['Due today','Finish these before the day ends'],tomorrow:['Due tomorrow','Your next deadline'],week:['Later this week','Due within the next seven days'],later:['Later or no due date','Work that is not urgent yet'],completed:['Completed','Turned in, returned, or excused']};
 const row=(a,key)=>{const provider=a.source==='canvas'?'Canvas':'Classroom',status=key==='missing'?'Missing':key==='today'?'Today':key==='tomorrow'?'Tomorrow':key==='completed'?'Completed':dueText(a),manual=canToggleLocalCompletion(a);return `<article class="task-row assignment-row priority-${key} ${key==='completed'?'done':''}">${manual?`<button class="task-check ${key==='completed'?'checked':''}" data-action="toggle-assignment" data-course="${h(a.course_id)}" data-id="${h(a.id)}" aria-label="${key==='completed'?'Mark incomplete':'Mark done'}: ${h(a.title)}">${key==='completed'?icon('check'):''}</button>`:a.completion_url?`<a class="task-check assignment-complete" href="${h(a.completion_url)}" target="_blank" rel="noopener noreferrer" aria-label="Mark ${h(a.title)} done in Google Classroom" title="Mark done in Classroom">${icon('check')}</a>`:`<div class="block">${icon('book')}</div>`}<div class="task-body"><div class="assignment-title-line"><h3>${h(a.title)}</h3><span class="due-badge ${key}">${h(status)}</span></div><p>${h(a.course_name)} · ${h(dueText(a))}</p><div class="assignment-meta"><span class="chip ${key==='missing'?'red':'neutral'}">${h(a.late?'Marked late by '+provider:a.state.replaceAll('_',' ').toLowerCase())}</span><span class="chip neutral">${provider}</span></div></div><button class="icon-btn" data-action="assignment" data-course="${h(a.course_id)}" data-id="${h(a.id)}" aria-label="Details for ${h(a.title)}">${icon('info')}</button><a class="btn small" href="${h(a.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open ${h(a.title)} in ${provider}"><span class="text">Open</span>${icon('external')}</a></article>`;};
 const sections=keys.filter(key=>groups[key].length).map(key=>`<section class="assignment-group ${key}"><div class="assignment-group-head"><div><h2>${labels[key][0]}</h2><p>${labels[key][1]}</p></div><span class="assignment-count">${groups[key].length}</span></div><div class="task-list">${groups[key].map(a=>row(a,key)).join('')}</div></section>`).join('');
 const total=keys.reduce((sum,key)=>sum+groups[key].length,0);
 frame(heading('Assignments','Coursework and deadlines from Classroom and Canvas.',`<button class="btn" data-tab="reminders">${icon('bell')} Personal reminders</button><button class="btn primary" data-action="new-task" ${disabled()}>${icon('plus')} Add reminder</button>`)+`<div class="assignment-summary"><div class="summary-stat missing"><strong>${counts.missing}</strong><span>Missing</span></div><div class="summary-stat today"><strong>${counts.today}</strong><span>Due today</span></div><div class="summary-stat tomorrow"><strong>${counts.tomorrow}</strong><span>Due tomorrow</span></div><div class="summary-stat week"><strong>${counts.week}</strong><span>Later this week</span></div></div><div class="toolbar"><div class="tabs">${[['upcoming','To do'],['week','Next 7 days'],['done','Completed'],['all','Everything']].map(([v,label])=>`<button class="filter ${filter===v?'active':''}" data-filter="${v}">${label}</button>`).join('')}</div><span class="small-note">School time · Eastern</span></div>${data.user.syncError?`<div class="banner">${icon('info')}<p><strong>Sync needs attention</strong>${h(data.user.syncError)} Last successful data is retained.</p></div>`:''}${data.canvas?.error?`<div class="banner">${icon('info')}<p><strong>Canvas sync needs attention</strong>${h(data.canvas.error)} Last successful Canvas data is retained.</p></div>`:''}<div class="subhead"><h2>Coursework</h2><span>${total} assignments</span></div>${sections||empty('Nothing in this view.','Sync Classroom or Canvas to bring in your assignments.','book')}<p class="small-note">Missing means the due time passed or the learning system marked the work late. Next Block reflects completion after the next sync.</p>`);
}
function renderReminders(){
 const date=today(),tomorrow=addDays(date,1);
 const groups={overdue:[],today:[],upcoming:[],undated:[],done:[]};
 const tasks=[...data.tasks].sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999')||a.created_at-b.created_at);
 for(const task of tasks){
  const group=task.done?'done':!task.due_date?'undated':task.due_date<date?'overdue':task.due_date===date?'today':'upcoming';
  groups[group].push(task);
 }
 const sections=[['overdue','Overdue'],['today','Due today'],['upcoming','Upcoming'],['undated','No due date'],['done','Completed']];
 const row=task=>{
  const due=task.due_date===date?'Today':task.due_date===tomorrow?'Tomorrow':task.due_date?fmt(task.due_date,{month:'short',day:'numeric',year:'numeric'}):'No due date';
  return `<article class="task-row reminder-row ${task.done?'done':''}"><button class="task-check ${task.done?'checked':''}" data-action="toggle-task" data-id="${h(task.id)}" aria-label="${task.done?'Reopen':'Complete'} ${h(task.title)}" ${disabled()}>${task.done?icon('check'):''}</button><div class="task-body"><h3>${h(task.title)}</h3><p>${h(due)}${task.notify&&!task.done?' · Push reminder on':''}</p>${task.notes?`<p class="reminder-notes">${h(task.notes)}</p>`:''}</div><button class="icon-btn" data-action="edit-task" data-id="${h(task.id)}" aria-label="Edit ${h(task.title)}" ${disabled()}>${icon('edit')}</button><button class="icon-btn" data-action="delete-task" data-id="${h(task.id)}" aria-label="Delete ${h(task.title)}" ${disabled()}>${icon('trash')}</button></article>`;
 };
 const list=sections.filter(([key])=>groups[key].length).map(([key,label])=>`<section class="assignment-group ${key==='overdue'?'missing':''}"><div class="assignment-group-head"><h2>${label}</h2><span class="assignment-count">${groups[key].length}</span></div><div class="task-list">${groups[key].map(row).join('')}</div></section>`).join('');
 frame(heading('Personal reminders','Keep track of things you need to do outside Classroom and Canvas.',`<button class="btn primary" data-action="new-task" ${disabled()}>${icon('plus')} Add reminder</button>`)+(list||empty(offline?'Reminders are unavailable offline':'No reminders yet',offline?'Reconnect to see your personal reminders.':'Add a reminder with a due date, or save it for later.','bell')));
}
function renderClasses(){
 const matches=c=>(c.name+' '+c.section+' '+(data.settings.courseNames?.[c.id]||'')).toLowerCase().includes(courseSearch.toLowerCase()),courses=data.courses.filter(c=>c.visibility!=='hidden'&&matches(c)),hidden=data.courses.filter(c=>c.visibility==='hidden'&&matches(c)),removed=(data.removedCourses||[]).filter(matches);
 const card=(c,isHidden=false)=>{
  const block=data.settings.courseBlocks?.[c.id],privateForMatching=data.settings.hiddenCourses?.includes(c.id),provider=c.source==='canvas'?'Canvas':'Classroom';
  const actions=isHidden?`<button data-action="course-show" data-id="${h(c.id)}" ${disabled()}>${icon('check')} Show course</button><button class="danger-item" data-action="course-remove" data-id="${h(c.id)}" ${disabled()}>${icon('trash')} Remove from Next Block</button>`:`<button data-action="course-privacy" data-id="${h(c.id)}" ${disabled()}>${icon('shield')}${privateForMatching?'Allow classmate matching':'Hide from classmate matching'}</button><button data-action="course-hide" data-id="${h(c.id)}" ${disabled()}>${icon('x')} Hide course</button><button class="danger-item" data-action="course-remove" data-id="${h(c.id)}" ${disabled()}>${icon('trash')} Remove from Next Block</button>`;
  return `<article class="course-card"><div class="course-card-top"><div class="block" ${block?`data-block="${block}"`:''}>${block||icon('book')}</div><div class="course-card-controls"><span class="chip neutral">${isHidden?'Hidden · ':''}${provider}</span><details class="course-menu"><summary aria-label="Actions for ${h(c.name)}"><span class="more-glyph" aria-hidden="true">•••</span></summary><div class="course-menu-popover">${actions}</div></details></div></div><h2>${h(data.settings.courseNames?.[c.id]||c.name)}</h2><p>${h(c.section||'No section label')}${c.room?' · '+h(c.room):''}</p>${isHidden?'':`<footer><label class="visually-hidden" for="course-block-${h(c.id)}">Schedule block for ${h(c.name)}</label><select id="course-block-${h(c.id)}" data-course-block="${h(c.id)}" ${disabled()}><option value="">Choose block</option>${BLOCKS.map(b=>`<option value="${b}" ${block===b?'selected':''}>Block ${b}</option>`).join('')}</select>${c.chatEnabled&&!embedded?`<button class="btn small" data-action="course-chat" data-id="${h(c.id)}" ${disabled()}>${icon('users')} Legacy chat</button>`:`<button class="btn small" data-action="classmates" data-id="${h(c.id)}" ${disabled()}>${icon('users')} Classmates</button>`}</footer>${!block&&c.suggestedBlock?`<p class="small-note">Suggested: Block ${h(c.suggestedBlock)} from the course label. Confirm it above.</p>`:''}`}<a class="btn small course-open" href="${h(c.url)}" target="_blank" rel="noopener noreferrer">Open in ${provider} ${icon('external')}</a></article>`;
 };
 const removedCards=removed.map(c=>`<article class="course-card"><div class="course-card-top"><div class="block">${icon('trash')}</div><span class="chip neutral">Removed · ${c.source==='canvas'?'Canvas':'Classroom'}</span></div><h2>${h(c.name)}</h2><p>Next Block no longer stores this course or its assignments.</p><button class="btn small" data-action="course-show" data-id="${h(c.id)}" ${disabled()}>Restore on next sync</button></article>`).join('');
 frame(heading('Classes','Courses imported from Classroom and Canvas.')+`<div class="banner info">${icon('shield')}<p><strong>${data.settings.discoverable?'Classmate matching is on':'Classmate matching is off'}</strong>Only opted-in students using this app with fresh membership in the exact same imported course can appear. Hiding or removing here changes Next Block only.</p><button class="btn small" data-tab="settings">Privacy</button></div><div class="toolbar"><div class="field" style="margin:0;max-width:360px;width:100%"><label for="course-search" class="visually-hidden">Search your courses</label><input type="search" id="course-search" placeholder="Find a course…" value="${h(courseSearch)}"></div><span class="small-note">${courses.length} visible · ${hidden.length} hidden · ${removed.length} removed</span></div><div class="course-grid">${courses.map(c=>card(c)).join('')}</div>${!courses.length?empty('No visible classes.','Sync a learning system or restore a hidden course.','book'):''}${hidden.length?`<div class="subhead"><h2>Hidden courses</h2><span>${hidden.length}</span></div><div class="course-grid">${hidden.map(c=>card(c,true)).join('')}</div>`:''}${removed.length?`<div class="subhead"><h2>Removed from Next Block</h2><span>${removed.length}</span></div><div class="course-grid">${removedCards}</div>`:''}`);
}
function clubMembershipLabel(club){return club.membership?.status==='active'?(club.membership.role==='leader'?'Leader':'Joined'):club.membership?.status==='pending'?'Pending approval':'';}
function clubModal(club){
 const membership=club.membership,label=clubMembershipLabel(club),canManage=data.user.admin||membership?.role==='leader'&&membership.status==='active';
 openModal(club.name,`<div class="club-detail"><div class="club-detail-meta"><span class="chip">${h(club.category||'Student club')}</span>${label?`<span class="chip neutral">${h(label)}</span>`:''}</div><p>${h(club.description||'No description has been added yet.')}</p><dl><div><dt>Meets</dt><dd>${h(club.meeting_schedule||'To be announced')}</dd></div><div><dt>Location</dt><dd>${h(club.location||'To be announced')}</dd></div><div><dt>Members</dt><dd>${club.activeCount}</dd></div><div><dt>Joining</dt><dd>${club.membership_mode==='open'?'Open to students':'Request approval'}</dd></div></dl>${club.leaders.length?`<p class="small-note">Led by ${h(club.leaders.map(person=>person.name).join(', '))}</p>`:''}${club.tags.length?`<div class="club-tags">${club.tags.map(tag=>`<span>#${h(tag)}</span>`).join('')}</div>`:''}<div class="form-actions">${club.website_url?`<a class="btn" href="${h(club.website_url)}" target="_blank" rel="noopener noreferrer">Club website ${icon('external')}</a>`:''}${!membership||membership.status==='declined'?`<button class="btn primary" data-action="join-club" data-id="${h(club.id)}">${club.membership_mode==='open'?'Join club':'Request to join'}</button>`:membership.status==='pending'?`<button class="btn" data-action="leave-club" data-id="${h(club.id)}">Cancel request</button>`:membership.role!=='leader'?`<button class="btn" data-action="leave-club" data-id="${h(club.id)}">Leave club</button>`:''}${canManage?`<button class="btn primary" data-action="club-roster" data-id="${h(club.id)}">Manage roster</button>`:''}</div></div>`);
}
function renderClubs(){
 const query=clubSearch.trim().toLowerCase(),clubs=(data.clubs||[]).filter(club=>!query||[club.name,club.description,club.category,...club.tags].join(' ').toLowerCase().includes(query)),mine=clubs.filter(club=>['active','pending'].includes(club.membership?.status));
 const card=club=>`<article class="club-card"><div class="club-card-top"><span class="club-mark">${h(initials(club.name))}</span><div><span class="eyebrow">${h(club.category||'Student club')}</span>${clubMembershipLabel(club)?`<span class="chip neutral">${h(clubMembershipLabel(club))}</span>`:''}</div></div><h2>${h(club.name)}</h2><p>${h(club.description||'Details are coming soon.')}</p><div class="club-facts"><span>${icon('clock')} ${h(club.meeting_schedule||'Time TBA')}</span><span>${icon('campus')} ${h(club.location||'Location TBA')}</span><span>${icon('users')} ${club.activeCount} ${club.activeCount===1?'member':'members'}</span></div><button class="btn wide" data-action="view-club" data-id="${h(club.id)}">View club ${icon('arrow')}</button></article>`;
 frame(heading('Clubs.','Clubs are deprecated. You can still view existing clubs and manage your memberships.')+`<div class="club-discovery-hero"><div><h2>${(data.clubs||[]).length} ways to get involved</h2><p>Search by interest, see when groups meet, and join without sharing your email address.</p></div><div class="field"><label class="visually-hidden" for="club-search">Search clubs</label><input id="club-search" type="search" value="${h(clubSearch)}" placeholder="Search clubs, interests, or categories…"></div></div>${mine.length?`<div class="subhead"><h2>My clubs</h2><span>${mine.length}</span></div><div class="club-grid compact">${mine.map(card).join('')}</div>`:''}<div class="subhead"><h2>Discover clubs</h2><span>${clubs.length}</span></div><div class="club-grid">${clubs.map(card).join('')}</div>${!clubs.length?empty('No clubs match that search.','Try another interest or clear the search.','users'):''}`);
}
function renderLunch(){
 const current=today(),isPast=selected<current,isToday=selected===current,start=weekStart(selected),monday=addDays(start,1),isCurrentWeek=start===weekStart(current),day=selectedDay(),isWeekend=weekday(selected)===0||weekday(selected)===6;
 const schools=[
  {id:'north',name:'North Campus',subtitle:'Upper School Dining'},
  {id:'south',name:'South Campus',subtitle:'Dining Commons'}
 ];
 const menuFor=(school,date)=>data.lunch.find(menu=>menu.school===school&&menu.date===date);
 const renderDishTile=item=>`<li class="dining-tile">${item.station?`<span class="dining-tag station">${h(item.station)}</span>`:item.tag?`<span class="dining-tag">${h(item.tag)}</span>`:''}<div class="dining-tile-title">${item.emoji?`<span class="dining-emoji" aria-hidden="true">${h(item.emoji)}</span>`:''}<span>${h(item.title)}</span></div>${item.detail?`<p class="dining-tile-detail">${h(item.detail)}</p>`:''}</li>`;
 const renderEmpty=(school,structured,navDates)=>{
  let title=isPast?'No menu saved':'Menu not posted yet',detail=isPast?`No ${school.name} menu was saved for ${fmt(selected,{month:'short',day:'numeric'})}.`:`${school.name} has not published a menu for ${fmt(selected,{month:'short',day:'numeric'})}.`,stateIcon='food';
  if(structured?.closed){title='School closed';detail=`${structured.closedReason} — no lunch service.`;stateIcon='calendar';}
  else if(isWeekend){title='No lunch on weekends';detail='Dining service runs on school weekdays.';stateIcon='sun';}
  else if(school.id==='north'&&!day.open){title='School closed';detail=`${day.reason||'No classes scheduled'} — no lunch service.`;stateIcon='calendar';}
  const jump=navDates.nearest?`<button class="btn small" data-date="${navDates.nearest}">${navDates.next?'Next menu':'Latest menu'} · ${h(fmt(navDates.nearest,{weekday:'short',month:'short',day:'numeric'}))} ${icon('arrow')}</button>`:'';
  return `<div class="dining-empty-state"><span class="dining-empty-icon">${icon(stateIcon)}</span><div><h3>${h(title)}</h3><p>${h(detail)}</p>${jump}</div></div>`;
 };
 const renderNorthBody=(menu,navDates)=>{
  if(!menu)return renderEmpty(schools[0],null,navDates);
  const structured=structureNorthMenu(menu.items);
  if(structured.closed||!structured.totalCount)return renderEmpty(schools[0],structured,navDates);
  const notes=structured.notes.length?`<div class="dining-occasion">${structured.notes.map(note=>`<span class="chip orange">${note.emoji?`${h(note.emoji)} `:''}${h(note.title)}</span>`).join('')}</div>`:'';
  const featured=structured.featured?`<div class="dining-featured"><span class="eyebrow green">${h(structured.featured.station||'Today’s main')}</span><h3>${structured.featured.emoji?`<span class="dining-emoji" aria-hidden="true">${h(structured.featured.emoji)}</span>`:''}${h(structured.featured.title)}</h3>${structured.featured.detail?`<p>${h(structured.featured.detail)}</p>`:''}</div>`:'';
  const section=(label,items,cls='')=>items.length?`<div class="dining-section ${cls}"><span class="dining-section-label">${h(label)}</span><ul class="dining-course-list">${items.map(renderDishTile).join('')}</ul></div>`:'';
  const daily=structured.daily.length?`<div class="dining-section daily"><span class="dining-section-label">Served daily</span><div class="dining-daily-list">${structured.daily.map(item=>item.detail?`<details class="dining-daily-detail"><summary><span>${item.emoji?`<span class="dining-emoji" aria-hidden="true">${h(item.emoji)}</span>`:''}${h(item.title)}</span><small>See toppings</small></summary><p>${h(item.detail)}</p></details>`:`<span class="dining-daily-pill">${item.emoji?`<span class="dining-emoji" aria-hidden="true">${h(item.emoji)}</span>`:''}${h(item.title)}</span>`).join('')}</div></div>`:'';
  return `<div class="dining-structured">${notes}${featured}${section('Mains & stations',structured.mains)}${section('Soup & sides',structured.sides)}${section('Desserts',structured.desserts,'desserts')}${daily}</div>`;
 };
 const renderSouthBody=(menu,navDates)=>{
  if(!menu||isClosedMenu(menu.items))return renderEmpty(schools[1],menu?{closed:true,closedReason:menu.items[0]||'School closed'}:null,navDates);
  return `<ol class="dining-list">${menu.items.map((item,index)=>`<li class="${index===0?'featured':''}">${h(item)}</li>`).join('')}</ol>`;
 };
 const diningCard=school=>{
  const menu=menuFor(school.id,selected),status=data.feedStatus.find(item=>item.kind===(school.id==='north'?'lunch':'lunch-south')),navDates=adjacentMenuDate(data.lunch,selected,{school:school.id});
  const sourceNote=isPast&&menu?.updated_at?'Saved '+new Date(menu.updated_at).toLocaleDateString():status?.last_success?'Updated '+new Date(status.last_success).toLocaleString():'Waiting for first refresh';
  const body=school.id==='north'?renderNorthBody(menu,navDates):renderSouthBody(menu,navDates);
  return `<article class="dining-card ${school.id}"><div class="dining-card-head"><div><div class="dining-date-line"><span class="eyebrow">${h(fmt(selected,{weekday:'long',month:'short',day:'numeric'}))}${isPast&&menu?' · Saved menu':''}</span>${isToday?'<span class="chip">Today</span>':''}</div><h2>${h(school.name)}</h2><span class="dining-subtitle">${h(school.subtitle)}</span></div>${icon('food')}</div>${body}<div class="dining-source"><span>${h(sourceNote)}</span></div>${!isPast&&status?.error?`<p class="source-error">Last refresh failed; the last good menu is still shown.</p>`:''}</article>`;
 };
 const weekly=school=>`<section class="card lunch-week"><div class="section-head"><h2>${h(school.name)}${isCurrentWeek?' this week':' · week of '+h(fmt(monday,{month:'short',day:'numeric'}))}</h2></div>${Array.from({length:5},(_,index)=>{const date=addDays(monday,index),menu=menuFor(school.id,date),rowDay=displayDay(date),closed=menu?isClosedMenu(menu.items):(school.id==='north'&&!rowDay.open);const highlights=menu&&!closed?(school.id==='north'?northHighlightItems(menu.items):menu.items):[];const preview=closed?(rowDay.reason||'School closed'):highlights.length?highlights.slice(0,3).join(' · '):'No menu published';return `<button class="lunch-day ${date===selected?'selected':''} ${date===current?'is-today':''} ${closed?'closed':''}" data-date="${date}"><span><strong>${h(fmt(date,{weekday:'short'}))}</strong>${h(fmt(date,{month:'short',day:'numeric'}))}</span><span>${h(preview)}</span>${icon('chevron')}</button>`;}).join('')}</section>`;
 const allPast=pastLunchHistory(data.lunch,{today:current}),pastDays=pastLunchHistory(data.lunch,{today:current,school:lunchHistorySchool,query:lunchHistorySearch}),visiblePast=pastDays.slice(0,lunchHistoryLimit);
 const history=`<section class="card lunch-history" aria-labelledby="lunch-history-title"><div class="section-head"><div><h2 id="lunch-history-title">Past lunches</h2><p class="small-note">Saved menus from earlier school days.</p></div><span class="chip neutral">${allPast.length} ${allPast.length===1?'day':'days'}</span></div>${allPast.length?`<div class="toolbar lunch-history-toolbar"><div class="field" style="margin:0;max-width:340px;width:100%"><label class="visually-hidden" for="lunch-history-search">Search past lunches</label><input type="search" id="lunch-history-search" placeholder="Search past dishes or dates…" value="${h(lunchHistorySearch)}"></div><div class="tabs" role="group" aria-label="Filter past lunches by school">${[['all','Both schools'],['north','North'],['south','South']].map(([value,label])=>`<button type="button" class="filter ${lunchHistorySchool===value?'active':''}" data-lunch-school="${value}" aria-pressed="${lunchHistorySchool===value}">${label}</button>`).join('')}</div></div>${visiblePast.length?`<div class="lunch-history-list">${visiblePast.map(entry=>`<button type="button" class="lunch-history-day ${entry.date===selected?'selected':''}" data-date="${entry.date}" data-lunch-history="1"><span class="lunch-history-date"><strong>${h(fmt(entry.date,{month:'short',day:'numeric'}))}</strong>${h(fmt(entry.date,{weekday:'short',year:'numeric'}))}</span><span class="lunch-history-menus">${entry.north?`<span><strong>North</strong> ${h(entry.north.summary||northHighlightItems(entry.north.items).slice(0,3).join(' · '))}</span>`:''}${entry.south?`<span><strong>South</strong> ${h(entry.south.summary||entry.south.items.slice(0,3).join(' · '))}</span>`:''}</span>${icon('chevron')}</button>`).join('')}</div>${pastDays.length>visiblePast.length?`<div class="lunch-history-foot"><span class="small-note">Showing ${visiblePast.length} of ${pastDays.length} saved days</span><button type="button" class="btn small" data-action="lunch-history-more">Show older lunches</button></div>`:''}`:'<p class="small-note">No saved menus match that search.</p>'}`:'<p class="small-note">Past menus will appear here automatically after each school day is synced.</p>'}</section>`;
 const actions=`<div class="lunch-day-nav"><button class="icon-btn border" data-action="day-prev" aria-label="Previous day">${icon('left')}</button><button class="btn" data-action="jump-today">Today</button><button class="icon-btn border" data-action="day-next" aria-label="Next day">${icon('chevron')}</button><button class="icon-btn border" data-action="date-picker" aria-label="Choose a date">${icon('calendar')}</button></div>`;
 frame(heading('Lunch',dateLong(selected),actions)+dateStrip()+`<div class="dining-grid">${schools.map(diningCard).join('')}</div><div class="lunch-weeks">${schools.map(weekly).join('')}</div>${history}<p class="allergen-note">Gluten-free options are available daily. Menus can change — confirm ingredients and allergen handling directly with each dining team.</p>`);
}
function classroomSettingsCard(){
 const courses=data.courses.filter(course=>course.source==='classroom'),assignments=data.assignments.filter(assignment=>assignment.source==='classroom'),connected=data.demo||data.user.bridgeConnected,last=data.user.lastSync?new Date(data.user.lastSync).toLocaleString():'Not synced yet',bridgeLabel=data.demo?'Demo data':data.user.bridgeState==='verifying'?'Verifying':data.user.bridgeState==='error'?'Error':data.user.syncStale?'Sync stopped':connected?'Connected':'Needs setup';
 return `<section class="card" id="classroom-sync" aria-labelledby="classroom-sync-title"><div class="section-head"><h2 id="classroom-sync-title">Google Classroom sync</h2><span class="chip ${connected&&!data.user.syncStale&&data.user.bridgeState!=='error'?'':'neutral'}">${h(bridgeLabel)}</span></div>${data.user.syncError?`<div class="banner urgent">${icon('info')}<p><strong>Last sync needs attention</strong>${h(data.user.syncError)}${(data.user.syncStale||data.user.bridgeState==='error')&&!offline?`<a class="btn small" href="/auth/apps-script?mode=sync">Repair Google sync</a>`:''}</p></div>`:''}<p>Next Block imports active classes, assignments, due dates, and your own submission status. Strong block labels are mapped automatically and you can change every mapping.</p><div class="classroom-sync-stats"><div><strong>${courses.length}</strong><span>Classroom courses</span></div><div><strong>${assignments.length}</strong><span>Assignments</span></div><div><strong>${h(last)}</strong><span>Last successful sync</span></div></div><div class="settings-actions">${data.googleLinkAvailable?schoolConnectionAction('google','Link Google account'):connected||data.demo?`<button class="btn primary" data-action="sync">${icon('sync')} Refresh saved data</button>`:!offline&&publicConfig?.appsScriptReady?`<a class="btn primary" href="/auth/apps-script">${icon('sync')} Connect Google Classroom</a>`:''}${connected&&!data.demo?`<button class="btn" data-action="disconnect">Disconnect Classroom sync</button>`:''}</div><p class="small-note">Google Classroom uses a separate school Apps Script connection for its background imports.</p>${!offline?`<a class="card-link" href="${embedded?'#settings/calendar':'/automation.html'}">Calendar sync ${icon('arrow')}</a>`:''}</section>`;
}
function canvasTokenField(prefix='canvas'){
 return `<div class="field"><label for="${prefix}-token">Canvas access token</label><input id="${prefix}-token" name="accessToken" type="password" autocomplete="new-password" minlength="16" maxlength="4096" placeholder="Paste your Canvas token" required><p>Create one in Canvas under Account → Settings → Approved Integrations. Next Block encrypts it and never shows it again. Your administrator controls the Canvas site address.</p></div>`;
}
function schoolConnectionAction(provider,label,style='primary'){
 if(embeddedApp)return `<a class="btn ${style}" href="${h(externalBrowser('/#settings'))}">Manage in browser ${icon('external')}</a>`;
 return `<button class="btn ${style}" type="button" data-action="link-provider" data-id="${provider}">${label}</button>`;
}
function canvasSettingsCard(){
 const canvas=data.canvas||{};if(!canvas.configured)return `<section class="card"><div class="section-head"><h2>Canvas</h2><span class="chip neutral">Unavailable</span></div><p class="small-note">Your administrator has not configured a Canvas site for Next Block.</p></section>`;
 const last=canvas.lastSync?new Date(canvas.lastSync).toLocaleString():'Not synced yet';
 const status=canvas.signInLinked?'<p class="small-note">You can sign in to Next Block with this Canvas account.</p>':'';
 if(canvas.connected){
  const reconnect=(canvas.oauth?schoolConnectionAction('canvas',canvas.signInLinked?'Reconnect Canvas':'Enable Canvas sign-in',''):'')+'<button class="btn" data-action="canvas-replace">Replace token</button>';
  return `<section class="card" id="canvas-sync"><div class="section-head"><h2>Canvas</h2><span class="chip">Connected</span></div>${canvas.error?`<div class="banner urgent">${icon('info')}<p><strong>Last sync needs attention</strong>${h(canvas.error)}</p></div>`:''}<p><strong>${h(canvas.name||'Canvas account')}</strong><br><span class="small-note">Last successful sync: ${h(last)}${data.user.admin&&canvas.origin?' · '+h(canvas.origin):''}</span></p>${status}<div class="settings-actions"><button class="btn primary" data-action="canvas-sync">${icon('sync')} Sync Canvas</button>${reconnect}<button class="btn" data-action="canvas-disconnect">Disconnect sync</button></div></section>`;
 }
 const tokenForm=`<form id="canvas-token-form">${canvasTokenField()}<button class="btn primary" type="submit">Connect Canvas</button></form>`;
 const connect=canvas.oauth?`<div class="settings-actions">${schoolConnectionAction('canvas','Connect Canvas')}</div><details><summary>Use a Canvas token</summary>${tokenForm}</details>`:tokenForm;
 return `<section class="card" id="canvas-sync"><div class="section-head"><h2>Canvas</h2><span class="chip neutral">Sync disconnected</span></div><p>Connect your school Canvas account to import courses, assignments, and submission status.</p>${status}${connect}</section>`;
}
function setupCanvasPanel(){
 const canvas=data.canvas||{};if(!canvas.configured)return '';
 if(canvas.connected)return `<div class="setup-callout success">${icon('check')}<div><strong>Canvas is connected.</strong><span>${canvas.error?h(canvas.error):'Courses appear here after Canvas syncs.'}</span></div></div>`;
 if(canvas.oauth)return `<section class="setup-canvas-panel"><div><strong>Use Canvas?</strong><span>Connect your school Canvas account to import assignments.</span></div>${schoolConnectionAction('canvas','Connect Canvas','')}<details><summary>Use a Canvas token</summary><form id="setup-canvas-form">${canvasTokenField('setup-canvas')}<button class="btn" type="submit">Add Canvas classes</button></form></details></section>`;
 return `<section class="setup-canvas-panel"><div><strong>Use Canvas too?</strong><span>Add your personal access token before organizing classes. This is optional.</span></div><form id="setup-canvas-form">${canvasTokenField('setup-canvas')}<button class="btn" type="submit">Add Canvas classes</button></form></section>`;
}
function applicationServerKey(value){
 const padding='='.repeat((4-value.length%4)%4),raw=atob((value+padding).replace(/-/g,'+').replace(/_/g,'/')),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes;
}
function notificationSettingsCard(){
 const supported='Notification'in window&&'serviceWorker'in navigator&&'PushManager'in window,state=notificationState,permission=supported?Notification.permission:'unsupported';
 if(offline)return `<section class="card notification-card"><div class="section-head"><h2>Notifications</h2>${icon('bell')}</div><p class="small-note">Reconnect to manage notifications for this device.</p></section>`;
 if(!state?.available)return `<section class="card notification-card"><div class="section-head"><h2>Notifications</h2>${icon('bell')}</div><p class="small-note">Push notifications are not configured on this server yet.</p></section>`;
 if(!supported)return `<section class="card notification-card"><div class="section-head"><h2>Notifications</h2><span class="chip neutral">Unsupported</span></div><p>This browser cannot receive Web Push. On iPhone or iPad, install Next Block to the Home Screen, open the installed app, then return here.</p></section>`;
 const status=permission==='denied'?'Blocked':notificationDeviceEnabled?'On for this device':'Off for this device';
 return `<section class="card notification-card" aria-labelledby="notification-title"><div class="section-head"><h2 id="notification-title">Notifications</h2><span class="chip ${notificationDeviceEnabled?'':'neutral'}">${status}</span></div><p>Get reminders even when Next Block is closed. Each phone or browser must be enabled separately.</p>${permission==='denied'?`<div class="banner urgent">${icon('info')}<p>Notifications are blocked in this browser. Allow them in the browser or device settings, then reload Next Block.</p></div>`:`<div class="settings-actions"><button class="btn ${notificationDeviceEnabled?'':'primary'}" data-action="${notificationDeviceEnabled?'disable-notifications':'enable-notifications'}">${icon('bell')} ${notificationDeviceEnabled?'Turn off on this device':'Turn on notifications'}</button>${notificationDeviceEnabled?'<button class="btn" data-action="test-notification">Send a test</button>':''}</div>`}<div class="notification-preferences"><div class="toggle-row"><input id="notify-assignments" type="checkbox" data-notification-setting="assignments" ${state.preferences.assignments?'checked':''}><label for="notify-assignments">Assignment reminders<p>One reminder during the 24 hours before incomplete Classroom or Canvas work is due.</p></label></div><div class="toggle-row"><input id="notify-lunch" type="checkbox" data-notification-setting="lunch" ${state.preferences.lunch?'checked':''}><label for="notify-lunch">Lunch menu<p>One morning summary of today's North and South Campus menus.</p></label></div><div class="toggle-row"><input id="notify-announcements" type="checkbox" data-notification-setting="announcements" ${state.preferences.announcements?'checked':''}><label for="notify-announcements">School alerts<p>New Next Block notices while their published date range is active.</p></label></div></div><p class="small-note">Enabled on ${state.deviceCount} ${state.deviceCount===1?'device':'devices'}. iPhone and iPad require the installed Home Screen app.</p></section>`;
}
async function enableNotifications(){
 if(!notificationState?.available)throw new Error('Push notifications are not configured.');
 if(!serviceWorkerRegistration||!('Notification'in window)||!('PushManager'in window))throw new Error('This browser cannot receive Web Push. Install Next Block on iPhone or iPad first.');
 const permission=await Notification.requestPermission();if(permission!=='granted')throw new Error(permission==='denied'?'Notifications are blocked in this browser.':'Notification permission was not granted.');
 const registration=await navigator.serviceWorker.ready;let subscription=await registration.pushManager.getSubscription(),created=false;
 if(!subscription){subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:applicationServerKey(notificationState.publicKey)});created=true;}
 try{const result=await api('/api/notifications/subscriptions',{method:'POST',body:subscription.toJSON()});await serviceWorkerSnapshot('UNMUTE_PUSH').catch(()=>{});notificationDeviceEnabled=true;notificationState.deviceCount=result.deviceCount;render();toast('Notifications are on for this device.');}
 catch(error){if(created)await subscription.unsubscribe().catch(()=>{});throw error;}
}
async function disableNotifications({quiet=false}={}){
 const registration=serviceWorkerRegistration||await navigator.serviceWorker.ready,subscription=await registration.pushManager.getSubscription();
 if(subscription){const result=await api('/api/notifications/subscriptions',{method:'DELETE',body:{endpoint:subscription.endpoint}});await subscription.unsubscribe();notificationState.deviceCount=result.deviceCount;}
 notificationDeviceEnabled=false;if(!quiet){render();toast('Notifications are off for this device.');}
}
function permissionFields(){
 const options=Object.entries(data.apiScopes||{}).filter(([key])=>key!=='api');
 return `<fieldset class="field"><legend>Permissions</legend><p>Choose only the access this app needs. Write access includes reading.</p>${options.map(([key,label])=>`<label style="display:flex;gap:10px;align-items:center;padding:5px 0"><input style="width:auto" type="checkbox" name="scope" value="${h(key)}"><span>${h(label)}<br><code>${h(key)}</code></span></label>`).join('')}</fieldset>`;
}
function scopeSummary(item){
 return '<p class="small-note">'+h((item.scopes||['api']).map(key=>key==='api'?'Full personal API access':key).join(' · '))+'</p>';
}
function apiSettingsCard(){
 const tokens=data.apiTokens||[],rows=tokens.map(token=>`<div class="api-token-row"><div><strong>${h(token.name)}</strong><p><code>${h(token.prefix)}…</code> · expires ${h(new Date(token.expiresAt).toLocaleDateString())}${token.lastUsedAt?' · used '+h(new Date(token.lastUsedAt).toLocaleDateString()):' · never used'}</p>${scopeSummary(token)}</div><button class="btn small danger" data-action="revoke-api-token" data-id="${h(token.id)}">Revoke</button></div>`).join('');
 const clients=data.oauthClients||[],clientRows=clients.map(client=>`<div class="api-token-row"><div><strong>${h(client.name)}</strong><p><code>${h(client.id)}</code><br>${client.redirectUris.map(h).join('<br>')}</p>${scopeSummary(client)}</div><button class="btn small danger" data-action="revoke-oauth-client" data-id="${h(client.id)}">Revoke</button></div>`).join('');
 const grants=data.oauthGrants||[],grantRows=grants.map(grant=>`<div class="api-token-row"><div><strong>${h(grant.appName)}</strong><p>Connected ${h(new Date(grant.createdAt).toLocaleDateString())}</p>${scopeSummary(grant)}</div><button class="btn small danger" data-action="revoke-oauth-grant" data-id="${h(grant.id)}">Disconnect</button></div>`).join('');
 return `<section class="card"><div class="section-head"><h2>Developer API</h2>${icon('settings')}</div><p class="small-note" style="margin:0 0 15px">Use OAuth for apps that sign users in. Personal tokens are for your own scripts and shortcuts.</p><h3>Connected apps</h3>${grantRows||'<p class="small-note">No connected apps.</p>'}<hr><h3>Your OAuth registrations</h3>${clientRows||'<p class="small-note">No registered apps.</p>'}<div class="settings-actions"><button class="btn primary" data-action="new-oauth-client">Register an app</button></div><hr><h3>Personal tokens</h3>${rows||'<p class="small-note">No active API tokens.</p>'}<div class="settings-actions" style="margin-top:16px"><button class="btn" data-action="new-api-token">Create token</button><a class="btn" href="/api/v1/openapi.json" target="_blank" rel="noopener noreferrer">OpenAPI document ${icon('external')}</a></div></section>`;
}
function pwaSettingsCard(){
 const state=data.pwa||{appName:data.settings.appName||'Next Block',hasCustomIcon:false,revision:'default'},preview=`/pwa/icon-192.png?v=${encodeURIComponent(state.revision)}`;
 return `<div class="section-head"><h2>Install Next Block</h2>${icon('download')}</div><p class="small-note pwa-intro">Choose the name and icon your browser uses when you install this app.</p><form id="pwa-form"><div class="pwa-customizer"><img id="pwa-icon-preview" class="pwa-icon-preview" src="${h(preview)}" alt="Current app icon"><div class="pwa-fields"><div class="field"><label for="pwa-app-name">App name</label><input id="pwa-app-name" name="appName" value="${h(state.appName)}" maxlength="40" required ${disabled()}></div><div class="field"><label for="pwa-icon">App icon</label><input id="pwa-icon" name="appIcon" type="file" accept="image/png,.png" ${disabled()}><p>Square PNG, at least 192x192 pixels, up to 5 MB. Leave it empty to keep the current icon.</p></div></div></div><div class="settings-actions"><button class="btn primary" type="submit" ${disabled()}>Save name and icon</button>${state.hasCustomIcon?`<button class="btn" type="button" data-action="remove-pwa-icon" ${disabled()}>Use stock icon</button>`:''}</div></form><hr><button class="btn wide" type="button" data-action="install">${icon('plus')} Install app</button><p class="small-note">Browsers often keep the name and icon captured during installation. Reinstall the app if an existing shortcut does not update.</p><button class="card-link" data-action="export-calendar" ${disabled()}>Download schedule calendar ${icon('download')}</button><p class="small-note">Calendar exports are snapshots, not subscriptions. Re-export after schedule changes.</p>`;
}
function renderSettings(){
 const s=data.settings;
 const groups={
  connections:()=>classroomSettingsCard()+canvasSettingsCard(),
  devices:()=>`<section class="card">${pwaSettingsCard()}</section>`+notificationSettingsCard(),
  schedule:()=>`<section class="card"><div class="section-head"><h2>Assignment view</h2>${icon('book')}</div><div class="toggle-row"><input id="full-assignment-page" type="checkbox" data-setting="fullAssignmentPage" ${fullAssignmentPage()?'checked':''} ${disabled()}><label for="full-assignment-page">Use the full assignment page<p>Open assignment details on a dedicated page.</p></label></div></section>`,
  privacy:()=>`<section class="card"><div class="section-head"><h2>Privacy</h2>${icon('shield')}</div><div class="toggle-row"><input id="discovery" type="checkbox" data-setting="discoverable" ${s.discoverable?'checked':''} ${disabled()} ${!data.user.studentVerified?'disabled':''}><label for="discovery">Find my classmates<p>Show my display name to opted-in students who have a freshly verified membership in the same imported course. Individual course hiding is available in Classes.</p></label></div><div class="toggle-row"><input id="offline-schedule" type="checkbox" data-setting="offlineSchedule" ${s.offlineSchedule?'checked':''} ${disabled()}><label for="offline-schedule">Save schedule, assignments & lunch<p>Keep a 24-hour offline snapshot of your first name, class names, rooms, schedule, visible assignment titles and descriptions, and lunch menus. No class chats, personal tasks, classmates, email, or tokens. Do not use on a shared device.</p></label></div><div class="toggle-row"><input id="automatic-bug-reports" type="checkbox" data-setting="automaticBugReports" ${s.automaticBugReports!==false?'checked':''} ${disabled()}><label for="automatic-bug-reports">Send automatic bug reports<p>Share scrubbed error details, app version, page path, and browser type. Next Block excludes emails, tokens, URL query strings, classes, assignments, and request contents.</p></label></div><a href="/privacy" class="card-link">Privacy policy</a><a class="card-link" href="/terms">Terms of use ${icon('external')}</a></section><section class="card"><div class="section-head"><h2>Account data</h2>${icon('settings')}</div><div class="settings-actions">${!embedded&&!data.demo&&!offline?'<a class="btn small" href="/auth/apps-script?mode=sync">Open Apps Script</a>':''}<button class="btn small" data-action="export-data" ${disabled()}>Export my data</button>${embedded?'':`<button class="btn small" data-action="disconnect" ${disabled()}>Disconnect Apps Script</button>`}<button class="btn small" data-action="reset" ${disabled()}>Reset preferences</button>${embedded?'':`<button class="btn small" data-action="logout">Sign out ${icon('logout')}</button>`}</div><button class="card-link" data-action="delete-account" style="color:var(--red)" ${disabled()}>Permanently delete my account</button>${data.user.admin?'<button class="btn wide" data-action="open-account-diagnostics">Run account diagnostics</button>':''}${data.user.admin&&!embedded?'<hr><button class="btn wide" data-tab="admin">Calendar administration</button>':''}</section>`,
  access:apiSettingsCard,
 };
 if(embedded){
  frame(groups[management.section]());
  configureAppsScriptLinks();
  return;
 }
 frame(heading('Settings','Your profile, connections, automation, and privacy.')+`<div class="settings-grid"><div class="stack"><section class="card"><div class="account-card"><span class="avatar">${h(initials(data.user.name))}</span><div><h2>${h(data.user.name)}</h2><p>${h(data.user.email||'Offline profile')}</p><span class="chip" style="margin-top:7px">${offline?'Offline snapshot':data.user.studentVerified?'Verified student':'School account · enrollment pending'}</span></div></div><form id="profile-form"><div class="field"><label for="display-name">Display name</label><input id="display-name" name="displayName" value="${h(data.user.name)}" maxlength="80" required ${disabled()}></div><div class="form-row"><div class="field"><label for="grade">Grade</label><select id="grade" name="grade" ${disabled()}><option value="">Select grade</option>${['9','10','11','12'].map(g=>`<option value="${g}" ${s.grade===g?'selected':''}>Grade ${g}</option>`).join('')}</select></div><div class="field"><label for="theme">Appearance</label><select id="theme" name="theme" ${disabled()}>${['system','light','dark'].map(v=>`<option value="${v}" ${s.theme===v?'selected':''}>${v[0].toUpperCase()+v.slice(1)}</option>`).join('')}</select></div></div><div class="form-row"><div class="field"><label for="palette">Color palette</label><select id="palette" name="palette" ${disabled()}>${[['evergreen','Evergreen'],['rose-sage','Rose & Sage'],['dusk-gold','Dusk & Gold']].map(([value,label])=>`<option value="${value}" ${(s.palette||'evergreen')===value?'selected':''}>${h(label)}</option>`).join('')}</select></div><div class="field"><label for="density">Display density</label><select id="density" name="density" ${disabled()}><option value="comfortable">Comfortable</option><option value="compact" ${s.density==='compact'?'selected':''}>Compact</option></select></div></div><div class="field"><label for="lunch-variant">Lunch schedule</label><select id="lunch-variant" name="lunchVariant" ${disabled()}><option value="" ${!s.lunchVariant?'selected':''}>Use operator’s grade mapping</option><option value="variant1" ${s.lunchVariant==='variant1'?'selected':''}>Grades 9–10 · later lunch</option><option value="variant2" ${s.lunchVariant==='variant2'?'selected':''}>Grades 11–12 · earlier lunch</option></select><p>Confirm your group with school. The source app’s grade labels are inconsistent. Without an operator mapping or a choice here, the first variant is used.</p></div><button class="btn primary" type="submit" ${disabled()}>Save profile ${icon('check')}</button></form></section><section class="card"><div class="section-head"><h2>Give your blocks a name</h2>${icon('edit')}</div><p class="small-note" style="margin:0 0 17px">Optional labels and rooms override the courses mapped from your learning systems.</p><form id="blocks-form">${BLOCKS.map(b=>`<div class="block-editor"><div class="block" data-block="${b}">${b}</div><label class="visually-hidden" for="name-${b}">Block ${b} name</label><input id="name-${b}" name="name-${b}" value="${h(s.blockNames?.[b]||'')}" placeholder="${h(courseForBlock(b)?.name||'Class name')}" maxlength="100" ${disabled()}><label class="visually-hidden" for="room-${b}">Block ${b} room</label><input id="room-${b}" name="room-${b}" value="${h(s.rooms?.[b]||'')}" placeholder="Room" maxlength="100" ${disabled()}></div>`).join('')}<div class="form-actions"><button class="btn primary" type="submit" ${disabled()}>Save block details</button></div></form></section>${offline?'':groups.connections()}</div><div class="stack">${groups.devices()}${groups.schedule()}${offline?'':groups.access()}${groups.privacy()}</div></div>`);
 configureAppsScriptLinks();
 if(management)management.settings();
}
function renderHelpLegacy(){
 const legacyLinks=availableLegacyNav().map(item=>`<button class="btn" data-tab="${item.id}">${icon(item.icon)} ${item.label}</button>`).join('');
 const legacySection=legacyLinks?`<section class="card"><h2>Deprecated features</h2><p>Open existing clubs and class conversations here.</p><div class="settings-actions">${legacyLinks}</div></section>`:'';
 const releaseHtml=RELEASES.map((release,index)=>`<details class="release-note" ${index===0?'open':''}><summary><span><strong>Version ${h(release.version)}</strong><small>${h(release.date)} · ${h(release.title)}</small></span>${icon('chevron')}</summary><ul>${release.changes.map(change=>`<li>${h(change)}</li>`).join('')}</ul></details>`).join('');
 frame(heading('Help & updates.',`Setup instructions and what changed in Next Block ${APP_VERSION}.`,`<button class="btn primary" data-action="start-setup">${icon('arrow')} Start setup tour</button>`)+`<div class="help-grid"><div class="stack"><section class="card"><span class="eyebrow">GET STARTED</span><h2>Set up your school day</h2><ol class="help-steps"><li><strong>Connect Google Classroom.</strong> Open Settings and approve the school Apps Script to import your Classroom courses.</li><li><strong>Check Classes.</strong> Map current courses to Blocks A–G and remove old courses that should stay out of Next Block.</li><li><strong>Add Canvas if you use it.</strong> Connect your school Canvas account in Settings to import its assignments and use Canvas to sign in.</li><li><strong>Put the calendar on your phone.</strong> Use the dedicated Google calendar or a private subscription link for Apple Calendar.</li></ol><button class="btn wide" data-action="start-setup">Run the guided setup</button></section>${legacySection}<section class="card"><span class="eyebrow">PHONE CALENDARS</span><h2>See Next Block beside everything else</h2><div class="help-platform"><strong>Google Calendar on iPhone or Android</strong><p>Enable calendar automation, then make sure the Google account used for Next Block is added to your phone. In the Calendar app, turn on <em>Next Block Automatic Schedule</em>.</p></div><div class="help-platform"><strong>Apple Calendar subscription</strong><p>Open the automation page, create a private “all” feed, then add it under Settings → Apps → Calendar → Calendar Accounts → Add Account → Other → Add Subscribed Calendar. Treat the link like a password.</p></div><div class="settings-actions"><a class="btn primary" href="/automation.html">Open calendar setup ${icon('external')}</a><button class="btn" data-action="export-calendar" ${disabled()}>Download 90-day snapshot</button></div></section><section class="card"><span class="eyebrow">QUICK FIXES</span><h2>When something looks stale</h2><ul class="help-list"><li>Use <strong>Refresh data</strong> to load the latest completed background sync.</li><li>If Settings shows <strong>Sync stopped</strong> or <strong>Error</strong>, use <strong>Repair Google sync</strong>. The repair window now confirms a real import before it reports success.</li><li>Missing work is based on an incomplete state plus a passed due time, or a late flag from Classroom or Canvas.</li><li>Removing a course affects Next Block only; restore it in Classes and run the source sync to bring it back.</li></ul></section></div><div class="stack"><section class="card"><div class="section-head"><div><span class="eyebrow">RELEASE NOTES</span><h2>Version history</h2></div><span class="chip">v${h(APP_VERSION)}</span></div><div class="release-list">${releaseHtml}</div></section><section class="card"><span class="eyebrow">CANVAS</span><h2>Optional, but recommended</h2><p>Canvas fills in courses and assignments from your Canvas account. Connect it from Settings.</p>${data.canvas?.configured?`<span class="chip ${data.canvas.connected?'':'neutral'}">${data.canvas.connected?'Connected':'Ready to connect'}</span>`:'<p class="small-note">Canvas is not enabled for this account on the server.</p>'}</section><section class="card"><span class="eyebrow">PRIVACY</span><h2>Your controls stay close</h2><p>Next Block discards Google sign-in tokens and encrypts Canvas credentials on the server. Calendar subscription links are bearer secrets and can be rotated or revoked.</p><a class="card-link" href="/privacy">Privacy policy</a><a class="card-link" href="/terms">Terms of use ${icon('external')}</a></section></div></div>`);
}
function renderHelp(){
 renderHelpLegacy();const steps=ui.querySelector('.help-steps');if(steps)steps.innerHTML='<li><strong>Add your profile.</strong> Confirm the name Next Block should use and choose your grade.</li><li><strong>Wait for your classes.</strong> Classroom syncs in the background; setup checks for the first completed sync automatically.</li><li><strong>Build your schedule.</strong> Map current courses to Blocks A–G, hide or remove old courses, then confirm the result.</li>';
}
function setupShell(content){
 const steps=['Profile','Classes','Schedule'];
 return `<div class="setup-progress" aria-label="Setup progress">${steps.map((label,index)=>`<span class="${index===setupStep?'current':index<setupStep?'complete':''}"><b>${index<setupStep?'✓':index+1}</b>${h(label)}</span>`).join('')}</div>${content}`;
}
function stopSetupSync(){clearTimeout(setupSyncTimer);setupSyncTimer=null;}
function watchForFirstClasses(){
 stopSetupSync();
 setupSyncTimer=setTimeout(async()=>{
  if(!modal.open||setupStep!==1)return;
  try{await refresh({quiet:true});if(data.courses.length){renderSetupTour(1);toast('Your classes are ready.');return;}}catch{}
  watchForFirstClasses();
 },10000);
}
function renderSetupTour(step=setupStep){
 stopSetupSync();setupStep=Math.max(0,Math.min(2,step));
 if(setupStep===0){openModal('Set up your schedule',setupShell(`<div class="setup-intro"><span class="setup-hero-icon">${avatar('large')}</span><h2>Check your name and grade</h2><p>Your grade sets your lunch schedule. Classmate discovery is off unless you turn it on.</p></div><form id="setup-profile-form"><div class="field"><label for="setup-display-name">Name</label><input id="setup-display-name" name="displayName" value="${h(data.user.name)}" maxlength="80" autocomplete="name" required autofocus></div><div class="field"><label for="setup-grade">Grade</label><select id="setup-grade" name="grade" required><option value="">Choose your grade</option>${['9','10','11','12'].map(grade=>`<option value="${grade}" ${data.settings.grade===grade?'selected':''}>Grade ${grade}</option>`).join('')}</select></div><div class="form-actions"><button class="btn primary" type="submit">Find my classes ${icon('arrow')}</button></div></form>`));return;}
 if(setupStep===1){
  const courses=data.courses;
  const rows=courses.map(course=>{const mapped=course.visibility==='hidden'?'hide':data.settings.courseBlocks?.[course.id]||course.suggestedBlock||'',provider=course.source==='canvas'?'Canvas':'Classroom';return `<div class="setup-course-row"><div><strong>${h(course.name)}</strong><span>${h(course.section||provider)} · ${course.visibility==='hidden'?'Hidden · ':''}${provider}${course.suggestedBlock&&!data.settings.courseBlocks?.[course.id]?` · Block ${h(course.suggestedBlock)} suggested`:''}</span></div><label><span class="visually-hidden">Schedule choice for ${h(course.name)}</span><select data-setup-course="${h(course.id)}"><option value="keep" ${!mapped?'selected':''}>Keep outside schedule</option>${BLOCKS.map(block=>`<option value="${block}" ${mapped===block?'selected':''}>Block ${block}</option>`).join('')}<option value="hide" ${mapped==='hide'?'selected':''}>Hide old class</option><option value="remove">Remove from Next Block</option></select></label></div>`;}).join('');
  if(!courses.length){
   const syncing=data.user.bridgeConnected||data.canvas?.connected;
   const classroom=data.googleLinkAvailable?schoolConnectionAction('google','Link Google account',''):publicConfig?.appsScriptReady&&!data.user.bridgeConnected?'<a class="btn" href="/auth/apps-script?mode=sync">Connect Google Classroom</a>':'';
   openModal(syncing?'Waiting for your classes':'Connect your classes',setupShell(`<p>${syncing?'New courses appear here after your school connection syncs.':'Connect a school account to import courses, or set up your schedule now.'}</p>${classroom}${setupCanvasPanel()}${data.user.syncError?`<div class="banner urgent">${icon('info')}<p><strong>Sync needs attention</strong>${h(data.user.syncError)}</p></div>`:''}<div class="form-actions"><button class="btn" type="button" data-action="setup-back">Back</button>${syncing?'<button class="btn" type="button" data-action="setup-refresh">Check now</button>':''}<button class="btn" type="button" data-action="setup-later">Set up classes later</button></div>`));
   if(syncing)watchForFirstClasses();return;
  }
  openModal('Choose your current classes',setupShell(`<p>Assign current classes to Blocks A–G. Hide an old class to keep its data without showing it, or remove it from Next Block completely.</p>${setupCanvasPanel()}<form id="setup-classes-form"><div class="setup-course-list">${rows}</div><div class="form-actions"><button class="btn" type="button" data-action="setup-back">Back</button><button class="btn primary" type="submit">Review schedule ${icon('arrow')}</button></div></form>`));return;
 }
 const mapped=BLOCKS.map(block=>({block,course:courseForBlock(block)})),mappedCount=mapped.filter(item=>item.course).length;
 openModal('Review your schedule',setupShell(`<p>Make sure the classes below match your block schedule. You can change these mappings later from Classes.</p><div class="setup-schedule-grid">${mapped.map(({block,course})=>`<article class="setup-schedule-block ${course?'mapped':''}"><div class="block" data-block="${block}">${block}</div><div><strong>${h(course?.name||'No class assigned')}</strong><span>${course?h(course.section||(course.source==='canvas'?'Canvas':'Classroom')):'Return to Classes to choose one'}</span></div></article>`).join('')}</div><div class="setup-callout ${mappedCount?'success':''}">${mappedCount?icon('check'):icon('info')}<div><strong>${mappedCount} of ${BLOCKS.length} blocks mapped</strong><span>${mappedCount?'Only map blocks that are part of your schedule.':'Map at least one current class before finishing setup.'}</span></div></div><div class="form-actions"><button class="btn" type="button" data-action="setup-back">Edit classes</button><button class="btn primary" data-action="setup-finish" ${mappedCount?'':'disabled'}>Open my schedule ${icon('check')}</button></div>`));
}
function maybeStartSetup(){
 if(setupStarted||offline||data.demo)return;const phase=onboardingPhase({settings:data.settings,courses:data.courses});if(phase===ONBOARDING_PHASES.complete)return;
 setupStarted=true;setupStep=phase===ONBOARDING_PHASES.profile?0:phase===ONBOARDING_PHASES.schedule?2:1;setTimeout(()=>{if(!modal.open)renderSetupTour(setupStep);},0);
}
function adminOverviewPanel(config){
 const summary=adminOverview({state:adminState,config}),services=adminState.configuration||{},percent=summary.totalCount?Math.round(summary.readyCount/summary.totalCount*100):100;
 const serviceRows=[
  ['googleLogin','Google sign-in'],['classroom','Google Classroom'],['canvas','Canvas'],['notifications','Push notifications'],['schoolFeed','School calendar feed'],['lunchFeed','Lunch menu feed'],['ai','Lunch summary model'],['automation','Calendar automation']
 ].map(([key,label])=>{const service=services[key]||{},detail=key==='canvas'&&service.host?service.host:key==='ai'&&service.model?service.model:service.setting;return `<div class="admin-config-row"><span class="status-dot ${service.configured?'ready':'muted'}"></span><div><strong>${h(label)}</strong><small>${h(detail||'Server setting')}</small></div><span class="chip ${service.configured?'':'neutral'}">${service.configured?'Configured':'Not configured'}</span></div>`;}).join('');
 const actionRows=summary.actions.map(action=>`<button class="admin-action-row" data-admin-tab="${h(action.tab)}"><span class="admin-action-mark ${action.severity}">${icon(action.severity==='urgent'?'info':'arrow')}</span><span><strong>${h(action.label)}</strong><small>${h(action.detail)}</small></span>${icon('arrow')}</button>`).join('');
 const checks=summary.checks.map(check=>`<button class="admin-check" data-admin-tab="${h(check.tab)}"><span class="status-dot ${check.ready?'ready':'muted'}"></span><span><strong>${h(check.label)}</strong><small>${h(check.detail)}</small></span><span class="chip ${check.ready?'':'neutral'}">${check.ready?'Ready':check.required?'Needs work':'Optional'}</span></button>`).join('');
 const activity=adminState.audit.slice(0,8).map(item=>`<div class="admin-activity"><span>${icon('clock')}</span><div><strong>${h(item.action.replaceAll('.',' '))}</strong><small>${h(item.detail)} · ${h(new Date(item.created_at).toLocaleString())}</small></div></div>`).join('')||'<p class="small-note">No administrative changes have been recorded yet.</p>';
 return `<section class="admin-overview-hero"><div><span class="eyebrow">Configuration center</span><h2>${summary.actions.length?'There are '+summary.actions.length+' items to review.':'Everything requiring setup is ready.'}</h2><p>Server credentials stay outside the browser. This page shows readiness and sends you to the control that owns each change.</p><div class="admin-readiness"><span><b>${summary.readyCount}/${summary.totalCount}</b> required systems ready</span><div><i style="width:${percent}%"></i></div></div></div><div class="admin-quick-actions"><button class="btn primary" data-admin-tab="calendar">${icon('calendar')} Add special day</button><button class="btn" data-admin-tab="notices">${icon('bell')} Publish notice</button><button class="btn" data-action="refresh-admin">${icon('sync')} Refresh status</button></div></section><div class="admin-overview-grid"><section class="card admin-actions-card"><div class="section-head"><div><span class="eyebrow">NEEDS ATTENTION</span><h2>Operator queue</h2></div><span class="chip ${summary.actions.length?'urgent':'neutral'}">${summary.actions.length}</span></div>${actionRows||`<div class="admin-clear-state">${icon('check')}<div><strong>No action needed</strong><p>Imports, feeds, and bug reports are clear.</p></div></div>`}</section><section class="card"><div class="section-head"><div><span class="eyebrow">READINESS</span><h2>School setup</h2></div><span class="small-note">Updated ${h(new Date(adminLoadedAt||Date.now()).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}))}</span></div><div class="admin-checks">${checks}</div></section></div><div class="admin-overview-grid"><section class="card"><div class="section-head"><div><span class="eyebrow">SERVER-MANAGED</span><h2>Integration configuration</h2></div>${icon('shield')}</div><p class="small-note">Change these settings on mb-1, then restart Next Block. Values and secrets never appear here.</p><div class="admin-config-list">${serviceRows}</div></section><section class="card"><div class="section-head"><div><span class="eyebrow">AUDIT LOG</span><h2>Recent changes</h2></div><button class="btn small" data-admin-tab="imports">View imports</button></div><div class="admin-activity-list">${activity}</div></section></div>`;
}
function scheduleEditorDay(date){
 const exceptions={...data.exceptions};delete exceptions[date];
 return daySchedule(date,data.config,exceptions,{...data.settings,lunchVariant:'variant1'});
}
function scheduleBlockEditor(date){
 let day;try{day=scheduleEditorDay(date);}catch{return '<div class="schedule-builder-empty">Choose a valid date to preview its regular schedule.</div>';}
 if(!day.open)return `<div class="schedule-builder-empty">${icon('calendar')}<div><strong>No regular schedule on ${h(dateLong(date))}</strong><p>Choose a weekday template or an exact schedule to add classes on this date.</p></div></div>`;
 const omitted=new Set(data.exceptions[date]?.omittedBlocks||[]),classBlocks=new Set(day.slots.filter(slot=>slot.block).map(slot=>slot.block)),kept=[...classBlocks].filter(block=>!omitted.has(block));
 const cards=day.slots.map(slot=>slot.block?`<label class="schedule-period-card ${omitted.has(slot.block)?'omitted':''}" data-editor-block-card="${slot.block}"><input type="checkbox" value="${slot.block}" data-schedule-block ${omitted.has(slot.block)?'':'checked'}><span class="block" data-block="${slot.block}">${slot.block}</span><span><strong>${h(blockName(slot.block))}</strong><small>${timeLabel(slot.start)} to ${timeLabel(slot.end)}</small></span><span class="schedule-period-state">${omitted.has(slot.block)?'Skipped':'Meets'}</span></label>`:`<div class="schedule-period-card fixed"><span class="schedule-period-icon">${icon(slot.type==='lunch'?'food':slot.type==='assembly'?'users':'clock')}</span><span><strong>${h(slot.label)}</strong><small>${timeLabel(slot.start)} to ${timeLabel(slot.end)}</small></span><span class="schedule-period-state">Kept</span></div>`).join('');
 return `<div class="schedule-builder"><div class="schedule-builder-head"><div><span class="eyebrow">LIVE PREVIEW · LATER LUNCH</span><h3>Day ${day.rotationIndex+1} · ${day.blocks.join(' ')}</h3><p>Select each class that meets. Advisory, lunch, and meetings stay in place.</p></div><button class="btn small" type="button" data-action="reset-schedule-blocks">Reset blocks</button></div><div class="schedule-period-list">${cards}</div><div class="schedule-builder-result" id="schedule-block-summary"><span>${icon('check')}</span><div><strong>${kept.length} ${kept.length===1?'block':'blocks'} will meet</strong><p>${kept.length?kept.join(' · '):'No class blocks selected'} · applies to both lunch groups</p></div></div></div>`;
}
function exceptionSummary(e){
 if(e.kind==='closed')return 'No classes';
 if(e.omittedBlocks?.length)return `Skips ${e.omittedBlocks.join(', ')} ${e.omittedBlocks.length===1?'block':'blocks'}`;
 if(e.dismissal)return 'Ends '+timeLabel(e.dismissal);
 if(e.notBefore)return 'Starts '+timeLabel(e.notBefore);
 return 'Custom schedule';
}
function updateScheduleBlockPreview(){
 const inputs=[...ui.querySelectorAll('[data-schedule-block]')],kept=inputs.filter(input=>input.checked).map(input=>input.value);
 for(const input of inputs){const card=input.closest('[data-editor-block-card]');card?.classList.toggle('omitted',!input.checked);const state=card?.querySelector('.schedule-period-state');if(state)state.textContent=input.checked?'Meets':'Skipped';}
 const summary=ui.querySelector('#schedule-block-summary');if(summary)summary.innerHTML=`<span>${icon('check')}</span><div><strong>${kept.length} ${kept.length===1?'block':'blocks'} will meet</strong><p>${kept.length?h(kept.join(' · ')):'No class blocks selected'} · applies to both lunch groups</p></div>`;
}
async function loadAdminAnalytics(){
 const panel=ui.querySelector('#admin-analytics');
 if(!panel)return;
 try{
  const result=await api('/api/admin/analytics');
  if(!panel.isConnected)return;
  const traffic=new Map(),activity=new Map(result.activity.map(row=>[row.day,row.active]));
  for(const row of result.traffic){
   if(!traffic.has(row.day))traffic.set(row.day,{});
   traffic.get(row.day)[row.channel]=row;
  }
  const number=value=>Number(value).toLocaleString();
  const metric=(label,value)=>`<div class="summary-stat"><strong>${number(value)}</strong><span>${h(label)}</span></div>`;
  const rows=Array.from({length:30},(_,i)=>{
   const date=addDays(result.end,-i),day=traffic.get(date)||{},web=day.web?.requests||0,developer=day.developer?.requests||0,total=web+developer;
   const errors=(day.web?.errors||0)+(day.developer?.errors||0),elapsed=(day.web?.elapsed_ms||0)+(day.developer?.elapsed_ms||0);
   return `<tr><th scope="row">${h(fmt(date,{month:'short',day:'numeric'}))}</th><td>${number(activity.get(date)||0)}</td><td>${number(web)}</td><td>${number(developer)}</td><td>${number(errors)}</td><td>${total?Math.round(elapsed/total)+' ms':'—'}</td></tr>`;
  }).join('');
  panel.innerHTML=`<div class="section-head"><div><h2>Last 30 days</h2><p>Authenticated requests grouped by Eastern calendar day. Usage starts when analytics is enabled on the server.</p></div></div><div class="assignment-summary">${metric('Active accounts',result.activeAccounts)}${metric('New accounts',result.accounts.new)}${metric('Total accounts',result.accounts.total)}${metric('Full assignment page opt-ins',result.accounts.opted_in)}</div><div class="analytics-table"><table><caption>Daily usage</caption><thead><tr><th scope="col">Date</th><th scope="col">Active accounts</th><th scope="col">Web requests</th><th scope="col">Developer API requests</th><th scope="col">Server errors</th><th scope="col">Mean server time</th></tr></thead><tbody>${rows}</tbody></table></div>`;
 }catch(error){if(panel.isConnected)panel.textContent=error.message;}
}
let studentOffset=0,studentPage=null;
function renderAdmin(){
 if(!data.user.admin){tab='today';return renderToday();}
 const controls=`<div class="toolbar admin-toolbar"><div class="tabs">${[['overview','Overview'],['analytics','Analytics'],['calendar','Special days'],['year','School year'],['imports','Imports'],['students','Students'],['clubs','Clubs'],['chats','Class chats'],['notices','Notices'],['diagnostics','Bug reports']].map(([v,label])=>`<button class="filter ${adminTab===v?'active':''}" data-admin-tab="${v}">${label}</button>`).join('')}</div></div>`;
 if(adminTab==='analytics'){
  const page=heading('Administration','Usage and service performance', '<button class="btn" data-action="refresh-analytics">Refresh analytics</button>');
  frame(page+'<div class="adminWorkspace">'+controls+'<section id="admin-analytics" class="card" aria-live="polite"><p>Loading analytics…</p></section></div>');
  void loadAdminAnalytics();return;
 }
 if(!adminState){frame(heading('Administration','Loading school settings…')+'<p>Loading admin controls…</p>');api('/api/admin/state').then(s=>{adminState=s;adminLoadedAt=Date.now();if(tab==='admin')render();}).catch(e=>toast(e.message));return;}
 const c=data.config;
 let body='';
 if(adminTab==='overview')body=adminOverviewPanel(c);
 if(adminTab==='calendar')body=`<div class="admin-layout schedule-admin-layout"><section class="card"><div class="section-head"><div><span class="eyebrow">SCHEDULE EDITOR</span><h2>Plan a different kind of day</h2></div>${icon('calendar')}</div><form id="exception-form"><div class="field"><label for="exception-label">What should students see?</label><input id="exception-label" name="label" required maxlength="200" placeholder="Homecoming Friday · no C block"></div><div class="form-row"><div class="field"><label for="exception-date">Date</label><input id="exception-date" type="date" name="date" value="${selected}" required></div><div class="field"><label for="exception-end">Through date (optional)</label><input id="exception-end" type="date" name="endDate"></div></div><div class="field"><label for="exception-kind">What changes?</label><select id="exception-kind" name="mode"><option value="blocks">Choose which blocks meet</option><option value="closed">No classes / holiday</option><option value="delay">Late start · trim morning periods</option><option value="early">Early dismissal · trim afternoon</option><option value="template">Use another weekday’s times</option><option value="custom">Exact period JSON</option></select></div><div class="field" id="exception-block-field">${scheduleBlockEditor(selected)}</div><div class="field" id="exception-time-field" hidden><label for="exception-time">New start or dismissal time</label><input id="exception-time" type="time" name="time" value="12:00"></div><div class="field" id="exception-template-field" hidden><label for="exception-template">Weekday bell template</label><select id="exception-template" name="templateWeekday">${['Monday','Tuesday','Wednesday','Thursday','Friday'].map((d,i)=>`<option value="${i+1}">${d}</option>`).join('')}</select></div><div class="field" id="exception-custom-field" hidden><label for="custom-slots">Exact periods</label><textarea id="custom-slots" name="slots" class="code-input">${h(JSON.stringify([{label:'Assembly',start:'08:00',end:'08:30',type:'assembly'},{label:'A',start:'08:40',end:'09:25',type:'class',block:'A'},{label:'B',start:'09:35',end:'10:20',type:'class',block:'B'}],null,2))}</textarea><p>For unusual bell schedules only. A JSON array applies to both groups; variant1 and variant2 arrays can set separate lunch-group times.</p></div><details class="schedule-advanced" open><summary>Rotation and advanced options</summary><div id="rotation-controls"><div class="form-row"><div class="field"><label for="exception-rotation">Rotation reset</label><select id="exception-rotation" name="rotationIndex"><option value="">Continue normally</option>${ROTATION.map((r,i)=>`<option value="${i}">Day ${i+1}: ${r.join(' ')}</option>`).join('')}</select></div><div class="field"><label for="exception-blocks">Five-block order override</label><input id="exception-blocks" name="blocks" placeholder="A B C D E"></div></div><div class="toggle-row"><input id="advance" type="checkbox" name="countsForRotation" checked><label for="advance">Advance the rotation after this day<p>The next school day moves to the next rotation day.</p></label></div><div class="toggle-row"><input id="instructional" type="checkbox" name="instructional"><label for="instructional">Allow classes on a weekend date</label></div></div></details><div class="form-actions"><button class="btn primary" type="submit">Publish schedule change ${icon('check')}</button></div></form></section><section class="card published-schedules"><div class="section-head"><div><span class="eyebrow">CALENDAR</span><h2>Published changes</h2></div><span class="chip neutral">${Object.keys(data.exceptions).length}</span></div>${Object.values(data.exceptions).sort((a,b)=>a.date.localeCompare(b.date)).map(e=>`<div class="exception-row"><div><h3>${h(e.label)}</h3><p>${h(e.date)} · ${h(exceptionSummary(e))}</p></div><button class="icon-btn" data-action="view-exception" data-date-value="${e.date}" aria-label="View ${h(e.label)}">${icon('info')}</button><button class="icon-btn" data-action="remove-exception" data-date-value="${e.date}" aria-label="Remove ${h(e.label)}">${icon('trash')}</button></div>`).join('')||'<p class="small-note">No special dates have been published.</p>'}<p class="small-note">Publishing the same date replaces its current change. Every change is recorded in the audit log.</p></section></div>`;
 if(adminTab==='year')body=`<section class="card" style="max-width:780px"><div class="section-head"><h2>School-year configuration</h2>${icon('shield')}</div><div class="banner">${icon('info')}<p>Confirm these details against the school’s current official schedule. Neither a guessed anchor nor an imported event is automatically treated as verified.</p></div><form id="year-form"><div class="field"><label for="school-name">School name</label><input id="school-name" name="schoolName" value="${h(c.schoolName)}" required></div><div class="form-row"><div class="field"><label for="year-start">First date in school year</label><input id="year-start" type="date" name="startDate" value="${c.startDate}" required></div><div class="field"><label for="year-end">Last date in school year</label><input id="year-end" type="date" name="endDate" value="${c.endDate}" required></div></div><div class="form-row"><div class="field"><label for="anchor-date">Known rotation anchor date</label><input id="anchor-date" type="date" name="anchorDate" value="${c.anchorDate}" required></div><div class="field"><label for="anchor-index">Blocks on the anchor date</label><select id="anchor-index" name="anchorIndex">${ROTATION.map((r,i)=>`<option value="${i}" ${c.anchorIndex===i?'selected':''}>Day ${i+1}: ${r.join(' ')}</option>`).join('')}</select></div></div><div class="subhead"><h2>Optional verified lunch mapping</h2></div><div class="form-row">${['9','10','11','12'].map(g=>`<div class="field"><label for="grade-map-${g}">Grade ${g}</label><select id="grade-map-${g}" name="grade-${g}"><option value="">Student chooses</option><option value="variant1" ${c.gradeLunchMap?.[g]==='variant1'?'selected':''}>Later lunch</option><option value="variant2" ${c.gradeLunchMap?.[g]==='variant2'?'selected':''}>Earlier lunch</option></select></div>`).join('')}</div><div class="field"><label for="source-note">Source / verification note</label><textarea id="source-note" name="sourceNote" maxlength="1000">${h(c.sourceNote)}</textarea></div><div class="toggle-row"><input id="year-verified" name="verified" type="checkbox" ${c.verified?'checked':''}><label for="year-verified">I have verified this configuration against the current official school schedule.</label></div><div class="form-actions"><button class="btn primary" type="submit">Save school year</button></div></form></section>`;
 if(adminTab==='imports')body=`<div class="admin-layout"><div class="stack"><section class="card"><div class="section-head"><h2>Import a calendar</h2>${icon('download')}</div><p class="small-note" style="margin:0 0 18px">School events enter a review queue. Approving “no classes” applies a closure to the entire inclusive event range. For a special bell schedule, publish exact times in Special days instead.</p><form id="import-form"><div class="field"><label for="import-kind">Calendar type</label><select id="import-kind" name="kind"><option value="school">School calendar — review first</option><option value="lunch">Lunch menu — publish menu</option></select></div><div class="field"><label for="import-file">iCalendar (.ics) file</label><input id="import-file" name="file" type="file" accept=".ics,text/calendar" required></div><button class="btn primary" type="submit">Import calendar</button></form><hr><div class="settings-actions"><button class="btn wide" data-action="sync-feeds">${icon('sync')} Refresh configured feeds</button><button class="btn wide" data-action="backfill-lunches">${icon('clock')} Pull past lunches</button></div>${adminState.feedStatus.map(s=>`<p class="admin-feed-status"><strong>${h(s.kind)}</strong>: ${s.last_success?'Last successful refresh '+h(new Date(s.last_success).toLocaleString()):'Not synced'}${s.error?'<br>'+h(s.error):''}</p>`).join('')}<p class="small-note">Feed URLs are configured on the server. Unsupported recurrence produces a warning, not guessed dates. Reviewed closures remain until an administrator removes or replaces them.</p></section><section class="card"><div class="section-head"><h2>Recent administrative changes</h2>${icon('clock')}</div>${adminState.audit.slice(0,10).map(a=>`<div class="mini-task"><div><h3>${h(a.action)}</h3><p>${h(a.detail)}<br>${h(new Date(a.created_at).toLocaleString())}</p></div></div>`).join('')||'<p class="small-note">No changes yet.</p>'}</section></div><section class="card"><div class="section-head"><h2>Review imported events</h2><span class="chip neutral">${adminState.candidates.length}</span></div>${adminState.candidates.slice(0,100).map(c=>`<div class="candidate"><div><h3>${h(c.title)}</h3><p>${h(c.start_date)}${addDays(c.end_date,-1)!==c.start_date?' to '+h(addDays(c.end_date,-1)):''}<br>${h(c.description.slice(0,220))}</p><div class="candidate-actions"><button class="btn small" data-action="candidate-close" data-id="${c.id}">Approve: no classes</button><button class="btn small" data-action="candidate-ignore" data-id="${c.id}">Ignore / informational</button></div></div></div>`).join('')||'<p class="small-note">No events awaiting review.</p>'}${adminState.candidates.length>100?'<p class="small-note">Showing the first 100. Review these to continue through the queue.</p>':''}</section></div>`;
 if(adminTab==='notices')body=`<div class="admin-layout"><section class="card"><div class="section-head"><h2>Publish a campus notice</h2>${icon('bell')}</div><form id="notice-form"><div class="field"><label for="notice-title">Title</label><input id="notice-title" name="title" required maxlength="120"></div><div class="field"><label for="notice-body">Message</label><textarea id="notice-body" name="body" required maxlength="2000"></textarea></div><div class="form-row"><div class="field"><label for="notice-start">From</label><input id="notice-start" type="date" name="start_date" value="${selected}" required></div><div class="field"><label for="notice-end">Through</label><input id="notice-end" type="date" name="end_date" value="${selected}" required></div></div><div class="field"><label for="notice-severity">Type</label><select id="notice-severity" name="severity"><option value="info">Information</option><option value="warning">Warning</option><option value="urgent">Urgent</option></select></div><button class="btn primary" type="submit">Publish notice</button></form></section><section class="card"><div class="section-head"><h2>Published notices</h2>${icon('bell')}</div>${data.announcements.map(n=>`<div class="exception-row"><div><h3>${h(n.title)}</h3><p>${h(n.body)}<br>${n.start_date} to ${n.end_date}</p></div><button class="icon-btn" data-action="remove-notice" data-id="${h(n.id)}" aria-label="Remove ${h(n.title)}">${icon('trash')}</button></div>`).join('')||'<p class="small-note">No notices published.</p>'}</section></div>`;
 if(adminTab==='diagnostics')body=`<section class="card"><div class="section-head"><div><h2>Automatic bug reports</h2><p>Scrubbed failures are grouped by cause. No request bodies, tokens, email addresses, classes, or assignments are stored.</p></div><span class="chip neutral">${(adminState.bugReports||[]).length} open</span></div>${(adminState.bugReports||[]).map(report=>`<div class="exception-row"><div><h3>${h(report.message)}</h3><p>${h(report.source)} · ${report.occurrences} ${report.occurrences===1?'occurrence':'occurrences'} · last seen ${h(new Date(report.last_seen).toLocaleString())}<br>Trace ${h(report.context.requestId||'not available')} · Account ${h(report.actor_hash||'anonymous')}</p></div><button class="btn small" data-action="resolve-bug-report" data-id="${h(report.id)}">Resolve</button></div>`).join('')||'<p class="small-note">No unresolved bug reports.</p>'}</section>`;
 frame(heading('Administration','Manage your school and monitor services.')+'<div class="adminWorkspace">'+controls+body+'</div>');
 decorateAdmin();
}
function adminSearchBox(placeholder,shown,total){return `<div class="admin-directory-toolbar"><div class="field"><label class="visually-hidden" for="admin-search">${h(placeholder)}</label><input id="admin-search" type="search" value="${h(adminSearch)}" placeholder="${h(placeholder)}"></div><span class="small-note">${shown} of ${total}</span></div>`;}
function decorateAdmin(){
 if(tab!=='admin'||!adminState)return;const main=ui.querySelector('.adminWorkspace'),query=adminSearch.trim().toLowerCase();
 if(adminTab==='calendar'){
  const select=ui.querySelector('#exception-kind');
  if(select&&!select.querySelector('[value=eat_then_meet]'))select.querySelector('[value=closed]').insertAdjacentHTML('afterend','<option value="eat_then_meet">Eat then meet</option><option value="meet_then_eat">Meet then eat</option>');
 }
 if(adminTab==='chats'){
  const all=adminState.chatCourses||[],courses=all.filter(course=>!query||`${course.name} ${course.source}`.toLowerCase().includes(query));
  const rows=courses.map(course=>`<div class="exception-row"><div><h3>${h(course.name)}</h3><p>${h(course.source==='canvas'?'Canvas':'Classroom')} · ${course.members} current ${course.members===1?'member':'members'}</p></div><span class="chip ${course.enabled?'':'neutral'}">${course.enabled?'Enabled':'Off'}</span><button class="btn small" data-action="toggle-course-chat" data-id="${h(course.id)}" data-enabled="${course.enabled}">${course.enabled?'Disable':'Approve chat'}</button></div>`).join('');
  main.insertAdjacentHTML('beforeend',`<section class="card"><div class="section-head"><div><h2>Approve class chats</h2><p>Access still requires fresh, verified membership in the exact class.</p></div><span class="chip neutral">${all.filter(course=>course.enabled).length} enabled</span></div>${adminSearchBox('Find an imported class…',courses.length,all.length)}${rows||'<p class="small-note">No classes match that search.</p>'}</section>`);
 }
 if(adminTab==='clubs'){
  const all=adminState.clubs||[],clubs=all.filter(club=>!query||`${club.name} ${club.category} ${club.visibility}`.toLowerCase().includes(query));
  main.insertAdjacentHTML('beforeend',`<section class="card"><div class="section-head"><div><h2>Club catalog</h2><p>Publish clubs and handle membership requests.</p></div><button class="btn primary" data-action="new-club">${icon('plus')} New club</button></div>${adminSearchBox('Find a club…',clubs.length,all.length)}<div class="admin-club-list">${clubs.map(club=>`<article><div><h3>${h(club.name)}</h3><p>${h(club.category||'Uncategorized')} · ${h(club.visibility)} · ${club.activeCount} active${club.pendingCount?` · ${club.pendingCount} pending`:''}</p></div><span class="chip ${club.visibility==='published'?'':'neutral'}">${h(club.membership_mode)}</span><button class="btn small" data-action="club-roster" data-id="${h(club.id)}">Roster</button><button class="btn small" data-action="edit-club" data-id="${h(club.id)}">Edit</button></article>`).join('')||'<p class="small-note">No clubs match that search.</p>'}</div></section>`);
 }
 if(adminTab==='students'){
  main.insertAdjacentHTML('beforeend',`<section class="card"><div class="section-head"><div><h2>Student directory</h2><p>Identity comes from the connected school account. Access policy is managed here.</p></div></div><div class="field"><label for="admin-search">Find students</label><input id="admin-search" type="search" value="${h(adminSearch)}" placeholder="Name, email, grade, or status"></div><div id="student-directory-results" aria-live="polite"></div></section>`);
  void loadAdminStudents();
 }
}
async function loadAdminStudents(){
 const results=ui.querySelector('#student-directory-results');if(!results)return;
 const search=adminSearch,offset=studentOffset;
 const isCurrent=()=>results.isConnected&&tab==='admin'&&adminTab==='students'&&search===adminSearch&&offset===studentOffset;
 studentPage=null;results.innerHTML='<p class="small-note">Loading students…</p>';
 try{
  const page=await api('/api/admin/students?'+new URLSearchParams({search,offset}));
  if(!isCurrent())return;
  studentPage=page;
  const {students,total,limit}=page;
  const rows=students.map(student=>`<article><span class="avatar"><span>${h(initials(student.name))}</span></span><div><h3>${h(student.name)} ${student.admin?'<span class="chip">Admin</span>':''}</h3><p>${h(student.email)} · Grade ${h(student.grade||'—')} · ${student.courseCount} courses · ${student.clubCount} clubs</p></div><span class="chip ${['silent','stale','error'].includes(student.bridgeState)?'urgent':'neutral'}">${h(student.bridgeState)}</span><span class="chip ${student.status==='active'?'':'urgent'}">${h(student.status)}</span><span class="chip neutral">${h(student.verificationOverride)}</span><button class="btn small" data-action="diagnose-student" data-id="${h(student.id)}">Diagnose</button><button class="btn small" data-action="manage-student" data-id="${h(student.id)}">Manage</button></article>`).join('');
  results.innerHTML=`<p class="small-note">${students.length?offset+1:0}–${offset+students.length} of ${total}</p><div class="student-admin-list">${rows||'<p>No students match that search.</p>'}</div><div class="form-actions"><button class="btn small" data-action="page-students" data-offset="${Math.max(0,offset-limit)}" ${offset===0?'disabled':''}>Previous</button><button class="btn small" data-action="page-students" data-offset="${offset+limit}" ${offset+limit>=total?'disabled':''}>Next</button></div>`;
 }catch(error){if(isCurrent())results.innerHTML=`<p class="small-note">${h(error.message)}</p><button class="btn small" data-action="page-students" data-offset="${offset}">Retry</button>`;}
}
function render(){if(!data)return renderLogin();
 if(embedded)return tab==='classes'?renderClasses():renderSettings();
 if(management){
  if(offline){if(!['today','planner','lunch'].includes(tab))tab='today';}
  else if(!['settings','admin','classes'].includes(tab)||tab==='admin'&&!data.user.admin)tab='settings';
 }
 if(tab==='campus')tab='lunch';if(![...nav,...availableLegacyNav()].some(item=>item.id===tab)&&!['settings','help','admin'].includes(tab)){tab='today';history.replaceState({},'',location.pathname+'#today');}if(tab!=='chat')stopChatRefresh();({today:renderToday,planner:renderPlanner,reminders:renderReminders,classes:renderClasses,clubs:renderClubs,chat:renderChat,lunch:renderLunch,settings:renderSettings,help:renderHelp,admin:renderAdmin}[tab])();if(!management)maybeStartSetup();}
let modalGeneration=0;
function closeModal(){modalGeneration++;modal.close();}
function modalRequestCurrent(generation){return modal.open&&generation===modalGeneration;}
function openModal(title,body){modalGeneration++;modal.innerHTML=`<div class="modal-head"><h2 id="modal-title">${h(title)}</h2><button class="icon-btn" data-action="close-modal" aria-label="Close dialog">${icon('x')}</button></div><div class="modal-body">${body}</div>`;configureAppsScriptLinks(modal);if(!modal.open)modal.showModal();}
function openSearch(){
 if(!data||modal.open)return;
 const pages=[...nav,{id:'settings',label:'Settings',icon:'settings'},{id:'help',label:'Help & updates',icon:'info'}];
 if(data.user.admin&&!offline)pages.push({id:'admin',label:'Administration',icon:'shield'});
 searchEntries=[
  ...pages.map(page=>({title:page.label,kind:'Page',icon:page.icon,open:()=>switchTab(page.id)})),
  ...visibleAssignments().map(a=>({title:a.title,kind:'Assignment',description:a.course_name,terms:a.description,icon:'book',open:()=>openAssignment(a)})),
  ...visibleCourses().map(c=>({title:c.name,kind:'Class',description:[c.section,c.room].filter(Boolean).join(' · '),icon:'book',open:()=>{courseSearch=c.name;switchTab('classes');}})),
  ...data.tasks.map(task=>({title:task.title,kind:'Reminder',description:task.done?'Completed':task.due_date||'',terms:task.notes,icon:'bell',open:()=>{switchTab('reminders');taskDialog(task);}})),
  ...activeNotices(today()).map(n=>({title:n.title,kind:'Notice',description:n.start_date,terms:n.body,icon:'bell',open:()=>openModal(n.title,`<p class="reminder-notes">${h(n.body)}</p>`)})),
  ...Object.entries(data.exceptions).map(([date,day])=>({title:day.label,kind:'School calendar',description:dateLong(date),terms:date,icon:'calendar',open:()=>{selected=date;mode='day';switchTab('today');}})),
  ...data.lunch.filter(menu=>safeDate(menu.date)&&menu.items.length).sort((a,b)=>{const aPast=a.date<today(),bPast=b.date<today();if(aPast!==bPast)return aPast?1:-1;return aPast?b.date.localeCompare(a.date):a.date.localeCompare(b.date);}).map(menu=>({title:menu.school==='north'?'North lunch':'South Campus lunch',kind:menu.date<today()?'Past lunch':'Lunch',description:dateLong(menu.date),terms:[menu.date,...menu.items].join(' '),icon:'food',open:()=>{selected=menu.date;switchTab('lunch');}}))
 ].map(entry=>({...entry,titleKey:entry.title.toLowerCase(),textKey:[entry.title,entry.kind,entry.description,entry.terms].join(' ').toLowerCase()}));
 openModal('Search Next Block',`<div class="field universal-search"><label class="visually-hidden" for="universal-search">Search Next Block</label><input id="universal-search" type="search" maxlength="120" placeholder="Search assignments, classes, reminders…" autofocus></div><p class="small-note search-status" role="status"></p><ul id="search-results" class="search-results" aria-label="Search results"></ul>`);
 renderSearchResults('');
 ui.querySelector('#universal-search').focus();
}
function renderSearchResults(value){
 const query=value.trim().toLowerCase(),words=query.split(/\s+/);
 const matches=query?searchEntries.filter(entry=>words.every(word=>entry.textKey.includes(word))):searchEntries.filter(entry=>entry.kind==='Page');
 const rank=entry=>entry.titleKey===query?0:entry.titleKey.startsWith(query)?1:entry.titleKey.includes(query)?2:3;
 searchResults=matches.sort((a,b)=>rank(a)-rank(b)).slice(0,12);
 ui.querySelector('.search-status').textContent=query?(matches.length?`${matches.length} result${matches.length===1?'':'s'}${matches.length>12?' · showing 12':''}`:'No matches'):'Go to a page';
 ui.querySelector('#search-results').innerHTML=searchResults.map((entry,index)=>`<li><button type="button" data-action="search-result" data-id="${index}">${icon(entry.icon)}<span><strong>${h(entry.title)}</strong>${entry.description?`<small>${h(entry.description)}</small>`:''}</span><small>${h(entry.kind)}</small></button></li>`).join('');
}
function searchKeydown(event){
 if(!ui.querySelector('#universal-search')||!modal.open)return false;
 const results=[...modal.querySelectorAll('[data-action="search-result"]')],index=results.indexOf(event.target);
 if(event.target.id!=='universal-search'&&index<0)return false;
 if(event.key==='ArrowDown')results[index+1]?.focus();
 else if(event.key==='ArrowUp')(results[index-1]||modal.querySelector('#universal-search')).focus();
 else if(event.key==='Enter'&&index<0)results[0]?.click();
 else return false;
 event.preventDefault();return true;
}
function taskDialog(task){
 openModal(task?'Edit reminder':'Add reminder',`<form id="task-form" data-id="${h(task?.id||'')}"><div class="field"><label for="task-title">Title</label><input id="task-title" name="title" value="${h(task?.title||'')}" required maxlength="300" autofocus></div><div class="field"><label for="task-notes">Notes</label><textarea id="task-notes" name="notes" maxlength="2000" rows="3">${h(task?.notes||'')}</textarea></div><div class="field"><label for="task-due">Due date</label><input id="task-due" name="due_date" type="date" value="${h(task?.due_date||'')}"></div><div class="toggle-row"><input id="task-notify" name="notify" type="checkbox" ${task?.due_date?'':'disabled'} ${task?.notify?'checked':''}><label for="task-notify">Send a push reminder<p>Starts at 8 a.m. Eastern on the due date. Enable push on your device in Settings.</p></label></div><div class="form-actions"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">${task?'Save changes':'Add reminder'}</button></div></form>`);
}
function updateReminders(task,id=task?.id){
 data.tasks=data.tasks.filter(item=>item.id!==id);
 if(task)data.tasks.push(task);
 void updateAppBadge();render();
}
function clubEditor(club=null){openModal(club?'Edit club':'Create a club',`<form id="club-admin-form" data-id="${h(club?.id||'')}"><div class="field"><label for="club-name">Name</label><input id="club-name" name="name" value="${h(club?.name||'')}" required maxlength="100"></div><div class="field"><label for="club-description">Description</label><textarea id="club-description" name="description" maxlength="1800">${h(club?.description||'')}</textarea></div><div class="form-row"><div class="field"><label for="club-category">Category</label><input id="club-category" name="category" value="${h(club?.category||'')}" maxlength="60" placeholder="STEM, Arts, Service…"></div><div class="field"><label for="club-location">Location</label><input id="club-location" name="location" value="${h(club?.location||'')}" maxlength="120"></div></div><div class="field"><label for="club-meeting">Meeting schedule</label><input id="club-meeting" name="meeting_schedule" value="${h(club?.meeting_schedule||'')}" maxlength="120" placeholder="Tuesdays · 3:15 PM"></div><div class="field"><label for="club-website">Website (optional HTTPS URL)</label><input id="club-website" name="website_url" type="url" value="${h(club?.website_url||'')}"></div><div class="field"><label for="club-tags">Tags</label><input id="club-tags" name="tags" value="${h((club?.tags||[]).join(', '))}" placeholder="robotics, service, music"></div><div class="form-row"><div class="field"><label for="club-visibility">Visibility</label><select id="club-visibility" name="visibility">${['draft','published','archived'].map(value=>`<option value="${value}" ${club?.visibility===value?'selected':''}>${value[0].toUpperCase()+value.slice(1)}</option>`).join('')}</select></div><div class="field"><label for="club-mode">Membership</label><select id="club-mode" name="membership_mode"><option value="open" ${club?.membership_mode==='open'?'selected':''}>Open</option><option value="approval" ${club?.membership_mode==='approval'?'selected':''}>Approval required</option></select></div></div><div class="form-actions"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">${club?'Save club':'Create club'}</button></div></form>`);}
function studentEditor(student){openModal(`Manage ${student.name}`,`<form id="student-policy-form" data-id="${h(student.id)}"><p class="small-note">${h(student.email)}. Google identity fields cannot be edited here.</p><div class="field"><label for="student-status">Account access</label><select id="student-status" name="status"><option value="active" ${student.status==='active'?'selected':''}>Active</option><option value="suspended" ${student.status==='suspended'?'selected':''}>Suspended</option></select></div><div class="field"><label for="student-verification">Student verification</label><select id="student-verification" name="verificationOverride"><option value="inherit" ${student.verificationOverride==='inherit'?'selected':''}>Use learning-system verification</option><option value="verified" ${student.verificationOverride==='verified'?'selected':''}>Manually verified</option><option value="unverified" ${student.verificationOverride==='unverified'?'selected':''}>Manually unverified</option></select></div><div class="field"><label for="student-note">Private administrator note</label><textarea id="student-note" name="note" maxlength="1000">${h(student.note||'')}</textarea></div><div class="form-actions"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">Save access policy</button></div></form>`);}
function accountDiagnosticPicker(selectedId=''){
 const students=adminState?.students||[];openModal('Run account diagnostics',`<p>Checks Next Block's full view of one account: access, bridge traffic, Classroom freshness, saved data, error reports, and calendar handoff.</p><form id="account-diagnostics-form"><div class="field"><label for="diagnostic-student">Student account</label><select id="diagnostic-student" name="studentId" required><option value="">Choose a student</option>${students.map(student=>`<option value="${h(student.id)}" ${student.id===selectedId?'selected':''}>${h(student.name)} · ${h(student.email)}</option>`).join('')}</select></div><p class="small-note">The test is read-only. It cannot call Google as the student because their Google credential stays in Apps Script.</p><div class="form-actions"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">Run full check</button></div></form>`);
}
function accountDiagnosticReport(report){
 const tone=report.summary.status==='fail'?'urgent':report.summary.status==='pass'?'':'neutral',symbols={pass:'check',warning:'info',fail:'x',unknown:'info'};
 openModal(`Diagnostics for ${report.account.name}`,`<section class="diagnostic-summary ${h(report.summary.status)}"><span class="diagnostic-summary-icon">${icon(symbols[report.summary.status]||'info')}</span><div><span class="chip ${tone}">${h(report.summary.status)}</span><h3>${h(report.summary.headline)}</h3><p>${h(report.summary.nextAction)}</p></div></section><div class="diagnostic-checks">${report.checks.map(item=>`<article class="diagnostic-check ${h(item.status)}"><span>${icon(symbols[item.status]||'info')}</span><div><h3>${h(item.label)}</h3><p>${h(item.detail)}</p>${item.action?`<small>${h(item.action)}</small>`:''}</div><span class="chip ${item.status==='fail'?'urgent':item.status==='pass'?'':'neutral'}">${h(item.status)}</span></article>`).join('')}</div><details class="diagnostic-limits"><summary>What this check cannot see</summary>${report.limits.map(item=>`<p>${h(item)}</p>`).join('')}</details><div class="form-actions"><button class="btn" data-action="open-account-diagnostics">Choose another account</button><button class="btn primary" data-action="diagnose-student" data-id="${h(report.account.id)}">Run again</button></div><p class="small-note">Checked ${h(new Date(report.checkedAt).toLocaleString())}. No class names, assignment titles, tokens, or raw stack traces are shown.</p>`);
}
async function runAccountDiagnostic(studentId){
 openModal('Running account diagnostics',`<div class="diagnostic-loading">${icon('sync','rotate')}<p>Checking the account and its latest bridge evidence…</p></div>`);
 const generation=modalGeneration;
 const report=await api('/api/admin/students/'+encodeURIComponent(studentId)+'/diagnostics',{method:'POST',body:{}});if(modalRequestCurrent(generation))accountDiagnosticReport(report);
}
async function showClubRoster(id){openModal('Club roster','<p>Loading roster…</p>');const generation=modalGeneration;const club=(adminState?.clubs||data.clubs).find(item=>item.id===id),result=await api('/api/clubs/'+encodeURIComponent(id)+'/members');if(!modalRequestCurrent(generation))return;openModal(`${club?.name||'Club'} roster`,result.members.length?`<div class="club-roster">${result.members.map(member=>`<article><div><strong>${h(member.name)}</strong><p>${h(member.status)} · ${h(member.role)}</p></div><div class="form-actions">${member.status==='pending'?`<button class="btn small primary" data-action="club-member-update" data-club="${h(id)}" data-user="${h(member.id)}" data-status="active" data-role="member">Approve</button><button class="btn small" data-action="club-member-update" data-club="${h(id)}" data-user="${h(member.id)}" data-status="declined" data-role="member">Decline</button>`:member.status==='active'?`<button class="btn small" data-action="club-member-update" data-club="${h(id)}" data-user="${h(member.id)}" data-status="active" data-role="${member.role==='leader'?'member':'leader'}">${member.role==='leader'?'Make member':'Make leader'}</button>`:''}</div></article>`).join('')}</div>`:'<p>No one has joined this club yet.</p>');}
async function saveSettings(patch,message='Saved') {await api('/api/settings',{method:'PATCH',body:patch});await refresh();toast(message);}
async function adminMutation(url,options){await api(url,options);adminState=null;await refresh();}
async function download(url,name){const response=await api(url,{raw:true});const blob=await response.blob();const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);}
function confirmDialog(title,message,action){openModal(title,`<p>${h(message)}</p><div class="form-actions"><button class="btn" data-action="close-modal">Cancel</button><button class="btn danger" data-action="${action}">Confirm</button></div>`);}
function switchTab(next,detail=null){
 modalGeneration++;
 clearTimeout(searchTimer);
 profileMenuOpen=false;expandedLunchDate='';assignmentDetail=detail;
 if(next!=='chat')stopChatRefresh();
 const hash='#'+(detail?`planner?${new URLSearchParams({course:detail.course,assignment:detail.id})}`:next);
 if(location.hash!==hash)history.pushState({fromAssignmentList:!!detail&&location.hash==='#planner'},'',hash);
 tab=next;render();window.scrollTo({top:0,behavior:'instant'});
 if(detail)ui.querySelector('.assignment-detail-header h1')?.focus({preventScroll:true});
}
function syncHash(){
 tab=hashTab();
 const query=new URLSearchParams(location.hash.split('?')[1]);
 const id=query.get('assignment'),course=query.get('course');
 assignmentDetail=tab==='planner'&&id&&course?{id,course}:null;
}
syncHash();
function openAssignment(a){
 if(!a)return;
 if(fullAssignmentPage()){switchTab('planner',{id:a.id,course:a.course_id});return;}
 const provider=a.source==='canvas'?'Canvas':'Classroom';
 const completion=offline?'':canToggleLocalCompletion(a)?`<button class="btn" data-action="toggle-assignment" data-course="${h(a.course_id)}" data-id="${h(a.id)}">${icon('check')} ${COMPLETE_ASSIGNMENT_STATES.has(a.state)?'Mark incomplete':'Mark done'}</button>`:a.completion_url?`<a class="btn" href="${h(a.completion_url)}" target="_blank" rel="noopener noreferrer">${icon('check')} Mark done in Classroom</a>`:'';
 openModal(a.title,`<p><strong>${h(a.course_name)}</strong><br>${h(dueText(a))}</p><p class="assignment-description">${assignmentDescription(a.description,'No description provided.')}</p><div class="form-actions">${completion}${offline?'':`<a class="btn primary" href="${h(a.url)}" target="_blank" rel="noopener noreferrer">Open in ${provider} ${icon('external')}</a>`}</div>`);
}
async function showClassmates(courseId){const c=data.courses.find(c=>c.id===courseId);if(!c)return;
 if(!data.settings.discoverable){openModal('Find your classmates',`<p>Matching is off by default. Enabling it lets opted-in students with freshly verified membership in the exact same imported course see your display name. It does not expose your email or your other classes.</p><div class="form-actions"><button class="btn" data-action="close-modal">Not now</button><button class="btn primary" data-action="enable-discovery" ${!data.user.studentVerified?'disabled':''}>Enable matching</button></div>`);return;}
 openModal(c.name,'<p>Checking shared, verified course memberships…</p>');
 const generation=modalGeneration;
 const result=await api('/api/courses/'+encodeURIComponent(courseId)+'/classmates');
 if(!modalRequestCurrent(generation))return;
 openModal(c.name,`<p>${h(result.scope)}</p>${result.members.length?result.members.map(m=>`<div class="member"><span class="avatar">${h(initials(m.name))}</span><strong>${h(m.name)}</strong></div>`).join(''):empty('No matches yet.','Classmates appear after they sign in, sync this course, and opt in. Hidden courses and stale memberships do not appear.','users')}<p class="small-note">This is a list of participating classmates, not the school’s complete roster.</p>`);
}
function stopChatRefresh(){if(chatRefreshTimer){clearInterval(chatRefreshTimer);chatRefreshTimer=null;}}
function chatDayKey(value){return new Date(value).toDateString();}
function chatDayLabel(value){const date=new Date(value),todayDate=new Date(),yesterday=new Date();yesterday.setDate(todayDate.getDate()-1);if(chatDayKey(date)===chatDayKey(todayDate))return 'Today';if(chatDayKey(date)===chatDayKey(yesterday))return 'Yesterday';return date.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'});}
function chatMessagesMarkup(messages){
 if(!messages.length)return `<div class="chat-empty">${icon('chat')}<h3>Start the conversation</h3><p>Ask a question, compare notes, or help someone catch up.</p></div>`;
 let day='';return messages.map(message=>{const nextDay=chatDayKey(message.created_at),divider=nextDay!==day?`<div class="chat-day-divider"><span>${h(chatDayLabel(message.created_at))}</span></div>`:'';day=nextDay;const when=new Date(message.created_at);return `${divider}<article class="chat-message-row ${message.mine?'mine':''}">${message.mine?'':`<span class="chat-avatar" aria-hidden="true">${h(initials(message.author))}</span>`}<div class="chat-bubble"><header><strong>${h(message.mine?'You':message.author)}</strong><time datetime="${h(when.toISOString())}" title="${h(when.toLocaleString())}">${h(when.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}))}</time></header><p>${h(message.body)}</p></div></article>`;}).join('');
}
async function loadCourseChat(courseId,{focus=false,forceBottom=false}={}){
 const thread=ui.querySelector('[data-chat-thread]'),status=ui.querySelector('[data-chat-status]');if(!thread||tab!=='chat'||activeChatCourseId!==courseId)return;
 const nearBottom=thread.scrollHeight-thread.scrollTop-thread.clientHeight<90,previous=thread.dataset.lastMessage||'';
 if(status)status.textContent='Checking for messages…';
 try{
  const result=await api('/api/courses/'+encodeURIComponent(courseId)+'/chat');if(tab!=='chat'||activeChatCourseId!==courseId)return;
  const last=result.messages.at(-1)?.id||'';thread.innerHTML=chatMessagesMarkup(result.messages);thread.dataset.lastMessage=last;
  if(forceBottom||focus||!previous||nearBottom)thread.scrollTop=thread.scrollHeight;
  if(status)status.textContent=`Updated ${new Date().toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}`;
  if(focus)ui.querySelector('#chat-message')?.focus();
 }catch(error){if(status)status.textContent='Could not refresh';throw error;}
}
function renderChat(){
 const courses=visibleCourses().filter(course=>course.chatEnabled);
 if(!courses.some(course=>course.id===activeChatCourseId))activeChatCourseId=courses[0]?.id||'';
 const active=courses.find(course=>course.id===activeChatCourseId);
 const pageHeading=heading('Class chat.','Class chat is deprecated. Your existing conversations are still available.');
 stopChatRefresh();
 if(!active){frame(pageHeading+empty('No class chats yet.','When an administrator approves one of your current classes, its conversation will appear here.','chat'));return;}
 const rail=courses.map(course=>`<button class="chat-course ${course.id===active.id?'active':''}" data-action="select-chat" data-id="${h(course.id)}" aria-pressed="${course.id===active.id}"><span class="chat-course-avatar">${h(initials(course.name))}</span><span><strong>${h(course.name)}</strong><small>${h(course.source==='canvas'?'Canvas':'Classroom')}${course.section?' · '+h(course.section):''}</small></span>${icon('chevron')}</button>`).join('');
 frame(pageHeading+`<section class="chat-workspace"><aside class="chat-rail"><div class="chat-rail-head"><span class="eyebrow">Conversations</span><span class="chip neutral">${courses.length}</span></div><nav aria-label="Approved class chats">${rail}</nav><p>${icon('shield')} Membership is checked every time you read or send.</p></aside><section class="chat-panel" aria-labelledby="active-chat-title"><header class="chat-panel-head"><div class="chat-course-avatar large">${h(initials(active.name))}</div><div><h2 id="active-chat-title">${h(active.name)}</h2><p>Private class chat · ${h(active.source==='canvas'?'Canvas':'Google Classroom')}</p></div><button class="icon-btn border" data-action="refresh-chat" data-id="${h(active.id)}" aria-label="Refresh messages">${icon('sync')}</button></header><div class="chat-thread" data-chat-thread data-last-message="" role="log" aria-live="polite" aria-relevant="additions"><div class="chat-loading">${icon('sync','rotate')} Loading messages…</div></div><form id="course-chat-form" class="chat-composer" data-course="${h(active.id)}"><label class="visually-hidden" for="chat-message">Message ${h(active.name)}</label><textarea id="chat-message" name="body" rows="1" maxlength="1000" required placeholder="Message ${h(active.name)}" autocomplete="off"></textarea><button class="chat-send" type="submit" aria-label="Send message">${icon('arrow')}</button><small>Enter to send · Shift + Enter for a new line</small></form><footer class="chat-panel-foot"><span data-chat-status>Loading…</span><span>Display names only · No email addresses</span></footer></section></section>`);
 void loadCourseChat(active.id,{focus:true,forceBottom:true}).catch(error=>toast(error.message));
 if(!offline)chatRefreshTimer=setInterval(()=>loadCourseChat(active.id).catch(()=>{}),12000);
}
ui.addEventListener('click',async event=>{
 if(profileMenuOpen&&!event.target.closest('.account-menu-wrap')){profileMenuOpen=false;render();return;}
 const el=event.target.closest('button,a[data-action]');if(!el||el.disabled)return;
 try{
  if(el.dataset.tab){if(embedded)return management.navigate(el.dataset.tab);switchTab(el.dataset.tab);return;}
  if(el.dataset.date){if(!safeDate(el.dataset.date))return;selected=el.dataset.date;if(el.hasAttribute('data-open-day'))mode='day';expandedLunchDate='';render();if(el.hasAttribute('data-open-day'))window.scrollTo(0,0);if(el.dataset.lunchHistory)window.scrollTo({top:0,behavior:'smooth'});return;}
  if(el.dataset.lunchSchool){lunchHistorySchool=el.dataset.lunchSchool;lunchHistoryLimit=12;renderLunch();return;}
  if(el.dataset.mode){mode=el.dataset.mode;expandedLunchDate='';render();window.scrollTo(0,0);ui.querySelector(`[data-mode="${mode}"]`)?.focus({preventScroll:true});return;}
  if(el.dataset.filter){filter=el.dataset.filter;render();return;}
  if(el.dataset.adminTab){
   if(adminTab!==el.dataset.adminTab){adminSearch='';studentOffset=0;}
   adminTab=el.dataset.adminTab;
   render();
   // A pinned tab bar stays under the pointer, with the new panel starting just below it.
   const workspace=ui.querySelector('.adminWorkspace');
   if(workspace && workspace.getBoundingClientRect().top<0)workspace.scrollIntoView({block:'start',behavior:'instant'});
   return;
  }
  const action=el.dataset.action,id=el.dataset.id;
  if(!action)return;
  if(action==='native-sign-in'){el.disabled=true;try{await nativeSignIn(id||'');}catch(error){closeModal();throw error;}finally{if(el.isConnected)el.disabled=false;}return;}
  if(action==='link-provider'){
   el.disabled=true;
   try{const {url}=await api('/api/auth/'+encodeURIComponent(id)+'/link',{method:'POST',body:{}});location.assign(url);}
   catch(error){el.disabled=false;throw error;}
   return;
  }
  if(action==='profile-menu'){profileMenuOpen=!profileMenuOpen;render();return;}
  if(action==='start-setup'){setupStarted=true;renderSetupTour(0);return;}
  if(action==='setup-back'){const next=Math.max(0,setupStep-1);await api('/api/settings',{method:'PATCH',body:{setupStage:next===0?'profile':'classes'}});await refresh({quiet:true});renderSetupTour(next);return;}
  if(action==='setup-refresh'){el.disabled=true;await refresh({quiet:true});renderSetupTour(setupStep);toast(data.courses.length?'Classes refreshed.':'The background class sync is still running.');return;}
  if(action==='setup-finish'){await api('/api/automation',{method:'PATCH',body:{prefs:{scheduleConfirmed:true}}});await saveSettings({setupVersion:1,setupStage:'schedule'},'Setup complete. Your schedule is ready.');stopSetupSync();closeModal();return;}
  if(action==='setup-later'){await saveSettings({setupVersion:1,setupStage:'schedule'},'You can connect your classes in Settings.');stopSetupSync();closeModal();return;}
  if(action==='toggle-theme'){profileMenuOpen=false;await saveSettings({theme:document.documentElement.dataset.theme==='dark'?'light':'dark'},'Appearance updated.');return;}
  if(action==='close-modal'){closeModal();return;}
  if(action==='open-search'){openSearch();return;}
  if(action==='search-result'){const result=searchResults[Number(id)];closeModal();result?.open();return;}
  if(action==='demo'){el.disabled=true;await api('/api/demo',{method:'POST',body:{}});await refresh({quiet:true});selected=today();render();return;}
  if(action==='sync'){busy=true;profileMenuOpen=false;render();try{await refresh({quiet:true});toast('Latest saved data loaded.');}finally{busy=false;render();}return;}
  if(action==='refresh-analytics'){el.disabled=true;try{await loadAdminAnalytics();}finally{if(el.isConnected)el.disabled=false;}return;}
  if(action==='refresh-admin'){el.disabled=true;adminState=await api('/api/admin/state');adminLoadedAt=Date.now();renderAdmin();toast('Admin status refreshed.');return;}
   if(action==='open-account-diagnostics'){if(!adminState)adminState=await api('/api/admin/state');accountDiagnosticPicker();return;}
   if(action==='diagnose-student'){el.disabled=true;await runAccountDiagnostic(id);return;}
  if(action==='day-prev'||action==='day-next'){selected=addDays(selected,action==='day-prev'?-1:1);expandedLunchDate='';render();return;}
  if(action==='weekends'){includeWeekends=!includeWeekends;renderToday();if(includeWeekends){const grid=root.querySelector('.week-overview');grid.scrollLeft=grid.scrollWidth;}return;}
  if(action==='earlier'){earlierDate=earlierDate===selected?null:selected;renderToday();return;}
  if(action==='home'){selected=today();mode='day';switchTab('today');return;}
  if(action==='week-prev'||action==='week-next'){selected=addDays(selected,action==='week-prev'?-7:7);expandedLunchDate='';render();return;}
  if(action==='month-prev'||action==='month-next'){selected=shiftMonth(selected,action==='month-prev'?-1:1);expandedLunchDate='';render();return;}
  if(action==='jump-today'){selected=today();if(tab==='today')mode='day';expandedLunchDate='';render();window.scrollTo(0,0);return;}
  if(action==='toggle-lunch-order'){expandedLunchDate=expandedLunchDate===selected?'':selected;render();if(expandedLunchDate)ui.querySelector('#lunch-order-panel')?.scrollIntoView({block:'nearest',behavior:'smooth'});return;}
  if(action==='set-lunch-order'){const days={...(data.settings.lunchOrderDays||{})},order=el.dataset.order||'';if(order)days[selected]=order;else delete days[selected];await saveSettings({lunchOrderDays:days},order?`${order==='eat_then_meet'?'Eat then meet':'Meet then eat'} saved for ${fmt(selected,{month:'short',day:'numeric'})}.`:'Regular lunch order restored for this date.');return;}
  if(action==='all-work'){filter='upcoming';switchTab('planner');return;}
  if(action==='next-school'){
   const date=nextSchoolDate();
   if(!date){toast('No later school day is scheduled this year.');return;}
   selected=date;expandedLunchDate='';render();return;
  }
  if(action==='lunch-history-more'){lunchHistoryLimit+=20;renderLunch();return;}
  if(action==='date-picker'){openModal('Choose a day',`<form id="date-form"><div class="field"><label for="chosen-date">Date</label><input id="chosen-date" name="date" type="date" min="1900-01-01" max="2099-12-31" value="${selected}" required></div><div class="form-actions"><button class="btn primary" type="submit">${tab==='lunch'?'Show menu':'Show schedule'}</button></div></form>`);return;}
  if(action==='new-task'){taskDialog();return;}
  if(action==='edit-task'){const task=data.tasks.find(item=>item.id===id);if(task)taskDialog(task);return;}
  if(action==='toggle-task'){
   const task=data.tasks.find(item=>item.id===id);if(!task)return;
   el.disabled=true;
   try{const result=await api('/api/tasks/'+encodeURIComponent(id),{method:'PATCH',body:{done:!task.done}});updateReminders(result.task);}
   finally{if(el.isConnected)el.disabled=false;}
   return;
  }
  if(action==='delete-task'){
   const task=data.tasks.find(item=>item.id===id);if(!task)return;
   openModal('Delete reminder?',`<p>${h(task.title)}</p><div class="form-actions"><button class="btn" data-action="close-modal">Cancel</button><button class="btn danger" data-action="confirm-delete-task" data-id="${h(id)}">Delete reminder</button></div>`);return;
  }
  if(action==='confirm-delete-task'){
   el.disabled=true;
   try{await api('/api/tasks/'+encodeURIComponent(id),{method:'DELETE'});closeModal();updateReminders(null,id);toast('Reminder deleted.');}
   finally{if(el.isConnected)el.disabled=false;}
   return;
  }
  if(action==='toggle-assignment'){const a=data.assignments.find(x=>x.id===id&&x.course_id===el.dataset.course),done=!COMPLETE_ASSIGNMENT_STATES.has(a.state);await api('/api/assignments/'+encodeURIComponent(a.course_id)+'/'+encodeURIComponent(a.id)+'/completion',{method:'PATCH',body:{done}});if(modal.open)closeModal();await refresh();toast(done?'Assignment marked done.':'Assignment moved back to your list.');return;}
  if(action==='assignment'){openAssignment(visibleAssignments().find(x=>x.id===id&&x.course_id===el.dataset.course));return;}
  if(action==='assignment-back'){if(history.state?.fromAssignmentList)history.back();else{history.replaceState(null,'','#planner');switchTab('planner');}return;}
  if(action==='view-club'){const club=(data.clubs||[]).find(item=>item.id===id);if(club)clubModal(club);return;}
  if(action==='join-club'){await api('/api/clubs/'+encodeURIComponent(id)+'/membership',{method:'POST',body:{}});closeModal();await refresh();toast('Club membership updated.');return;}
  if(action==='leave-club'){await api('/api/clubs/'+encodeURIComponent(id)+'/membership',{method:'DELETE',body:{}});closeModal();await refresh();toast('You left the club.');return;}
  if(action==='club-roster'){await showClubRoster(id);return;}
  if(action==='club-member-update'){await api('/api/clubs/'+encodeURIComponent(el.dataset.club)+'/members/'+encodeURIComponent(el.dataset.user),{method:'PATCH',body:{status:el.dataset.status,role:el.dataset.role}});adminState=null;await refresh({quiet:true});await showClubRoster(el.dataset.club);toast('Roster updated.');return;}
  if(action==='block-details'){const b=el.dataset.block,c=courseForBlock(b);openModal(blockName(b),`<p>Block ${h(b)}${roomFor(b)?' · '+h(roomFor(b)):''}</p>${c?`<p>${h(c.section||'Your mapped course')}</p><button class="btn primary" data-action="classmates" data-id="${h(c.id)}">${icon('users')} See participating classmates</button>`:'<p>Map this block to one of your imported courses in Classes to see participating classmates.</p><button class="btn primary" data-action="go-classes">Map a course</button>'}`);return;}
  if(action==='go-classes'){closeModal();switchTab('classes');return;}
  if(action==='classmates'){await showClassmates(id);return;}
  if(action==='course-chat'){activeChatCourseId=id;switchTab('chat');return;}
  if(action==='select-chat'){activeChatCourseId=id;renderChat();return;}
  if(action==='refresh-chat'){await loadCourseChat(id,{forceBottom:true});return;}
  if(action==='enable-discovery'){await saveSettings({discoverable:true},'Classmate matching enabled. You can hide individual courses.');closeModal();return;}
  if(action==='course-privacy'){const hidden=new Set(data.settings.hiddenCourses||[]);if(hidden.has(id))hidden.delete(id);else hidden.add(id);await saveSettings({hiddenCourses:[...hidden]},hidden.has(id)?'This course is hidden from matching.':'This course is eligible for matching when you opt in.');return;}
  if(action==='course-hide'){await api('/api/courses/'+encodeURIComponent(id)+'/disposition',{method:'PATCH',body:{disposition:'hidden'}});await refresh();toast('Course hidden. Its data is still saved.');return;}
  if(action==='course-show'){const result=await api('/api/courses/'+encodeURIComponent(id)+'/disposition',{method:'PATCH',body:{disposition:'visible'}});if(result.restored&&result.source==='canvas'&&data.canvas?.connected)try{await api('/api/canvas/sync',{method:'POST',body:{}});}catch{}await refresh();toast(result.restored?'Course restored. Run its learning-system sync if it has not appeared yet.':'Course is visible again.');return;}
  if(action==='course-remove'){pendingCourseId=id;confirmDialog('Remove this course from Next Block?','This deletes the local course, its imported assignments, and its block mapping. You stay enrolled in the original learning system. Future syncs will keep it removed until you restore it.','confirm-remove-course');return;}
  if(action==='confirm-remove-course'){await api('/api/courses/'+encodeURIComponent(pendingCourseId)+'/disposition',{method:'PATCH',body:{disposition:'removed'}});pendingCourseId='';closeModal();await refresh();toast('Course removed from Next Block.');return;}
  if(action==='canvas-sync'){el.disabled=true;await api('/api/canvas/sync',{method:'POST',body:{}});await refresh();toast('Canvas is up to date.');return;}
  if(action==='canvas-replace'){openModal('Replace Canvas token',`<p>Paste a new personal access token. The old encrypted token is replaced only after Canvas accepts the new one.</p><form id="canvas-token-form" data-close="true">${canvasTokenField('replacement-canvas')}<div class="form-actions"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">Replace token</button></div></form>`);return;}
  if(action==='canvas-disconnect'){confirmDialog('Disconnect Canvas sync?',`This stops importing coursework. Saved data stays on Next Block.${data.canvas?.signInLinked?' You can still sign in with Canvas.':''}`,'confirm-disconnect-canvas');return;}
  if(action==='confirm-disconnect-canvas'){await api('/api/canvas',{method:'DELETE',body:{}});closeModal();await refresh();toast('Canvas disconnected.');return;}
  if(action==='enable-notifications'){el.disabled=true;await enableNotifications();return;}
  if(action==='disable-notifications'){el.disabled=true;await disableNotifications();return;}
  if(action==='test-notification'){el.disabled=true;const result=await api('/api/notifications/test',{method:'POST',body:{}});toast(result.sent?`Test sent to ${result.sent} ${result.sent===1?'device':'devices'}.`:'No active device received the test.');el.disabled=false;return;}
  if(action==='new-api-token'){openModal('Create an API token',`<form id="api-token-form"><div class="field"><label for="api-token-name">Token name</label><input id="api-token-name" name="name" maxlength="80" required placeholder="My shortcut or integration"></div><div class="field"><label for="api-token-days">Expires after</label><select id="api-token-days" name="expiresInDays"><option value="30">30 days</option><option value="365" selected>1 year</option><option value="3650">10 years</option></select></div>${permissionFields()}<p class="small-note">The token is shown once. Treat it like a password.</p><div class="form-actions"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">Create token</button></div></form>`);return;}
  if(action==='new-oauth-client'){openModal('Register an OAuth app',`<form id="oauth-client-form"><div class="field"><label for="oauth-client-name">App name</label><input id="oauth-client-name" name="name" maxlength="80" required placeholder="My app"></div><div class="field"><label for="oauth-redirects">Redirect URIs, one per line</label><textarea id="oauth-redirects" name="redirectUris" required placeholder="https://your-app.example/oauth/callback"></textarea><p>Use HTTPS, a reverse-domain app scheme, or http://127.0.0.1/oauth2redirect for desktop apps. Desktop apps can choose a free port at sign in.</p></div>${permissionFields()}<p class="small-note">This creates a public client ID. Apps must use authorization code with S256 PKCE. No client secret is issued.</p><div class="form-actions"><button class="btn" type="button" data-action="close-modal">Cancel</button><button class="btn primary" type="submit">Register app</button></div></form>`);return;}
  if(action==='revoke-oauth-client'){await api('/api/developer/oauth-clients/'+encodeURIComponent(id),{method:'DELETE'});await refresh();toast('OAuth app revoked.');return;}
  if(action==='revoke-oauth-grant'){await api('/api/developer/oauth-grants/'+encodeURIComponent(id),{method:'DELETE'});await refresh();toast('App disconnected.');return;}
  if(action==='revoke-api-token'){await api('/api/developer/tokens/'+encodeURIComponent(id),{method:'DELETE'});await refresh();toast('API token revoked.');return;}
  if(action==='copy-api-token'){const value=ui.querySelector('#issued-api-token')?.textContent||'';await navigator.clipboard.writeText(value);toast('API token copied.');return;}
   if(action==='remove-pwa-icon'){await api('/api/pwa/icon',{method:'DELETE',body:{}});await refresh();toast('The stock app icon is back. Reinstall if an existing shortcut does not update.');return;}
   if(action==='install'){
   if(installPrompt){if(embedded)management.consumePrompt();await installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;return;}
   openModal('Install Next Block',`<div class="login-feature">${icon('download')}<div><strong>iPhone or iPad</strong><p>Open this app in Safari, use Share, then Add to Home Screen.</p></div></div><div class="login-feature">${icon('download')}<div><strong>Android</strong><p>Open the browser menu in Chrome and choose Install app or Add to Home screen.</p></div></div><div class="login-feature">${icon('download')}<div><strong>Mac</strong><p>In Safari on macOS Sonoma or later, choose File → Add to Dock. Chrome also supports installation.</p></div></div><div class="login-feature">${icon('download')}<div><strong>Windows</strong><p>Use the install icon in Edge or Chrome’s address bar, or install from the browser’s app menu.</p></div></div><p class="small-note">Remote installations require the server to use HTTPS. This is an installable web app, not an App Store binary.</p>`);return;
  }
  if(action==='export-calendar'){const start=today();await download(`/api/export.ics?start=${start}&end=${addDays(start,90)}`,'nextblock-schedule.ics');toast('The next 90 days were downloaded.');return;}
  if(action==='export-data'){await download('/api/account/export','nextblock-personal-data.json');return;}
  if(action==='logout'){if(!offline){await siteLogout(data.csrf);}else try{
   const sub=await devicePushSubscription().catch(()=>null);
   await serviceWorkerSnapshot('MUTE_PUSH');
   localStorage.setItem('wickcentral-pending-logout',JSON.stringify({endpoint:sub?.endpoint||null}));
  }catch{toast('Go online to finish signing out of this browser.');return;}await clearOffline();data=null;notificationState=null;notificationDeviceEnabled=false;offline=false;timeOffset=0;void updateAppBadge();applyTheme();closeModal();if(management)return await management.signedOut();renderLogin();return;}
  if(action==='reset'){confirmDialog('Reset your preferences?','This resets your app name and icon, block labels, mappings, lunch choice, offline saving, and classmate discovery. It does not delete imported courses or personal tasks.','confirm-reset');return;}
   if(action==='confirm-reset'){await api('/api/settings/reset',{method:'POST',body:{}});await clearOffline();closeModal();await refresh();toast('Preferences reset');return;}
  if(action==='disconnect'){confirmDialog('Disconnect Apps Script?','This removes imported courses and assignments, disables automation, and stops accepting bridge updates. Remove the trigger in Apps Script to stop outgoing requests too.','confirm-disconnect');return;}
  if(action==='confirm-disconnect'){await api('/api/account/disconnect',{method:'POST',body:{}});closeModal();await refresh();toast('Apps Script disconnected.');return;}
  if(action==='delete-account'){openModal('Permanently delete your account',`<p>This deletes your profile, sessions, imported courses and assignments, preferences, and personal tasks from the active database. Operator-managed backups expire separately.</p><form id="delete-account-form"><div class="field"><label for="delete-confirm">Type DELETE to confirm</label><input id="delete-confirm" name="confirm" pattern="DELETE" required autocomplete="off"></div><div class="form-actions"><button class="btn danger" type="submit">Delete my account</button></div></form>`);return;}
  if(action==='reset-schedule-blocks'){for(const input of ui.querySelectorAll('[data-schedule-block]'))input.checked=true;updateScheduleBlockPreview();return;}
  if(action==='remove-exception'){const d=el.dataset.dateValue;openModal('Remove this schedule change?',`<p>${h(d)} will return to the regular calendar rules.</p><div class="form-actions"><button class="btn" data-action="close-modal">Cancel</button><button class="btn danger" data-action="confirm-remove-exception" data-date-value="${d}">Remove change</button></div>`);return;}
  if(action==='confirm-remove-exception'){await adminMutation('/api/admin/exceptions/'+el.dataset.dateValue,{method:'DELETE'});closeModal();toast('Schedule change removed');return;}
  if(action==='view-exception'){const e=data.exceptions[el.dataset.dateValue];openModal(e.label,`<pre>${h(JSON.stringify(e,null,2))}</pre><p class="small-note">Publish another change for this date to replace it.</p>`);return;}
  if(action==='candidate-close'||action==='candidate-ignore'){await adminMutation('/api/admin/candidates/'+id,{method:'POST',body:{action:action==='candidate-close'?'closed':'ignore'}});toast(action==='candidate-close'?'Closure published. Rotation recalculated.':'Event marked informational');return;}
  if(action==='sync-feeds'){el.disabled=true;const r=await api('/api/admin/sync-feeds',{method:'POST',body:{}});adminState=null;await refresh();toast(r.demo?r.message:'Feed refresh finished. Review the source status and imported events.');return;}
  if(action==='backfill-lunches'){el.disabled=true;const r=await api('/api/admin/sync-feeds',{method:'POST',body:{backfill:true}});adminState=null;await refresh();if(r.demo){toast(r.message);return;}const south=r['lunch-south-backfill'],north=r.lunch;toast(south?.error?`Past lunch pull hit an error: ${south.error}`:`Pulled ${south?.count||0} past South menus${north?.count?` and ${north.count} North feed menus`:''}.`);return;}
  if(action==='remove-notice'){await adminMutation('/api/admin/announcements/'+id,{method:'DELETE'});toast('Notice removed');return;}
  if(action==='resolve-bug-report'){await adminMutation('/api/admin/bug-reports/'+encodeURIComponent(id),{method:'PATCH',body:{status:'resolved'}});toast('Bug report resolved.');return;}
  if(action==='toggle-course-chat'){await adminMutation('/api/admin/course-chats/'+encodeURIComponent(id),{method:'PATCH',body:{enabled:el.dataset.enabled!=='true'}});toast(el.dataset.enabled==='true'?'Class chat disabled.':'Class chat enabled.');return;}
  if(action==='new-club'){clubEditor();return;}
  if(action==='edit-club'){clubEditor(adminState.clubs.find(club=>club.id===id));return;}
  if(action==='page-students'){studentOffset=Number(el.dataset.offset);await loadAdminStudents();return;}
  if(action==='manage-student'){const student=studentPage?.students.find(item=>item.id===id);if(student)studentEditor(student);return;}
 }catch(e){toast(e.message);if(el.isConnected)el.disabled=false;}
});
ui.addEventListener('submit',async event=>{
 const form=event.target;if(!(form instanceof HTMLFormElement))return;event.preventDefault();const f=new FormData(form),v=Object.fromEntries(f),submit=form.querySelector('[type=submit]');if(submit)submit.disabled=true;
 try{
  if(form.id==='pwa-form'){const file=f.get('appIcon'),body={appName:v.appName};if(file?.size){[body.icon192,body.icon512]=await Promise.all([pwaIconDataUrl(file,192),pwaIconDataUrl(file,512)]);}await api('/api/pwa',{method:'PUT',body});if(pwaPreviewUrl){URL.revokeObjectURL(pwaPreviewUrl);pwaPreviewUrl='';}await refresh();toast('Your app name and icon are saved. Reinstall if an existing shortcut does not update.');return;}
  if(form.id==='profile-form')await saveSettings(v,'Your profile is saved.');
  if(form.id==='setup-profile-form'){await api('/api/settings',{method:'PATCH',body:{displayName:v.displayName,grade:v.grade,setupStage:'classes'}});await refresh({quiet:true});renderSetupTour(1);toast('Profile saved.');}
  if(form.id==='canvas-token-form'){await api('/api/canvas',{method:'POST',body:{accessToken:v.accessToken}});if(form.dataset.close==='true')closeModal();await refresh();toast('Canvas connected and synced.');}
  if(form.id==='setup-canvas-form'){stopSetupSync();await api('/api/canvas',{method:'POST',body:{accessToken:v.accessToken}});await refresh({quiet:true});renderSetupTour(1);toast('Canvas connected. Its classes are ready to organize.');}
  if(form.id==='course-chat-form'){const courseId=form.dataset.course,composer=form.querySelector('#chat-message');await api('/api/courses/'+encodeURIComponent(courseId)+'/chat',{method:'POST',body:{body:v.body}});form.reset();if(composer)composer.style.height='';await loadCourseChat(courseId,{focus:true,forceBottom:true});}
  if(form.id==='setup-classes-form'){
   const courseBlocks={...(data.settings.courseBlocks||{})},changes=[];
   for(const select of form.querySelectorAll('[data-setup-course]')){const courseId=select.dataset.setupCourse,course=data.courses.find(item=>item.id===courseId);if(['hide','remove'].includes(select.value)){delete courseBlocks[courseId];changes.push(api('/api/courses/'+encodeURIComponent(courseId)+'/disposition',{method:'PATCH',body:{disposition:select.value==='hide'?'hidden':'removed'}}));}else{if(course?.visibility==='hidden')changes.push(api('/api/courses/'+encodeURIComponent(courseId)+'/disposition',{method:'PATCH',body:{disposition:'visible'}}));courseBlocks[courseId]=BLOCKS.includes(select.value)?select.value:'';}}
   await Promise.all(changes);await api('/api/settings',{method:'PATCH',body:{courseBlocks,setupStage:'schedule'}});await refresh({quiet:true});renderSetupTour(2);toast('Class list saved.');
  }
  if(form.id==='blocks-form')await saveSettings({blockNames:Object.fromEntries(BLOCKS.map(b=>[b,v['name-'+b]])),rooms:Object.fromEntries(BLOCKS.map(b=>[b,v['room-'+b]]))},'Block details saved.');
  if(form.id==='date-form'){if(!safeDate(v.date))throw new Error('Choose a date between 1900 and 2099.');selected=v.date;if(tab==='today')mode='day';expandedLunchDate='';closeModal();render();window.scrollTo(0,0);}
  if(form.id==='task-form'){const id=form.dataset.id;const result=await api('/api/tasks'+(id?'/'+encodeURIComponent(id):''),{method:id?'PATCH':'POST',body:{...v,notify:f.has('notify')}});closeModal();updateReminders(result.task);if(!id&&tab!=='reminders')switchTab('reminders');toast(id?'Reminder updated.':'Reminder added.');}
  if(form.id==='api-token-form'){const result=await api('/api/developer/tokens',{method:'POST',body:{name:v.name,scopes:new FormData(form).getAll('scope'),expiresInDays:Number(v.expiresInDays)}});await refresh();openModal('Copy your API token',`<p>Next Block will not show this token again.</p><pre id="issued-api-token" class="api-token-value">${h(result.token)}</pre><div class="form-actions"><button class="btn" data-action="copy-api-token" type="button">Copy token</button><button class="btn primary" data-action="close-modal" type="button">Done</button></div>`);}
  if(form.id==='oauth-client-form'){const result=await api('/api/developer/oauth-clients',{method:'POST',body:{name:v.name,scopes:new FormData(form).getAll('scope'),redirectUris:v.redirectUris.split(/\r?\n/).map(uri=>uri.trim()).filter(Boolean)}});await refresh();openModal('App registered',`<p>Use this public client ID with the authorization code and PKCE flow. The client ID remains visible in Settings.</p><pre class="api-token-value">${h(result.id)}</pre><div class="form-actions"><button class="btn primary" data-action="close-modal" type="button">Done</button></div>`);}
   if(form.id==='delete-account-form'){await api('/api/account',{method:'DELETE',body:v});await clearOffline();closeModal();data=null;if(management)return await management.signedOut();renderLogin();toast('Account deleted.');}
  if(form.id==='year-form'){const c={...data.config,...v,anchorIndex:Number(v.anchorIndex),verified:f.has('verified'),gradeLunchMap:Object.fromEntries(['9','10','11','12'].filter(g=>v['grade-'+g]).map(g=>[g,v['grade-'+g]]))};await adminMutation('/api/admin/config',{method:'PUT',body:c});toast('School year saved.');}
  if(form.id==='exception-form'){
   selected=v.date;
   const e={date:v.date,label:v.label,kind:v.mode==='closed'?'closed':'special',...(v.endDate?{endDate:v.endDate}:{})};
   if(v.mode!=='closed'){
    e.countsForRotation=f.has('countsForRotation');e.instructional=f.has('instructional');
    if(v.rotationIndex!=='')e.rotationIndex=Number(v.rotationIndex);
   if(v.blocks)e.blocks=v.blocks.toUpperCase().split(/[\s,]+/).filter(Boolean);
    if(v.mode==='blocks'){
     const inputs=[...form.querySelectorAll('[data-schedule-block]')];if(!inputs.length)throw new Error('This date has no regular weekday schedule to edit.');
     e.omittedBlocks=inputs.filter(input=>!input.checked).map(input=>input.value);if(!e.omittedBlocks.length)throw new Error('Choose at least one block to skip, or remove this schedule change.');
    }
    if(v.mode==='delay')e.notBefore=v.time;
    if(v.mode==='early')e.dismissal=v.time;
    if(v.mode==='template')e.templateWeekday=Number(v.templateWeekday);
    if(v.mode==='eat_then_meet'||v.mode==='meet_then_eat')e.lunchOrder=v.mode;
    if(v.mode==='custom'){let parsed;try{parsed=JSON.parse(v.slots);}catch{throw new Error('Custom periods must be valid JSON');}if(Array.isArray(parsed))e.slots=parsed;else e.variants=parsed;}
   }
   await adminMutation('/api/admin/exceptions',{method:'POST',body:e});toast('Schedule change published.');
  }
  if(form.id==='notice-form'){await adminMutation('/api/admin/announcements',{method:'POST',body:v});toast('Notice published.');}
  if(form.id==='club-admin-form'){const id=form.dataset.id,body={...v,tags:v.tags.split(',').map(tag=>tag.trim()).filter(Boolean)};await adminMutation(id?'/api/admin/clubs/'+encodeURIComponent(id):'/api/admin/clubs',{method:id?'PATCH':'POST',body});closeModal();toast(id?'Club updated.':'Club created.');}
  if(form.id==='student-policy-form'){await adminMutation('/api/admin/students/'+encodeURIComponent(form.dataset.id),{method:'PATCH',body:v});closeModal();toast('Student access policy updated.');}
  if(form.id==='account-diagnostics-form'){await runAccountDiagnostic(v.studentId);}
  if(form.id==='import-form'){const file=f.get('file');if(!file?.size)throw new Error('Choose an .ics file');if(file.size>2*1024*1024)throw new Error('Use a file smaller than 2 MB');const result=await api('/api/admin/import',{method:'POST',body:{kind:v.kind,ical:await file.text()}});adminState=null;await refresh();toast(`${result.count} entries imported${result.reviewRequired?' for review':''}.`);if(result.warnings.length)openModal('Import warnings',`<p>These events were not silently guessed:</p><p style="white-space:pre-wrap">${h(result.warnings.join('\n\n'))}</p>`);}
 }catch(e){toast(e.message);}finally{if(submit?.isConnected)submit.disabled=false;}
});
ui.addEventListener('change',async event=>{const el=event.target;
 try{
   if(el.id==='task-due'){const notify=el.form.elements.notify;notify.disabled=!el.value;if(!el.value)notify.checked=false;}
   else if(el.id==='pwa-icon'){const file=el.files?.[0];if(!file)return;if(file.type!=='image/png'||file.size>5*1024*1024)throw new Error(file.type!=='image/png'?'Choose a PNG image.':'Use a PNG smaller than 5 MB.');if(pwaPreviewUrl)URL.revokeObjectURL(pwaPreviewUrl);pwaPreviewUrl=URL.createObjectURL(file);ui.querySelector('#pwa-icon-preview').src=pwaPreviewUrl;}
   else if(el.dataset.notificationSetting){const preferences={...notificationState.preferences,[el.dataset.notificationSetting]:el.checked};const result=await api('/api/notifications/preferences',{method:'PATCH',body:preferences});notificationState.preferences=result.preferences;render();toast('Notification preferences saved.');}
  else if(el.dataset.setting==='offlineSchedule'){const consent=el.checked;if(consent)localStorage.setItem('wickcentral-offline-consent','1');else await clearOffline();data.settings.offlineSchedule=consent;if(consent)await persistSnapshot();render();toast(consent?'Your schedule, assignments, and lunch can be viewed offline on this device.':'Offline data removed from this device.');}
  else if(el.dataset.setting==='fullAssignmentPage'){await saveSettings({fullAssignmentPage:el.checked},'Assignment view saved.');}
  else if(el.dataset.setting==='automaticBugReports'){await saveSettings({automaticBugReports:el.checked},el.checked?'Automatic bug reports enabled.':'Automatic browser and Apps Script reports disabled.');}
  else if(el.dataset.setting){await saveSettings({[el.dataset.setting]:el.checked},el.checked?'Classmate matching enabled.':'You are hidden from classmate matching.');}
  if(el.dataset.courseBlock){const id=el.dataset.courseBlock,b=el.value;await saveSettings({courseBlocks:{...data.settings.courseBlocks,[id]:b}},b?`Course mapped to Block ${b}.`:'Course block mapping removed.');}
  if(el.id==='exception-kind'){ui.querySelector('#exception-time-field').hidden=!['delay','early'].includes(el.value);ui.querySelector('#exception-block-field').hidden=el.value!=='blocks';ui.querySelector('#exception-custom-field').hidden=el.value!=='custom';ui.querySelector('#exception-template-field').hidden=el.value!=='template';ui.querySelector('#rotation-controls').hidden=el.value==='closed';}
  if(el.id==='exception-date'){const host=ui.querySelector('#exception-block-field');if(host){host.innerHTML=scheduleBlockEditor(el.value);updateScheduleBlockPreview();}}
  if(el.matches('[data-schedule-block]'))updateScheduleBlockPreview();
 }catch(e){toast(e.message);render();}
});
ui.addEventListener('input',event=>{if(event.target.id==='universal-search'){renderSearchResults(event.target.value);return;}if(['course-search','club-search','admin-search','lunch-history-search'].includes(event.target.id)){const el=event.target,pos=el.selectionStart,expectedTab=el.id==='course-search'?'classes':el.id==='club-search'?'clubs':el.id==='lunch-history-search'?'lunch':'admin';if(el.id==='course-search')courseSearch=el.value;else if(el.id==='club-search')clubSearch=el.value;else if(el.id==='lunch-history-search'){lunchHistorySearch=el.value;lunchHistoryLimit=12;}else{adminSearch=el.value;studentOffset=0;}const expectedAdminTab=adminTab;clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(tab!==expectedTab)return;if(el.id==='admin-search'){if(adminTab!==expectedAdminTab)return;if(adminTab==='students'){void loadAdminStudents();return;}}el.id==='course-search'?renderClasses():el.id==='club-search'?renderClubs():el.id==='lunch-history-search'?renderLunch():renderAdmin();const input=ui.querySelector('#'+el.id);input?.focus();if(input&&pos!==null)try{input.setSelectionRange(pos,pos);}catch{}},180);}if(event.target.id==='chat-message'){event.target.style.height='auto';event.target.style.height=Math.min(event.target.scrollHeight,120)+'px';}});
modal.addEventListener('click',event=>{if(event.target===modal)closeModal();});
modal.addEventListener('cancel',()=>{modalGeneration++;});
modal.addEventListener('close',()=>{stopSetupSync();if(!modal.open||!modal.querySelector('#universal-search')){searchEntries=[];searchResults=[];}});
ui.addEventListener('keydown',event=>{
 if(!embedded&&(event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'&&data&&!modal.open){event.preventDefault();openSearch();return;}
 if(searchKeydown(event))return;
 if(event.target.id==='chat-message'&&event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();event.target.form?.requestSubmit();return;}if(event.key==='Escape'&&expandedLunchDate){expandedLunchDate='';render();return;}if(event.key==='Escape'&&profileMenuOpen){profileMenuOpen=false;render();}});
ui.addEventListener('error',event=>{if(event.target instanceof HTMLImageElement&&event.target.classList.contains('avatar-photo'))event.target.hidden=true;},true);
if(embedded){
 tab=management.section==='classes'?'classes':'settings';
 installPrompt=management.installPrompt;
 if('serviceWorker'in navigator && (['devices','privacy'].includes(management.section)||deviceOfflineConsent())){
  workerReady=navigator.serviceWorker.register('/sw.js?v=68').then(()=>navigator.serviceWorker.ready).then(r=>serviceWorkerRegistration=r).catch(()=>null);
 }
 const storage=event=>{if(event.key==='wickcentral-apps-script-result'&&event.newValue)try{void handleAppsScriptResult(JSON.parse(event.newValue));}catch{}};
 window.addEventListener('storage',storage,{signal:management.signal});
 management.signal.addEventListener('abort',()=>{appsScriptChannel?.close();clearTimeout(searchTimer);if(pwaPreviewUrl)URL.revokeObjectURL(pwaPreviewUrl);},{once:true});
 const config=management.section==='connections'?api('/api/public/config'):null;
 await Promise.all([refresh({quiet:true}),config]).then(([,value])=>{publicConfig=value;});
 if(!management.signal.aborted)render();
 return;
}
window.addEventListener('error',event=>{if(event.error)void reportBrowserBug(event.error);});
window.addEventListener('unhandledrejection',event=>void reportBrowserBug(event.reason));
window.addEventListener('hashchange',()=>{if(location.hash==='#main')return;modalGeneration++;const previousTab=tab,previousDetail=assignmentDetail;syncHash();if(tab!==previousTab||assignmentDetail?.id!==previousDetail?.id||assignmentDetail?.course!==previousDetail?.course)render();});
window.addEventListener('storage',event=>{if(event.key!=='wickcentral-apps-script-result'||!event.newValue)return;try{void handleAppsScriptResult(JSON.parse(event.newValue));}catch{}});
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
window.addEventListener('online',async()=>{try{if(!await honorPendingLogout()){if(data){await refresh();toast('Back online. Your schedule has refreshed.');}}}catch{}});
window.addEventListener('offline',()=>{offline=true;if(data){data.savedAt=Date.now();render();toast('Connection lost. Changes and sync are paused.');}});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>applyTheme());
let lastMinute='';setInterval(()=>{if(offline&&data?.savedAt&&Date.now()-data.savedAt>86400000){void clearOffline();data=null;renderLogin();toast('Your offline data expired. Reconnect to sign in.');return;}
 if(!data||tab!=='today'||modal.open||document.hidden)return;
 const key=today()+':'+Math.floor(schoolMinutes(now()));
 if(key===lastMinute||document.activeElement?.matches('input,select,textarea'))return;
 const old=lastMinute;lastMinute=key;
 if(old&&mode!=='month'){
  const slots=selectedDay().slots;
  const slotKey=min=>{const {current,next}=currentSlot(slots,min);return current?.start+'|'+next?.start;};
  if(old.slice(0,10)!==today()||slotKey(Number(old.slice(11)))!==slotKey(schoolMinutes(now())))renderToday();
  else tick();
 }},10000);
setInterval(()=>{if(data&&!offline&&!modal.open&&!document.activeElement?.matches('input,select,textarea'))refresh({quiet:!['today','lunch','planner'].includes(tab)}).catch(()=>{});},120000);
await start();
}
