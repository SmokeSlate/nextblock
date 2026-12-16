import http from 'node:http';
import {automationRoute,serveFeed,disconnectAutomation} from './automation/routes.mjs';
import {reconcileLocal} from './automation/calendar.mjs';
import {beginAppsScriptPairing,finishAppsScriptPairing,authenticateAppsScriptRequest,pairAppsScriptUser,importAppsScriptCycle,revokeAppsScriptConnection,reportAppsScriptFailure} from './apps-script.mjs';
import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {securityHeaders,cookies,cookie,randomToken,hash,equal,readJson,rateLimiter} from './security.mjs';
import {HttpError,text,date,object,settings as validateSettings,config as validateConfig,exception as validateException} from './validation.mjs';
import {publicUser,getConfig,getExceptions,audit,transaction,defaultSettings,hasSchoolEmailIdentity} from './db.mjs';
import {classmates} from './db.mjs';
import {importFeed,syncFeeds} from './feeds.mjs';
import {scheduleIcal} from './ical.mjs';
import {daySchedule,addDays,schoolDate,guessBlock} from '../public/core/schedule.js';
import {schedulePresentation} from '../public/core/schedule-presentation.js';
import {createCanvasService} from './canvas.mjs';
import {cleanSettings,assignmentViews,courseViews,mergeCourseNames,setAssignmentCompletion,setCourseDisposition} from './academic-store.mjs';
import {adminChatCourses,courseChatFlags,deleteCourseChatMessage,listCourseChat,postCourseChat,setCourseChatApproval} from './course-chat.mjs';
import {defaultDisplayName} from './profile.mjs';
import {createNotificationService} from './notifications.mjs';
import {createNativePush} from './native-push.mjs';
import {lunchView} from './lunch-ai.mjs';
import {permissions} from './scopes.mjs';
import {apiV1Route,authenticateApiToken,issueApiToken,listApiTokens,openApiSpec,revokeApiToken} from './public-api.mjs';
import {authenticateOAuthAccess,authorizationRequest,beginNativeAuthorization,consentPage,exchangeOAuthToken,exchangeWebviewSession,finishAuthorization,finishNativeAuthorization,listOAuthClients,listOAuthGrants,nativeAuthorization,nativeConsentPage,oauthMetadata,pollNativeAuthorization,readOAuthForm,registerOAuthClient,revokeOAuthClient,revokeOAuthGrant,revokeOAuthToken} from './oauth.mjs';
import {beginProviderLogin,completeProviderLogin,loginProviders,PROVIDER_LOGIN_TTL,takeProviderAttempt} from './provider-auth.mjs';
import {appsScriptRuntime} from './apps-script-runtime.mjs';
import {clubDirectory,clubDetail,createClub,updateClub,joinClub,leaveClub,clubRoster,manageClubMember} from './clubs.mjs';
import {studentDirectory,studentDirectoryPage,updateStudentPolicy} from './student-admin.mjs';
import {createDiagnostics,diagnosticRoute} from './diagnostics.mjs';
import {adminConfigurationView} from './admin-configuration.mjs';
import {runAccountDiagnostic} from './account-diagnostics.mjs';
import {appsScriptHealthSummary} from './apps-script-health.mjs';
import {pwaState,pwaManifest,pwaIcon,savePwaCustomization,removePwaIcon} from './pwa.mjs';
import {createAnalytics} from './analytics.mjs';
import {deleteTask,listTasks,saveTask} from './tasks.mjs';
import {nextBlockSite} from './next-block.mjs';
import {releaseFile} from './native-releases.mjs';
import {isGuide,serveGuide} from '../beta/guides.mjs';
const publicDir=fileURLToPath(new URL('../public/',import.meta.url));
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json','.json':'application/json'};
const staticFiles=new Map();
const htmlEscape=value=>String(value).replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
export function createApp(db,env,{worker=null,canvas=null,notifications=null,nativePush=null,diagnostics=null,providerFetch=fetch,releaseDir=path.join(publicDir,'native-releases')}={}){
 const site=env.nextBlock?nextBlockSite(env.origin):null;
 const canvasOps=canvas||createCanvasService(db,env,{fetcher:providerFetch});
 const notificationOps=notifications||createNotificationService(db,env);
 const nativePushOps=nativePush||createNativePush(db,env);
 const diagnosticOps=diagnostics||createDiagnostics(db);
 const analytics=createAnalytics(db,{onError:error=>diagnosticOps.recordServerError(error,{operation:'analytics-flush'})});
 const sessionName=env.secure?'__Host-wickcentral_session':'wickcentral_session';const pairName=env.secure?'__Host-wickcentral_pair':'wickcentral_pair',pairPopupName=env.secure?'__Host-wickcentral_pair_popup':'wickcentral_pair_popup';
 const providerCookie=provider=>(env.secure?'__Host-':'')+'wickcentral_oauth_'+provider;
 const limit=rateLimiter({max:500}),apiLimit=rateLimiter({max:600}),guestLimit=rateLimiter({max:1500}),loginLimit=rateLimiter({max:600}),oauthLimit=rateLimiter({max:1500}),syncLimit=rateLimiter({max:3,window:60000});
 // The tunnel shares an origin socket. Use its coarse budget for ingress and the signed identity for sync frequency.
 const bridgeIngress=rateLimiter({max:4000,window:60000}),bridgeAccount=rateLimiter({max:20,window:60000});
 const json=(res,data,status=200)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));};
 function newSession(res,id){const token=randomToken();db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(token),id,randomToken(),Date.now()+7*86400000);res.setHeader('Set-Cookie',cookie(sessionName,token,{secure:env.secure}));}
 const selectSession=db.prepare(`SELECT s.id session_id,s.csrf session_csrf,s.expires_at session_expiry,u.*,
  c.health_state bridge_health_state,c.last_success bridge_last_success,c.last_seen bridge_last_seen,c.revoked_at bridge_revoked_at
  FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN apps_script_connections c ON c.user_id=u.id
  WHERE s.id=? AND s.expires_at>?`);
 function signedIn(req){
  const token=cookies(req)[sessionName];if(!token)throw new HttpError(401,'Sign in to continue');
  const row=selectSession.get(hash(token),Date.now());if(!row)throw new HttpError(401,'Your session expired. Sign in again.');
  const {session_id,session_csrf,session_expiry,...user}=row;
  if(user.account_status==='suspended')throw new HttpError(403,'This Next Block account is suspended. Contact an administrator.');
  return {session:{id:session_id,user_id:user.id,csrf:session_csrf,expires_at:session_expiry},user};
 }
 function optionalSession(req){try{return signedIn(req);}catch(error){if(error.status===401)return null;throw error;}}
 function redirect(res,location){res.writeHead(302,{Location:location,'Cache-Control':'no-store'});return res.end();}
 function sameOrigin(req){if(req.headers.origin!==env.origin)throw new HttpError(403,'Request origin is not allowed');}
 function csrf(req,s){sameOrigin(req);if(!equal(req.headers['x-csrf-token'],s.csrf))throw new HttpError(403,'Refresh the app before trying again');}
 const server=http.createServer(async(req,res)=>{
 securityHeaders(res,env.secure);
 const requestId=randomUUID(),started=Date.now();let requestPath='unknown',requestUserId='',analyticsChannel='';res.setHeader('X-Request-ID',requestId);
 res.once('finish',()=>{
  const status=res.statusCode,durationMs=Date.now()-started;
  if(analyticsChannel)analytics.record(requestUserId,analyticsChannel,status,durationMs);
  diagnosticOps.log(status>=500?'error':status>=400?'warn':'info',{event:'http_request',requestId,method:req.method||'GET',route:requestPath,status,durationMs});
 });
 try{
  let url;try{url=new URL(req.url,env.origin);}catch{throw new HttpError(400,'Invalid request URL');}
  const pathname=url.pathname,method=req.method||'GET';requestPath=diagnosticRoute(pathname);
  // Keep machine endpoints working for installed apps and subscribed calendars.
  // Only browser pages move. The target origin never comes from the Host header.
  const legacySite=site&&env.origin==='https://nextblock.fyi'&&['wc.smke.gg','wcbapi.smke.gg','beta.nextblock.fyi'].includes(req.headers.host?.toLowerCase());
  if(legacySite&&['GET','HEAD'].includes(method)&&(
   isGuide(pathname)||['/', '/index.html','/manage','/automation.html','/oauth/native/connect','/oauth/authorize'].includes(pathname)||pathname.startsWith('/auth/')
  )){
   res.writeHead(308,{Location:env.origin+pathname+url.search,'Cache-Control':'no-store'});return res.end();
  }
  if(serveGuide(req,res,pathname))return;
  if(pathname.startsWith('/oauth/'))oauthLimit(req.socket.remoteAddress||'unknown');
  if(pathname==='/oauth/token'||pathname==='/oauth/revoke'){
   res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
   if(method==='OPTIONS'){res.statusCode=204;return res.end();}
  }
  if(pathname==='/manifest.webmanifest'||pathname==='/pwa/icon-192.png'||pathname==='/pwa/icon-512.png'){
   if(!['GET','HEAD'].includes(method))throw new HttpError(405,'Method not allowed');let pwaUser=null;
   try{pwaUser=signedIn(req).user;requestUserId=pwaUser.id;}catch(error){if(!(error instanceof HttpError)||![401,403].includes(error.status))throw error;}
   res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Cookie');
   if(pathname==='/manifest.webmanifest'){res.setHeader('Content-Type','application/manifest+json; charset=utf-8');return method==='HEAD'?res.end():res.end(JSON.stringify(pwaManifest(db,pwaUser)));}
   const size=pathname.includes('192')?192:512,custom=pwaUser?pwaIcon(db,pwaUser.id,size):null,payload=custom||await readFile(path.join(publicDir,`icons/icon-${size}.png`));res.setHeader('Content-Type','image/png');return method==='HEAD'?res.end():res.end(payload);
  }
  if(pathname==='/.well-known/oauth-authorization-server'&&method==='GET')return json(res,oauthMetadata(env.origin));
  if(pathname==='/oauth/native/start'&&method==='POST'){
   const form=await readOAuthForm(req),provider=form.get('provider'),browserSession=form.get('browser_session')==='1';
   if(provider&&(!['google','canvas'].includes(provider)||!loginProviders(env)[provider]))throw new HttpError(400,'This sign-in provider is unavailable');
   if(browserSession)sameOrigin(req);
   // Previously installed clients pin the approval URL to the old host.
   const approvalOrigin=legacySite&&!browserSession?'https://wc.smke.gg':env.origin;
   return json(res,beginNativeAuthorization(db,approvalOrigin,form,{provider,browserSession}),201);
  }
  if(pathname==='/oauth/native/poll'&&method==='POST')return json(res,pollNativeAuthorization(db,await readOAuthForm(req)));
  if(pathname==='/oauth/native/session'&&method==='POST'){
   sameOrigin(req);const userId=exchangeWebviewSession(db,await readOAuthForm(req));newSession(res,userId);return json(res,{ok:true});
  }
  if(pathname==='/oauth/native/connect'&&method==='GET'){
   const attempt=nativeAuthorization(db,url.searchParams.get('id'));let principal;
   const provider=url.searchParams.get('provider');
   if(attempt.status==='pending'&&['google','canvas'].includes(provider)&&loginProviders(env)[provider])return redirect(res,`/auth/${provider}/start?return=${encodeURIComponent('/oauth/native/connect?id='+attempt.id)}`);
   try{principal=signedIn(req);}catch(error){if(!(error instanceof HttpError)||error.status!==401)throw error;res.writeHead(302,{Location:'/?oauth_return='+encodeURIComponent(url.pathname+url.search),'Cache-Control':'no-store'});return res.end();}
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
   return res.end(attempt.status==='pending'?nativeConsentPage(attempt,principal.session.csrf,principal.user.name):'<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Next Block connected</title><body style="font:18px system-ui;padding:3rem;background:#15221e;color:#eaf3ed"><h1>Sign-in finished</h1><p>You can return to Next Block.</p></body></html>');
  }
  if(pathname==='/oauth/native/connect'&&method==='POST'){
   const {session,user}=signedIn(req),form=await readOAuthForm(req);
   if(!equal(form.get('csrf'),session.csrf))throw new HttpError(403,'Refresh the consent page and try again');
   const approved=finishNativeAuthorization(db,form.get('id'),user.id,form.get('decision'));
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
   return res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Next Block ${approved?'connected':'cancelled'}</title><body style="font:18px system-ui;padding:3rem;background:#15221e;color:#eaf3ed"><h1>${approved?'Connected':'Cancelled'}</h1><p>You can return to Next Block.</p></body></html>`);
  }
  if(pathname==='/oauth/authorize'&&method==='GET'){
   const request=authorizationRequest(db,url.searchParams);let principal;
   try{principal=signedIn(req);}catch(error){if(!(error instanceof HttpError)||error.status!==401)throw error;res.writeHead(302,{Location:'/?oauth_return='+encodeURIComponent(url.pathname+url.search),'Cache-Control':'no-store'});return res.end();}
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(consentPage(request,principal.session.csrf,principal.user.name));
  }
  if(pathname==='/oauth/authorize'&&method==='POST'){
   // The session CSRF token protects consent when an authentication browser omits Origin.
   const {session,user}=signedIn(req);const form=await readOAuthForm(req);
   if(!equal(form.get('csrf'),session.csrf))throw new HttpError(403,'Refresh the consent page and try again');
   const request=authorizationRequest(db,form),location=finishAuthorization(db,user.id,request,form.get('decision'));
   res.writeHead(303,{Location:location,'Cache-Control':'no-store'});return res.end();
  }
  if(pathname==='/oauth/token'&&method==='POST'){
   const result=exchangeOAuthToken(db,await readOAuthForm(req));return json(res,result,result.error?400:200);
  }
  if(pathname==='/oauth/revoke'&&method==='POST'){revokeOAuthToken(db,await readOAuthForm(req));res.statusCode=200;res.setHeader('Cache-Control','no-store');return res.end();}
  if(pathname==='/api/v1'||pathname.startsWith('/api/v1/')){
   res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');res.setHeader('Access-Control-Allow-Methods','GET, POST, PATCH, DELETE, OPTIONS');res.setHeader('Cross-Origin-Resource-Policy','cross-origin');
   if(method==='OPTIONS'){res.statusCode=204;return res.end();}
   if(pathname==='/api/v1/openapi.json'&&method==='GET')return json(res,openApiSpec(env.origin));
   const principal=typeof req.headers.authorization==='string'&&req.headers.authorization.startsWith('Bearer wc_oat_')?authenticateOAuthAccess(db,req.headers.authorization):authenticateApiToken(db,req.headers.authorization);apiLimit('token:'+principal.tokenId);
   requestUserId=principal.user.id;analyticsChannel='developer';
   if(pathname==='/api/v1/notifications/native/register'&&method==='POST')return json(res,{data:nativePushOps.register(principal.user.id,principal.tokenId,await readJson(req))});
   if(pathname==='/api/v1/notifications/native/unregister'&&method==='POST')return json(res,{data:nativePushOps.unregister(principal.user.id,principal.tokenId,await readJson(req))});
   return await apiV1Route({db,env,req,res,url,json,user:principal.user,scope:principal.scope});
  }
  if(serveFeed(db,env,url,req,res))return;
  if(pathname==='/healthz'){if(method!=='GET')throw new HttpError(405,'Method not allowed');db.prepare('SELECT 1').get();return json(res,{ok:true});}
  const ip=req.socket.remoteAddress||'unknown';if(pathname.startsWith('/bridge/'))bridgeIngress(ip);
  if(pathname.startsWith('/auth/')||pathname==='/api/public/config'||pathname==='/api/demo')guestLimit(ip);
  if(pathname==='/api/public/config'&&method==='GET')return json(res,{schoolName:getConfig(db).schoolName,appsScriptReady:!!(env.appsScriptUrl&&env.appsScriptSecret),canvasReady:!!env.canvasReady,providers:loginProviders(env),demo:env.demo,domains:env.domains});
  const providerRoute=pathname.match(/^\/auth\/(google|canvas)\/(start|callback)$/);
  if(providerRoute&&method==='GET'){
   loginLimit(ip);const [,provider,action]=providerRoute,name=providerCookie(provider);
   if(action==='start'){
    const start=beginProviderLogin(db,env,provider,{returnTo:url.searchParams.get('return')});
    res.setHeader('Set-Cookie',cookie(name,start.browser,{secure:env.secure,maxAge:PROVIDER_LOGIN_TTL}));return redirect(res,start.url);
   }
   const clear=cookie(name,'',{secure:env.secure,maxAge:0});let attempt;
   try{
    attempt=takeProviderAttempt(db,provider,url.searchParams,cookies(req)[name]);
    const sessionId=attempt.session_id?optionalSession(req)?.session.id:null;
    const result=await completeProviderLogin(db,env,attempt,url.searchParams,sessionId,{fetcher:providerFetch});
    if(!attempt.session_id)newSession(res,result.id);
    res.setHeader('Set-Cookie',[res.getHeader('Set-Cookie'),clear].filter(Boolean));
    redirect(res,attempt.return_to);
    if(result.syncCanvas)void Promise.resolve().then(()=>canvasOps.syncNow(result.id,{afterCurrent:true})).catch(()=>{});
    return;
   }catch(error){
    if(attempt)res.setHeader('Set-Cookie',clear);
    const message=error instanceof HttpError?error.message:'Next Block could not finish sign-in. Try again';
    const query=new URLSearchParams({auth_error:message});
    if(attempt?.return_to.startsWith('/oauth/'))query.set('oauth_return',attempt.return_to);
    return redirect(res,'/?'+query+(attempt?.session_id?'#settings':''));
   }
  }
  if(pathname==='/bridge/v1/runtime'&&method==='GET'){
   if(!env.appsScriptSecret)throw new HttpError(503,'The Apps Script bridge is not configured');
   const runtime=appsScriptRuntime(env.appsScriptSecret);res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store','X-WickCentral-Runtime-Version':runtime.version,'X-WickCentral-Runtime-Signature':runtime.signature});return res.end(runtime.source);
  }
   if(pathname==='/auth/apps-script'&&method==='GET'){
    if(env.demo)throw new HttpError(400,'Apps Script is disabled in the fictional demo');loginLimit(ip);const mode=url.searchParams.get('mode')==='sync'?'sync':'pair',separateTab=url.searchParams.get('newtab')==='1'||url.searchParams.get('popup')==='1';
    const principal=optionalSession(req);
    if(principal&&!hasSchoolEmailIdentity(principal.user))return redirect(res,'/?auth_error='+encodeURIComponent('Link Google in Settings before connecting Google Classroom')+'#settings');
    const start=beginAppsScriptPairing(db,env,{mode,userId:principal?.user.id});res.setHeader('Set-Cookie',[cookie(pairName,start.browser,{secure:env.secure,maxAge:600}),cookie(pairPopupName,separateTab?'1':'',{secure:env.secure,maxAge:separateTab?600:0})]);return redirect(res,start.url);
   }
   if(pathname==='/auth/apps-script/status'&&method==='GET'){
    if(env.demo)throw new HttpError(400,'Apps Script is disabled in the fictional demo');loginLimit(ip);
    try{const id=finishAppsScriptPairing(db,{state:url.searchParams.get('state'),browser:cookies(req)[pairName]});newSession(res,id);const sessionCookie=res.getHeader('Set-Cookie');res.setHeader('Set-Cookie',[sessionCookie,cookie(pairName,'',{secure:env.secure,maxAge:0}),cookie(pairPopupName,'',{secure:env.secure,maxAge:0})]);return json(res,{ready:true});}
    catch(error){if(error instanceof HttpError&&error.status===409)return json(res,{ready:false},202);throw error;}
   }
  if(pathname==='/auth/apps-script/callback'&&method==='GET'){
   if(env.demo)throw new HttpError(400,'Apps Script is disabled in the fictional demo');loginLimit(ip);const popup=cookies(req)[pairPopupName]==='1',clearPair=cookie(pairName,'',{secure:env.secure,maxAge:0}),clearPopup=cookie(pairPopupName,'',{secure:env.secure,maxAge:0});
   try{const id=finishAppsScriptPairing(db,{state:url.searchParams.get('state'),browser:cookies(req)[pairName]});newSession(res,id);const sessionCookie=res.getHeader('Set-Cookie');res.setHeader('Set-Cookie',[sessionCookie,clearPair,clearPopup]);if(!popup){res.writeHead(302,{Location:'/', 'Cache-Control':'no-store'});return res.end();}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#254b42"><link rel="stylesheet" href="/style.css?v=65"><title>Google Classroom synced · Next Block</title></head><body><main class="pairing-page" data-pairing-result="success" data-message="Google Classroom sync finished."><section class="pairing-card"><div class="brand"><div class="brand-mark">W</div><div>Next Block<small>Google Classroom sync</small></div></div><span class="eyebrow green">Connected</span><h1>All done.</h1><p>Your classes and assignments are returning to Next Block. This window will close automatically.</p><button class="btn primary wide" type="button" data-close-window hidden>Close this window</button></section></main><script type="module" src="/pairing-complete.js?v=12"></script></body></html>`);}
   catch(e){const message=e.status?e.message:'Apps Script sign-in could not be completed.';res.setHeader('Set-Cookie',[clearPair,clearPopup]);if(!popup){res.writeHead(302,{Location:'/?auth_error='+encodeURIComponent(message),'Cache-Control':'no-store'});return res.end();}res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#254b42"><link rel="stylesheet" href="/style.css?v=65"><title>Google Classroom needs attention · Next Block</title></head><body><main class="pairing-page pairing-error" data-pairing-result="error" data-message="${htmlEscape(message)}"><section class="pairing-card"><div class="brand"><div class="brand-mark">W</div><div>Next Block<small>Google Classroom sync</small></div></div><span class="eyebrow">Sync stopped</span><h1>Google Classroom could not connect.</h1><p>${htmlEscape(message)}</p><button class="btn primary wide" type="button" data-close-window>Close this window</button></section></main><script type="module" src="/pairing-complete.js?v=12"></script></body></html>`);}
  }
  if(pathname==='/bridge/v1/pair'&&method==='POST'){const payload=await authenticateAppsScriptRequest(db,env,req,'pair',{limit:bridgeAccount});return json(res,pairAppsScriptUser(db,env,payload));}
  if(pathname==='/bridge/v1/cycle'&&method==='POST'){const payload=await authenticateAppsScriptRequest(db,env,req,'cycle',{limit:bridgeAccount}),result=await importAppsScriptCycle(db,env,payload);diagnosticOps.resolveBridgeHealth?.(result.userId);worker?.request(result.userId);const {userId,...body}=result;return json(res,body);}
  if(pathname==='/bridge/v1/report'&&method==='POST'){const payload=await authenticateAppsScriptRequest(db,env,req,'report',{limit:bridgeAccount});return json(res,reportAppsScriptFailure(db,env,payload,diagnosticOps));}
  if(pathname==='/api/demo'&&method==='POST'){
   if(!env.demo)throw new HttpError(404,'Not found');sameOrigin(req);loginLimit(ip);newSession(res,'demo-user');return json(res,{ok:true});
  }
  if(pathname.startsWith('/api/')){
   const {session,user}=signedIn(req);requestUserId=user.id;limit('user:'+user.id);const profile=publicUser(user,env);
   analyticsChannel='web';
   const siteApi=site&&pathname.startsWith('/api/site/v1/');
   // A second tab can replace the cookie in the middle of a paged dashboard load.
   if(siteApi && (['GET','HEAD'].includes(method)||req.headers['x-csrf-token']) &&
      !equal(req.headers['x-csrf-token'],session.csrf))throw new HttpError(401,'School session changed');
   if(!['GET','HEAD'].includes(method))csrf(req,session);
   if(site&&pathname==='/api/site/session'&&method==='GET')return json(res,{csrf:session.csrf, user:profile});
   if(siteApi){
    url.pathname=pathname.replace('/api/site/v1/','/api/v1/');
    return await apiV1Route({db,env,req,res,url,json,user,scope:'api'});
   }
   const linkProvider=pathname.match(/^\/api\/auth\/(google|canvas)\/link$/);
   if(linkProvider&&method==='POST'){
    const provider=linkProvider[1];
    if(provider==='google'&&hasSchoolEmailIdentity(user))throw new HttpError(409,'This Next Block account already has a Google identity');
    const start=beginProviderLogin(db,env,provider,{sessionId:session.id});
    res.setHeader('Set-Cookie',cookie(providerCookie(provider),start.browser,{secure:env.secure,maxAge:PROVIDER_LOGIN_TTL}));
    return json(res,{url:start.url});
   }
   if(pathname.startsWith('/api/automation')&&await automationRoute({db,env,req,res,url,user,session,json,worker}))return;
   if(pathname==='/api/notifications'&&method==='GET')return json(res,notificationOps.view(user.id));
   if(pathname==='/api/notifications/device'&&method==='POST'){
    const {endpoint}=object(await readJson(req));
    return json(res,{enabled:notificationOps.hasDevice(user.id,text(endpoint,2048))});
   }
   if(pathname==='/api/notifications/subscriptions'&&method==='POST')return json(res,await notificationOps.subscribe(user.id,object(await readJson(req))),201);
   if(pathname==='/api/notifications/subscriptions'&&method==='DELETE'){const body=object(await readJson(req));return json(res,notificationOps.unsubscribe(user.id,text(body.endpoint,2048)));}
   if(pathname==='/api/notifications/preferences'&&method==='PATCH')return json(res,{preferences:notificationOps.updatePreferences(user.id,object(await readJson(req)))});
   if(pathname==='/api/notifications/test'&&method==='POST'){await readJson(req);return json(res,await notificationOps.sendTest(user.id));}
   if(pathname==='/api/diagnostics/client-error'&&method==='POST'){
    const preferences=JSON.parse(user.settings);if(preferences.automaticBugReports===false)return json(res,{reported:false,disabled:true});
    const body=object(await readJson(req));return json(res,{reported:true,id:diagnosticOps.recordClientError(user.id,body,{requestId})},201);
   }
   if(pathname.startsWith('/api/admin/')&&!profile.admin)throw new HttpError(403,'Administrator access required');
   if(pathname==='/api/pwa'&&method==='PUT')return json(res,{ok:true,pwa:savePwaCustomization(db,user,await readJson(req,3_000_000))});
   if(pathname==='/api/pwa/icon'&&method==='DELETE')return json(res,{ok:true,pwa:removePwaIcon(db,user)});
   if(pathname==='/api/bootstrap'&&method==='GET'){
    const learning=courseViews(db,user.id),chat=courseChatFlags(db,user.id),courses=learning.courses.map(c=>({...c,suggestedBlock:guessBlock(c),chatEnabled:chat.get(c.id)||false}));
    const canvasView=canvasOps.view(user.id);if(!profile.admin)delete canvasView.origin;
    canvasView.oauth=loginProviders(env).canvas;
    if(canvasView.oauth){
     canvasView.signInLinked=!!db.prepare('SELECT 1 FROM canvas_identities WHERE origin=? AND user_id=?').get(env.canvasOrigin,user.id);
    }
    return json(res,{user:profile,googleLinkAvailable:loginProviders(env).google&&!hasSchoolEmailIdentity(user),csrf:session.csrf,settings:JSON.parse(user.settings),pwa:pwaState(db,user),config:getConfig(db),exceptions:getExceptions(db),courses,apiScopes:permissions,apiTokens:listApiTokens(db,user.id),oauthClients:listOAuthClients(db,user.id),oauthGrants:listOAuthGrants(db,user.id),
     assignments:assignmentViews(db,user.id),removedCourses:learning.removed,canvas:canvasView,
     tasks:listTasks(db,user.id),
     clubs:clubDirectory(db,user.id),lunch:lunchView(db),announcements:db.prepare('SELECT * FROM announcements ORDER BY start_date DESC').all(),feedStatus:db.prepare('SELECT kind,last_attempt,last_success,error FROM feed_status').all(),demo:env.demo,beta:!!env.beta,serverNow:env.demo?'2026-09-08T13:47:00.000Z':new Date().toISOString()});
   }
   if(pathname==='/api/settings'&&method==='PATCH'){
    const body=validateSettings(await readJson(req));const before=JSON.parse(db.prepare('SELECT settings FROM users WHERE id=?').get(user.id).settings);
    mergeCourseNames(db,user.id,before,body);
    if(body.courseBlocks){const own=new Set(db.prepare('SELECT id FROM courses WHERE user_id=?').all(user.id).map(x=>x.id));if(Object.keys(body.courseBlocks).some(x=>!own.has(x)))throw new HttpError(403,'Only your imported courses can be mapped');}
    const {displayName,...rest}=body;const next={...before,...rest};
    if(next.discoverable&&!profile.studentVerified)throw new HttpError(403,'Verify your student enrollment before enabling classmate matching');
    if(displayName!==undefined)db.prepare('UPDATE users SET settings=?,name=?,display_name_customized=1 WHERE id=?').run(JSON.stringify(next),displayName,user.id);else db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(next),user.id);
    return json(res,{ok:true,settings:next});
   }
   if(pathname==='/api/settings/reset'&&method==='POST'){
    transaction(db,()=>{db.prepare('UPDATE users SET settings=?,name=?,display_name_customized=0 WHERE id=?').run(JSON.stringify(defaultSettings()),defaultDisplayName(user.google_name,user.email),user.id);db.prepare('DELETE FROM user_pwa_icons WHERE user_id=?').run(user.id);});return json(res,{ok:true});
   }
   if(pathname==='/api/developer/tokens'&&method==='POST'){const created=issueApiToken(db,user.id,object(await readJson(req)));audit(db,user.id,'api-token.create',created.record.name);return json(res,created,201);}
   const apiTokenMatch=pathname.match(/^\/api\/developer\/tokens\/([^/]+)$/);
   if(apiTokenMatch&&method==='DELETE'){const result=revokeApiToken(db,user.id,decodeURIComponent(apiTokenMatch[1]));audit(db,user.id,'api-token.revoke',apiTokenMatch[1]);return json(res,result);}
   if(pathname==='/api/developer/oauth-clients'&&method==='POST'){const created=registerOAuthClient(db,user.id,await readJson(req));audit(db,user.id,'oauth-client.create',created.name);return json(res,created,201);}
   const oauthClientMatch=pathname.match(/^\/api\/developer\/oauth-clients\/([^/]+)$/);
   if(oauthClientMatch&&method==='DELETE'){const result=revokeOAuthClient(db,user.id,decodeURIComponent(oauthClientMatch[1]));audit(db,user.id,'oauth-client.revoke',oauthClientMatch[1]);return json(res,result);}
   const oauthGrantMatch=pathname.match(/^\/api\/developer\/oauth-grants\/([^/]+)$/);
   if(oauthGrantMatch&&method==='DELETE'){const result=revokeOAuthGrant(db,user.id,decodeURIComponent(oauthGrantMatch[1]));audit(db,user.id,'oauth-grant.revoke',oauthGrantMatch[1]);return json(res,result);}
   if(pathname==='/api/sync'&&method==='POST'){
    syncLimit(user.id);if(env.demo)return json(res,{courses:7,assignments:3,warnings:[],demo:true});
    return json(res,{queued:false,appsScript:true,message:'Open Apps Script to refresh Google data now.'});
   }
   if(['/api/canvas','/api/admin/canvas'].includes(pathname)&&method==='POST'){syncLimit('canvas:'+user.id);const body=object(await readJson(req));return json(res,await canvasOps.connect(user.id,{accessToken:body.accessToken}));}
   if(['/api/canvas/sync','/api/admin/canvas/sync'].includes(pathname)&&method==='POST'){syncLimit('canvas:'+user.id);return json(res,await canvasOps.syncNow(user.id));}
   if(['/api/canvas','/api/admin/canvas'].includes(pathname)&&method==='DELETE')return json(res,canvasOps.disconnect(user.id));
   const dispositionMatch=pathname.match(/^\/api\/courses\/([^/]+)\/disposition$/);
   if(dispositionMatch&&method==='PATCH'){const id=decodeURIComponent(dispositionMatch[1]),body=object(await readJson(req)),result=setCourseDisposition(db,user.id,id,body.disposition);try{reconcileLocal(db,env,user.id);}catch{}return json(res,result);}
   const memberMatch=pathname.match(/^\/api\/courses\/([^/]+)\/classmates$/);
   if(memberMatch&&method==='GET'){
    const id=decodeURIComponent(memberMatch[1]);if(!db.prepare('SELECT id FROM courses WHERE user_id=? AND id=?').get(user.id,id))throw new HttpError(404,'Course not found');
    if(!profile.studentVerified)throw new HttpError(403,'Student verification expired. Sync a connected learning system to refresh it.');
    return json(res,{members:classmates(db,user,id,env),scope:'Only students using this app who opted in and have fresh, verified membership in this exact imported course.'});
   }
   const chatMatch=pathname.match(/^\/api\/courses\/([^/]+)\/chat$/);
   if(chatMatch&&method==='GET')return json(res,listCourseChat(db,env,user,decodeURIComponent(chatMatch[1])));
   if(chatMatch&&method==='POST'){const body=object(await readJson(req));return json(res,{message:postCourseChat(db,env,user,decodeURIComponent(chatMatch[1]),body.body)},201);}
   const completionMatch=pathname.match(/^\/api\/assignments\/([^/]+)\/([^/]+)\/completion$/);
   if(completionMatch&&method==='PATCH'){const body=object(await readJson(req));return json(res,setAssignmentCompletion(db,user.id,decodeURIComponent(completionMatch[1]),decodeURIComponent(completionMatch[2]),body.done));}
   const clubMatch=pathname.match(/^\/api\/clubs\/([^/]+)$/);
   if(pathname==='/api/clubs'&&method==='GET')return json(res,{clubs:clubDirectory(db,user.id)});
   if(clubMatch&&method==='GET')return json(res,{club:clubDetail(db,user.id,decodeURIComponent(clubMatch[1]))});
   const clubMembershipMatch=pathname.match(/^\/api\/clubs\/([^/]+)\/membership$/);
   if(clubMembershipMatch&&method==='POST')return json(res,joinClub(db,user.id,decodeURIComponent(clubMembershipMatch[1])),201);
   if(clubMembershipMatch&&method==='DELETE')return json(res,leaveClub(db,user.id,decodeURIComponent(clubMembershipMatch[1])));
   const clubRosterMatch=pathname.match(/^\/api\/clubs\/([^/]+)\/members$/);
   if(clubRosterMatch&&method==='GET')return json(res,{members:clubRoster(db,user.id,decodeURIComponent(clubRosterMatch[1]),{admin:profile.admin})});
   const clubMemberMatch=pathname.match(/^\/api\/clubs\/([^/]+)\/members\/([^/]+)$/);
   if(clubMemberMatch&&method==='PATCH'){const body=object(await readJson(req)),result=manageClubMember(db,user.id,decodeURIComponent(clubMemberMatch[1]),decodeURIComponent(clubMemberMatch[2]),body,{admin:profile.admin});audit(db,user.id,'club.member',`${clubMemberMatch[1]}: ${clubMemberMatch[2]}`);return json(res,result);}
   if(pathname==='/api/tasks'&&method==='POST'){
    const task=saveTask(db,user.id,await readJson(req));return json(res,{id:task.id,task},201);
   }
   const taskMatch=pathname.match(/^\/api\/tasks\/([^/]+)$/);
   if(taskMatch&&['PATCH','DELETE'].includes(method)){
    const id=taskMatch[1];
    if(method==='PATCH')return json(res,{ok:true,task:saveTask(db,user.id,await readJson(req),id)});
    deleteTask(db,user.id,id);
    return json(res,{ok:true});
   }
   if(pathname==='/api/schedule'&&method==='GET'){
    const start=date(url.searchParams.get('date')||schoolDate());const days=Number(url.searchParams.get('days')||1);if(!Number.isInteger(days)||days<1||days>90)throw new HttpError(400,'Request 1–90 days');const c=getConfig(db),e=getExceptions(db),s=JSON.parse(user.settings);
    const presentation=schedulePresentation(s,courseViews(db,user.id).courses);return json(res,{days:Array.from({length:days},(_,i)=>{const day=daySchedule(addDays(start,i),c,e,s);return {...day,slots:presentation.displaySlots(day.slots)};} )});
   }
   if(pathname==='/api/export.ics'&&method==='GET'){
    const start=date(url.searchParams.get('start')||schoolDate()),end=date(url.searchParams.get('end')||addDays(start,30));
    const learning=courseViews(db,user.id),preferences=schedulePresentation(JSON.parse(user.settings),learning.courses).calendarSettings();
    const output=scheduleIcal({start,end,config:getConfig(db),exceptions:getExceptions(db),settings:preferences,userId:hash(user.id).slice(0,16)});
    res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="nextblock-schedule.ics"','Cache-Control':'no-store'});return res.end(output);
   }
   if(pathname==='/api/account/export'&&method==='GET'){
    const info={user:{name:user.name,email:user.email},settings:JSON.parse(user.settings),courses:db.prepare('SELECT id,name,section,room,url,source FROM courses WHERE user_id=?').all(user.id),assignments:db.prepare(`SELECT a.course_id,a.id,a.title,a.description,a.due_at,a.url,a.state,a.late,e.estimate_minutes
     FROM assignments a LEFT JOIN assignment_estimates e ON e.user_id=a.user_id AND e.course_id=a.course_id AND e.assignment_id=a.id
     WHERE a.user_id=?`).all(user.id),removedCourses:courseViews(db,user.id).removed,tasks:listTasks(db,user.id),clubMemberships:db.prepare('SELECT c.name,m.role,m.status,m.joined_at FROM club_memberships m JOIN clubs c ON c.id=m.club_id WHERE m.user_id=?').all(user.id)};
    res.setHeader('Content-Disposition','attachment; filename="nextblock-personal-data.json"');return json(res,info);
   }
   if(pathname==='/api/logout'&&method==='POST'){
    db.prepare('DELETE FROM sessions WHERE id=?').run(session.id);res.setHeader('Set-Cookie',cookie(sessionName,'',{secure:env.secure,maxAge:0}));return json(res,{ok:true});
   }
   if(pathname==='/api/account/disconnect'&&method==='POST'){
    disconnectAutomation(db,env,user.id);
    transaction(db,()=>{db.prepare('UPDATE users SET tokens=NULL WHERE id=?').run(user.id);db.prepare("DELETE FROM courses WHERE user_id=? AND source='classroom'").run(user.id);cleanSettings(db,user.id);db.prepare("UPDATE users SET verified_at=CASE WHEN EXISTS(SELECT 1 FROM courses WHERE user_id=?) THEN ? ELSE NULL END WHERE id=?").run(user.id,Date.now(),user.id);});
    if(!env.demo)revokeAppsScriptConnection(db,user.id);return json(res,{ok:true,revoked:true});
   }
   if(pathname==='/api/account'&&method==='DELETE'){
    if(env.demo)throw new HttpError(400,'The fictional demo account cannot be deleted. Real accounts support permanent deletion.');
    const b=object(await readJson(req));if(b.confirm!=='DELETE')throw new HttpError(400,'Type DELETE to confirm');
    db.prepare('DELETE FROM users WHERE id=?').run(user.id);res.setHeader('Set-Cookie',cookie(sessionName,'',{secure:env.secure,maxAge:0}));
    return json(res,{ok:true,revoked:true});
   }
   if(pathname==='/api/admin/analytics'&&method==='GET')return json(res,analytics.view());
   if(pathname==='/api/admin/state'&&method==='GET')return json(res,{config:getConfig(db),exceptions:getExceptions(db),configuration:adminConfigurationView(env),bridgeHealth:appsScriptHealthSummary(db),chatCourses:adminChatCourses(db),clubs:clubDirectory(db,user.id,{admin:true}),students:studentDirectory(db,env),bugReports:diagnosticOps.list(),lunchAi:db.prepare('SELECT school,month,updated_at,error,failure_count,next_attempt_at,formatted IS NOT NULL formatted FROM lunch_ai_months ORDER BY school,month').all(),candidates:db.prepare("SELECT * FROM feed_candidates WHERE status='pending' ORDER BY start_date").all(),announcements:db.prepare('SELECT * FROM announcements ORDER BY start_date DESC').all(),audit:db.prepare('SELECT action,detail,created_at FROM audit ORDER BY created_at DESC LIMIT 50').all(),feedStatus:db.prepare('SELECT * FROM feed_status').all()});
   const bugReportMatch=pathname.match(/^\/api\/admin\/bug-reports\/([^/]+)$/);
   if(bugReportMatch&&method==='PATCH'){const body=object(await readJson(req));if(body.status!=='resolved')throw new HttpError(400,'Bug report status must be resolved');const result=diagnosticOps.resolve(decodeURIComponent(bugReportMatch[1]),user.id);if(!result.resolved)throw new HttpError(404,'Open bug report not found');audit(db,user.id,'bug-report.resolve',bugReportMatch[1]);return json(res,result);}
   if(pathname==='/api/admin/clubs'&&method==='POST'){const club=createClub(db,user.id,await readJson(req));audit(db,user.id,'club.create',club.name);return json(res,{club},201);}
   const adminClubMatch=pathname.match(/^\/api\/admin\/clubs\/([^/]+)$/);
   if(adminClubMatch&&method==='PATCH'){const club=updateClub(db,user.id,decodeURIComponent(adminClubMatch[1]),await readJson(req),{admin:true});audit(db,user.id,'club.update',club.name);return json(res,{club});}
   if(pathname==='/api/admin/students'&&method==='GET'){
    const {searchParams}=url;
    return json(res,studentDirectoryPage(db,env,{search:searchParams.get('search'),limit:Number(searchParams.get('limit')??100),offset:Number(searchParams.get('offset')??0)}));
   }
   const studentPolicyMatch=pathname.match(/^\/api\/admin\/students\/([^/]+)$/);
   if(studentPolicyMatch&&method==='PATCH'){const student=updateStudentPolicy(db,env,user.id,decodeURIComponent(studentPolicyMatch[1]),await readJson(req));audit(db,user.id,'student.policy',`${student.email}: ${student.status}, ${student.verificationOverride}`);return json(res,{student});}
   const studentDiagnosticMatch=pathname.match(/^\/api\/admin\/students\/([^/]+)\/diagnostics$/);
   if(studentDiagnosticMatch&&method==='POST'){await readJson(req);const targetId=decodeURIComponent(studentDiagnosticMatch[1]),result=runAccountDiagnostic(db,env,targetId,{bridgeReports:diagnosticOps.forActor(targetId,{source:'apps-script'})});audit(db,user.id,'student.diagnostics',targetId);return json(res,result);}
   const chatApprovalMatch=pathname.match(/^\/api\/admin\/course-chats\/([^/]+)$/);
   if(chatApprovalMatch&&method==='PATCH'){const body=object(await readJson(req)),result=setCourseChatApproval(db,user.id,decodeURIComponent(chatApprovalMatch[1]),body.enabled);audit(db,user.id,'course-chat.approval',`${chatApprovalMatch[1]}: ${body.enabled?'enabled':'disabled'}`);return json(res,result);}
   const chatMessageMatch=pathname.match(/^\/api\/admin\/course-chat-messages\/([^/]+)$/);
   if(chatMessageMatch&&method==='DELETE'){const result=deleteCourseChatMessage(db,decodeURIComponent(chatMessageMatch[1]));audit(db,user.id,'course-chat.moderation',chatMessageMatch[1]);return json(res,result);}
   if(pathname==='/api/admin/config'&&method==='PUT'){
    const c=validateConfig(await readJson(req));db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(c));audit(db,user.id,'calendar.config',c.startDate+' to '+c.endDate);return json(res,{ok:true});
   }
   if(pathname==='/api/admin/exceptions'&&method==='POST'){
    const b=await readJson(req);const e=validateException(b),last=b.endDate?date(b.endDate):e.date;
    if(last<e.date||Date.parse(last)-Date.parse(e.date)>120*86400000)throw new HttpError(400,'Use a range of at most 120 days');
    const c=getConfig(db);if(e.date<c.startDate||last>c.endDate)throw new HttpError(400,'Exception dates must fall within the configured school year');
    transaction(db,()=>{for(let d=e.date;d<=last;d=addDays(d,1)){db.prepare('INSERT OR REPLACE INTO exceptions VALUES(?,?,?)').run(d,JSON.stringify({...e,date:d}),Date.now());}audit(db,user.id,'calendar.exception',e.date+' to '+last+': '+e.label);});return json(res,{ok:true});
   }
   const exceptionMatch=pathname.match(/^\/api\/admin\/exceptions\/(\d{4}-\d{2}-\d{2})$/);
   if(exceptionMatch&&method==='DELETE'){db.prepare('DELETE FROM exceptions WHERE date=?').run(exceptionMatch[1]);audit(db,user.id,'calendar.remove',exceptionMatch[1]);return json(res,{ok:true});}
   if(pathname==='/api/admin/import'&&method==='POST'){
    const b=object(await readJson(req,2200000));const result=importFeed(db,b.kind,b.ical);audit(db,user.id,'calendar.import',String(b.kind));return json(res,result);
   }
   if(pathname==='/api/admin/sync-feeds'&&method==='POST'){
    if(env.demo)return json(res,{demo:true,message:'The fictional demo does not request live school feeds.'});
    syncLimit('feeds');const body=(req.headers['content-type']||'').startsWith('application/json')?object(await readJson(req)):{};const backfill=!!body.backfill;const result=await syncFeeds(db,env,{force:true,backfill});audit(db,user.id,backfill?'calendar.backfill-lunch':'calendar.sync');return json(res,result);
   }
   const candidateMatch=pathname.match(/^\/api\/admin\/candidates\/([a-f0-9]{64})$/);
   if(candidateMatch&&method==='POST'){
    const candidate=db.prepare('SELECT * FROM feed_candidates WHERE id=?').get(candidateMatch[1]);if(!candidate)throw new HttpError(404,'Calendar proposal not found');const b=object(await readJson(req));
    if(!['ignore','closed'].includes(b.action))throw new HttpError(400,'Choose ignore or closed');
    transaction(db,()=>{if(b.action==='closed'){
     const c=getConfig(db);for(let d=candidate.start_date;d<candidate.end_date;d=addDays(d,1)){if(d<c.startDate||d>c.endDate)continue;const e={date:d,kind:'closed',label:candidate.title};db.prepare('INSERT OR REPLACE INTO exceptions VALUES(?,?,?)').run(d,JSON.stringify(e),Date.now());}
    }db.prepare('UPDATE feed_candidates SET status=? WHERE id=?').run(b.action==='closed'?'approved':'ignored',candidate.id);audit(db,user.id,'calendar.review',b.action+': '+candidate.title);});return json(res,{ok:true});
   }
   if(pathname==='/api/admin/announcements'&&method==='POST'){
    const b=object(await readJson(req)),start=date(b.start_date),end=date(b.end_date);if(end<start)throw new HttpError(400,'End date must follow start date');if(!['info','warning','urgent'].includes(b.severity))throw new HttpError(400,'Invalid severity');
    const id=randomUUID();db.prepare('INSERT INTO announcements VALUES(?,?,?,?,?,?)').run(id,text(b.title,120),text(b.body,2000),start,end,b.severity);audit(db,user.id,'announcement.create',b.title);return json(res,{id},201);
   }
   const noticeMatch=pathname.match(/^\/api\/admin\/announcements\/([^/]+)$/);
   if(noticeMatch&&method==='DELETE'){db.prepare('DELETE FROM announcements WHERE id=?').run(noticeMatch[1]);audit(db,user.id,'announcement.remove');return json(res,{ok:true});}
   throw new HttpError(404,'API route not found');
  }
  if(!['GET','HEAD'].includes(method))throw new HttpError(405,'Method not allowed');
  if(pathname.startsWith('/native-releases/')){
   const name=pathname.slice('/native-releases/'.length);
   if(name!=='stable.json'&&!/^wickcentral-(windows|macos|android)-\d+\.\d+\.\d+-\d+-[a-f0-9]{12}\.(exe|pkg|apk)$/.test(name))throw new HttpError(404,'Not found');
   const target=path.join(releaseDir,releaseFile(name,req.headers.host)),info=await stat(target).catch(()=>null);
   if(!info?.isFile())throw new HttpError(404,'Not found');
   res.setHeader('Content-Type',name.endsWith('.json')?'application/json; charset=utf-8':'application/octet-stream');
   res.setHeader('Cache-Control',name==='stable.json'?'no-store':'public, max-age=31536000, immutable');
   res.setHeader('Content-Length',info.size);
   if(method==='HEAD')return res.end();
   createReadStream(target).on('error',()=>res.destroy()).pipe(res);return;
  }
  if(site&&site(req,res,pathname))return;
  const requested=pathname==='/'?'index.html':decodeURIComponent(pathname.slice(1));
  const target=path.resolve(publicDir,requested);if(!target.startsWith(publicDir)||requested.split('/').some(p=>p.startsWith('.')))throw new HttpError(404,'Not found');
  let payload=staticFiles.get(target);if(!payload){const info=await stat(target).catch(()=>null);if(!info?.isFile())throw new HttpError(404,'Not found');payload=await readFile(target);staticFiles.set(target,payload);}
  res.setHeader('Content-Type',MIME[path.extname(target)]||'application/octet-stream');res.setHeader('Cache-Control',requested==='sw.js'||requested.endsWith('.html')?'no-cache':'public, max-age=3600');
  if(method==='HEAD')return res.end();res.end(payload);
 }catch(e){if(res.headersSent){res.end();return;}const status=e instanceof HttpError?e.status:500;
  if(status===500)diagnosticOps.recordServerError(e,{requestId,route:requestPath,method:req.method||'GET'},requestUserId);json(res,{error:status===500?'An unexpected server error occurred. Please retry.':e.message,...(status===500?{requestId}:{})},status);
 }
 });
 server.once('close',()=>analytics.close());
 server.requestTimeout=30000;server.headersTimeout=15000;server.keepAliveTimeout=5000;return server;
}
