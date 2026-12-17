import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createHash,randomBytes} from 'node:crypto';
import {openDatabase,cleanExpired} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {createApp} from '../server/app.mjs';
import {hash} from '../server/security.mjs';

async function fixture(t,options={}){
 const db=openDatabase(':memory:');seedDemo(db);
 const env={demo:true,secure:false,key:randomBytes(32),origin:'http://localhost:0',domains:['example.invalid'],admins:[],verifiedStudents:[],automation:false};
 const server=createApp(db,env,options);server.listen(0,'127.0.0.1');await once(server,'listening');env.origin='http://127.0.0.1:'+server.address().port;
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
 db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash('browser-session'),'demo-user','browser-csrf',Date.now()+3600000);
 const call=(path,{method='GET',body,browser=false,bearer,form=false,csrf=true,origin=env.origin}={})=>fetch(env.origin+path,{method,redirect:'manual',headers:{...(browser?{Cookie:'wickcentral_session=browser-session',...(origin===null?{}:{Origin:origin}),...(csrf?{'X-CSRF-Token':'browser-csrf'}:{})}:{}),...(bearer?{Authorization:'Bearer '+bearer}:{}),...(body!==undefined?{'Content-Type':form?'application/x-www-form-urlencoded':'application/json'}:{})},body:body===undefined?undefined:form?new URLSearchParams(body):JSON.stringify(body)});
 return {db,env,call};
}

const verifier='a'.repeat(43);
const challenge=createHash('sha256').update(verifier).digest('base64url');
const redirectUri='gg.smke.wickcentral:/oauth2redirect';
function authorizeUrl(clientId='wickcentral-native',redirect=redirectUri){return '/oauth/authorize?'+new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:'code',scope:'api',code_challenge:challenge,code_challenge_method:'S256',state:'random-state-123456789'});}
async function grant(call,url=authorizeUrl()){
 const view=await call(url,{browser:true});assert.equal(view.status,200);assert.match(await view.text(),/Allow access/);
 const params=new URL('http://localhost'+url).searchParams;
 const response=await call('/oauth/authorize',{method:'POST',browser:true,form:true,body:{...Object.fromEntries(params),csrf:'browser-csrf',decision:'allow'}});
 assert.equal(response.status,303);return new URL(response.headers.get('location')).searchParams.get('code');
}
async function exchange(call,code,{clientId='wickcentral-native',redirect=redirectUri,proof=verifier}={}){return call('/oauth/token',{method:'POST',form:true,body:{grant_type:'authorization_code',client_id:clientId,redirect_uri:redirect,code,code_verifier:proof}});}

test('OAuth metadata, PKCE consent, code exchange, and API access',async t=>{
 const {db,env,call}=await fixture(t);
 const metadata=await(await call('/.well-known/oauth-authorization-server')).json();assert.equal(metadata.issuer,env.origin);assert.deepEqual(metadata.code_challenge_methods_supported,['S256']);
 const spec=await(await call('/api/v1/openapi.json')).json();assert.equal(spec.components.securitySchemes.oauth2.flows.authorizationCode.tokenUrl,env.origin+'/oauth/token');
 const preflight=await call('/oauth/token',{method:'OPTIONS'});assert.equal(preflight.status,204);assert.equal(preflight.headers.get('access-control-allow-origin'),'*');
 const unauth=await call(authorizeUrl());assert.equal(unauth.status,302);assert.match(unauth.headers.get('location'),/^\/\?oauth_return=/);
 const code=await grant(call);assert.ok(code.startsWith('wc_oc_'));
 const response=await exchange(call,code);assert.equal(response.status,200);const tokens=await response.json();assert.equal(tokens.expires_in,900);assert.match(tokens.refresh_token,/^wc_ort_/);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM oauth_access_tokens WHERE token_hash=?').get(hash(tokens.access_token)).n,1);
 const bootstrap=await(await call('/api/bootstrap',{browser:true})).json();assert.ok(!JSON.stringify(bootstrap).includes(tokens.access_token));assert.ok(!JSON.stringify(bootstrap).includes(tokens.refresh_token));
 assert.equal((await call('/api/v1/me',{bearer:tokens.access_token})).status,200);
 assert.equal((await exchange(call,code)).status,400);
});

test('native sign-in finishes in the browser and returns a code to the app without a redirect',async t=>{
 const {call}=await fixture(t),state='native-state-123456789';
 const started=await call('/oauth/native/start',{method:'POST',form:true,body:{code_challenge:challenge,state}});
 assert.equal(started.status,201);
 const attempt=await started.json();assert.match(attempt.browser_url,/\/oauth\/native\/connect\?id=/);assert.ok(attempt.poll_token);
 assert.equal(attempt.display_code,attempt.id.slice(0,6).toUpperCase());
 const poll=token=>call('/oauth/native/poll',{method:'POST',form:true,body:{id:attempt.id,poll_token:token}});
 assert.deepEqual(await(await poll(attempt.poll_token)).json(),{status:'pending'});
 assert.equal((await poll('wrong')).status,404);
 const unauth=await call(new URL(attempt.browser_url).pathname+new URL(attempt.browser_url).search);
 assert.equal(unauth.status,302);assert.match(unauth.headers.get('location'),/^\/\?oauth_return=/);
 const page=await call(new URL(attempt.browser_url).pathname+new URL(attempt.browser_url).search,{browser:true});
 assert.equal(page.status,200);const consent=await page.text();assert.match(consent,/Allow access/);assert.ok(consent.includes(attempt.display_code));
 const approval=await call('/oauth/native/connect',{method:'POST',browser:true,form:true,body:{id:attempt.id,csrf:'browser-csrf',decision:'allow'}});
 assert.equal(approval.status,200);assert.match(await approval.text(),/return to Next Block/);
 const ready=await(await poll(attempt.poll_token)).json();assert.equal(ready.status,'approved');assert.equal(ready.state,state);
 const tokens=await exchange(call,ready.code);assert.equal(tokens.status,200);
 assert.equal((await call('/api/v1/me',{bearer:(await tokens.json()).access_token})).status,200);
 assert.equal((await exchange(call,ready.code)).status,400);
});

test('native sign-in cannot be approved without browser CSRF and can be cancelled',async t=>{
 const {call,db}=await fixture(t);
 const start=async()=>await(await call('/oauth/native/start',{method:'POST',form:true,body:{code_challenge:challenge,state:'native-state-123456789'}})).json();
 assert.equal((await call('/oauth/native/start',{method:'POST',form:true,body:{code_challenge:'bad',state:'short'}})).status,400);
 const attempt=await start(),poll=()=>call('/oauth/native/poll',{method:'POST',form:true,body:{id:attempt.id,poll_token:attempt.poll_token}});
 assert.equal((await call('/oauth/native/connect',{method:'POST',browser:true,form:true,body:{id:attempt.id,csrf:'wrong',decision:'allow'}})).status,403);
 assert.deepEqual(await(await poll()).json(),{status:'pending'});
 assert.equal((await call('/oauth/native/connect',{method:'POST',browser:true,form:true,body:{id:attempt.id,csrf:'browser-csrf',decision:'deny'}})).status,200);
 assert.deepEqual(await(await poll()).json(),{status:'denied'});
 assert.equal((await call('/oauth/native/connect',{method:'POST',browser:true,form:true,body:{id:attempt.id,csrf:'browser-csrf',decision:'allow'}})).status,409);
 const expired=await start();db.prepare('UPDATE oauth_native_attempts SET expires_at=? WHERE id=?').run(Date.now()-1,expired.id);
 assert.equal((await call('/oauth/native/poll',{method:'POST',form:true,body:{id:expired.id,poll_token:expired.poll_token}})).status,404);
});

test('OAuth rejects redirect swapping, weak requests, CSRF, and incorrect PKCE',async t=>{
 const {call}=await fixture(t);
 assert.equal((await call(authorizeUrl('wickcentral-native','https://evil.example/cb'),{browser:true})).status,400);
 assert.equal((await call(authorizeUrl().replace('S256','plain'),{browser:true})).status,400);
 const params=new URL('http://localhost'+authorizeUrl()).searchParams;
 assert.equal((await call('/oauth/authorize',{method:'POST',browser:true,csrf:false,form:true,body:{...Object.fromEntries(params),csrf:'wrong',decision:'allow'}})).status,403);
 const code=await grant(call);assert.equal((await exchange(call,code,{proof:'b'.repeat(43)})).status,400);
 assert.equal((await exchange(call,code)).status,200);
});

test('OAuth consent accepts a private browser without Origin but still requires the session CSRF token',async t=>{
 const {call}=await fixture(t),params=new URL('http://localhost'+authorizeUrl()).searchParams;
 const body={...Object.fromEntries(params),csrf:'browser-csrf',decision:'allow'};
 const consent=await call('/oauth/authorize',{method:'POST',browser:true,origin:null,form:true,body});
 assert.equal(consent.status,303);
 const forged=await call('/oauth/authorize',{method:'POST',browser:true,origin:'https://evil.example',form:true,body:{...body,csrf:'wrong'}});
 assert.equal(forged.status,403);
});

test('refresh rotation detects replay and revokes the whole grant',async t=>{
 const {call,db}=await fixture(t),code=await grant(call),first=await(await exchange(call,code)).json();
 const refresh=token=>call('/oauth/token',{method:'POST',form:true,body:{grant_type:'refresh_token',client_id:'wickcentral-native',refresh_token:token}});
 const next=await refresh(first.refresh_token);assert.equal(next.status,200);const second=await next.json();
 db.prepare('UPDATE oauth_refresh_tokens SET expires_at=? WHERE token_hash=?').run(Date.now()-1,hash(first.refresh_token));cleanExpired(db);
 assert.equal((await refresh(first.refresh_token)).status,400);
 assert.equal((await call('/api/v1/me',{bearer:second.access_token})).status,401);
 assert.equal((await refresh(second.refresh_token)).status,400);
});

test('users register public clients with exact redirects and revoke their grants',async t=>{
 const {db,call}=await fixture(t);
 let response=await call('/api/developer/oauth-clients',{method:'POST',browser:true,body:{name:'Planner',redirectUris:['https://planner.example/callback','http://127.0.0.1/oauth2redirect']}});
 assert.equal(response.status,201);const client=await response.json();assert.match(client.id,/^wc_app_/);assert.equal(db.prepare('SELECT COUNT(*) n FROM oauth_clients WHERE id=?').get(client.id).n,1);
 assert.equal((await call('/api/developer/oauth-clients',{method:'POST',browser:true,body:{name:'Bad',redirectUris:['https://evil.example/cb#fragment']}})).status,400);
 const url=authorizeUrl(client.id,'https://planner.example/callback'),code=await grant(call,url),tokens=await(await exchange(call,code,{clientId:client.id,redirect:'https://planner.example/callback'})).json();
 assert.equal((await call('/api/v1/me',{bearer:tokens.access_token})).status,200);
 response=await call('/api/developer/oauth-clients/'+encodeURIComponent(client.id),{method:'DELETE',browser:true});assert.equal(response.status,200);
 assert.equal((await call('/api/v1/me',{bearer:tokens.access_token})).status,401);
 assert.equal((await call(url,{browser:true})).status,400);
});

test('users can disconnect the built-in native app from web Settings',async t=>{
 const {call}=await fixture(t),code=await grant(call),tokens=await(await exchange(call,code)).json();
 const bootstrap=await(await call('/api/bootstrap',{browser:true})).json();
 const native=bootstrap.oauthGrants.find(item=>item.clientId==='wickcentral-native');assert.equal(native.appName,'Next Block native app');
 assert.equal((await call('/api/developer/oauth-grants/'+native.id,{method:'DELETE',browser:true})).status,200);
 assert.equal((await call('/api/v1/me',{bearer:tokens.access_token})).status,401);
});

test('suspending an account immediately stops OAuth access and refresh',async t=>{
 const {db,call}=await fixture(t),code=await grant(call),tokens=await(await exchange(call,code)).json();
 db.prepare("UPDATE users SET account_status='suspended' WHERE id='demo-user'").run();
 assert.equal((await call('/api/v1/me',{bearer:tokens.access_token})).status,401);
 const refresh=await call('/oauth/token',{method:'POST',form:true,body:{grant_type:'refresh_token',client_id:'wickcentral-native',refresh_token:tokens.refresh_token}});
 assert.equal(refresh.status,400);
});
test('scoped personal tokens isolate settings, course chat and write access',async t=>{
 const {call}=await fixture(t);
 const issue=scopes=>call('/api/developer/tokens',{browser:true,method:'POST',body:{name:'Shortcut',scopes}});
 for(const scopes of [[],null,['api','tasks:read'],['tasks:delete'],['constructor']])assert.equal((await issue(scopes)).status,400);
 const {token:bearer}=await (await issue(['settings:write','courses:read'])).json();
 const saved=await call('/api/v1/settings',{bearer,method:'PATCH',body:{displayName:'Alex',grade:'10',lunchVariant:'variant1'}});
 assert.equal(saved.status,200);
 assert.equal((await saved.json()).data.displayName,'Alex');
 assert.equal((await (await call('/api/v1/settings',{bearer})).json()).data.grade,'10');
 assert.equal((await call('/api/v1/courses/1/classmates',{bearer})).status,404);
 for(const path of ['tasks','me','courses/1/chat','clubs/1/members','calendar.ics']){
  assert.equal((await call('/api/v1/'+path,{bearer})).status,403,path);
 }
 assert.equal((await call('/api/v1/tasks',{method:'POST',bearer,body:{title:'No'}})).status,403);
 assert.equal((await call('/api/v1/courses',{bearer})).status,200);
 const read=await (await issue(['settings:read'])).json();
 assert.equal((await call('/api/v1/settings',{method:'PATCH',bearer:read.token,body:{grade:'12'}})).status,403);
 assert.equal((await (await call('/api/v1/settings',{bearer:read.token})).json()).data.grade,'10');
});

test('OAuth consent, exchange and refresh stay within registered and requested scopes',async t=>{
 const {call}=await fixture(t),redirect='https://example.org/callback';
 const client=await (await call('/api/developer/oauth-clients',{method:'POST',browser:true,body:{name:'Planner',redirectUris:[redirect],scopes:['tasks:write','schedule:read']}})).json();
 const request=scope=>authorizeUrl(client.id,redirect).replace('scope=api','scope='+encodeURIComponent(scope));
 for(const scope of ['api','settings:write','schedule:write','unknown',''])assert.equal((await call(request(scope),{browser:true})).status,400);
 const url=request('tasks:read');
 const page=await (await call(url,{browser:true})).text();
 assert.match(page,/Read personal tasks/);
 assert.doesNotMatch(page,/create, edit and delete/);
 const code=await grant(call,url);
 const tokens=await (await exchange(call,code,{clientId:client.id,redirect})).json();
 assert.equal(tokens.scope,'tasks:read');
 const refresh=scope=>call('/oauth/token',{method:'POST',form:true,body:{grant_type:'refresh_token',client_id:client.id,refresh_token:tokens.refresh_token,scope}});
 assert.equal((await refresh('api')).status,400);
 const rotated=await (await refresh('tasks:read')).json();
 assert.equal(rotated.scope,'tasks:read');
 for(const bearer of [tokens.access_token,rotated.access_token]){
  assert.equal((await call('/api/v1/tasks',{bearer})).status,200);
  assert.equal((await call('/api/v1/tasks',{bearer,method:'POST',body:{title:'No'}})).status,403);
  assert.equal((await call('/api/v1/schedule',{bearer})).status,403);
 }
});

test('native notification endpoints pass the signed-in installation to the delivery service',async t=>{
 const calls=[];
 const {call,db}=await fixture(t,{nativePush:{
  register(...params){calls.push(params);return {registered:true};},
  unregister(...params){calls.push(params);return {removed:true};}
 }});
 const {access_token:bearer}=await (await exchange(call,await grant(call))).json();
 const grantId=db.prepare('SELECT id FROM oauth_grants WHERE client_id=?').get('wickcentral-native').id;
 const installationId='12345678-1234-4234-8234-123456789abc';
 const device={installationId,provider:'fcm',token:'test-device'};
 const send=async(action,body)=>(await call('/api/v1/notifications/native/'+action,{method:'POST',bearer,body})).json();
 assert.deepEqual(await send('register',device),{data:{registered:true}});
 assert.deepEqual(await send('unregister',{installationId}),{data:{removed:true}});
 assert.deepEqual(calls,[['demo-user',grantId,device],['demo-user',grantId,{installationId}]]);
});
