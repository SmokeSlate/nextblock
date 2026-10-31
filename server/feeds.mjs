import https from 'node:https';
import dns from 'node:dns/promises';
import net from 'node:net';
import {parseIcal} from './ical.mjs';
import {hash} from './security.mjs';
import {getConfig,transaction} from './db.mjs';
import {addDays} from '../public/core/schedule.js';
import {HttpError} from './validation.mjs';
import {syncSouthLunch} from './lunch.mjs';
export function publicAddress(ip){
 if(net.isIP(ip)===4){const [a,b]=ip.split('.').map(Number);return !(a===0||a===10||a===127||a>=224||(a===169&&b===254)||(a===172&&b>=16&&b<=31)||(a===192&&(b===168||b===0))||(a===100&&b>=64&&b<=127)||(a===198&&(b===18||b===19)));}
 if(net.isIP(ip)===6){const s=ip.toLowerCase();return /^[23]/.test(s)&&!s.startsWith('2001:db8:');}
 return false;
}
export async function fetchFeed(url,redirects=0){
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443')throw new HttpError(400,'Feeds must be public HTTPS URLs on port 443');
 const records=await dns.lookup(u.hostname,{all:true});if(!records.length||records.some(r=>!publicAddress(r.address)))throw new HttpError(400,'Feed address is not a public internet host');
 // Pin the validated DNS address to the TLS request; prevents DNS rebinding.
 return new Promise((resolve,reject)=>{
  const req=https.get(u,{headers:{'User-Agent':'WickCentral/1.0 calendar reader','Accept':'text/calendar'},lookup:(_h,opts,cb)=>opts.all?cb(null,[records[0]]):cb(null,records[0].address,records[0].family)},res=>{
   if(res.statusCode>=300&&res.statusCode<400){res.resume();const next=new URL(res.headers.location||'',u);if(redirects>=2||next.hostname!==u.hostname){reject(new HttpError(502,'Unexpected feed redirect'));return;}fetchFeed(next.href,redirects+1).then(resolve,reject);return;}
   if(res.statusCode!==200){res.resume();reject(new HttpError(502,`Calendar source returned HTTP ${res.statusCode}`));return;}
   const chunks=[];let size=0;
   res.on('data',chunk=>{size+=chunk.length;if(size>2*1024*1024){req.destroy();reject(new HttpError(413,'Calendar feed exceeds 2 MB'));}else chunks.push(chunk);});
   res.on('error',reject);res.on('end',()=>resolve(Buffer.concat(chunks).toString('utf8')));
  });req.setTimeout(15000,()=>req.destroy(new Error('Calendar source timed out')));req.on('error',reject);
 });
}
export function schoolCalendarSignal(event){
 const text=((event.title||'')+' '+(event.description||'')).toLowerCase();
 const closure=[/no\s+school/,/no\s+classes/,/school\s+closed/,/campus\s+closed/,/holiday/,/vacation/,/\bbreak\b/,/recess/,/thanksgiving/,/christmas/,/yom\s+kippur/,/rosh\s+hashanah/,/good\s+friday/,/memorial\s+day/,/labor\s+day/,/martin\s+luther\s+king|\bmlk\b/,/presidents?[’'\s-]+day/];
 const special=[/early\s+(dismissal|release)/,/half[ -]?day/,/late\s+(start|opening)/,/delay(ed)?\s+(start|opening)/,/special\s+schedule/,/exam\s+(day|schedule|period)/,/testing\s+schedule/];
 if(closure.some(r=>r.test(text)))return 'closure';
 if(special.some(r=>r.test(text)))return 'special';
 return null;
}

export function importFeed(db,kind,raw,source='upload',options={}){
 if(!['school','lunch'].includes(kind))throw new HttpError(400,'Invalid calendar type');
 const config=getConfig(db);const {events,warnings}=parseIcal(raw,{startDate:config.startDate,endDate:config.endDate});
 if(!events.length)throw new HttpError(422,'No supported events overlap this school year. Existing data was kept.'+(warnings.length?' '+warnings.slice(0,2).join(' '):''));
 if(kind==='lunch'&&warnings.length)throw new HttpError(422,'The lunch feed contains unsupported or malformed entries. The last complete menu was kept. '+warnings.slice(0,2).join(' '));
 const now=Date.now();let count=0;
 transaction(db,()=>{
  if(kind==='lunch'){
   const days=new Map();
   for(const e of events)for(let d=e.start;d<e.end;d=addDays(d,1)){
    if(d<config.startDate||d>config.endDate)continue;
    const items=(e.description||e.title).split('\n').map(x=>x.trim()).filter(x=>x&&!/^lunch$/i.test(x));
    days.set(d,[...new Set([...(days.get(d)||[]),...items])]);
   }
   // Replace this successful window only. Failed/empty imports never erase the last good menu.
   db.prepare("DELETE FROM lunch WHERE school='north' AND date>=? AND date<=?").run(config.startDate,config.endDate);
   for(const [date,items] of days){db.prepare('INSERT INTO lunch(school,date,items,updated_at) VALUES(?,?,?,?)').run('north',date,JSON.stringify(items),now);count++;}
  }else{
   for(const e of events){
    if(options.significantOnly&&!schoolCalendarSignal(e))continue;
    const id=hash(source+'|'+e.uid+'|'+e.start);const existing=db.prepare('SELECT title,description,start_date,end_date,status FROM feed_candidates WHERE id=?').get(id);
    const changed=existing&&(existing.title!==e.title||existing.description!==e.description||existing.start_date!==e.start||existing.end_date!==e.end);
    const status=changed?'pending':(existing?.status||'pending');
    db.prepare('INSERT INTO feed_candidates VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,description=excluded.description,start_date=excluded.start_date,end_date=excluded.end_date,status=excluded.status,updated_at=excluded.updated_at').run(id,source,e.start,e.end,e.title,e.description,status,now);count++;
   }
  }
  db.prepare('INSERT INTO feed_status VALUES(?,?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,last_success=excluded.last_success,error=excluded.error').run(kind,now,now,warnings.length?warnings.join(' ').slice(0,2000):null);
 });
 return {count,warnings,reviewRequired:kind==='school'};
}
export async function syncFeeds(db,env,{force=false}={}){
 const result={};for(const [kind,url] of [['school',env.schoolFeed],['lunch',env.lunchFeed]]){
  if(!url){result[kind]={skipped:true};continue;}
  try{result[kind]=importFeed(db,kind,await fetchFeed(url),url,{significantOnly:kind==='school'});}
  catch(e){db.prepare('INSERT INTO feed_status(kind,last_attempt,error) VALUES(?,?,?) ON CONFLICT(kind) DO UPDATE SET last_attempt=excluded.last_attempt,error=excluded.error').run(kind,Date.now(),e.message);result[kind]={error:e.message};}
 }
 if(!env.southLunchUrl){result['lunch-south']={skipped:true};return result;}
 try{result['lunch-south']=await syncSouthLunch(db,{force,baseUrl:env.southLunchUrl});}
 catch(e){result['lunch-south']={error:e.message};}
 return result;
}
