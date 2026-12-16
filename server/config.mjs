import {randomBytes} from 'node:crypto';
import path from 'node:path';
export function environment(overrides={}) {
 const env={...process.env,...overrides};const localDemo=env.DEMO_MODE==='true',beta=env.BETA_MODE==='true',demo=localDemo||beta;
 const origin=env.APP_ORIGIN||'http://localhost:3000';const url=new URL(origin);
 if(url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw new Error('APP_ORIGIN must be an origin without a path');
 if(!['https:','http:'].includes(url.protocol))throw new Error('Use an HTTP(S) APP_ORIGIN');
 if(url.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new Error('Public deployments require HTTPS');
 if(localDemo&&url.protocol!=='http:')throw new Error('Demo mode is local-only and must never be deployed publicly');
 if(beta&&url.protocol!=='https:')throw new Error('Public beta mode requires HTTPS');
 let key=env.TOKEN_ENCRYPTION_KEY?Buffer.from(env.TOKEN_ENCRYPTION_KEY,'base64'):null;
 if(demo&&!key)key=randomBytes(32);
 if(!key||key.length!==32)throw new Error('Generate a 32-byte TOKEN_ENCRYPTION_KEY with node scripts/setup.mjs');
 if(demo&&(env.APPS_SCRIPT_WEB_APP_URL||env.APPS_SCRIPT_SHARED_SECRET||env.CANVAS_TOKEN_OWNER_EMAIL||env.CANVAS_ORIGIN||env.GOOGLE_OAUTH_CLIENT_ID||env.GOOGLE_OAUTH_CLIENT_SECRET||env.CANVAS_OAUTH_CLIENT_ID||env.CANVAS_OAUTH_CLIENT_SECRET))throw new Error('Demo mode cannot use live learning-system credentials');

 const llamaUrl=new URL(env.LLAMA_CPP_URL||'http://127.0.0.1:11435');
 const localModelHost=['localhost','127.0.0.1','[::1]','host.docker.internal'].includes(llamaUrl.hostname)||/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(llamaUrl.hostname)||/^192\.168\.\d{1,3}\.\d{1,3}$/.test(llamaUrl.hostname)||/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(llamaUrl.hostname);
 if(!localModelHost||!['http:','https:'].includes(llamaUrl.protocol)||llamaUrl.username||llamaUrl.password||llamaUrl.pathname!=='/'||llamaUrl.search||llamaUrl.hash)throw new Error('LLAMA_CPP_URL must be a loopback or private-LAN llama.cpp origin. Public/cloud model endpoints are not allowed.');
 const split=s=>(s||'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
 const domains=split(env.ALLOWED_GOOGLE_DOMAINS||'north.example,south.example');
 if(!domains.length||domains.some(x=>!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(x)))throw new Error('Configure exact allowed school domains');
 let appsScriptUrl=null;if(env.APPS_SCRIPT_WEB_APP_URL){appsScriptUrl=new URL(env.APPS_SCRIPT_WEB_APP_URL);const match=appsScriptUrl.pathname.match(/^\/(?:macros\/s|a\/macros\/([^/]+)\/s)\/[^/]+\/exec$/);if(appsScriptUrl.protocol!=='https:'||appsScriptUrl.hostname!=='script.google.com'||!match||match[1]&&!domains.includes(match[1].toLowerCase())||appsScriptUrl.search||appsScriptUrl.hash)throw new Error('APPS_SCRIPT_WEB_APP_URL must be a deployed script.google.com web app URL for an allowed school domain');}
 const appsScriptSecret=env.APPS_SCRIPT_SHARED_SECRET||'';if(!demo&&((appsScriptUrl&&!appsScriptSecret)||(appsScriptSecret&&!appsScriptUrl)))throw new Error('Configure both APPS_SCRIPT_WEB_APP_URL and APPS_SCRIPT_SHARED_SECRET');if(appsScriptSecret&&appsScriptSecret.length<32)throw new Error('APPS_SCRIPT_SHARED_SECRET must contain at least 32 characters');
 let canvasOrigin='';if(env.CANVAS_ORIGIN){const parsed=new URL(env.CANVAS_ORIGIN);if(parsed.protocol!=='https:'||parsed.pathname!=='/'||parsed.search||parsed.hash||parsed.username||parsed.password)throw new Error('CANVAS_ORIGIN must be an exact HTTPS origin without a path');canvasOrigin=parsed.origin;}
 const oauthClient=provider=>{
  const id=(env[`${provider}_OAUTH_CLIENT_ID`]||'').trim(),secret=(env[`${provider}_OAUTH_CLIENT_SECRET`]||'').trim();
  if(!!id!==!!secret)throw new Error(`Configure both ${provider}_OAUTH_CLIENT_ID and ${provider}_OAUTH_CLIENT_SECRET`);
  return id?{id,secret}:null;
 };
 const googleOAuth=oauthClient('GOOGLE'),canvasOAuth=oauthClient('CANVAS');
 if(canvasOAuth&&!canvasOrigin)throw new Error('Configure CANVAS_ORIGIN for Canvas OAuth');
 const pushPublicKey=(env.VAPID_PUBLIC_KEY||'').trim(),pushPrivateKey=(env.VAPID_PRIVATE_KEY||'').trim(),pushSubject=(env.VAPID_SUBJECT||origin).trim(),pushParts=[pushPublicKey,pushPrivateKey];
 if(pushParts.some(Boolean)&&!pushParts.every(Boolean))throw new Error('Configure both VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY');
 if(pushPublicKey&&(!/^[A-Za-z0-9_-]{80,100}$/.test(pushPublicKey)||!/^[A-Za-z0-9_-]{35,60}$/.test(pushPrivateKey)))throw new Error('Use valid base64url VAPID keys');
 if(pushPublicKey&&!/^(mailto:|https:\/\/)/.test(pushSubject))throw new Error('VAPID_SUBJECT must be a mailto: address or HTTPS URL');
 return {port:Number(env.PORT||3000),nextBlock:env.NEXT_BLOCK_SITE==='true'||url.origin==='https://nextblock.fyi',origin:url.origin,secure:url.protocol==='https:',key,demo,beta,
   host:env.HOST||(demo?'127.0.0.1':'0.0.0.0'), dbPath:env.DATABASE_PATH||path.resolve('data/wickcentral.db'),
   appsScriptUrl:appsScriptUrl?.href||'',appsScriptSecret,domains,
   canvasReady:!!canvasOrigin,canvasOrigin,googleOAuth,canvasOAuth,
   admins:split(env.ADMIN_EMAILS),verifiedStudents:split(env.VERIFIED_STUDENT_EMAILS),
   schoolFeed:env.SCHOOL_ICS_URL||'',lunchFeed:env.LUNCH_ICS_URL||'',southLunchUrl:env.SOUTH_LUNCH_URL||'',
   automation:env.AUTOMATION_ENABLED==='true'&&!demo,
   llamaUrl:llamaUrl.origin,llamaModel:env.LLAMA_CPP_MODEL||'qwen3-4b-q4_k_m',
   pollSeconds:Math.max(30,Number(env.AUTOMATION_POLL_SECONDS)||60),
   aiTimeout:Math.max(30,Number(env.AI_TIMEOUT_SECONDS)||180),
   background:env.BACKGROUND_SYNC!=='false'&&!demo,
   aiBackground:env.AI_BACKGROUND_SYNC!=='false'&&!localDemo,
   pushPublicKey,pushPrivateKey,pushSubject,nativePush:env.NATIVE_PUSH_ENABLED==='true'&&!demo?{
     apns:{topic:env.APNS_TOPIC,teamId:env.APNS_TEAM_ID,keyId:env.APNS_KEY_ID,privateKey:env.APNS_PRIVATE_KEY?.replace(/\\n/g,'\n')},
     fcm:{projectId:env.FCM_PROJECT_ID,clientEmail:env.FCM_CLIENT_EMAIL,privateKey:env.FCM_PRIVATE_KEY?.replace(/\\n/g,'\n')},
     wns:{tenantId:env.WNS_TENANT_ID,clientId:env.WNS_CLIENT_ID,clientSecret:env.WNS_CLIENT_SECRET}
    }:{} };
}
