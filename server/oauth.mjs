import {createHash,randomUUID} from 'node:crypto';
import {randomToken,hash,equal} from './security.mjs';
import {HttpError,text,object} from './validation.mjs';
import {transaction} from './db.mjs';

import {normalizeScopes,permissions,permits} from './scopes.mjs';
const NATIVE_CLIENT={scope:'api',id:'wickcentral-native',name:'Next Block native app',redirectUris:['gg.smke.wickcentral:/oauth2redirect','http://127.0.0.1/oauth2redirect']};
const appScope='profile:read settings:write schedule:read courses:write assignments:write tasks:write lunch:read notifications:write announcements:read stream:write';
const ACCESS_LIFETIME=15*60*1000;
const REFRESH_LIFETIME=30*86400000;
const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;','\'':'&#39;'}[char]));

export async function readOAuthForm(req){
 if(!(req.headers['content-type']||'').toLowerCase().startsWith('application/x-www-form-urlencoded'))throw new HttpError(415,'Use form encoding');
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>8192)throw new HttpError(413,'OAuth request is too large');chunks.push(chunk);}
 const params=new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
 for(const key of new Set(params.keys()))if(params.getAll(key).length!==1)throw new HttpError(400,'Duplicate OAuth parameter');
 return params;
}

function client(db,id){
 if(id===NATIVE_CLIENT.id)return NATIVE_CLIENT;
 const row=db.prepare("SELECT c.*,u.email owner_email FROM oauth_clients c JOIN users u ON u.id=c.owner_user_id WHERE c.id=? AND c.revoked_at IS NULL AND u.account_status='active'").get(id);
 return row?{id:row.id,name:row.name,scope:row.scope,owner:row.owner_email,redirectUris:JSON.parse(row.redirect_uris)}:null;
}

function validRedirect(value){
 if(typeof value!=='string'||value.length>500)throw new HttpError(400,'Invalid redirect URI');
 let uri;try{uri=new URL(value);}catch{throw new HttpError(400,'Invalid redirect URI');}
 if(uri.username||uri.password||uri.hash||uri.search)throw new HttpError(400,'Invalid redirect URI');
 const loopback=uri.protocol==='http:'&&uri.hostname==='127.0.0.1';
 const https=uri.protocol==='https:'&&!!uri.hostname&&!uri.port;
 const privateScheme=/^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/.test(uri.protocol)&&!uri.host;
 if(!loopback&&!https&&!privateScheme)throw new HttpError(400,'Use HTTPS, a reverse-domain app scheme, or 127.0.0.1');
 if(uri.pathname==='/'||!uri.pathname)throw new HttpError(400,'Give the redirect URI a path');
 return uri.href;
}

function redirectMatches(registered,actual){
 if(registered.includes(actual))return true;
 let uri;try{uri=new URL(actual);}catch{return false;}
 if(uri.protocol!=='http:'||uri.hostname!=='127.0.0.1'||!uri.port||uri.username||uri.password||uri.search||uri.hash)return false;
 return registered.some(value=>{const saved=new URL(value);return saved.protocol==='http:'&&saved.hostname==='127.0.0.1'&&!saved.port&&saved.pathname===uri.pathname;});
}

export function registerOAuthClient(db,userId,input){
 object(input);const name=text(input.name,80);
 if(!Array.isArray(input.redirectUris)||input.redirectUris.length<1||input.redirectUris.length>5)throw new HttpError(400,'Add 1 to 5 redirect URIs');
 const redirectUris=[...new Set(input.redirectUris.map(validRedirect))];
 if(db.prepare('SELECT COUNT(*) n FROM oauth_clients WHERE owner_user_id=? AND revoked_at IS NULL').get(userId).n>=10)throw new HttpError(400,'Revoke a client before adding another');
 const scope=normalizeScopes(input.scopes===undefined?['api']:input.scopes);
 const record={scopes:scope.split(' '),id:'wc_app_'+randomToken(),name,redirectUris,createdAt:Date.now()};
 db.prepare('INSERT INTO oauth_clients(id,owner_user_id,name,redirect_uris,created_at,revoked_at,scope) VALUES(?,?,?,?,?,NULL,?)').run(record.id,userId,name,JSON.stringify(redirectUris),record.createdAt,scope);
 return record;
}

export function listOAuthClients(db,userId){
 return db.prepare('SELECT id,name,redirect_uris,scope,created_at FROM oauth_clients WHERE owner_user_id=? AND revoked_at IS NULL ORDER BY created_at DESC').all(userId)
  .map(row=>({scopes:row.scope.split(' '),id:row.id,name:row.name,redirectUris:JSON.parse(row.redirect_uris),createdAt:row.created_at}));
}

export function revokeOAuthClient(db,userId,id){
 const now=Date.now();return transaction(db,()=>{
  const result=db.prepare('UPDATE oauth_clients SET revoked_at=? WHERE id=? AND owner_user_id=? AND revoked_at IS NULL').run(now,id,userId);
  if(!result.changes)throw new HttpError(404,'OAuth client not found');
  db.prepare('UPDATE oauth_grants SET revoked_at=? WHERE client_id=? AND revoked_at IS NULL').run(now,id);
  return {revoked:true};
 });
}

export function listOAuthGrants(db,userId){
 return db.prepare('SELECT id,client_id,scope,created_at FROM oauth_grants WHERE user_id=? AND revoked_at IS NULL ORDER BY created_at DESC').all(userId)
  .map(row=>({scopes:row.scope.split(' '),id:row.id,clientId:row.client_id,appName:client(db,row.client_id)?.name||'Revoked app',createdAt:row.created_at}));
}

export function revokeOAuthGrant(db,userId,id){
 const result=db.prepare('UPDATE oauth_grants SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL').run(Date.now(),id,userId);
 if(!result.changes)throw new HttpError(404,'App connection not found');
 return {revoked:true};
}

export function oauthMetadata(origin){return {
 issuer:origin,authorization_endpoint:origin+'/oauth/authorize',token_endpoint:origin+'/oauth/token',revocation_endpoint:origin+'/oauth/revoke',
 response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],
 token_endpoint_auth_methods_supported:['none'],scopes_supported:Object.keys(permissions),revocation_endpoint_auth_methods_supported:['none']
};}

export function authorizationRequest(db,params){
 for(const key of ['client_id','redirect_uri','response_type','scope','code_challenge','code_challenge_method','state'])if(params.getAll(key).length!==1)throw new HttpError(400,'Duplicate or missing OAuth parameter');
 const clientId=params.get('client_id'),app=client(db,clientId);
 if(!app)throw new HttpError(400,'Unknown OAuth client');
 const redirectUri=params.get('redirect_uri');
 if(!redirectMatches(app.redirectUris,redirectUri))throw new HttpError(400,'Redirect URI is not registered');
 const challenge=params.get('code_challenge'),state=params.get('state');
 if(params.get('response_type')!=='code'||params.get('code_challenge_method')!=='S256'||!(/^[A-Za-z0-9_-]{43}$/.test(challenge||''))||!state||state.length<16||state.length>512)throw new HttpError(400,'Use authorization code, S256 PKCE, and a random state');
 const scope=normalizeScopes(params.get('scope').split(' '));
 if(scope.split(' ').some(key=>!permits(app.scope,key)))throw new HttpError(400,'This app is not registered for the requested permissions');
 return {scope,clientId,appName:app.name,owner:app.owner||'Next Block',redirectUri,challenge,state};
}

export function consentPage(request,csrf,userName){
 const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect ${escapeHtml(request.appName)} · Next Block</title><style>body{font:16px system-ui;background:#f4f7f5;color:#19352e;margin:0;padding:32px}main{max-width:500px;margin:8vh auto;background:white;border:1px solid #d7e0dc;border-radius:18px;padding:32px}h1{font-size:26px}p{line-height:1.5}button{font:inherit;padding:12px 20px;border-radius:8px;border:0;background:#254b42;color:white;cursor:pointer}.secondary{background:#e8eeeb;color:#19352e}div{display:flex;gap:10px;margin-top:24px}</style></head><body><main><small>Next Block</small><h1>Connect ${escapeHtml(request.appName)}?</h1><p>Registered by ${escapeHtml(request.owner)}. Signed in as ${escapeHtml(userName)}.</p><p>Allow this app to</p><ul>${request.scope.split(' ').map(key=>'<li>'+escapeHtml(permissions[key])+'</li>').join('')}</ul><p>Disconnect it anytime in Settings. Your Google and Canvas credentials stay private.</p><form method="post" action="/oauth/authorize">${hidden('client_id',request.clientId)}${hidden('redirect_uri',request.redirectUri)}${hidden('response_type','code')}${hidden('scope',request.scope)}${hidden('code_challenge',request.challenge)}${hidden('code_challenge_method','S256')}${hidden('state',request.state)}${hidden('csrf',csrf)}<div><button name="decision" value="allow">Allow access</button><button class="secondary" name="decision" value="deny">Cancel</button></div></form></main></body></html>`;
}

export function finishAuthorization(db,userId,request,decision){
 const target=new URL(request.redirectUri);
 target.searchParams.set('state',request.state);
 if(decision!=='allow'){target.searchParams.set('error','access_denied');return target.href;}
 const code='wc_oc_'+randomToken();
 db.prepare('INSERT INTO oauth_codes VALUES(?,?,?,?,?,?,?,NULL)').run(hash(code),userId,request.clientId,request.redirectUri,request.challenge,request.scope,Date.now()+5*60000);
 target.searchParams.set('code',code);return target.href;
}

const NATIVE_REDIRECT='gg.smke.wickcentral:/oauth2redirect';
const WEBVIEW_CLIENT='wickcentral-webview',WEBVIEW_REDIRECT='gg.smke.wickcentral:/webview-session';
export function beginNativeAuthorization(db,origin,params,{browserSession=false,provider}={}){
 const challenge=params.get('code_challenge'),state=params.get('state');
 if(params.getAll('code_challenge').length!==1||params.getAll('state').length!==1||!(/^[A-Za-z0-9_-]{43}$/.test(challenge||''))||!state||state.length<16||state.length>512)throw new HttpError(400,'Use S256 PKCE and a random state');
 const id=randomToken(),pollToken=randomToken();
 db.prepare("INSERT INTO oauth_native_attempts(id,poll_hash,code_challenge,state,status,expires_at,browser_session) VALUES(?,?,?,?,'pending',?,?)").run(id,hash(pollToken),challenge,state,Date.now()+10*60000,Number(browserSession));
 const query=new URLSearchParams({id});if(provider)query.set('provider',provider);
 return {id,poll_token:pollToken,browser_url:origin+'/oauth/native/connect?'+query,display_code:id.slice(0,6).toUpperCase(),expires_in:600};
}

export function nativeAuthorization(db,id){
 if(typeof id!=='string'||!(/^[A-Za-z0-9_-]{43}$/.test(id)))throw new HttpError(404,'Sign-in request expired');
 const attempt=db.prepare('SELECT * FROM oauth_native_attempts WHERE id=? AND expires_at>?').get(id,Date.now());
 if(!attempt)throw new HttpError(404,'Sign-in request expired');
 return attempt;
}

export function nativeConsentPage(attempt,csrf,userName){
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Next Block app</title><style>body{font:16px system-ui;background:#15221e;color:#eaf3ed;margin:0;padding:24px}main{max-width:480px;margin:8vh auto;background:#20332b;border:1px solid #3b5548;border-radius:20px;padding:32px}h1{font:36px Georgia,serif;margin:16px 0}p{line-height:1.5;color:#bfcec5}.code{font:700 28px ui-monospace,monospace;letter-spacing:.16em;color:#a4dcc0}button{font:inherit;padding:12px 20px;border:0;border-radius:10px;background:#a4dcc0;color:#13241c;cursor:pointer}.secondary{background:#31473c;color:#eaf3ed}div{display:flex;gap:10px;margin-top:24px}</style></head><body><main><small>Next Block</small><h1>Connect the app</h1><p>Signed in as ${escapeHtml(userName)}. Check that this code matches your app:</p><p class="code">${escapeHtml(attempt.id.slice(0,6).toUpperCase())}</p><p>Only continue if you started this sign-in. The code expires in 10 minutes.</p><p>${attempt.browser_session?'This opens your full account in the app.':'Next Block can view your profile, schedule, menus, announcements and Classroom posts and manage Classroom alerts, classes, assignments, tasks, notifications and settings.'} Disconnect anytime in Settings.</p><form method="post" action="/oauth/native/connect"><input type="hidden" name="id" value="${escapeHtml(attempt.id)}"><input type="hidden" name="csrf" value="${escapeHtml(csrf)}"><div><button name="decision" value="allow">Allow access</button><button class="secondary" name="decision" value="deny">Cancel</button></div></form></main></body></html>`;
}

export function finishNativeAuthorization(db,id,userId,decision){
 return transaction(db,()=>{
  const attempt=nativeAuthorization(db,id);
  if(attempt.status!=='pending')throw new HttpError(409,'This sign-in request has already been used');
  if(decision!=='allow'){
   db.prepare("UPDATE oauth_native_attempts SET status='denied' WHERE id=?").run(id);
   return false;
  }
  const request={scope:attempt.browser_session?'api':appScope,clientId:attempt.browser_session?WEBVIEW_CLIENT:NATIVE_CLIENT.id,redirectUri:attempt.browser_session?WEBVIEW_REDIRECT:NATIVE_REDIRECT,challenge:attempt.code_challenge,state:attempt.state};
  const code=new URL(finishAuthorization(db,userId,request,'allow')).searchParams.get('code');
  db.prepare("UPDATE oauth_native_attempts SET user_id=?,code=?,status='approved' WHERE id=?").run(userId,code,id);
  return true;
 });
}

export function pollNativeAuthorization(db,params){
 const id=params.get('id'),pollToken=params.get('poll_token');
 if(params.getAll('id').length!==1||params.getAll('poll_token').length!==1||!pollToken)throw new HttpError(400,'Invalid sign-in request');
 const attempt=nativeAuthorization(db,id);
 if(!equal(hash(pollToken),attempt.poll_hash))throw new HttpError(404,'Sign-in request expired');
 if(attempt.status==='denied')return {status:'denied'};
 if(attempt.status==='approved')return {status:'approved',code:attempt.code,state:attempt.state};
 return {status:'pending'};
}

function tokenPair(db,grantId,now,scope,params){
 if(params.has('scope')&&normalizeScopes(params.get('scope').split(' '))!==scope)throw new HttpError(400,'invalid_scope');
 const accessToken='wc_oat_'+randomToken(),refreshToken='wc_ort_'+randomToken();
 db.prepare('INSERT INTO oauth_access_tokens VALUES(?,?,?)').run(hash(accessToken),grantId,now+ACCESS_LIFETIME);
 db.prepare('INSERT INTO oauth_refresh_tokens VALUES(?,?,?,NULL)').run(hash(refreshToken),grantId,now+REFRESH_LIFETIME);
 return {access_token:accessToken,token_type:'Bearer',expires_in:ACCESS_LIFETIME/1000,refresh_token:refreshToken,scope};
}

function consumeCode(db,code,verifier,clientId,redirectUri,now){
 if(!code||!verifier||!(/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)))throw new HttpError(400,'invalid_request');
 const row=db.prepare("SELECT c.* FROM oauth_codes c JOIN users u ON u.id=c.user_id WHERE c.code_hash=? AND c.used_at IS NULL AND c.expires_at>? AND u.account_status='active'").get(hash(code),now);
 if(!row||row.client_id!==clientId||row.redirect_uri!==redirectUri||!equal(row.code_challenge,createHash('sha256').update(verifier).digest('base64url')))throw new HttpError(400,'invalid_grant');
 db.prepare('UPDATE oauth_codes SET used_at=? WHERE code_hash=?').run(now,hash(code));
 return row;
}

export function exchangeWebviewSession(db,params){
 return transaction(db,()=>consumeCode(db,params.get('code'),params.get('code_verifier'),WEBVIEW_CLIENT,WEBVIEW_REDIRECT,Date.now()).user_id);
}

export function exchangeOAuthToken(db,params){
 const grantType=params.get('grant_type'),clientId=params.get('client_id');
 if(!client(db,clientId))throw new HttpError(400,'invalid_client');
 if(grantType==='authorization_code'){
  const code=params.get('code'),verifier=params.get('code_verifier'),redirectUri=params.get('redirect_uri');
  const now=Date.now();return transaction(db,()=>{
   const row=consumeCode(db,code,verifier,clientId,redirectUri,now);
   const grantId=randomUUID();db.prepare('INSERT INTO oauth_grants VALUES(?,?,?,?,?,NULL)').run(grantId,row.user_id,clientId,row.scope,now);
   return tokenPair(db,grantId,now,row.scope,params);
  });
 }
 if(grantType==='refresh_token'){
  const refresh=params.get('refresh_token');if(!refresh)throw new HttpError(400,'invalid_request');
  const now=Date.now();return transaction(db,()=>{
   const row=db.prepare("SELECT r.*,g.client_id,g.scope,g.revoked_at FROM oauth_refresh_tokens r JOIN oauth_grants g ON g.id=r.grant_id JOIN users u ON u.id=g.user_id WHERE r.token_hash=? AND u.account_status='active'").get(hash(refresh));
   if(!row||row.client_id!==clientId||row.revoked_at!==null)throw new HttpError(400,'invalid_grant');
   if(row.used_at!==null){db.prepare('UPDATE oauth_grants SET revoked_at=? WHERE id=? AND revoked_at IS NULL').run(now,row.grant_id);return {error:'invalid_grant'};}
   if(row.expires_at<=now)throw new HttpError(400,'invalid_grant');
   db.prepare('UPDATE oauth_refresh_tokens SET used_at=? WHERE token_hash=?').run(now,hash(refresh));
   return tokenPair(db,row.grant_id,now,row.scope,params);
  });
 }
 throw new HttpError(400,'unsupported_grant_type');
}

export function revokeOAuthToken(db,params){
 const clientId=params.get('client_id'),raw=params.get('token');
 if(!client(db,clientId))throw new HttpError(400,'invalid_client');
 if(!raw)return;
 const table=raw.startsWith('wc_ort_')?'oauth_refresh_tokens':'oauth_access_tokens';
 const row=db.prepare(`SELECT t.grant_id,g.client_id FROM ${table} t JOIN oauth_grants g ON g.id=t.grant_id WHERE t.token_hash=?`).get(hash(raw));
 if(row?.client_id===clientId)db.prepare('UPDATE oauth_grants SET revoked_at=? WHERE id=? AND revoked_at IS NULL').run(Date.now(),row.grant_id);
}

export function authenticateOAuthAccess(db,authorization,{now=Date.now()}={}){
 const match=typeof authorization==='string'&&authorization.match(/^Bearer (wc_oat_[A-Za-z0-9_-]{43})$/);
 if(!match)throw new HttpError(401,'Use a valid Next Block bearer token');
 const row=db.prepare('SELECT g.id grant_id,g.client_id,g.scope,u.*,c.health_state bridge_health_state,c.last_success bridge_last_success,c.last_seen bridge_last_seen,c.revoked_at bridge_revoked_at FROM oauth_access_tokens t JOIN oauth_grants g ON g.id=t.grant_id JOIN users u ON u.id=g.user_id LEFT JOIN apps_script_connections c ON c.user_id=u.id WHERE t.token_hash=? AND t.expires_at>? AND g.revoked_at IS NULL').get(hash(match[1]),now);
 if(!row||row.account_status==='suspended'||!client(db,row.client_id))throw new HttpError(401,'OAuth token is invalid, expired, or revoked');
 const {grant_id,client_id,scope,...user}=row;return {user,scope,tokenId:grant_id};
}
