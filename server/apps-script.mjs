import {createHmac,randomUUID} from 'node:crypto';
import {HttpError,object,text} from './validation.mjs';
import {defaultSettings,hasSchoolEmailIdentity,transaction} from './db.mjs';
import {equal,hash,randomToken} from './security.mjs';
import {profile,setStatus} from './automation/store.mjs';
import {reconcileLocal} from './automation/calendar.mjs';
import {classroomAttachments} from './classroom-stream.mjs';
import {replaceAcademicSnapshot} from './academic-store.mjs';
import {defaultDisplayName,syncIdentityName} from './profile.mjs';
import {addDays,zonedInstant} from '../public/core/schedule.js';

const PAIR_TTL=10*60*1000,ENVELOPE_TTL=5*60*1000;

function schoolIdentity(value,domains){
 const email=String(value||'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+$/.test(email))throw new HttpError(400,'Apps Script did not provide a valid school email');
 const domain=email.slice(email.lastIndexOf('@')+1);
 if(!domains.includes(domain))throw new HttpError(403,'Use an approved school account in Apps Script');
 return {email,domain};
}

function googlePhoto(value){
 if(value===undefined)return null;
 let raw=String(value||'').trim();if(!raw)return '';
 if(raw.startsWith('//'))raw='https:'+raw;
 let url;try{url=new URL(raw);}catch{throw new HttpError(400,'Apps Script provided an invalid Google profile photo URL');}
 const host=url.hostname.toLowerCase();
 if(url.protocol!=='https:'||url.username||url.password||url.href.length>2048||host!=='googleusercontent.com'&&!host.endsWith('.googleusercontent.com'))throw new HttpError(400,'Apps Script provided an invalid Google profile photo URL');
 return url.href;
}

function schoolProfile(value,domains){
 const identity=schoolIdentity(value.email,domains);
 return {...identity,name:value.name===undefined?null:text(String(value.name||''),80),photoUrl:googlePhoto(value.photoUrl)};
}

function scriptUrl(url,state,mode){const out=new URL(url);out.searchParams.set('state',state);out.searchParams.set('mode',mode||'pair');return out.href;}

export function beginAppsScriptPairing(db,env,{mode='pair',userId=null}={}){
 if(!env.appsScriptUrl||!env.appsScriptSecret)throw new HttpError(503,'The Apps Script bridge is not configured');
 const state=randomToken(),browser=randomToken();
 db.prepare('INSERT INTO apps_script_pairings(id,browser_hash,expires_at,expected_user_id) VALUES(?,?,?,?)').run(hash(state),hash(browser),Date.now()+PAIR_TTL,userId);
 return {state,browser,url:scriptUrl(env.appsScriptUrl,state,mode)};
}

export function finishAppsScriptPairing(db,{state,browser}){
 if(!state||!browser)throw new HttpError(401,'Incomplete Apps Script sign-in');
 const id=hash(state),row=db.prepare('SELECT * FROM apps_script_pairings WHERE id=?').get(id);
 if(!row||row.expires_at<Date.now()||!equal(row.browser_hash,hash(browser)))throw new HttpError(401,'Apps Script sign-in expired or came from another browser');
 if(!row.user_id)throw new HttpError(409,'Apps Script has not completed this sign-in yet');
 db.prepare('DELETE FROM apps_script_pairings WHERE id=?').run(id);
 return row.user_id;
}

async function rawBody(req,max=4*1024*1024){
 if(!(req.headers['content-type']||'').startsWith('application/json'))throw new HttpError(415,'Expected application/json');
 let size=0;const chunks=[];for await(const chunk of req){const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=bytes.length;if(size>max)throw new HttpError(413,'Apps Script payload is too large');chunks.push(bytes);}return Buffer.concat(chunks).toString('utf8');
}

export async function authenticateAppsScriptRequest(db,env,req,kind,{now=Date.now(),limit}={}){
 if(!env.appsScriptSecret)throw new HttpError(503,'The Apps Script bridge is not configured');
 const raw=await rawBody(req),signature=req.headers['x-wickcentral-signature'];
 const expected=createHmac('sha256',env.appsScriptSecret).update(raw).digest('hex');
 if(!equal(signature,expected))throw new HttpError(401,'Invalid Apps Script signature');
 let envelope;try{envelope=JSON.parse(raw);}catch{throw new HttpError(400,'Invalid Apps Script JSON');}
 object(envelope);if(envelope.version!==1||envelope.kind!==kind)throw new HttpError(400,'Unsupported Apps Script message');
 if(!Number.isSafeInteger(envelope.timestamp)||Math.abs(now-envelope.timestamp)>ENVELOPE_TTL)throw new HttpError(401,'Expired Apps Script message');
 if(typeof envelope.nonce!=='string'||!/^[A-Za-z0-9_-]{16,160}$/.test(envelope.nonce))throw new HttpError(400,'Invalid Apps Script nonce');
 const payload=object(envelope.payload);
 if(limit)limit(schoolIdentity(payload.email,env.domains).email);
 try{db.prepare('INSERT INTO apps_script_nonces VALUES(?,?)').run(hash(envelope.nonce),now+ENVELOPE_TTL);}catch{throw new HttpError(409,'Apps Script message was already used');}
 return payload;
}

export function pairAppsScriptUser(db,env,payload){
 const profile=schoolProfile(payload,env.domains),{email,domain}=profile,state=text(payload.state,200),googleName=profile.name||email.split('@')[0],name=defaultDisplayName(googleName,email),photoUrl=profile.photoUrl||'';
 const pairing=db.prepare('SELECT * FROM apps_script_pairings WHERE id=?').get(hash(state));
 if(!pairing||pairing.expires_at<Date.now())throw new HttpError(401,'Apps Script pairing expired');
 let user=pairing.expected_user_id?db.prepare('SELECT * FROM users WHERE id=?').get(pairing.expected_user_id):db.prepare("SELECT * FROM users WHERE lower(email)=? AND google_sub NOT LIKE 'canvas:%' ORDER BY created_at LIMIT 1").get(email);
 if(pairing.expected_user_id&&(!user||user.email!==email||!hasSchoolEmailIdentity(user)))throw new HttpError(403,'Use the same Google school account you use to sign in to Next Block');
 if(user?.account_status==='suspended')throw new HttpError(403,'This Next Block account is suspended. Contact an administrator');
 if(pairing.user_id&&pairing.user_id!==user?.id)throw new HttpError(403,'This pairing belongs to another school account');
 const identity='apps-script:'+email,now=Date.now();
 transaction(db,()=>{
  if(!user){const id=randomUUID();db.prepare('INSERT INTO users(id,google_sub,email,domain,name,google_name,photo_url,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,identity,email,domain,name,googleName,photoUrl,JSON.stringify(defaultSettings()),now,now);user=db.prepare('SELECT * FROM users WHERE id=?').get(id);}
  else{
   const subject=env.googleOAuth||user.google_sub.startsWith('google:')?user.google_sub:identity;
   db.prepare('UPDATE users SET google_sub=?,tokens=NULL,last_login=? WHERE id=?').run(subject,now,user.id);
   syncIdentityName(db,user.id,{name:googleName,email,photoUrl:profile.photoUrl});
  }
  db.prepare("INSERT INTO apps_script_connections(user_id,email,last_seen,revoked_at,paired_at,health_state,health_changed_at) VALUES(?,?,?,NULL,?,'verifying',?) ON CONFLICT(user_id) DO UPDATE SET email=excluded.email,last_seen=excluded.last_seen,revoked_at=NULL,paired_at=excluded.paired_at,health_state='verifying',health_changed_at=excluded.health_changed_at").run(user.id,email,now,now,now);
  db.prepare('UPDATE apps_script_pairings SET user_id=? WHERE id=?').run(user.id,hash(state));
 });
 return {paired:true,userId:user.id,callbackUrl:env.origin+'/auth/apps-script/callback?state='+encodeURIComponent(state)};
}

function classroomUrl(value){try{const url=new URL(value);return url.protocol==='https:'&&url.hostname==='classroom.google.com'?url.href:'https://classroom.google.com/';}catch{return 'https://classroom.google.com/';}}
const limited=(value,max,label)=>{if(!Array.isArray(value)||value.length>max)throw new HttpError(400,`Invalid ${label} snapshot`);return value;};
function classroomSnapshot(payload){
 const source=object(payload.classroom);
 if(!Array.isArray(source.courses)||!Array.isArray(source.assignments)||(source.complete===false&&!source.failedCourseIds?.length))throw new HttpError(503,'Incomplete Classroom import. Retry sync.');
 const courses=limited(source.courses,250,'course'),assignments=limited(source.assignments,5000,'assignment');
 const ids=new Set(),cleanCourses=courses.map(value=>{const c=object(value),id=text(String(c.id||''),200);if(ids.has(id))throw new HttpError(400,'Duplicate Classroom course');ids.add(id);return{id,name:text(String(c.name||'Untitled course'),200),section:text(String(c.section||''),200,true),room:text(String(c.room||''),100,true),url:classroomUrl(c.url)};});
 const seen=new Set(),cleanAssignments=assignments.map(value=>{const a=object(value),courseId=text(String(a.courseId||''),200),id=text(String(a.id||''),200),key=courseId+'\n'+id;if(!ids.has(courseId)||seen.has(key))throw new HttpError(400,'Invalid Classroom assignment relationship');seen.add(key);let dueAt=null;if(a.dueAt!==null&&a.dueAt!==undefined&&a.dueAt!==''){const parsed=new Date(a.dueAt);if(!Number.isFinite(parsed.getTime()))throw new HttpError(400,'Invalid Classroom due date');dueAt=parsed.toISOString();}return{courseId,id,title:text(String(a.title||'Untitled assignment'),500),description:text(String(a.description||''),10000,true),attachments:a.attachments===null?null:classroomAttachments(a.attachments),dueAt,url:classroomUrl(a.url),state:text(String(a.state||'NEW'),80),late:!!a.late};});
 return {courses:cleanCourses.map(c=>({...c,externalId:c.id})),assignments:cleanAssignments,warnings:limited(source.warnings||[],100,'warning').map(x=>text(String(x),500,true))};
}

export async function importAppsScriptCycle(db,env,payload,{now=Date.now()}={}){
 const account=schoolProfile(payload,env.domains),{email}=account,user=db.prepare("SELECT * FROM users WHERE lower(email)=? AND google_sub NOT LIKE 'canvas:%'").get(email);
 if(!user)throw new HttpError(403,'Pair this Apps Script account before syncing');
 const connection=db.prepare('SELECT * FROM apps_script_connections WHERE user_id=? AND revoked_at IS NULL').get(user.id);if(!connection||connection.email!==email)throw new HttpError(403,'Apps Script connection is not active');
 const snapshot=classroomSnapshot(payload),p=profile(db,env,user.id);
 // Older runtimes report only a warning. Never replace a good import with
 // an ambiguous partial snapshot, including the calendar sent back to Google.
 const failed=limited(payload.classroom.failedCourseIds??[],250,'failed course');
 const ids=new Set(failed);
 if(ids.size!==failed.length)throw new HttpError(400,'Duplicate failed course');
 if(snapshot.warnings.length>ids.size)throw new HttpError(503,'Incomplete Classroom import. Retry sync.');
 if(ids.size){
  if(snapshot.courses.filter(c=>ids.has(c.id)).length!==ids.size)throw new HttpError(400,'Unknown failed course');
  snapshot.assignments=snapshot.assignments.filter(a=>!ids.has(a.courseId));
  const previous=db.prepare(`SELECT a.course_id AS courseId,a.id,a.title,a.description,f.files,a.due_at AS dueAt,a.url,a.state,a.late
   FROM assignments a JOIN courses c ON c.id=a.course_id AND c.user_id=a.user_id
   LEFT JOIN assignment_attachments f ON f.user_id=a.user_id AND f.course_id=a.course_id AND f.assignment_id=a.id
   WHERE a.user_id=? AND a.course_id=? AND c.source='classroom'`);
  for(const id of ids)snapshot.assignments.push(...previous.all(user.id,id).map(({files,...a})=>({...a,attachments:JSON.parse(files||'[]')})));
 }
 const deferred=snapshot.assignments.filter(a=>a.attachments===null);
 if(deferred.length){
  const saved=db.prepare('SELECT files FROM assignment_attachments WHERE user_id=? AND course_id=? AND assignment_id=?');
  for(const a of deferred)a.attachments=JSON.parse(saved.get(user.id,a.courseId,a.id)?.files||'[]');
  snapshot.warnings.push('Some attachments could not be refreshed. Open the assignment in Classroom for the latest files.');
 }
 snapshot.streams=payload.classroom?.streams;
 const report=replaceAcademicSnapshot(db,user.id,'classroom',snapshot,{now});
 transaction(db,()=>{syncIdentityName(db,user.id,{name:account.name||user.google_name||user.name,email,photoUrl:account.photoUrl});db.prepare('UPDATE users SET tokens=NULL WHERE id=?').run(user.id);db.prepare("UPDATE apps_script_connections SET last_seen=?,last_success=?,health_changed_at=CASE WHEN health_state='healthy' THEN health_changed_at ELSE ? END,health_state='healthy' WHERE user_id=?").run(now,now,now,user.id);});
 if(payload.calendarResult){const result=object(payload.calendarResult);setStatus(db,env,user.id,'google',{ok:result.ok===true,at:now,...(result.ok===true?{}:{error:text(String(result.error||'Apps Script calendar sync failed'),800)})});}
 const calendar={enabled:false,ownerTag:p.owner_tag,events:[]};
 try{
  const result=reconcileLocal(db,env,user.id,{now});
  if(p.prefs.mirrorEnabled){
   const supportsWindow=payload.calendarPlanVersion===2;
   const rows=supportsWindow
    ?db.prepare("SELECT google_id,body,fingerprint FROM auto_events WHERE user_id=? AND status='confirmed' AND date BETWEEN ? AND ? ORDER BY date,uid LIMIT 2001").all(user.id,result.start,result.end)
    :db.prepare("SELECT google_id,body,fingerprint FROM auto_events WHERE user_id=? AND status='confirmed' ORDER BY date,uid LIMIT 2001").all(user.id);
   // Older runtimes delete from their entire calendar. Give them a complete plan or pause it.
   if(rows.length>2000)throw new Error('The calendar mirror exceeds its event limit. No changes were sent to Google.');
   calendar.events=rows.map(row=>({id:row.google_id,fingerprint:row.fingerprint,body:JSON.parse(row.body)}));
   if(supportsWindow)calendar.window={start:zonedInstant(result.start,'00:00').toISOString(),end:zonedInstant(addDays(result.end,1),'00:00').toISOString()};
   calendar.enabled=true;
  }
  setStatus(db,env,user.id,'calendar',{ok:true,at:now,...result});
 }catch(error){calendar.enabled=false;calendar.events=[];setStatus(db,env,user.id,'calendar',{ok:false,at:now,error:error.message});}
 return {ok:true,userId:user.id,user:{courses:report.courses,assignments:report.assignments},suppressed:report.suppressed,next:{calendar},serverTime:now};
}

export function revokeAppsScriptConnection(db,userId){const now=Date.now();db.prepare("UPDATE apps_script_connections SET revoked_at=?,health_state='revoked',health_changed_at=? WHERE user_id=?").run(now,now,userId);}

export function reportAppsScriptFailure(db,env,payload,diagnostics){
 const {email}=schoolIdentity(payload.email,env.domains),user=db.prepare("SELECT * FROM users WHERE lower(email)=? AND google_sub NOT LIKE 'canvas:%'").get(email);
 if(!user)throw new HttpError(403,'Pair this Apps Script account before reporting a sync error');
 const connection=db.prepare('SELECT user_id FROM apps_script_connections WHERE user_id=? AND email=? AND revoked_at IS NULL').get(user.id,email);
 if(!connection)throw new HttpError(403,'Apps Script connection is not active');
 const categories=new Set(['temporary','authorization','configuration','request','unknown']),category=categories.has(payload.category)?payload.category:'unknown',retryable=payload.retryable===true;
 const userError=retryable?'Google Classroom sync hit a temporary service error. Next Block will retry automatically.':category==='authorization'?'Google Classroom permission expired or was denied. Open Apps Script from Settings to reconnect.':category==='configuration'?'The Apps Script bridge needs an administrator to repair its configuration.':'Google Classroom sync failed. Open Apps Script from Settings if the problem continues.';
 const now=Date.now();db.prepare('UPDATE users SET sync_error=? WHERE id=?').run(userError,user.id);db.prepare("UPDATE apps_script_connections SET last_seen=?,health_changed_at=CASE WHEN health_state='error' THEN health_changed_at ELSE ? END,health_state='error' WHERE user_id=?").run(now,now,user.id);
 const settings=JSON.parse(user.settings);if(settings.automaticBugReports===false)return {reported:false,disabled:true,category,retryable};
 const clean={message:text(String(payload.message||'Apps Script sync failed'),500),stack:text(String(payload.stack||''),4000,true),runtimeVersion:text(String(payload.runtimeVersion||''),80,true),category,retryable,failureCount:Math.max(1,Math.min(1000,Number(payload.failureCount)||1))};
 return {reported:true,id:diagnostics.recordBridgeError(user.id,clean),category,retryable};
}
