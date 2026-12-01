import {createHash} from 'node:crypto';
import {replaceAcademicSnapshot} from './academic-store.mjs';
import {HttpError} from './validation.mjs';
import {seal,unseal} from './security.mjs';

const bounded=(value,max,fallback='')=>String(value??fallback).trim().slice(0,max);
const tenantId=origin=>createHash('sha256').update(origin).digest('base64url').slice(0,12);
const courseId=(origin,id)=>`canvas:${tenantId(origin)}:${String(id)}`;
const safeDate=value=>{if(!value)return null;const date=new Date(value);return Number.isFinite(date.getTime())?date.toISOString():null;};
function decodeEntities(value){return value.replace(/&(?:nbsp|amp|lt|gt|quot|#39);/gi,entity=>({'&nbsp;':' ','&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&#39;':"'"})[entity.toLowerCase()]);}
function plainText(value,origin){
 const html=String(value||'').replace(/<a\b[^>]*?\s+href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))[^>]*>([\s\S]*?)<\/a\s*>/gi,(_match,double,single,unquoted,label)=>{
  const address=decodeEntities(double??single??unquoted).trim();
  try{
   const url=new URL(address,origin);
   if(!address||address.startsWith('#')||!['http:','https:'].includes(url.protocol)||url.username||url.password)return label;
   const title=decodeEntities(label.replace(/<[^>]*>/g,'')).trim();
   const safeHref=url.href.replaceAll('&','&amp;');
   return !title||title===address||title===url.href?safeHref:label+' ('+safeHref+')';
  }catch{return label;}
 });
 return bounded(decodeEntities(html.replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,' ')).replace(/[ \t]+/g,' ').replace(/\n\s+/g,'\n'),10000,true);
}
function exactOrigin(value){let url;try{url=new URL(value);}catch{throw new HttpError(400,'Enter the full HTTPS address for your Canvas site');}if(url.protocol!=='https:'||url.pathname!=='/'||url.search||url.hash||url.username||url.password)throw new HttpError(400,'Canvas URL must be an exact HTTPS origin without a path');return url.origin;}
function sameOriginUrl(value,origin,{api=false}={}){let url;try{url=new URL(value,origin);}catch{throw new HttpError(502,'Canvas returned an invalid URL');}if(url.origin!==origin||url.username||url.password||api&&!url.pathname.startsWith('/api/v1/'))throw new HttpError(502,'Canvas returned a cross-origin URL');return url;}
function header(response,name){return response.headers?.get?.(name)||response.headers?.[name]||response.headers?.[name.toLowerCase()]||'';}
async function responseJson(response,label){const raw=await response.text();if(raw.length>4*1024*1024)throw new HttpError(502,`${label} response was too large`);let body;try{body=JSON.parse(raw);}catch{throw new HttpError(502,`${label} returned invalid JSON`);}if(!response.ok){const message=bounded(body?.errors?.[0]?.message||body?.error_description||body?.message||`${label} request failed`,500);throw new HttpError(response.status===401?401:502,message);}return body;}
async function fetchJson(fetcher,url,{token,origin,label='Canvas'}={}){
 const target=sameOriginUrl(url,origin,{api:new URL(url,origin).pathname.startsWith('/api/')});
 let response;try{response=await fetcher(target,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20000),headers:{Accept:'application/json+canvas-string-ids',Authorization:`Bearer ${token}`}});}catch(error){throw new HttpError(502,`${label} could not be reached: ${error.message}`);}
 return {body:await responseJson(response,label),response};
}
function nextLink(value,origin){if(!value)return null;for(const part of value.split(',')){const match=part.match(/^\s*<([^>]+)>\s*;\s*rel="?([^";]+)"?/i);if(match&&match[2].split(/\s+/).includes('next'))return sameOriginUrl(match[1],origin,{api:true}).href;}return null;}
async function pages(fetcher,url,{token,origin,label}){
 const out=[],seen=new Set();let next=sameOriginUrl(url,origin,{api:true}).href;
 for(let page=0;next&&page<200;page++){if(seen.has(next))throw new HttpError(502,'Canvas pagination repeated a page');seen.add(next);const result=await fetchJson(fetcher,next,{token,origin,label});if(!Array.isArray(result.body))throw new HttpError(502,`${label} returned an invalid list`);out.push(...result.body);next=nextLink(header(result.response,'link'),origin);}
 if(next)throw new HttpError(502,'Canvas pagination exceeded 200 pages');return out;
}
function account(db,env,userId){if(!env.canvasReady)throw new HttpError(503,'Canvas access is not configured on this server');const user=db.prepare('SELECT email FROM users WHERE id=?').get(userId);if(!user)throw new HttpError(404,'This WickCentral account is not available');return user;}
function credentials(db,env,userId){account(db,env,userId);const row=db.prepare('SELECT * FROM canvas_connections WHERE user_id=? AND revoked_at IS NULL').get(userId);if(!row?.credentials)throw new HttpError(409,'Connect Canvas first');const origin=exactOrigin(env.canvasOrigin);if(exactOrigin(row.origin)!==origin)throw new HttpError(409,'The configured Canvas site changed. Reconnect with a new access token');const secret=unseal(row.credentials,env.key,'canvas:'+userId);if(secret.kind!=='personal_access_token'||!secret.accessToken)throw new HttpError(409,'Reconnect Canvas with a personal access token');return {row,token:secret.accessToken,origin};}

export async function connectCanvasAccessToken(db,env,userId,{accessToken},{fetcher=fetch,now=Date.now()}={}){
 account(db,env,userId);const canvasOrigin=exactOrigin(env.canvasOrigin),token=String(accessToken||'');
 if(token!==token.trim()||token.length<16||token.length>4096||/[\u0000-\u001f\u007f]/.test(token))throw new HttpError(400,'Enter a valid Canvas access token without surrounding spaces');
 const profile=await fetchJson(fetcher,canvasOrigin+'/api/v1/users/self/profile',{token,origin:canvasOrigin,label:'Canvas profile'}),canvasUser=bounded(profile.body.id,200),name=bounded(profile.body.name,200,'Canvas user');
 if(!canvasUser)throw new HttpError(502,'Canvas profile did not include a user ID');
 const encrypted=seal({kind:'personal_access_token',accessToken:token},env.key,'canvas:'+userId);
 db.prepare("INSERT INTO canvas_connections(user_id,origin,canvas_user_id,canvas_name,credentials,connected_at,last_sync,sync_error,revoked_at,connection_revision,sync_state,next_attempt_at,failure_count) VALUES(?,?,?,?,?,?,NULL,NULL,NULL,1,'idle',?,0) ON CONFLICT(user_id) DO UPDATE SET origin=excluded.origin,canvas_user_id=excluded.canvas_user_id,canvas_name=excluded.canvas_name,credentials=excluded.credentials,connected_at=excluded.connected_at,last_sync=NULL,sync_error=NULL,revoked_at=NULL,connection_revision=canvas_connections.connection_revision+1,sync_state='idle',next_attempt_at=excluded.next_attempt_at,failure_count=0").run(userId,canvasOrigin,canvasUser,name,encrypted,now,now);
 return syncCanvas(db,env,userId,{fetcher,now});
}

function courseRecord(origin,value){const external=bounded(value?.id,200);if(!external)return null;const id=courseId(origin,external),url=sameOriginUrl(value.html_url||`/courses/${encodeURIComponent(external)}`,origin).href;return {id,externalId:external,name:bounded(value.name||value.course_code,200,'Untitled Canvas course'),section:bounded(value.course_code,200),room:'',url};}
function assignmentRecord(origin,course,value){const external=bounded(value?.id,200);if(!external)return null;const submission=value.submission||{},types=Array.isArray(value.submission_types)?value.submission_types:[];let state='NEW';if(submission.excused)state='EXCUSED';else if(submission.workflow_state==='graded')state='RETURNED';else if(['submitted','pending_review'].includes(submission.workflow_state))state='TURNED_IN';return {courseId:course.id,id:external,title:bounded(value.name,500,'Untitled assignment'),description:plainText(value.description,origin),dueAt:safeDate(value.due_at),url:sameOriginUrl(value.html_url||`/courses/${encodeURIComponent(course.externalId)}/assignments/${encodeURIComponent(external)}`,origin).href,state,late:!!submission.late,manualCompletionAllowed:types.length===0||types.some(type=>['none','not_graded','on_paper'].includes(type))};}

export async function syncCanvas(db,env,userId,{fetcher=fetch,now=Date.now()}={}){
 let revision=null;try{const {row,token,origin}=credentials(db,env,userId);revision=row.connection_revision;const url=new URL('/api/v1/courses',origin);url.searchParams.set('enrollment_type','student');url.searchParams.set('enrollment_state','active');url.searchParams.set('per_page','100');
  const rawCourses=await pages(fetcher,url,{token,origin,label:'Canvas courses'}),courses=rawCourses.map(x=>courseRecord(origin,x)).filter(Boolean),assignments=[];
  for(const course of courses){const aurl=new URL(`/api/v1/courses/${encodeURIComponent(course.externalId)}/assignments`,origin);aurl.searchParams.set('include[]','submission');aurl.searchParams.set('override_assignment_dates','true');aurl.searchParams.set('order_by','due_at');aurl.searchParams.set('per_page','100');const values=await pages(fetcher,aurl,{token,origin,label:`Canvas assignments for ${course.name}`});for(const value of values){const item=assignmentRecord(origin,course,value);if(item)assignments.push(item);}}
  const current=db.prepare('SELECT connection_revision,credentials,revoked_at FROM canvas_connections WHERE user_id=?').get(userId);if(!current?.credentials||current.revoked_at||current.connection_revision!==revision)throw new HttpError(409,'Canvas connection changed during sync');
  const report=replaceAcademicSnapshot(db,userId,'canvas',{courses,assignments,warnings:[]},{now});db.prepare('UPDATE canvas_connections SET last_sync=?,sync_error=NULL WHERE user_id=? AND connection_revision=? AND revoked_at IS NULL').run(now,userId,revision);return report;
 }catch(error){if(revision===null)db.prepare('UPDATE canvas_connections SET sync_error=? WHERE user_id=? AND revoked_at IS NULL').run(bounded(error.message,800),userId);else db.prepare('UPDATE canvas_connections SET sync_error=? WHERE user_id=? AND connection_revision=? AND revoked_at IS NULL').run(bounded(error.message,800),userId,revision);throw error;}
}

export function disconnectCanvas(db,env,userId){account(db,env,userId);const changed=db.prepare("UPDATE canvas_connections SET credentials=NULL,revoked_at=?,sync_error=NULL,connection_revision=connection_revision+1,sync_state='blocked',next_attempt_at=NULL,failure_count=0 WHERE user_id=? AND revoked_at IS NULL").run(Date.now(),userId).changes;if(!changed)throw new HttpError(404,'Canvas is not connected');return {ok:true};}

export function canvasConnectionView(db,env,userId){const configured=!!env.canvasReady&&!!db.prepare('SELECT 1 FROM users WHERE id=?').get(userId);if(!configured)return {configured:false,connected:false,name:null,lastSync:null,error:null,origin:null};const row=db.prepare('SELECT canvas_name,last_sync,sync_error,revoked_at FROM canvas_connections WHERE user_id=?').get(userId);return {configured:true,connected:!!row&&!row.revoked_at,name:row&&!row.revoked_at?row.canvas_name:null,lastSync:row&&!row.revoked_at?row.last_sync:null,error:row&&!row.revoked_at?row.sync_error:null,origin:env.canvasOrigin};}

const SUCCESS_INTERVAL=30*60000;
const RETRY_DELAYS=[5,15,30,60,180].map(minutes=>minutes*60000);
export function createCanvasService(db,env,{fetcher=fetch,clock=Date.now,setIntervalFn=setInterval,clearIntervalFn=clearInterval,logger=console}={}){
 const active=new Map();let timer=null,stopping=false,ticking=false;
 function scheduleSuccess(userId){const at=clock();db.prepare("UPDATE canvas_connections SET sync_state='idle',next_attempt_at=?,failure_count=0,sync_error=NULL WHERE user_id=? AND revoked_at IS NULL").run(at+SUCCESS_INTERVAL,userId);}
 function scheduleFailure(userId,error){const row=db.prepare('SELECT failure_count,revoked_at FROM canvas_connections WHERE user_id=?').get(userId);if(!row||row.revoked_at)return;const failures=row.failure_count+1,blocked=error?.status===401,delay=RETRY_DELAYS[Math.min(failures-1,RETRY_DELAYS.length-1)];db.prepare('UPDATE canvas_connections SET sync_state=?,next_attempt_at=?,failure_count=?,sync_error=? WHERE user_id=? AND revoked_at IS NULL').run(blocked?'blocked':'retry',blocked?null:clock()+delay,failures,bounded(error?.message||'Canvas sync failed',800),userId);}
 function run(userId,operation){const running=active.get(userId);if(running)return running;let promise;promise=(async()=>{try{const report=await operation();scheduleSuccess(userId);return report;}catch(error){scheduleFailure(userId,error);throw error;}finally{if(active.get(userId)===promise)active.delete(userId);}})();active.set(userId,promise);return promise;}
 async function tick(){if(stopping||ticking||!env.background||!env.canvasReady)return false;ticking=true;try{const due=db.prepare("SELECT user_id FROM canvas_connections WHERE credentials IS NOT NULL AND revoked_at IS NULL AND sync_state!='blocked' AND next_attempt_at IS NOT NULL AND next_attempt_at<=? ORDER BY next_attempt_at LIMIT 1").get(clock());if(!due)return false;try{await run(due.user_id,()=>syncCanvas(db,env,due.user_id,{fetcher,now:clock()}));}catch(error){logger.error?.('Canvas background sync failed:',error.message);}return true;}finally{ticking=false;}}
 return {
  start(){if(timer||!env.background||!env.canvasReady)return;const wake=()=>{void tick().catch(error=>logger.error?.('Canvas scheduler failed:',error.message));};timer=setIntervalFn(wake,60000);timer?.unref?.();wake();},
  async connect(userId,input){const running=active.get(userId);if(running)await running.catch(()=>{});return run(userId,()=>connectCanvasAccessToken(db,env,userId,input,{fetcher,now:clock()}));},
  syncNow(userId){return run(userId,()=>syncCanvas(db,env,userId,{fetcher,now:clock()}));},
  disconnect(userId){return disconnectCanvas(db,env,userId);},
  view(userId){const view=canvasConnectionView(db,env,userId),row=view.connected?db.prepare('SELECT sync_state,next_attempt_at FROM canvas_connections WHERE user_id=?').get(userId):null;return {...view,automatic:!!(view.connected&&env.background),syncEveryMinutes:30,nextSync:row?.next_attempt_at||null,syncState:row?.sync_state||null};},
  async stop(){stopping=true;if(timer){clearIntervalFn(timer);timer=null;}await Promise.allSettled([...active.values()]);},
  tick,
  get busy(){return ticking||active.size>0;}
 };
}
