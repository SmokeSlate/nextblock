import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {createApp} from '../server/app.mjs';
import {openDatabase,defaultSettings} from '../server/db.mjs';
import {seal,unseal} from '../server/security.mjs';
import {CANVAS_SCOPES} from '../server/canvas.mjs';
import {environment} from '../server/config.mjs';

const canvasOrigin='https://school.instructure.com';
const googleSubject='school-google-id';
const email='student@example.invalid';
const googleProfile={sub:googleSubject,email,email_verified:true,hd:'example.invalid',name:'Alex Student'};
const canvasProfile={id:'42',name:'Alex Student',primary_email:email};
const json=(body,status=200)=>Response.json(body,{status});
const jwtPart=body=>Buffer.from(JSON.stringify(body)).toString('base64url');
const cookie=(response,name)=>response.headers.getSetCookie().find(value=>value.startsWith(name+'='))?.split(';')[0];
const session=response=>cookie(response,'wickcentral_session');

async function fixture(t,options={}){
 const db=openDatabase(':memory:');
 const env=environment({APP_ORIGIN:'http://127.0.0.1',TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),DEMO_MODE:'false',BETA_MODE:'false',ALLOWED_GOOGLE_DOMAINS:'example.invalid',ADMIN_EMAILS:options.admin||'',VERIFIED_STUDENT_EMAILS:options.admin||'',CANVAS_ORIGIN:canvasOrigin,CANVAS_OAUTH_CLIENT_ID:'canvas-key',CANVAS_OAUTH_CLIENT_SECRET:'canvas-secret',GOOGLE_OAUTH_CLIENT_ID:'google-key',GOOGLE_OAUTH_CLIENT_SECRET:'google-secret',APPS_SCRIPT_WEB_APP_URL:'https://script.google.com/macros/s/deployment/exec',APPS_SCRIPT_SHARED_SECRET:'s'.repeat(48),BACKGROUND_SYNC:'false'});
 const oauth={google:new Map(),canvas:new Map()},requests=[];
 const providerFetch=async(url,{body,headers,redirect})=>{
  requests.push([url.href,body?.get('grant_type')||headers?.Authorization]);assert.equal(redirect,'error');
  if(url.origin==='https://oauth2.googleapis.com'){
   const grant=oauth.google.get(body.get('code'));assert.ok(grant);
   assert.equal(body.get('client_secret'),'google-secret');
   assert.equal(body.get('redirect_uri'),env.origin+'/auth/google/callback');
   assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'),grant.challenge);
   const now=Math.floor(Date.now()/1000),claims={nonce:grant.nonce,aud:'google-key',iss:'https://accounts.google.com',iat:now,exp:now+300,...grant.profile};
   return json({id_token:`${jwtPart({alg:'RS256'})}.${jwtPart(claims)}.c2ln`,access_token:'discard-me'});
  }
  assert.equal(url.origin,canvasOrigin);
  if(url.pathname==='/login/oauth2/token'){
   assert.equal(body.get('client_secret'),'canvas-secret');assert.equal(body.get('redirect_uri'),env.origin+'/auth/canvas/callback');
   if(body.get('grant_type')==='refresh_token'){
    assert.equal(body.get('refresh_token'),'canvas-refresh');return json({access_token:'canvas-new-access',expires_in:3600});
   }
   assert.equal(body.get('grant_type'),'authorization_code');assert.ok(oauth.canvas.has(body.get('code')));
   return json({access_token:body.get('code'),refresh_token:'canvas-refresh',expires_in:3600});
  }
  if(url.pathname==='/api/v1/users/self/profile'){
   assert.equal(headers.Accept,'application/json+canvas-string-ids');
   return json(oauth.canvas.get(headers.Authorization.slice(7)));
  }
  if(url.pathname==='/api/v1/courses')return json([{id:'101',name:'Biology'}]);
  if(url.pathname==='/api/v1/courses/101/assignments')return json([{id:'501',name:'Cells'}]);
  throw new Error('Unexpected provider request');
 };
 const server=createApp(db,env,{providerFetch});server.listen(0,'127.0.0.1');await once(server,'listening');env.origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
 async function call(path,{method='GET',cookies=[],body,form=false,csrf,origin=env.origin}={}){
  return fetch(env.origin+path,{method,redirect:'manual',headers:{Cookie:cookies.filter(Boolean).join('; '),Origin:origin,...(csrf?{'X-CSRF-Token':csrf}:{}),...(body&&!form?{'Content-Type':'application/json'}:{})},body:body===undefined?undefined:form?new URLSearchParams(body):JSON.stringify(body)});
 }
 async function flow(provider,{profile=provider==='google'?googleProfile:canvasProfile,returnTo,browser,csrf}={}){
  const response=browser?await call(`/api/auth/${provider}/link`,{method:'POST',cookies:[browser],csrf}):await call(`/auth/${provider}/start`+(returnTo?'?'+new URLSearchParams({return:returnTo}):''));
  assert.equal(response.status,browser?200:302);
  const url=new URL(browser?(await response.json()).url:response.headers.get('Location'));
  const browserCookie=cookie(response,'wickcentral_oauth_'+provider);assert.ok(browserCookie);
  const state=url.searchParams.get('state'),code=`issued-${state}`;
  if(provider==='google'){
   assert.equal(url.origin,'https://accounts.google.com');assert.equal(url.searchParams.get('scope'),'openid email profile');assert.equal(url.searchParams.get('code_challenge_method'),'S256');
   oauth.google.set(code,{challenge:url.searchParams.get('code_challenge'),nonce:url.searchParams.get('nonce'),profile});
  }else{
   assert.equal(url.origin,canvasOrigin);assert.deepEqual(url.searchParams.get('scope').split(' '),CANVAS_SCOPES);oauth.canvas.set(code,profile);
  }
  const path=`/auth/${provider}/callback?`+new URLSearchParams({state,code});
  return {path,browserCookie,callback:()=>call(path,{cookies:[browserCookie,browser]})};
 }
 const bootstrap=async browser=>(await call('/api/bootstrap',{cookies:[browser]})).json();
 return {db,env,call,flow,bootstrap,requests,oauth};
}

test('Google migrates an Apps Script identity, checks browser and nonce, and consumes state once',async t=>{
 const {db,call,flow,bootstrap,requests}=await fixture(t);
 assert.deepEqual((await (await call('/api/public/config')).json()).providers,{google:true,canvas:true});
 const now=Date.now();
 db.prepare('INSERT INTO users(id,google_sub,email,domain,name,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?)').run('original','apps-script:'+email,email,'example.invalid','Old',JSON.stringify(defaultSettings()),now,now);
 db.prepare("INSERT INTO apps_script_connections(user_id,email,last_seen,paired_at,health_state) VALUES(?,?,?,?,'healthy')").run('original',email,now,now);
 const flowResult=await flow('google',{returnTo:'/oauth/native/connect?id=example'});
 assert.equal((await call(flowResult.path)).headers.get('Location').includes('auth_error'),true);assert.equal(requests.length,0);
 const signedIn=await flowResult.callback();assert.equal(signedIn.headers.get('Location'),'/oauth/native/connect?id=example');
 const {user}=await bootstrap(session(signedIn));assert.equal(user.id,'original');assert.equal(user.name,'Alex');assert.equal(user.bridgeConnected,true);
 const row=db.prepare('SELECT google_sub,tokens FROM users WHERE id=?').get('original');assert.equal(row.google_sub,`google:${googleSubject}`);assert.equal(row.tokens,null);
 assert.ok((await flowResult.callback()).headers.get('Location').includes('auth_error'));assert.equal(requests.length,1);
 const wrongNonce=await flow('google',{profile:{...googleProfile,nonce:'wrong'}});assert.equal(session(await wrongNonce.callback()),undefined);
 const personal=await flow('google',{profile:{...googleProfile,hd:undefined}});assert.equal(session(await personal.callback()),undefined);
 const renamed=await flow('google',{profile:{...googleProfile,email:'alex@example.invalid'}});
 assert.equal((await bootstrap(session(await renamed.callback()))).user.id,'original');
 assert.equal(db.prepare('SELECT revoked_at FROM apps_script_connections WHERE user_id=?').get('original').revoked_at>0,true);
 assert.equal((await call('/auth/google/start?return=//example.com')).status,400);
});

test('Canvas refuses to merge by email, can be linked with a live session, and refreshes encrypted credentials',async t=>{
 const {db,env,call,flow,bootstrap,requests}=await fixture(t);
 const browser=session(await (await flow('google')).callback()),{user,csrf}=await bootstrap(browser);
 const direct=await (await flow('canvas')).callback();assert.equal(session(direct),undefined);assert.match(decodeURIComponent(direct.headers.get('Location')),/existing\+Next\+Block/);
 assert.equal((await call('/api/auth/canvas/link',{method:'POST',cookies:[browser]})).status,403);
 const lost=await flow('canvas',{browser,csrf});
 assert.match((await call(lost.path,{cookies:[lost.browserCookie]})).headers.get('Location'),/auth_error/);
 const link=await flow('canvas',{browser,csrf});assert.equal((await link.callback()).headers.get('Location'),'/#settings');
 const result=await bootstrap(browser);assert.equal(result.canvas.signInLinked,true);assert.equal(result.canvas.connected,true);
 const getConnection=()=>db.prepare('SELECT * FROM canvas_connections WHERE user_id=?').get(user.id);
 const row=getConnection();assert.doesNotMatch(row.credentials,/canvas-refresh/);
 const later=await (await flow('canvas')).callback();assert.equal((await bootstrap(session(later))).user.id,user.id);
 const current=getConnection(),secret=unseal(current.credentials,env.key,'canvas:'+user.id);assert.equal(secret.refreshToken,'canvas-refresh');
 db.prepare('UPDATE canvas_connections SET credentials=? WHERE user_id=?').run(seal({...secret,expiresAt:0},env.key,'canvas:'+user.id),user.id);
 const sync=await call('/api/canvas/sync',{method:'POST',cookies:[browser],csrf,body:{}});assert.equal(sync.status,200,await sync.text());
 assert.ok(requests.some(([,grant])=>grant==='refresh_token'));
 assert.ok(requests.some(([,authorization])=>authorization==='Bearer canvas-new-access'));
 assert.equal(unseal(getConnection().credentials,env.key,'canvas:'+user.id).refreshToken,'canvas-refresh');
 assert.equal((await bootstrap(browser)).assignments.some(item=>item.title==='Cells'),true);
 assert.equal((await call('/api/canvas',{method:'DELETE',cookies:[browser],csrf})).status,200);
 const signedInAgain=session(await (await flow('canvas')).callback());
 const disconnected=await bootstrap(signedInAgain);assert.equal(disconnected.user.id,user.id);assert.equal(disconnected.canvas.connected,false);
});

test('a Canvas-first account signs in without Google or email-based privileges and can explicitly link Google',async t=>{
 const {db,flow,bootstrap}=await fixture(t,{admin:email});
 const browser=session(await (await flow('canvas')).callback());
 const {user,csrf,googleLinkAvailable}=await bootstrap(browser);
 assert.equal(user.admin,false);assert.equal(user.bridgeConnected,false);assert.equal(googleLinkAvailable,true);
 const foreign=await (await flow('canvas',{profile:{...canvasProfile,id:'43',primary_email:'someone@external.invalid'}})).callback();assert.equal(session(foreign),undefined);
 const result=await (await flow('google',{browser,csrf})).callback();assert.equal(result.headers.get('Location'),'/#settings');
 assert.equal((await bootstrap(browser)).user.admin,true);
 const secondLogin=await (await flow('google')).callback();assert.equal((await bootstrap(session(secondLogin))).user.id,user.id);
 db.prepare("UPDATE users SET account_status='suspended' WHERE id=?").run(user.id);
 assert.equal(session(await (await flow('canvas')).callback()),undefined);
});

test('native browser handoff and webview sign-in only redeem their own PKCE codes',async t=>{
 const {call,flow,bootstrap}=await fixture(t);
 const browser=session(await (await flow('google')).callback()),{csrf,user}=await bootstrap(browser);
 const verifier='v'.repeat(43),state='state-0123456789012345',challenge=createHash('sha256').update(verifier).digest('base64url');
 const start=await call('/oauth/native/start',{method:'POST',form:true,body:{provider:'canvas',browser_session:'1',code_challenge:challenge,state}});
 const attempt=await start.json();
 const url=new URL(attempt.browser_url),forwarded=await call(url.pathname+url.search);
 assert.match(forwarded.headers.get('Location'),/^\/auth\/canvas\/start\?return=/);
 const approve=await call('/oauth/native/connect',{method:'POST',form:true,cookies:[browser],body:{id:attempt.id,csrf,decision:'allow'}});assert.equal(approve.status,200);
 const poll=await call('/oauth/native/poll',{method:'POST',form:true,body:{id:attempt.id,poll_token:attempt.poll_token}});
 const approved=await poll.json();assert.equal(approved.state,state);
 const redeem=(endpoint,extras={},proof=verifier)=>call(endpoint,{method:'POST',form:true,body:{code:approved.code,code_verifier:proof,...extras}});
 assert.equal((await redeem('/oauth/token',{grant_type:'authorization_code',client_id:'wickcentral-native',redirect_uri:'gg.smke.wickcentral:/oauth2redirect'})).status,400);
 assert.equal((await redeem('/oauth/native/session',{},'x'.repeat(43))).status,400);
 assert.equal((await bootstrap(session(await redeem('/oauth/native/session')))).user.id,user.id);
 assert.equal((await redeem('/oauth/native/session')).status,400);
});

test('Apps Script and a personal Canvas token still work with both OAuth providers configured',async t=>{
 const {call,flow,bootstrap,oauth}=await fixture(t);
 const script=await call('/auth/apps-script?newtab=1');
 assert.equal(script.status,302);
 assert.equal(new URL(script.headers.get('location')).origin,'https://script.google.com');
 const browser=session(await (await flow('google')).callback()),{csrf}=await bootstrap(browser);
 const accessToken='existing-personal-token';
 oauth.canvas.set(accessToken,canvasProfile);
 const response=await call('/api/canvas',{method:'POST',cookies:[browser],csrf,body:{accessToken}});
 assert.equal(response.status,200,await response.text());
 const {canvas}=await bootstrap(browser);
 assert.equal(canvas.connected,true);
 assert.equal(canvas.oauth,true);
 assert.equal(canvas.signInLinked,false);
});
