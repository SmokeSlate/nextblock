import {addDays,schoolDate,validDate,weekday} from '../public/core/schedule.js';
import {getConfig,transaction} from './db.mjs';

export const SOUTH_LUNCH_API='https://api.south.example/menu/api/weeks/school/south/menu-type/lunch';
const southSyncLocks=new WeakMap();

export function parseSouthWeek(payload,{start=null,end=null}={}){
 if(!payload||!Array.isArray(payload.days))throw new Error('South Campus dining returned an invalid menu.');
 return payload.days.map(day=>{
  const items=[];
  for(const entry of day.menu_items||[]){
   const item=entry?.food?.name||(!entry?.is_section_title&&!entry?.is_station_header?entry?.text:'')||(entry?.is_holiday?entry?.text:'');
   if(item&&String(item).trim())items.push(String(item).trim());
  }
  return {school:'south',date:String(day.date||''),items:[...new Set(items)]};
 }).filter(menu=>validDate(menu.date)&&menu.items.length&&(!start||menu.date>=start)&&(!end||menu.date<=end));
}

export function upsertLunchRange(db,school,rows,start,end,updatedAt=Date.now(),{preserveThrough=schoolDate(new Date())}={}) {
 if(!['north','south'].includes(school))throw new Error('Unknown lunch school.');
 const valid=new Map();
 for(const row of rows||[]){
  if(!row||!validDate(row.date)||!Array.isArray(row.items))continue;
  if(start&&row.date<start||end&&row.date>end)continue;
  const items=[...new Set([...(valid.get(row.date)||[]),...row.items.map(item=>String(item??'').trim()).filter(Boolean)])];
  if(items.length)valid.set(row.date,items);
 }
 let deleteStart=start;
 if(preserveThrough&&validDate(preserveThrough)){
  if(end&&preserveThrough>=end)deleteStart=null;
  else{
   const afterCutoff=addDays(preserveThrough,1);
   deleteStart=start&&start>afterCutoff?start:afterCutoff;
  }
 }
 if(deleteStart&&end&&deleteStart<=end){
  const existing=db.prepare('SELECT date FROM lunch WHERE school=? AND date>=? AND date<=?').all(school,deleteStart,end);
  const remove=db.prepare('DELETE FROM lunch WHERE school=? AND date=?');
  for(const row of existing)if(!valid.has(row.date))remove.run(school,row.date);
 }
 const upsert=db.prepare('INSERT INTO lunch(school,date,items,updated_at) VALUES(?,?,?,?) ON CONFLICT(school,date) DO UPDATE SET items=excluded.items,updated_at=excluded.updated_at WHERE lunch.items!=excluded.items');
 for(const [date,items] of valid)upsert.run(school,date,JSON.stringify(items),updatedAt);
 return valid.size;
}

export function replaceLunchRange(db,school,rows,start,end,updatedAt=Date.now(),options={}){
 return transaction(db,()=>upsertLunchRange(db,school,rows,start,end,updatedAt,options));
}

async function fetchSouthWeek(monday,{fetchFn=fetch,baseUrl=SOUTH_LUNCH_API}={}){
 const sunday=addDays(monday,6),url=`${baseUrl.replace(/\/+$/,'')}/${monday.slice(0,4)}/${monday.slice(5,7)}/${monday.slice(8,10)}/`;
 const response=await fetchFn(url,{headers:{Accept:'application/json','User-Agent':'WickCentral/1.0 dining reader'},redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new Error(`South Campus dining returned HTTP ${response.status}.`);
 const length=Number(response.headers?.get?.('content-length')||0);if(length>2*1024*1024)throw new Error('South Campus dining response is too large.');
 let payload;if(response.text){const raw=await response.text();if(raw.length>2*1024*1024)throw new Error('South Campus dining response is too large.');try{payload=JSON.parse(raw);}catch{throw new Error('South Campus dining returned unreadable JSON.');}}else payload=await response.json();
 const parsed=parseSouthWeek(payload,{start:monday,end:sunday});
 const hasValidWeekDate=payload.days.some(day=>{const d=String(day?.date||'');return validDate(d)&&d>=monday&&d<=sunday;});
 const hasInvalidDate=payload.days.some(day=>{const d=String(day?.date||'');return !!d&&(!validDate(d)||d<monday||d>sunday);});
 return {monday,sunday,parsed,replaceable:parsed.length>0||hasValidWeekDate&&!hasInvalidDate};
}

export async function fetchSouthLunch({now=new Date(),weeks=6,fetchFn=fetch,baseUrl=SOUTH_LUNCH_API}={}){
 const current=schoolDate(now),start=addDays(current,-((weekday(current)+6)%7)),menus=[],weekWindows=[];
 for(let i=0;i<weeks;i++){
  const week=await fetchSouthWeek(addDays(start,i*7),{fetchFn,baseUrl});
  if(week.replaceable)weekWindows.push({start:week.monday,end:week.sunday,menus:week.parsed});
  menus.push(...week.parsed);
 }
 if(!menus.length)throw new Error('South Campus dining did not publish any menus in the requested window.');
 return {menus,weekWindows,start,end:addDays(start,weeks*7-1)};
}

export async function fetchSouthLunchHistory({startDate,now=new Date(),maxWeeks=45,fetchFn=fetch,baseUrl=SOUTH_LUNCH_API}={}){
 const current=schoolDate(now),currentMonday=addDays(current,-((weekday(current)+6)%7));
 if(!validDate(startDate)||startDate>=currentMonday)return {menus:[],weeksChecked:0,start:null,end:null};
 const earliestAllowed=addDays(currentMonday,-Math.max(1,maxWeeks)*7);
 let firstMonday=addDays(startDate,-((weekday(startDate)+6)%7));
 if(firstMonday<earliestAllowed)firstMonday=earliestAllowed;
 const menus=[];let weeksChecked=0;
 for(let monday=firstMonday;monday<currentMonday;monday=addDays(monday,7)){
  const week=await fetchSouthWeek(monday,{fetchFn,baseUrl});
  weeksChecked++;
  for(const menu of week.parsed)if(menu.date>=startDate&&menu.date<currentMonday)menus.push(menu);
 }
 return {menus,weeksChecked,start:firstMonday,end:addDays(currentMonday,-1)};
}

async function runSouthSync(db,options={}){
 const now=options.now||new Date();
 const last=db.prepare("SELECT last_success FROM feed_status WHERE kind='lunch-south'").get()?.last_success||0;
 const startedAt=Date.now();
 if(!options.force&&startedAt-last<6*60*60*1000)return {skipped:true,nextAttempt:last+6*60*60*1000};
 try{
  const result=await fetchSouthLunch(options);
  const count=transaction(db,()=>{
   const prior=db.prepare("SELECT last_attempt,last_success FROM feed_status WHERE kind='lunch-south'").get();
   const publishedAt=Math.max(Date.now(),Number(prior?.last_attempt||0)+1,Number(prior?.last_success||0)+1);
   const cutoff=schoolDate(now);
   let saved=0;
   for(const week of result.weekWindows)saved+=upsertLunchRange(db,'south',week.menus,week.start,week.end,publishedAt,{preserveThrough:cutoff});
   db.prepare('INSERT INTO feed_status VALUES(?,?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,last_success=excluded.last_success,error=excluded.error').run('lunch-south',publishedAt,publishedAt,null);
   return saved;
  });
  return {count};
 }catch(error){
  const prior=db.prepare("SELECT last_attempt,last_success FROM feed_status WHERE kind='lunch-south'").get();
  const failedAt=Math.max(Date.now(),Number(prior?.last_attempt||0)+1,Number(prior?.last_success||0)+1);
  db.prepare('INSERT INTO feed_status(kind,last_attempt,error) VALUES(?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,error=excluded.error').run('lunch-south',failedAt,error.message);
  throw error;
 }
}

async function runSouthBackfill(db,options={}){
 const now=options.now||new Date(),startDate=options.startDate||getConfig(db).startDate;
 const prior=db.prepare("SELECT last_attempt,last_success FROM feed_status WHERE kind='lunch-south-backfill'").get();
 const doneStart=db.prepare("SELECT value FROM settings WHERE key='lunch_south_backfill_start'").get()?.value||'';
 const startedAt=Date.now();
 if(!options.force){
  if(doneStart===startDate&&prior?.last_success)return {skipped:true,reason:'already-backfilled'};
  if(prior?.last_attempt&&startedAt-prior.last_attempt<6*60*60*1000)return {skipped:true,nextAttempt:prior.last_attempt+6*60*60*1000};
 }
 try{
  const result=await fetchSouthLunchHistory({...options,startDate,now});
  const count=transaction(db,()=>{
   const latest=db.prepare("SELECT last_attempt,last_success FROM feed_status WHERE kind='lunch-south-backfill'").get();
   const publishedAt=Math.max(Date.now(),Number(latest?.last_attempt||0)+1,Number(latest?.last_success||0)+1);
   const saved=result.menus.length?upsertLunchRange(db,'south',result.menus,null,null,publishedAt,{preserveThrough:schoolDate(now)}):0;
   db.prepare("INSERT OR REPLACE INTO settings VALUES('lunch_south_backfill_start',?)").run(startDate);
   db.prepare('INSERT INTO feed_status VALUES(?,?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,last_success=excluded.last_success,error=excluded.error').run('lunch-south-backfill',publishedAt,publishedAt,null);
   return saved;
  });
  return {count,weeksChecked:result.weeksChecked,start:result.start,end:result.end};
 }catch(error){
  const latest=db.prepare("SELECT last_attempt,last_success FROM feed_status WHERE kind='lunch-south-backfill'").get();
  const failedAt=Math.max(Date.now(),Number(latest?.last_attempt||0)+1,Number(latest?.last_success||0)+1);
  db.prepare('INSERT INTO feed_status(kind,last_attempt,error) VALUES(?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,error=excluded.error').run('lunch-south-backfill',failedAt,error.message);
  throw error;
 }
}

function enqueueSouth(db,fn){
 const previous=southSyncLocks.get(db)||Promise.resolve();
 const current=previous.then(fn);
 const tracked=current.then(()=>{},()=>{}).finally(()=>{if(southSyncLocks.get(db)===tracked)southSyncLocks.delete(db);});
 southSyncLocks.set(db,tracked);
 return current;
}

export function syncSouthLunch(db,options={}){
 return enqueueSouth(db,()=>runSouthSync(db,options));
}

export function backfillSouthLunch(db,options={}){
 return enqueueSouth(db,()=>runSouthBackfill(db,options));
}
