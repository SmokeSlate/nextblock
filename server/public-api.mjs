import {randomUUID} from 'node:crypto';
import {randomToken,hash,readJson} from './security.mjs';
import {HttpError,text,date,object,settings as validateSettings} from './validation.mjs';
import {transaction,publicUser,getConfig,getExceptions,classmates} from './db.mjs';
import {daySchedule,addDays,schoolDate,zonedInstant,BLOCKS} from '../public/core/schedule.js';
import {schedulePresentation} from '../public/core/schedule-presentation.js';
import {scheduleIcal} from './ical.mjs';
import {assignmentPage,assignmentViews,courseViews,mergeCourseNames,setAssignmentCompletion,applyCourseDisposition} from './academic-store.mjs';
import {lunchView} from './lunch-ai.mjs';
import {setAssignmentEstimate} from './estimates.mjs';
import {deleteTask,listTasks,readTask,saveTask} from './tasks.mjs';
import {COMPLETE_ASSIGNMENT_STATES} from '../public/core/assignments.js';
import {courseChatFlags,listCourseChat,postCourseChat} from './course-chat.mjs';
import {clubDirectory,clubDetail,joinClub,leaveClub,clubRoster,manageClubMember} from './clubs.mjs';

const TOKEN_PREFIX='wc_pat_';
const listNumber=(value,{fallback,min=0,max})=>{const n=value===null||value===''?fallback:Number(value);if(!Number.isInteger(n)||n<min||n>max)throw new HttpError(400,`Use an integer from ${min} to ${max}`);return n;};
const page=url=>({limit:listNumber(url.searchParams.get('limit'),{fallback:100,min:1,max:500}),offset:listNumber(url.searchParams.get('offset'),{fallback:0,min:0,max:10000})});
const collection=(items,{limit,offset})=>({data:items.slice(offset,offset+limit),meta:{count:items.length,limit,offset}});
const preferences=row=>row?{assignments:!!row.assignments,announcements:!!row.announcements,lunch:!!row.lunch}:{assignments:true,announcements:true,lunch:true};

import {normalizeScopes,permissions,enforceScope,requiredScope,permits} from './scopes.mjs';
import {readStream,dismissStream} from './classroom-stream.mjs';

export function listApiTokens(db,userId,{now=Date.now()}={}){
 return db.prepare('SELECT id,name,scope,prefix,created_at,last_used_at,expires_at FROM api_tokens WHERE user_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY created_at DESC').all(userId,now).map(row=>({id:row.id,name:row.name,scopes:row.scope.split(' '),prefix:row.prefix,createdAt:row.created_at,lastUsedAt:row.last_used_at,expiresAt:row.expires_at}));
}

export function issueApiToken(db,userId,input,{now=Date.now()}={}){
 object(input);const name=text(input.name,80),days=input.expiresInDays===undefined?365:listNumber(input.expiresInDays,{fallback:365,min:1,max:3650});
 if(db.prepare('SELECT COUNT(*) n FROM api_tokens WHERE user_id=? AND revoked_at IS NULL AND expires_at>?').get(userId,now).n>=20)throw new HttpError(400,'Revoke an API token before creating another');
 const scope=normalizeScopes(input.scopes===undefined?['api']:input.scopes);
 const token=TOKEN_PREFIX+randomToken(),id=randomUUID(),record={id,name,scopes:scope.split(' '),prefix:token.slice(0,16),createdAt:now,lastUsedAt:null,expiresAt:now+days*86400000};
 db.prepare('INSERT INTO api_tokens(id,user_id,name,token_hash,prefix,created_at,last_used_at,expires_at,revoked_at,scope) VALUES(?,?,?,?,?,?,NULL,?,NULL,?)').run(id,userId,name,hash(token),record.prefix,now,record.expiresAt,scope);
 return {token,record};
}

export function revokeApiToken(db,userId,id,{now=Date.now()}={}){
 if(typeof id!=='string'||id.length>100)throw new HttpError(404,'API token not found');
 const result=db.prepare('UPDATE api_tokens SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL').run(now,id,userId);
 if(!result.changes)throw new HttpError(404,'API token not found');return {revoked:true};
}

export function authenticateApiToken(db,authorization,{now=Date.now()}={}){
 const match=typeof authorization==='string'&&authorization.match(/^Bearer (wc_pat_[A-Za-z0-9_-]{43})$/);
 if(!match)throw new HttpError(401,'Use a valid Next Block bearer token');
 const row=db.prepare('SELECT t.id token_id,t.scope,t.last_used_at,u.*,c.health_state bridge_health_state,c.last_success bridge_last_success,c.last_seen bridge_last_seen,c.revoked_at bridge_revoked_at FROM api_tokens t JOIN users u ON u.id=t.user_id LEFT JOIN apps_script_connections c ON c.user_id=u.id WHERE t.token_hash=? AND t.revoked_at IS NULL AND t.expires_at>?').get(hash(match[1]),now);
 if(!row||row.account_status!=='active')throw new HttpError(401,'API token is invalid, expired, or revoked');
 if(!row.last_used_at||now-row.last_used_at>60000)db.prepare('UPDATE api_tokens SET last_used_at=? WHERE id=?').run(now,row.token_id);
 const {token_id,last_used_at,scope,...user}=row;return {user,scope,tokenId:token_id};
}

function settingsFor(db,userId){const row=db.prepare('SELECT settings FROM users WHERE id=?').get(userId);if(!row)throw new HttpError(404,'Account not found');return JSON.parse(row.settings);}
const courseFields=['courseNames','courseBlocks','hiddenCourses','manualClasses'];
function visibleSettings(settings,scope){
 if(permits(scope,'courses:read'))return settings;
 return Object.fromEntries(Object.entries(settings).filter(([key])=>!courseFields.includes(key)));
}
function editManualClasses(current,edits){
 if(!Array.isArray(edits)||!edits.length||edits.length>200)throw new HttpError(400,'Invalid class edits');
 const rows=new Map(current.map(row=>[row.id,row])),seen=new Set();
 for(const edit of edits){
  const {id,create,remove}=object(edit);
  if(typeof id!=='string'||seen.has(id)||create&&remove)throw new HttpError(400,'Invalid or duplicate class edit');
  seen.add(id);
  if(create===true?rows.has(id):!rows.has(id))throw new HttpError(409,'Classes changed. Refresh before editing this class.');
  if(remove===true)rows.delete(id);
  else rows.set(id,{...rows.get(id),...edit});
 }
 return [...rows.values()];
}
function saveSettings(db,env,user,body){
 const before=settingsFor(db,user.id),profile=publicUser(user,env);
 if(body.lunchOrderEdit!==undefined){
  if(body.lunchOrderDays!==undefined)throw new HttpError(400,'Choose a single lunch edit or a full list');
  const edit=object(body.lunchOrderEdit),day=date(edit.date),days={...before.lunchOrderDays};
  if(edit.order===null)delete days[day];
  else days[day]=edit.order;
  body={...body,lunchOrderDays:days};
 }
 if(body.manualClassEdits!==undefined){
  if(body.manualClasses!==undefined)throw new HttpError(400,'Choose either individual edits or a class list');
  body={...body,manualClasses:editManualClasses(before.manualClasses||[],body.manualClassEdits)};
 }
 const patch=validateSettings(body,{partialBlocks:true});
 mergeCourseNames(db,user.id,before,patch);
 if(patch.courseBlocks){
  const own=new Set(db.prepare('SELECT id FROM courses WHERE user_id=?').all(user.id).map(row=>row.id));
  if(Object.keys(patch.courseBlocks).some(id=>!own.has(id)))throw new HttpError(403,'Only your imported courses can be mapped');
 }
 for(const key of ['blockNames','rooms','courseBlocks']){
  if(patch[key])patch[key]={...before[key],...patch[key]};
 }
 const {displayName,...rest}=patch,next={...before,...rest};if(next.discoverable&&!profile.studentVerified)throw new HttpError(403,'Verify your student enrollment before enabling classmate matching');
 if(displayName!==undefined)db.prepare('UPDATE users SET settings=?,name=?,display_name_customized=1 WHERE id=?').run(JSON.stringify(next),displayName,user.id);else db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(next),user.id);return {...next,displayName:displayName??user.name};
}
function assignments(db,userId,url){
 const status=url.searchParams.get('status')||'upcoming';if(!['upcoming','completed','all'].includes(status))throw new HttpError(400,'status must be upcoming, completed, or all');
 const courseId=url.searchParams.get('courseId'),from=url.searchParams.get('dueFrom'),through=url.searchParams.get('dueThrough');if(from)date(from);if(through)date(through);if(from&&through&&through<from)throw new HttpError(400,'dueThrough must not precede dueFrom');
 const pagination=page(url);
 // The calendar helpers require a four-digit local year and a representable following day.
 if((from&&from<'1000-01-01')||(through&&(through<'1000-01-01'||through==='9999-12-31'))){
  const items=assignmentViews(db,userId).filter(item=>{
   if(courseId&&item.course_id!==courseId)return false;
   if(status!=='all'&&(status==='completed')!==COMPLETE_ASSIGNMENT_STATES.has(item.state))return false;
   const due=item.due_at?schoolDate(new Date(item.due_at)):'';
   return !!due&&(!from||due>=from)&&(!through||due<=through);
  }).map(item=>({...item,late:!!item.late}));
  return collection(items,pagination);
 }
 return assignmentPage(db,userId,{status,courseId,from:from?zonedInstant(from,'00:00').toISOString():null,until:through?zonedInstant(addDays(through,1),'00:00').toISOString():null,...pagination});
}
function notificationPreferences(db,userId){return preferences(db.prepare('SELECT assignments,announcements,lunch FROM notification_preferences WHERE user_id=?').get(userId));}
function updateNotificationPreferences(db,userId,value){object(value);const next={...notificationPreferences(db,userId)};for(const key of ['assignments','announcements','lunch'])if(value[key]!==undefined){if(typeof value[key]!=='boolean')throw new HttpError(400,`${key} must be true or false`);next[key]=value[key];}db.prepare('INSERT INTO notification_preferences(user_id,assignments,announcements,lunch,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET assignments=excluded.assignments,announcements=excluded.announcements,lunch=excluded.lunch,updated_at=excluded.updated_at').run(userId,Number(next.assignments),Number(next.announcements),Number(next.lunch),Date.now());return next;}

export async function apiV1Route({db,env,req,res,url,json,user,scope}){
 const path=url.pathname,method=req.method||'GET',userId=user.id;
 enforceScope(scope,path,method);
 if(path==='/api/v1/stream'&&method==='GET')return json(res,{...readStream(db,userId),canDismiss:permits(scope,'stream:write')});
 if(path==='/api/v1/stream'&&method==='PATCH')return json(res,dismissStream(db,userId,object(await readJson(req)).ids));
 if(path==='/api/v1'&&method==='GET')return json(res,{version:'v1',resources:['me','schedule','courses','assignments','tasks','lunch','stream','announcements','notifications','settings','clubs','calendar.ics'],openapi:env.origin+'/api/v1/openapi.json'});
 if(path==='/api/v1/me'&&method==='GET'){
  const data=publicUser(user,env);
  if(data.syncError&&!permits(scope,'courses:read'))data.syncError='School sync needs attention. Check Connections in Next Block.';
  return json(res,{data});
 }
 if(path==='/api/v1/settings'&&method==='GET')return json(res,{data:visibleSettings({...settingsFor(db,userId),displayName:user.name},scope)});
 if(path==='/api/v1/settings'&&method==='PATCH'){
  const body=object(await readJson(req));
  if((Object.hasOwn(body,'manualClassEdits')||courseFields.some(key=>Object.hasOwn(body,key)))&&!permits(scope,'courses:write'))throw new HttpError(403,'Changing class settings requires courses:write');
  return json(res,{data:visibleSettings(saveSettings(db,env,user,body),scope)});
 }
 if(path==='/api/v1/schedule'&&method==='GET'){
  const start=date(url.searchParams.get('start')||schoolDate()),days=listNumber(url.searchParams.get('days'),{fallback:7,min:1,max:90});
  const config=getConfig(db),exceptions=getExceptions(db),settings=settingsFor(db,userId);
  const presentation=schedulePresentation(settings,courseViews(db,userId).courses);
  const data=Array.from({length:days},(_,i)=>{
   const day=daySchedule(addDays(start,i),config,exceptions,settings);
   const {slots,variants}=day.exception||{};
   const fixedLunchOrder=!!slots&&!variants?.variant1&&!variants?.variant2;
   return {...day,fixedLunchOrder,slots:presentation.displaySlots(day.slots)};
  });
  return json(res,{data,meta:{start,days}});
 }
 if(path==='/api/v1/courses'&&method==='GET'){const p=page(url),settings=settingsFor(db,userId),views=courseViews(db,userId),chats=courseChatFlags(db,userId),items=views.courses.map(course=>({
   ...course,...(Object.hasOwn(settings.courseNames||{},course.id)?{name:settings.courseNames[course.id],originalName:course.name}:{}),block:settings.courseBlocks?.[course.id]||null,
   chatEnabled:chats.get(course.id)||false
  }));
  for(const entry of settings.manualClasses||[])items.push({...entry,block:entry.block||null,source:'manual',section:'Manual class',visibility:'visible',chatEnabled:false});
  return json(res,{...collection(items,p),removed:views.removed});}
 const courseMatch=path.match(/^\/api\/v1\/courses\/([^/]+)$/);
 if(courseMatch&&method==='PATCH'){
  const id=decodeURIComponent(courseMatch[1]),{block,disposition}=object(await readJson(req));
  if(block!==undefined){
   if(!BLOCKS.includes(block)&&block!=='')throw new HttpError(400,'block must be A through G or empty');
   if(disposition==='removed')throw new HttpError(400,'Cannot assign a block while removing a course');
  }
  const updated=transaction(db,()=>{
   if(disposition!==undefined)applyCourseDisposition(db,userId,id,disposition);
   if(block!==undefined){
    if(!db.prepare('SELECT 1 FROM courses WHERE user_id=? AND id=?').get(userId,id))throw new HttpError(404,'Course not found');
    saveSettings(db,env,user,{courseBlocks:{[id]:block}});
   }
   return courseViews(db,userId).courses.find(course=>course.id===id)||null;
  });
  return json(res,{data:updated});
 }
 const memberMatch=path.match(/^\/api\/v1\/courses\/([^/]+)\/classmates$/);
 if(memberMatch&&method==='GET'){const id=decodeURIComponent(memberMatch[1]),profile=publicUser(user,env);if(!db.prepare('SELECT 1 FROM courses WHERE user_id=? AND id=?').get(userId,id))throw new HttpError(404,'Course not found');if(!profile.studentVerified)throw new HttpError(403,'Student verification expired');return json(res,{data:classmates(db,user,id,env)});}
 const chatMatch=path.match(/^\/api\/v1\/courses\/([^/]+)\/chat$/);
 if(chatMatch&&method==='GET')return json(res,{data:listCourseChat(db,env,user,decodeURIComponent(chatMatch[1]))});
 if(chatMatch&&method==='POST'){const body=object(await readJson(req));return json(res,{data:postCourseChat(db,env,user,decodeURIComponent(chatMatch[1]),body.body)},201);}
 if(path==='/api/v1/clubs'&&method==='GET'){const p=page(url);return json(res,collection(clubDirectory(db,userId),p));}
 const clubMatch=path.match(/^\/api\/v1\/clubs\/([^/]+)$/);
 if(clubMatch&&method==='GET')return json(res,{data:clubDetail(db,userId,decodeURIComponent(clubMatch[1]))});
 const clubMembershipMatch=path.match(/^\/api\/v1\/clubs\/([^/]+)\/membership$/);
 if(clubMembershipMatch&&method==='POST')return json(res,{data:joinClub(db,userId,decodeURIComponent(clubMembershipMatch[1]))},201);
 if(clubMembershipMatch&&method==='DELETE')return json(res,{data:leaveClub(db,userId,decodeURIComponent(clubMembershipMatch[1]))});
 const clubRosterMatch=path.match(/^\/api\/v1\/clubs\/([^/]+)\/members$/);
 if(clubRosterMatch&&method==='GET')return json(res,{data:clubRoster(db,userId,decodeURIComponent(clubRosterMatch[1]))});
 const clubMemberMatch=path.match(/^\/api\/v1\/clubs\/([^/]+)\/members\/([^/]+)$/);
 if(clubMemberMatch&&method==='PATCH'){const body=object(await readJson(req));return json(res,{data:manageClubMember(db,userId,decodeURIComponent(clubMemberMatch[1]),decodeURIComponent(clubMemberMatch[2]),body)});}
 if(path==='/api/v1/assignments'&&method==='GET')return json(res,assignments(db,userId,url));
 const estimateMatch=path.match(/^\/api\/v1\/assignments\/([^/]+)\/([^/]+)\/estimate$/);
 if(estimateMatch&&method==='PATCH'){
  const body=object(await readJson(req));
  return json(res,{data:setAssignmentEstimate(db,userId,decodeURIComponent(estimateMatch[1]),decodeURIComponent(estimateMatch[2]),body.estimate_minutes)});
 }
 const completionMatch=path.match(/^\/api\/v1\/assignments\/([^/]+)\/([^/]+)\/completion$/);if(completionMatch&&method==='PATCH'){const body=object(await readJson(req));return json(res,{data:setAssignmentCompletion(db,userId,decodeURIComponent(completionMatch[1]),decodeURIComponent(completionMatch[2]),body.done)});}
 if(path==='/api/v1/tasks'&&method==='GET')return json(res,listTasks(db,userId,page(url)));
 if(path==='/api/v1/tasks'&&method==='POST')return json(res,{data:saveTask(db,userId,await readJson(req))},201);
 const taskMatch=path.match(/^\/api\/v1\/tasks\/([^/]+)$/);
 if(taskMatch&&['GET','PATCH','DELETE'].includes(method)){
  const id=decodeURIComponent(taskMatch[1]);
  if(method==='GET')return json(res,{data:readTask(db,userId,id)});
  if(method==='PATCH')return json(res,{data:saveTask(db,userId,await readJson(req),id)});
  deleteTask(db,userId,id);res.statusCode=204;return res.end();
 }
 if(path==='/api/v1/lunch'&&method==='GET'){
  const p=page(url),startParam=url.searchParams.get('start'),endParam=url.searchParams.get('end'),daysParam=url.searchParams.get('days'),school=url.searchParams.get('school');
  if(school&&!['north','south'].includes(school))throw new HttpError(400,'school must be north or south');
  if(startParam&&endParam&&daysParam)throw new HttpError(400,'Use either days or end with start, not both');
  let start,end;
  if(endParam){
   end=date(endParam);
   if(startParam){
    start=date(startParam);
    if(end<start)throw new HttpError(400,'end must not precede start');
    if(Math.round((Date.parse(end)-Date.parse(start))/86400000)>366)throw new HttpError(400,'Request at most 367 days');
   }else{
    const days=listNumber(daysParam,{fallback:7,min:1,max:90});
    start=date(addDays(end,-(days-1)));
   }
  }else{
   start=date(startParam||schoolDate());
   const days=listNumber(daysParam,{fallback:7,min:1,max:90});
   end=date(addDays(start,days-1));
  }
  if(start<'0001-01-01'||end<'0001-01-01')throw new HttpError(400,'Use a valid YYYY-MM-DD date');
  const items=lunchView(db,{start,end,school});
  return json(res,collection(items,p));
 }
 if(path==='/api/v1/announcements'&&method==='GET'){const p=page(url),on=url.searchParams.get('date');if(on)date(on);const items=db.prepare('SELECT id,title,body,start_date,end_date,severity FROM announcements ORDER BY start_date DESC,id').all().filter(item=>!on||item.start_date<=on&&item.end_date>=on);return json(res,collection(items,p));}
 if(path==='/api/v1/notifications'&&method==='GET')return json(res,{data:notificationPreferences(db,userId)});
 if(path==='/api/v1/notifications'&&method==='PATCH')return json(res,{data:updateNotificationPreferences(db,userId,await readJson(req))});
 if(path==='/api/v1/calendar.ics'&&method==='GET'){const start=date(url.searchParams.get('start')||schoolDate()),end=date(url.searchParams.get('end')||addDays(start,30));const learning=courseViews(db,userId),settings=schedulePresentation(settingsFor(db,userId),learning.courses).calendarSettings(),output=scheduleIcal({start,end,config:getConfig(db),exceptions:getExceptions(db),settings,userId:hash(userId).slice(0,16)});res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="nextblock-schedule.ics"','Cache-Control':'no-store','Access-Control-Allow-Origin':'*'});return res.end(output);}
 throw new HttpError(404,'API v1 route not found');
}

 export function openApiSpec(origin){
 const paths={};for(const [path,methods] of Object.entries({'/api/v1':{get:'Discover resources'},'/api/v1/me':{get:'Read profile'},'/api/v1/schedule':{get:'Read schedules'},'/api/v1/courses':{get:'List courses'},'/api/v1/courses/{courseId}':{patch:'Set course block or visibility'},'/api/v1/courses/{courseId}/classmates':{get:'List opted-in classmates'},'/api/v1/courses/{courseId}/chat':{get:'Read class chat',post:'Send a class message'},'/api/v1/clubs':{get:'List clubs'},'/api/v1/clubs/{clubId}':{get:'Read club details'},'/api/v1/clubs/{clubId}/membership':{post:'Join or request a club',delete:'Leave a club'},'/api/v1/clubs/{clubId}/members':{get:'Read club roster as a leader'},'/api/v1/clubs/{clubId}/members/{userId}':{patch:'Manage club membership as a leader'},'/api/v1/assignments':{get:'List assignments'},'/api/v1/assignments/{courseId}/{assignmentId}/completion':{patch:'Set completion'},'/api/v1/assignments/{courseId}/{assignmentId}/estimate':{patch:'Set or clear a personal time estimate'},'/api/v1/tasks':{get:'List tasks',post:'Create a task'},'/api/v1/tasks/{taskId}':{get:'Read a task',patch:'Update a task',delete:'Delete a task'},'/api/v1/lunch':{get:'List lunch menus'},'/api/v1/stream':{get:'Read Classroom stream posts',patch:'Dismiss Classroom alerts'},'/api/v1/announcements':{get:'List notices'},'/api/v1/notifications':{get:'Read notification preferences',patch:'Update notification preferences'},'/api/v1/settings':{get:'Read settings',patch:'Update settings'},'/api/v1/calendar.ics':{get:'Download a calendar snapshot'}}))paths[path]=Object.fromEntries(Object.entries(methods).map(([method,summary])=>[method,{summary,security:[{bearerAuth:[]},{oauth2:[requiredScope(path,method)].filter(Boolean)}],responses:{200:{description:'Success'},400:{description:'Invalid request'},401:{description:'Invalid token'},403:{description:'Insufficient permissions'},404:{description:'Not found'}}}]));
 paths['/api/v1/lunch'].get.parameters=[
  {name:'start',in:'query',schema:{type:'string',format:'date'},description:'Inclusive start date (YYYY-MM-DD, Eastern calendar date)'},
  {name:'end',in:'query',schema:{type:'string',format:'date'},description:'Inclusive end date (YYYY-MM-DD); combine with start for up to 367 days or with days to read backward'},
  {name:'days',in:'query',schema:{type:'integer',minimum:1,maximum:90,default:7},description:'Number of days to read from start or backward from end'},
  {name:'school',in:'query',schema:{type:'string',enum:['north','south']},description:'Filter by school'},
  {name:'limit',in:'query',schema:{type:'integer',minimum:1,maximum:500,default:100}},
  {name:'offset',in:'query',schema:{type:'integer',minimum:0,maximum:10000,default:0}}
 ];
 return {openapi:'3.1.0',info:{title:'Next Block API',version:'1.0.0',description:'User-owned schedules, coursework, Classroom streams, tasks, lunch menus, notices and preferences. Native and browser apps use OAuth 2.0 authorization code with S256 PKCE.'},servers:[{url:origin}],components:{securitySchemes:{bearerAuth:{type:'http',scheme:'bearer',description:'Personal API token'},oauth2:{type:'oauth2',description:'Public clients use authorization code with S256 PKCE and no client secret.',flows:{authorizationCode:{authorizationUrl:origin+'/oauth/authorize',tokenUrl:origin+'/oauth/token',refreshUrl:origin+'/oauth/token',scopes:permissions}}}}},paths};
}
