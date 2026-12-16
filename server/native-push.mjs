import {createHash,sign} from 'node:crypto';
import {connect} from 'node:http2';
import {HttpError} from './validation.mjs';
import {schoolDate} from '../public/core/schedule.js';

const hash=s=>createHash('sha256').update(s).digest('hex');
const tag=s=>hash(s).slice(0,16);
const title='Next Block',body='A school alert is available. Open Next Block to view it.';
const b64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
function jwt(header,claims,key,algorithm,options={}){
 const data=b64(header)+'.'+b64(claims);
 return data+'.'+sign(algorithm,Buffer.from(data),{key,...options}).toString('base64url');
}
export function validWnsChannel(raw){
 try{const u=new URL(raw);return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&u.hostname.endsWith('.notify.windows.com')&&raw.length<=2048;}catch{return false;}
}
export function payload(provider,key){
 if(provider.startsWith('apns'))return {aps:{alert:{title,body},sound:'default'},eventId:tag(key)};
 if(provider==='fcm')return {notification:{title,body},data:{eventId:tag(key)},android:{ttl:'300s',priority:'high',notification:{tag:tag(key),channel_id:'school_alerts'}}};
 if(provider==='wns')return '<toast launch="school-alerts"><visual><binding template="ToastGeneric"><text>'+title+'</text><text>'+body+'</text></binding></visual></toast>';
 throw Error('Unsupported native provider');
}
const statusResult=s=>s===429||s>=500?'retry':'rejected';
export function createProviders(config={}, {fetcher=fetch,clock=Date.now,http2=connect}={}){
 const providers={};
 const apns=config.apns;
 if(apns?.topic&&apns.teamId&&apns.keyId&&apns.privateKey){
  let cached,expires=0;
  const auth=()=>{if(!cached||clock()>=expires){cached=jwt({alg:'ES256',kid:apns.keyId},{iss:apns.teamId,iat:Math.floor(clock()/1000)},apns.privateKey,'sha256',{dsaEncoding:'ieee-p1363'});expires=clock()+45*60000;}return cached;};
  for(const [name,host] of [['apns','api.push.apple.com'],['apns-sandbox','api.sandbox.push.apple.com']]){
   let session;
   providers[name]=async(row,key)=>{
    if(!session||session.closed||session.destroyed){session=http2('https://'+host);session.on('error',()=>{});}
    const token=auth();
    return new Promise((resolve,reject)=>{
     const req=session.request({':method':'POST',':path':'/3/device/'+row.token,authorization:'bearer '+token,'apns-topic':apns.topic,'apns-push-type':'alert','apns-priority':'10','apns-expiration':String(Math.floor(clock()/1000)+300),'apns-collapse-id':tag(key)});
     let status=0,data='';
     req.setEncoding('utf8');req.setTimeout(15000,()=>req.destroy(Error('APNs timeout')));
     req.on('response',h=>{status=Number(h[':status']);});req.on('data',c=>{data+=c;});req.on('error',reject);
     req.on('end',()=>{let reason;try{reason=JSON.parse(data).reason;}catch{}resolve(status===200?'sent':status===410||status===400&&reason==='BadDeviceToken'?'invalid':statusResult(status));});
     req.end(JSON.stringify(payload(name,key)));
    });
   };
  }
 }
 const tokenGetter=(url,params)=>{
  let cached,expires=0;
  return async()=>{if(cached&&clock()<expires)return cached;
   const res=await fetcher(url,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:params(),redirect:'error',signal:AbortSignal.timeout(15000)});
   if(!res.ok)throw Error('Provider authentication failed');
   const data=await res.json();if(!data.access_token)throw Error('Provider token missing');
   cached=data.access_token;expires=clock()+Math.max(0,(Number(data.expires_in)||3600)-120)*1000;return cached;
  };
 };
 const fcm=config.fcm;
 if(fcm?.projectId&&fcm.clientEmail&&fcm.privateKey&&/^[a-z0-9-]+$/.test(fcm.projectId)){
  const auth=tokenGetter('https://oauth2.googleapis.com/token',()=>{const now=Math.floor(clock()/1000);return new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:jwt({alg:'RS256',typ:'JWT'},{iss:fcm.clientEmail,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:'https://oauth2.googleapis.com/token',iat:now,exp:now+3600},fcm.privateKey,'RSA-SHA256')});});
  providers.fcm=async(row,key)=>{
   let token;try{token=await auth();}catch{return 'retry';}
   const res=await fetcher('https://fcm.googleapis.com/v1/projects/'+fcm.projectId+'/messages:send',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({message:{token:row.token,...payload('fcm',key)}}),redirect:'error',signal:AbortSignal.timeout(15000)});
   if(res.ok)return 'sent';const data=await res.json().catch(()=>({}));
   return data.error?.details?.some(d=>d.errorCode==='UNREGISTERED')?'invalid':statusResult(res.status);
  };
 }
 const wns=config.wns;
 if(wns?.tenantId&&wns.clientId&&wns.clientSecret&&/^[0-9a-f-]{36}$/i.test(wns.tenantId)){
  const auth=tokenGetter('https://login.microsoftonline.com/'+wns.tenantId+'/oauth2/v2.0/token',()=>new URLSearchParams({grant_type:'client_credentials',client_id:wns.clientId,client_secret:wns.clientSecret,scope:'https://wns.windows.com/.default'}));
  providers.wns=async(row,key)=>{
   if(!validWnsChannel(row.token))return 'invalid';
   let token;try{token=await auth();}catch{return 'retry';}
   const res=await fetcher(row.token,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'text/xml','x-wns-type':'wns/toast','x-wns-ttl':'300','x-wns-tag':tag(key)},body:payload('wns',key),redirect:'error',signal:AbortSignal.timeout(15000)});
   return res.ok?'sent':[404,410].includes(res.status)?'invalid':statusResult(res.status);
  };
 }
 return providers;
}
const installation=value=>{
 if(typeof value!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))throw new HttpError(400,'Invalid installation ID');
 return hash(value.toLowerCase());
};
const tokenValid=(p,t)=>typeof t==='string'&&(p==='wns'?validWnsChannel(t):p.startsWith('apns')?/^[a-f0-9]{64,512}$/i.test(t):/^[A-Za-z0-9_:-]{20,4096}$/.test(t));
const live="EXISTS (SELECT 1 FROM oauth_grants g JOIN users u ON u.id=g.user_id WHERE g.id=d.grant_id AND g.user_id=d.user_id AND g.client_id='wickcentral-native' AND g.revoked_at IS NULL AND u.account_status='active' AND EXISTS (SELECT 1 FROM oauth_refresh_tokens r WHERE r.grant_id=g.id AND r.used_at IS NULL AND r.expires_at>?))";
export function createNativePush(db,env,{providers=createProviders(env.nativePush),clock=Date.now,logger=console}={}){
 function checkGrant(userId,grantId){
  if(!db.prepare("SELECT 1 FROM oauth_grants WHERE id=? AND user_id=? AND client_id='wickcentral-native' AND revoked_at IS NULL").get(grantId,userId))throw new HttpError(403,'Native push requires Next Block device sign-in');
 }
 function register(userId,grantId,value){
  checkGrant(userId,grantId);
  if(!value||typeof value!=='object'||Array.isArray(value))throw new HttpError(400,'Invalid device');
  const id=installation(value.installationId),p=value.provider,t=value.token;
  if(!['apns','apns-sandbox','fcm','wns'].includes(p)||!tokenValid(p,t))throw new HttpError(400,'Invalid native push provider or token');
  if(!Object.hasOwn(providers,p))throw new HttpError(503,'Native push provider is not configured');
  const token=p.startsWith('apns')?t.toLowerCase():t;
  db.exec('BEGIN IMMEDIATE');
  try{
   if(db.prepare('SELECT id FROM native_push_devices WHERE provider=? AND token=? AND id<>?').get(p,token,id))throw new HttpError(409,'Push token already registered to another installation');
   const old=db.prepare('SELECT user_id FROM native_push_devices WHERE id=?').get(id);
   if(old&&old.user_id!==userId)db.prepare('DELETE FROM native_push_devices WHERE id=?').run(id);
   db.prepare('INSERT INTO native_push_devices(id,user_id,grant_id,provider,token,enabled) VALUES(?,?,?,?,?,1) ON CONFLICT(id) DO UPDATE SET grant_id=excluded.grant_id,provider=excluded.provider,token=excluded.token,enabled=1').run(id,userId,grantId,p,token);
   db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
  return {registered:true};
 }
 function unregister(userId,grantId,value){
  checkGrant(userId,grantId);
  return {removed:db.prepare('UPDATE native_push_devices SET enabled=0,token=NULL WHERE id=? AND user_id=? AND grant_id=?').run(installation(value?.installationId),userId,grantId).changes>0};
 }
 async function tick(){
  if(!Object.keys(providers).length)return 0;
  const now=clock(),date=schoolDate(new Date(now));
  const devices=db.prepare("SELECT d.* FROM native_push_devices d LEFT JOIN notification_preferences p ON p.user_id=d.user_id WHERE d.enabled=1 AND COALESCE(p.announcements,1)=1 AND "+live+" ORDER BY d.id").all(now);
  const events=db.prepare('SELECT id,start_date,end_date FROM announcements WHERE start_date<=? AND end_date>=? ORDER BY id').all(date,date);
  let count=0;
  for(const row of devices)for(const event of events){
   if(!Object.hasOwn(providers,row.provider))continue;
   const key='announcement:'+event.id+':'+event.start_date+':'+event.end_date;
   const current=db.prepare("SELECT 1 FROM native_push_devices d LEFT JOIN notification_preferences p ON p.user_id=d.user_id WHERE d.id=? AND d.grant_id=? AND d.provider=? AND d.enabled=1 AND d.token=? AND COALESCE(p.announcements,1)=1 AND "+live).get(row.id,row.grant_id,row.provider,row.token,clock());
   if(!current)break;
   const claim=db.prepare("INSERT INTO native_push_deliveries(device_id,event_key,state,next_attempt,attempts) VALUES(?,?,'claimed',?,1) ON CONFLICT(device_id,event_key) DO UPDATE SET state='claimed',attempts=attempts+1 WHERE state='retry' AND next_attempt<=? AND attempts<5").run(row.id,key,now,now);
   if(!claim.changes)continue;
   let result;try{result=await providers[row.provider](row,key);}catch{result='uncertain';}
   if(!['sent','invalid','retry','rejected','uncertain'].includes(result))result='uncertain';
   // A registration can change while a provider request is in flight.
   const latest=db.prepare('SELECT user_id,grant_id,provider,token FROM native_push_devices WHERE id=?').get(row.id);
   if(latest?.user_id!==row.user_id)break;
   if(result==='invalid'&&(latest.token!==row.token||latest.provider!==row.provider||latest.grant_id!==row.grant_id)){
    db.prepare("DELETE FROM native_push_deliveries WHERE device_id=? AND event_key=? AND state='claimed'").run(row.id,key);
    break;
   }
   db.prepare("UPDATE native_push_deliveries SET state=?,next_attempt=? WHERE device_id=? AND event_key=? AND state='claimed'").run(result,clock()+5*60000,row.id,key);
   if(result==='sent')count++;
   if(result==='invalid'){db.prepare('UPDATE native_push_devices SET enabled=0,token=NULL WHERE id=? AND token=?').run(row.id,row.token);break;}
   if(result!=='sent')logger.warn?.('Native school push '+row.provider+': '+result);
  }
  return count;
 }
 return {register,unregister,tick};
}
