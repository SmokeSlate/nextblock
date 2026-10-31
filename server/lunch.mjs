import {addDays,schoolDate,weekday} from '../public/core/schedule.js';
import {transaction} from './db.mjs';

export const SOUTH_LUNCH_API='https://api.south.example/menu/api/weeks/school/south/menu-type/lunch';

export function parseSouthWeek(payload){
 if(!payload||!Array.isArray(payload.days))throw new Error('South Campus dining returned an invalid menu.');
 return payload.days.map(day=>{
  const items=[];
  for(const entry of day.menu_items||[]){
   const item=entry?.food?.name||(!entry?.is_section_title&&!entry?.is_station_header?entry?.text:'')||(entry?.is_holiday?entry?.text:'');
   if(item&&String(item).trim())items.push(String(item).trim());
  }
  return {school:'south',date:String(day.date||''),items:[...new Set(items)]};
 }).filter(menu=>/^\d{4}-\d{2}-\d{2}$/.test(menu.date)&&menu.items.length);
}

export function replaceLunchRange(db,school,rows,start,end,updatedAt=Date.now()){
 if(!['north','south'].includes(school))throw new Error('Unknown lunch school.');
 return transaction(db,()=>{
  db.prepare('DELETE FROM lunch WHERE school=? AND date>=? AND date<=?').run(school,start,end);
  const insert=db.prepare('INSERT INTO lunch(school,date,items,updated_at) VALUES(?,?,?,?)');
  for(const row of rows)insert.run(school,row.date,JSON.stringify(row.items),updatedAt);
  return rows.length;
 });
}

export async function fetchSouthLunch({now=new Date(),weeks=6,fetchFn=fetch,baseUrl=SOUTH_LUNCH_API}={}){
 const current=schoolDate(now),start=addDays(current,-((weekday(current)+6)%7)),menus=[];
 for(let i=0;i<weeks;i++){
  const monday=addDays(start,i*7),url=`${baseUrl.replace(/\/+$/,'')}/${monday.slice(0,4)}/${monday.slice(5,7)}/${monday.slice(8,10)}/`;
  const response=await fetchFn(url,{headers:{Accept:'application/json','User-Agent':'WickCentral/1.0 dining reader'},redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw new Error(`South Campus dining returned HTTP ${response.status}.`);
  const length=Number(response.headers?.get?.('content-length')||0);if(length>2*1024*1024)throw new Error('South Campus dining response is too large.');
  let payload;if(response.text){const raw=await response.text();if(raw.length>2*1024*1024)throw new Error('South Campus dining response is too large.');try{payload=JSON.parse(raw);}catch{throw new Error('South Campus dining returned unreadable JSON.');}}else payload=await response.json();
  menus.push(...parseSouthWeek(payload));
 }
 if(!menus.length)throw new Error('South Campus dining did not publish any menus in the requested window.');
 return {menus,start,end:addDays(start,weeks*7-1)};
}

export async function syncSouthLunch(db,options={}){
 const now=options.now||new Date(),attempt=Date.now();
 const last=db.prepare("SELECT last_success FROM feed_status WHERE kind='lunch-south'").get()?.last_success||0;
 if(!options.force&&attempt-last<6*60*60*1000)return {skipped:true,nextAttempt:last+6*60*60*1000};
 try{
  const result=await fetchSouthLunch(options);
  const count=replaceLunchRange(db,'south',result.menus,result.start,result.end,attempt);
  db.prepare('INSERT INTO feed_status VALUES(?,?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,last_success=excluded.last_success,error=excluded.error').run('lunch-south',attempt,attempt,null);
  return {count};
 }catch(error){
  db.prepare('INSERT INTO feed_status(kind,last_attempt,error) VALUES(?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,error=excluded.error').run('lunch-south',attempt,error.message);
  throw error;
 }
}
