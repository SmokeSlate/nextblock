import {applyAssignmentNames} from './academic-store.mjs';
import {createHash} from 'node:crypto';
import webpush from 'web-push';
import {schoolDate,schoolMinutes,ZONE} from '../public/core/schedule.js';
import {northHighlightItems,isClosedMenu} from '../public/core/lunch-menu.js';
import {HttpError} from './validation.mjs';
import {clipText,lunchSummary,lunchView} from './lunch-ai.mjs';

const defaultPreferences=()=>({assignments:true,announcements:true,lunch:true});
const subscriptionId=endpoint=>createHash('sha256').update(endpoint).digest('hex');
const bool=(value,name)=>{if(typeof value!=='boolean')throw new HttpError(400,`${name} must be true or false`);return value;};
const clip=(value,max)=>clipText(String(value||'').replace(/\s+/g,' ').trim(),max).trimEnd();
const knownPushHost=host=>['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com','push.opera.com'].includes(host)||host.endsWith('.notify.windows.com');

function validSubscription(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new HttpError(400,'Use a valid push subscription');
 let endpoint;try{endpoint=new URL(value.endpoint);}catch{throw new HttpError(400,'Use a valid push endpoint');}
 if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password||endpoint.href.length>2048)throw new HttpError(400,'Push endpoints must use HTTPS');
 if(!knownPushHost(endpoint.hostname.toLowerCase()))throw new HttpError(400,'Unsupported Web Push provider');
 const p256dh=value.keys?.p256dh,auth=value.keys?.auth,encoded=/^[A-Za-z0-9_-]+$/;
 if(typeof p256dh!=='string'||p256dh.length<40||p256dh.length>200||!encoded.test(p256dh)||typeof auth!=='string'||auth.length<8||auth.length>100||!encoded.test(auth))throw new HttpError(400,'Invalid push subscription keys');
 return {endpoint:endpoint.href,p256dh,auth};
}

function preferenceRow(db,userId){
 const row=db.prepare('SELECT assignments,announcements,lunch FROM notification_preferences WHERE user_id=?').get(userId);
 return row?{assignments:!!row.assignments,announcements:!!row.announcements,lunch:!!row.lunch}:defaultPreferences();
}

function lunchPayload(db,date){
 const names={north:'North',south:'South Campus'},menus=lunchView(db,{start:date,end:date}).filter(menu=>menu.items.length&&!isClosedMenu(menu.items));
 if(!menus.length)return null;
 const body=menus.map(menu=>{const source=menu.school==='north'?northHighlightItems(menu.items):menu.items;return `${names[menu.school]||menu.school}: ${lunchSummary(source.length?source:menu.items,{maxItems:2,maxLength:68})}`;}).join(' · ');
 return{kind:'lunch',title:'Lunch today',body:clip(body,180),url:'/#lunch',tag:`lunch-${date}`};
}

function assignmentPayload(row,due,now){
 const sameDay=schoolDate(due)===schoolDate(new Date(now));
 const time=due.toLocaleTimeString('en-US',{timeZone:ZONE,hour:'numeric',minute:'2-digit'});
 return {kind:'assignment',title:clip(row.title,110),body:clip(`${row.course_name} · Due ${sameDay?'today':'tomorrow'} at ${time}`,180),url:'/#planner',tag:`assignment-${row.course_id}-${row.id}`};
}

function eventsFor(db,userId,preferences,now){
 const events=[];
 if(preferences.assignments){
  const day=86400000,limit=now+day;
  // Bound the due-date index scan, allowing a day on either side for UTC offsets.
  // The Date comparison below still decides the exact 24-hour window.
  const start=new Date(now-day).toISOString().slice(0,10);
  const end=new Date(limit+2*day).toISOString().slice(0,10);
  const rows=db.prepare(`
   SELECT a.course_id,a.id,a.title,a.due_at,c.name course_name
   FROM assignments a
   JOIN courses c ON c.user_id=a.user_id AND c.id=a.course_id
   LEFT JOIN course_preferences p ON p.user_id=a.user_id AND p.canonical_id=a.course_id
   LEFT JOIN assignment_overrides o ON o.user_id=a.user_id AND o.course_id=a.course_id AND o.assignment_id=a.id
   WHERE a.user_id=? AND (a.due_at IS NULL)=0 AND a.due_at>=? AND a.due_at<?
    AND a.state NOT IN ('TURNED_IN','RETURNED','EXCUSED')
    AND o.completed_at IS NULL AND COALESCE(p.disposition,'visible')='visible'
  `).all(userId,start,end);
  applyAssignmentNames(db,userId,rows);
  for(const row of rows){
   // A calendar date has no deadline time. Parsing it as UTC would send a push the evening before.
   if(row.due_at.length<=10)continue;
   const due=new Date(row.due_at);
   if(due>now&&due<=limit)events.push({key:`assignment:${row.course_id}:${row.id}:${row.due_at}`,payload:assignmentPayload(row,due,now)});
  }
 }
 const instant=new Date(now), minutes=schoolMinutes(instant);
 if(!preferences.announcements&&minutes<480)return events;
 const date=schoolDate(instant);
 if(preferences.announcements){
  for(const row of db.prepare('SELECT id,title,body,start_date,end_date,severity FROM announcements WHERE start_date<=? AND end_date>=? ORDER BY start_date,id').all(date,date))events.push({key:`announcement:${row.id}:${row.start_date}:${row.end_date}`,payload:{kind:'announcement',title:clip(row.title,110),body:clip(row.body,180),url:'/#today',tag:`announcement-${row.id}`,urgent:row.severity==='urgent'}});
 }
 if(minutes>=480){
  // Match the null-sort expression in tasks_by_user_due so SQLite can seek to today's date.
  const reminders=db.prepare(`SELECT t.id,t.title FROM tasks t JOIN task_details d ON d.task_id=t.id
   WHERE t.user_id=? AND t.done=0 AND (t.due_date IS NULL)=0 AND t.due_date=? AND d.notify=1`).all(userId,date);
  for(const task of reminders)events.push({key:`task:${task.id}:${date}`,payload:{kind:'task',title:clip(task.title,110),body:'Personal reminder due today',url:'/#reminders',tag:`task-${task.id}`}});
 }
 if(preferences.lunch&&minutes>=600&&minutes<720){const payload=lunchPayload(db,date);if(payload)events.push({key:`lunch:${date}`,payload});}
 return events;
}

export function createNotificationService(db,env,{send,clock=Date.now,logger=console}={}){
 const available=!!(env.pushPublicKey&&env.pushPrivateKey&&env.pushSubject);
 let deliver=send;
 if(!deliver&&available){webpush.setVapidDetails(env.pushSubject,env.pushPublicKey,env.pushPrivateKey);deliver=(subscription,payload)=>webpush.sendNotification(subscription,JSON.stringify(payload),{TTL:3600,urgency:payload.urgent?'high':'normal'});}
 // A push endpoint does not identify the site that registered it. At cutover,
 // untagged registrations must opt in on the new site before any more sends.
 const origin=env.origin||'';
 const active=origin==='https://nextblock.fyi'?'origin=?':'(origin=? OR origin IS NULL)';
 const registered=db.prepare(`SELECT 1 FROM push_subscriptions WHERE user_id=? AND id=? AND ${active}`);
 // A queued request may outlive a change of account, origin, or device keys.
 const registration='id=? AND user_id=? AND origin IS ? AND p256dh=? AND auth=? AND created_at=?';
 const current=db.prepare(`SELECT 1 FROM push_subscriptions WHERE ${registration}`);
 const revoke=db.prepare(`DELETE FROM push_subscriptions WHERE ${registration}`);
 const identity=row=>[row.id,row.user_id,row.origin,row.p256dh,row.auth,row.created_at];
 const hasDevice=(userId,endpoint)=>!!registered.get(userId,subscriptionId(endpoint),origin);
 const view=userId=>({available,publicKey:available?env.pushPublicKey:'',deviceCount:db.prepare(`SELECT COUNT(*) n FROM push_subscriptions WHERE user_id=? AND ${active}`).get(userId,origin).n,preferences:preferenceRow(db,userId)});
 async function subscribe(userId,value){
  if(!available)throw new HttpError(503,'Push notifications are not configured');
  const item=validSubscription(value),id=subscriptionId(item.endpoint),now=clock(),existing=db.prepare('SELECT user_id FROM push_subscriptions WHERE id=?').get(id);
  if(existing&&existing.user_id!==userId)db.prepare('DELETE FROM push_subscriptions WHERE id=?').run(id);
  db.prepare('INSERT INTO push_subscriptions(id,user_id,endpoint,p256dh,auth,created_at,last_seen,origin) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET origin=excluded.origin,user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth,last_seen=excluded.last_seen').run(id,userId,item.endpoint,item.p256dh,item.auth,now,now,origin);
  db.prepare('INSERT OR IGNORE INTO notification_preferences(user_id,assignments,announcements,lunch,updated_at) VALUES(?,?,?,?,?)').run(userId,1,1,1,now);
  return {subscribed:true,deviceCount:view(userId).deviceCount};
 }
 function unsubscribe(userId,endpoint){
  if(typeof endpoint!=='string'||endpoint.length>2048)throw new HttpError(400,'Use a valid push endpoint');
  return {removed:db.prepare('DELETE FROM push_subscriptions WHERE id=? AND user_id=?').run(subscriptionId(endpoint),userId).changes>0,deviceCount:view(userId).deviceCount};
 }
 function updatePreferences(userId,value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new HttpError(400,'Use valid notification preferences');
  const current=preferenceRow(db,userId),next={assignments:value.assignments===undefined?current.assignments:bool(value.assignments,'assignments'),announcements:value.announcements===undefined?current.announcements:bool(value.announcements,'announcements'),lunch:value.lunch===undefined?current.lunch:bool(value.lunch,'lunch')},now=clock();
  db.prepare('INSERT INTO notification_preferences(user_id,assignments,announcements,lunch,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET assignments=excluded.assignments,announcements=excluded.announcements,lunch=excluded.lunch,updated_at=excluded.updated_at').run(userId,Number(next.assignments),Number(next.announcements),Number(next.lunch),now);return next;
 }
 async function attempt(row,payload){
  try{await deliver({endpoint:row.endpoint,keys:{p256dh:row.p256dh,auth:row.auth}},payload);return 'sent';}
  catch(error){
   if([404,410].includes(error?.statusCode))return revoke.run(...identity(row)).changes?'removed':'stale';
   logger.error?.('Push notification failed:',clip(error?.message||error,300));
   return 'failed';
  }
 }
 async function sendTest(userId){
  if(!available||!deliver)throw new HttpError(503,'Push notifications are not configured');
  const rows=db.prepare(`SELECT * FROM push_subscriptions WHERE user_id=? AND ${active} ORDER BY created_at LIMIT 20`).all(userId,origin);if(!rows.length)throw new HttpError(400,'Turn on notifications on this device first');
  let sent=0,removed=0;
  for(const row of rows){
   if(!current.get(...identity(row)))continue;
   const result=await attempt(row,{kind:'test',title:'Next Block notifications are on',body:'Assignment reminders, lunch menus, and school alerts can reach this device.',url:'/#settings',tag:'wickcentral-test'});
   if(result==='sent')sent++;
   if(result==='removed')removed++;
  }
  return {sent,removed};
 }
 async function tick(){
  if(!available||!deliver)return 0;const now=clock();db.prepare('DELETE FROM notification_deliveries WHERE sent_at<?').run(now-90*86400000);let sent=0;
  const page=db.prepare(`SELECT * FROM push_subscriptions WHERE ${active} AND id>? AND created_at<=? ORDER BY id LIMIT 500`);
  const sentBefore=db.prepare('SELECT 1 FROM notification_deliveries WHERE subscription_id=? AND event_key=?');
  const record=db.prepare('INSERT OR IGNORE INTO notification_deliveries VALUES(?,?,?)');
  let after='';
  while(true){
   const rows=page.all(origin,after,now);
   if(!rows.length)break;
   after=rows.at(-1).id;
   for(const row of rows){
    for(const event of eventsFor(db,row.user_id,preferenceRow(db,row.user_id),now)){
     // Logout can revoke a device while an earlier delivery is in flight.
     if(!current.get(...identity(row)))break;
     if(sentBefore.get(row.id,event.key))continue;
     const result=await attempt(row,event.payload);
     if(result==='removed'||result==='stale')break;
     if(result==='sent'&&current.get(...identity(row))){
      record.run(row.id,event.key,now);
      sent++;
     }
    }
   }
  }
  return sent;
 }
 return {view,hasDevice,subscribe,unsubscribe,updatePreferences,sendTest,tick};
}
