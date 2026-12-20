import {createHash,randomUUID} from 'node:crypto';
import {defaultSettings,hasSchoolEmailIdentity,transaction} from './db.mjs';
import {defaultDisplayName,syncIdentityName} from './profile.mjs';
import {equal,hash,randomToken} from './security.mjs';
import {HttpError} from './validation.mjs';
import {CANVAS_STUDY_SCOPES,CANVAS_SCOPES,canvasCallback,canvasOAuthToken,canvasProfile,saveCanvasConnection} from './canvas.mjs';

export const PROVIDER_LOGIN_TTL=600;
const TOKEN_PATTERN=/^[A-Za-z0-9_-]{43}$/;
const GOOGLE_ISSUER='https://accounts.google.com';
const callback=(env,provider)=>provider==='canvas'?canvasCallback(env):env.origin+'/auth/google/callback';

export function loginProviders(env){return {google:!env.demo&&!!env.googleOAuth,canvas:!env.demo&&!!env.canvasOAuth};}

function loginReturn(value,origin){
 if(!value)return '/';
 if(value==='/#settings')return value;
 if(!value.startsWith('/')||value.length>4096)throw new HttpError(400,'Invalid sign-in return page');
 const url=new URL(value,origin);
 if(url.origin!==origin||url.hash||!['/oauth/authorize','/oauth/native/connect'].includes(url.pathname))throw new HttpError(400,'Invalid sign-in return page');
 return url.pathname+url.search;
}

export function beginProviderLogin(db,env,provider,{returnTo,sessionId}={}){
 if(!loginProviders(env)[provider])throw new HttpError(503,'This sign-in provider is not configured');
 const google=provider==='google',client=google?env.googleOAuth:env.canvasOAuth;
 const state=randomToken(),browser=randomToken(),verifier=randomToken(),nonce=randomToken();
 const url=google?new URL('/o/oauth2/v2/auth',GOOGLE_ISSUER):new URL('/login/oauth2/auth',env.canvasOrigin);
 url.search=new URLSearchParams({client_id:client.id,response_type:'code',redirect_uri:callback(env,provider),state,scope:google?'openid email profile':CANVAS_SCOPES.concat(env.canvasStudy?CANVAS_STUDY_SCOPES:[]).join(' ')}).toString();
 if(google){
  url.searchParams.set('nonce',nonce);
  url.searchParams.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'));
  url.searchParams.set('code_challenge_method','S256');
  url.searchParams.set('prompt','select_account');
 }
 db.prepare('INSERT INTO provider_oauth_attempts VALUES(?,?,?,?,?,?,?)').run(hash(state),provider,hash(browser),JSON.stringify({verifier,nonce}),sessionId||null,sessionId?'/#settings':loginReturn(returnTo,env.origin),Date.now()+PROVIDER_LOGIN_TTL*1000);
 return {url:url.href,browser};
}

export function takeProviderAttempt(db,provider,params,browser){
 const state=params.get('state');
 if(params.getAll('state').length!==1||!TOKEN_PATTERN.test(state||'')||!TOKEN_PATTERN.test(browser||''))throw new HttpError(400,'This sign-in request expired. Start again');
 const attempt=db.prepare('DELETE FROM provider_oauth_attempts WHERE state_hash=? AND provider=? AND browser_hash=? AND expires_at>? RETURNING *').get(hash(state),provider,hash(browser),Date.now());
 if(!attempt)throw new HttpError(400,'This sign-in request expired. Start again');
 return attempt;
}

function schoolEmail(value,domains){
 const email=typeof value==='string'?value.trim().toLowerCase():'';
 const domain=email.slice(email.lastIndexOf('@')+1);
 return email.length<=254&&/^[^\s@]+@[^\s@]+$/.test(email)&&domains.includes(domain)?{email,domain}:null;
}

async function googleProfile(env,code,{verifier,nonce},fetcher){
 const form=new URLSearchParams({client_id:env.googleOAuth.id,client_secret:env.googleOAuth.secret,redirect_uri:callback(env,'google'),grant_type:'authorization_code',code,code_verifier:verifier});
 let response,body;try{
  response=await fetcher(new URL('https://oauth2.googleapis.com/token'),{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(20000)});
  body=await response.json();
 }catch{throw new HttpError(502,'Google could not finish sign-in. Try again');}
 if(!response.ok)throw new HttpError(502,'Google could not finish sign-in. Try again');
 // OIDC permits TLS server verification for an ID token received directly from the token endpoint.
 let claims;try{
  const parts=body.id_token.split('.');if(parts.length!==3||!parts.every(part=>/^[A-Za-z0-9_-]+$/.test(part)))throw new Error();
  claims=JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8'));
 }catch{throw new HttpError(502,'Google returned an invalid sign-in response');}
 const now=Math.floor(Date.now()/1000);
 if(!claims||![GOOGLE_ISSUER,'accounts.google.com'].includes(claims.iss)||claims.aud!==env.googleOAuth.id||claims.azp&&claims.azp!==env.googleOAuth.id||!equal(claims.nonce,nonce)||!Number.isFinite(claims.exp)||claims.exp<=now||!Number.isFinite(claims.iat)||claims.iat>now+60||typeof claims.sub!=='string'||!/^[-\w]{1,255}$/.test(claims.sub))throw new HttpError(403,'Google could not verify this sign-in');
 const identity=schoolEmail(claims.email,env.domains);
 if(!identity||claims.email_verified!==true||!env.domains.includes(claims.hd))throw new HttpError(403,'Use an approved Google Workspace school account');
 let photoUrl=null;try{const photo=new URL(claims.picture);if(photo.protocol==='https:'&&!photo.username&&!photo.password&&photo.href.length<=2048&&photo.hostname.endsWith('.googleusercontent.com'))photoUrl=photo.href;}catch{}
 const name=typeof claims.name==='string'&&claims.name.trim()?claims.name.trim().slice(0,80):identity.email.split('@')[0];
 return {...identity,subject:claims.sub,name,photoUrl};
}

function createUser(db,identity,profile,now){
 const id=randomUUID(),{email,domain,name,photoUrl}=profile;
 db.prepare('INSERT INTO users(id,google_sub,email,domain,name,google_name,photo_url,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,identity,email,domain,defaultDisplayName(name,email),name,photoUrl||'',JSON.stringify(defaultSettings()),now,now);
 return db.prepare('SELECT * FROM users WHERE id=?').get(id);
}

function active(user){if(user?.account_status==='suspended')throw new HttpError(403,'This Next Block account is suspended. Contact an administrator');return user;}

function googleUser(db,profile,existing,now){
 const identity='google:'+profile.subject;
 const bound=db.prepare('SELECT * FROM users WHERE google_sub IN (?,?)').get(identity,profile.subject);
 const legacy=db.prepare('SELECT * FROM users WHERE google_sub=?').get('apps-script:'+profile.email);
 if(existing&&(bound&&bound.id!==existing.id||legacy&&legacy.id!==existing.id||hasSchoolEmailIdentity(existing)&&!bound&&existing.email!==profile.email))throw new HttpError(409,'This Google account cannot be linked to the current Next Block account');
 const user=active(existing||bound||legacy)||createUser(db,identity,profile,now);
 const emailOwner=db.prepare("SELECT id FROM users WHERE lower(email)=? AND google_sub NOT LIKE 'canvas:%' AND id<>? LIMIT 1").get(profile.email,user.id);
 if(emailOwner)throw new HttpError(409,'This school email belongs to another Next Block account');
 if(user.email!==profile.email)db.prepare("UPDATE apps_script_connections SET revoked_at=?,health_state='revoked',health_changed_at=? WHERE user_id=? AND revoked_at IS NULL").run(now,now,user.id);
 db.prepare('UPDATE users SET google_sub=?,email=?,domain=?,tokens=NULL,last_login=? WHERE id=?').run(identity,profile.email,profile.domain,now,user.id);
 syncIdentityName(db,user.id,{name:profile.name,email:profile.email,photoUrl:profile.photoUrl});
 return {id:user.id,syncCanvas:false};
}

function canvasUser(db,env,profile,secret,existing,now){
 const {canvasOrigin:origin}=env;
 const bound=db.prepare('SELECT u.* FROM canvas_identities i JOIN users u ON u.id=i.user_id WHERE i.origin=? AND i.subject=?').get(origin,profile.subject);
 if(existing&&bound&&existing.id!==bound.id)throw new HttpError(409,'This Canvas account already signs in to another Next Block account');
 let user=active(existing||bound);
 if(!user){
  const identity=profile.emails.map(email=>schoolEmail(email,env.domains)).find(Boolean);
  if(!identity)throw new HttpError(403,'Use a Canvas account with an approved school email');
  if(db.prepare('SELECT 1 FROM users WHERE lower(email)=?').get(identity.email))throw new HttpError(409,'Sign in to your existing Next Block account and connect Canvas in Settings');
  user=createUser(db,'canvas:'+hash(origin+'\n'+profile.subject),{...identity,name:profile.name},now);
 }
 if(!bound){
  const previous=db.prepare('SELECT 1 FROM canvas_identities WHERE origin=? AND user_id=?').get(origin,user.id);
  if(previous)throw new HttpError(409,'Choose the Canvas account already linked to this Next Block account');
  db.prepare('INSERT INTO canvas_identities VALUES(?,?,?)').run(origin,profile.subject,user.id);
 }
 const connection=db.prepare('SELECT revoked_at FROM canvas_connections WHERE user_id=? AND origin=?').get(user.id,origin);
 const syncCanvas=!!existing||!bound||!!connection&&!connection.revoked_at;
 if(syncCanvas)saveCanvasConnection(db,env,user.id,profile,secret,now);
 db.prepare('UPDATE users SET last_login=? WHERE id=?').run(now,user.id);
 return {id:user.id,syncCanvas};
}

export async function completeProviderLogin(db,env,attempt,params,sessionId,{fetcher=fetch}={}){
 const provider=attempt.provider,code=params.get('code');
 if(!loginProviders(env)[provider])throw new HttpError(503,'This sign-in provider is not configured');
 if(attempt.session_id&&!equal(attempt.session_id,sessionId))throw new HttpError(403,'Sign in again before linking your school account');
 if(params.has('error'))throw new HttpError(400,'Authorization was cancelled or denied');
 if(params.getAll('code').length!==1||!code||code.length>4096)throw new HttpError(400,'The provider did not return an authorization code');
 const google=provider==='google',proof=JSON.parse(attempt.proof);
 const secret=google?null:await canvasOAuthToken(env,{grant_type:'authorization_code',code},{fetcher});
 const profile=google?await googleProfile(env,code,proof,fetcher):await canvasProfile(env,secret.accessToken,{fetcher});
 return transaction(db,()=>{
  const now=Date.now();
  const existing=attempt.session_id&&active(db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires_at>?').get(attempt.session_id,now));
  if(attempt.session_id&&!existing)throw new HttpError(403,'Sign in again before linking your school account');
  return google?googleUser(db,profile,existing,now):canvasUser(db,env,profile,secret,existing,now);
 });
}
