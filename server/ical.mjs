import {addDays,validDate,weekday,zonedInstant,schoolDate,ZONE,daySchedule} from '../public/core/schedule.js';
import {HttpError} from './validation.mjs';
import {combineLunchAndFree} from '../public/core/schedule-presentation.js';
const DAY={SU:0,MO:1,TU:2,WE:3,TH:4,FR:5,SA:6};
const diff=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
export function plainText(s=''){return String(s).replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'");}
function unescape(s){return s.replace(/\\([nN,;\\])/g,(_,c)=>/[nN]/.test(c)?'\n':c);}
function properties(lines){const out={};for(const line of lines){
 // Find the first colon outside a quoted parameter value.
 let quoted=false,index=-1;for(let i=0;i<line.length;i++){if(line[i]==='"')quoted=!quoted;if(line[i]===':'&&!quoted){index=i;break;}}
 if(index<0)continue;const [name,...params]=line.slice(0,index).split(';');const p=Object.fromEntries(params.map(s=>{const i=s.indexOf('=');return [s.slice(0,i).toUpperCase(),s.slice(i+1).replace(/^"|"$/g,'')];}));
 (out[name.toUpperCase()]||=[]).push({value:line.slice(index+1),params:p});}return out;}
function stamp(p){if(!p)throw new Error('Missing DTSTART');const s=p.value;const m=s.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/);
 if(!m)throw new Error('Unsupported calendar date');const date=`${m[1]}-${m[2]}-${m[3]}`;if(!validDate(date))throw new Error('Invalid calendar date');
 if(!m[4])return {date,allDay:true,localTime:'00:00'};
 const time=`${m[4]}:${m[5]}`;const instant=m[7]?new Date(`${date}T${time}:${m[6]}Z`):zonedInstant(date,time,p.params.TZID||ZONE);
 const fmt=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(instant).map(x=>[x.type,x.value]));
 return {date:schoolDate(instant),allDay:false,localTime:`${fmt.hour}:${fmt.minute}`};
}
function expandRule(start,rule,windowStart,windowEnd){
 const r=Object.fromEntries(rule.split(';').map(s=>s.split('=')));const supported=['FREQ','INTERVAL','COUNT','UNTIL','BYDAY','BYMONTH','BYMONTHDAY','WKST'];
 if(Object.keys(r).some(k=>!supported.includes(k)))throw new Error('Unsupported recurrence field; expand this feed to individual events before importing');
 if(!['DAILY','WEEKLY','MONTHLY','YEARLY'].includes(r.FREQ))throw new Error('Unsupported recurrence frequency');
 const interval=Number(r.INTERVAL||1),count=r.COUNT?Number(r.COUNT):Infinity;
 if(!Number.isInteger(interval)||interval<1||!Number.isInteger(count)&&count!==Infinity||count<1)throw new Error('Invalid recurrence interval/count');
 const until=r.UNTIL?stamp({value:r.UNTIL,params:{}}).date:windowEnd;
 const byday=r.BYDAY?.split(',');if(byday?.some(x=>!/^([+-]?[1-5])?(SU|MO|TU|WE|TH|FR|SA)$/.test(x)))throw new Error('Unsupported BYDAY rule');
 if(['DAILY','WEEKLY'].includes(r.FREQ)&&byday?.some(x=>x.length>2))throw new Error('Ordinal BYDAY needs monthly or yearly recurrence');
 const months=r.BYMONTH?.split(',').map(Number),monthdays=r.BYMONTHDAY?.split(',').map(Number);
 if(months?.some(x=>!Number.isInteger(x)||x<1||x>12)||monthdays?.some(x=>!Number.isInteger(x)||!x||x<-31||x>31))throw new Error('Invalid recurrence month/day');
 // Ordinal yearly BYDAY without BYMONTH has year-wide semantics we intentionally do not guess.
 if(r.FREQ==='YEARLY'&&!months&&byday)throw new Error('Year-wide BYDAY is unsupported; use BYMONTH or individual dates');
 const wkst=r.WKST?DAY[r.WKST]:1;if(wkst===undefined)throw new Error('Invalid week start');
 const out=[];let occurrences=0;
 for(let d=start,i=0;d<=windowEnd&&d<=until;d=addDays(d,1),i++){
  if(i>3653)throw new Error('Recurrence starts over ten years before this window; use an expanded feed');
  const [y,m,day]=d.split('-').map(Number),[sy,sm,sd]=start.split('-').map(Number);
  let match=true;
  if(r.FREQ==='DAILY')match=diff(d,start)%interval===0;
  if(r.FREQ==='WEEKLY'){const weekStart=addDays(start,-((weekday(start)-wkst+7)%7));match=Math.floor(diff(d,weekStart)/7)%interval===0&&(byday?true:weekday(d)===weekday(start));}
  if(r.FREQ==='MONTHLY')match=((y-sy)*12+m-sm)%interval===0&&(byday||monthdays?true:day===sd);
  if(r.FREQ==='YEARLY')match=(y-sy)%interval===0&&(months||monthdays||m===sm)&&(byday||monthdays?true:day===sd);
  if(months&&!months.includes(m))match=false;
  const daysInMonth=new Date(Date.UTC(y,m,0)).getUTCDate();
  if(monthdays&&!monthdays.some(n=>day===(n>0?n:daysInMonth+n+1)))match=false;
  if(byday&&!byday.some(x=>{const suffix=x.slice(-2);if(weekday(d)!==DAY[suffix])return false;if(x.length===2)return true;const nth=Number(x.slice(0,-2));return nth>0?Math.ceil(day/7)===nth:-Math.ceil((daysInMonth-day+1)/7)===nth;}))match=false;
  if(match){occurrences++;if(occurrences>count)break;if(d>=windowStart)out.push(d);}
 }
 return out;
}
/** Import a bounded window. Unsupported recurrence is reported, never silently flattened. */
export function parseIcal(raw,{startDate,endDate}) {
 if(typeof raw!=='string'||Buffer.byteLength(raw)>2*1024*1024)throw new HttpError(413,'Calendar exceeds 2 MB');
 if(!raw.includes('BEGIN:VCALENDAR')||!raw.includes('END:VCALENDAR'))throw new HttpError(400,'Upload a complete iCalendar (.ics) file');
 if(!validDate(startDate)||!validDate(endDate)||endDate<startDate||diff(endDate,startDate)>400)throw new HttpError(400,'Invalid import window');
 const lines=raw.replace(/\r\n[ \t]|\n[ \t]/g,'').split(/\r?\n/);const components=[];let current=null,depth=0;
 for(const line of lines){if(line==='BEGIN:VEVENT'){current=[];depth=0;}else if(line==='END:VEVENT'&&current){components.push(properties(current));current=null;}else if(current){if(line.startsWith('BEGIN:'))depth++;else if(line.startsWith('END:'))depth--;else if(depth===0)current.push(line);}}
 if(components.length>10000)throw new HttpError(413,'Calendar contains too many events');
 const events=[],warnings=[],masters=[];const overrides=new Map();
 for(const p of components)if(p['RECURRENCE-ID']){
  try{
   const id=p.UID?.[0]?.value;
   if(!id)throw new Error('Missing UID for recurrence override');
   const original=stamp(p['RECURRENCE-ID'][0]).date;
   overrides.set(`${id}|${original}`,p);
  }catch(e){warnings.push(e.message);}
 }else masters.push(p);
 for(const p of [...masters,...overrides.values()]){
 try{
  const id=p.UID?.[0]?.value;
  if(p.STATUS?.[0]?.value==='CANCELLED')continue;
  const start=stamp(p.DTSTART?.[0]);const end=p.DTEND?stamp(p.DTEND[0]):null;
  if(p.DURATION)throw new Error('DURATION is not supported by this importer; use DTEND');
  const uid=unescape(id||`event-${events.length}`);
  const span=end?Math.max(1,diff(end.date,start.date)+(end.allDay||end.localTime==='00:00'?0:1)):1;
  if(span>400)throw new Error('Event lasts more than 400 days');
  // Start far enough back to include a multi-day event overlapping the window.
  const from=addDays(startDate,-span+1);
  if(p.RRULE&&!start.allDay)throw new Error('Timed recurrence needs expansion before importing; this avoids DST ambiguity');
  const dates=p.RRULE?expandRule(start.date,p.RRULE[0].value,from,endDate):[start.date];
  for(const item of p.RDATE||[])for(const val of item.value.split(','))dates.push(stamp({...item,value:val}).date);
  const excluded=new Set();for(const item of p.EXDATE||[])for(const val of item.value.split(','))excluded.add(stamp({...item,value:val}).date);
  // Overrides are separate events. Only suppress the original date on the master.
  const title=plainText(unescape(p.SUMMARY?.[0]?.value||'Calendar event')).slice(0,200);
  const description=plainText(unescape(p.DESCRIPTION?.[0]?.value||'')).slice(0,12000);
  for(const d of new Set(dates)){
   if(excluded.has(d)||(id&&!p['RECURRENCE-ID']&&overrides.has(`${id}|${d}`))||d<from||d>endDate)continue;
   if(events.length>=20000)throw new HttpError(413,'Expanded calendar exceeds 20,000 events');
   events.push({uid,start:d,end:addDays(d,span),title,description,allDay:start.allDay});
  }
 }catch(e){if(e instanceof HttpError)throw e;warnings.push(`${plainText(p.SUMMARY?.[0]?.value||'Event').slice(0,80)}: ${e.message}`);}}
 return {events,warnings};
}
const escape=s=>String(s).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
const utc=d=>d.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
function fold(line){let rows=[],part='',bytes=0;for(const c of line){const size=Buffer.byteLength(c);if(bytes+size>73){rows.push(part);part=' '+c;bytes=1+size;}else{part+=c;bytes+=size;}}rows.push(part);return rows.join('\r\n');}
export function scheduleIcal({start,end,config,exceptions,settings={},userId='local'}){
 if(diff(end,start)>90||end<start)throw new HttpError(400,'Export at most 90 days');
 const out=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Next Block//School schedule//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH',`X-WR-CALNAME:${escape(config.schoolName+' schedule')}`];
 for(let date=start;date<=end;date=addDays(date,1)){
  const day=daySchedule(date,config,exceptions,settings);
  const slots=combineLunchAndFree(day.slots,block=>settings.blockNames?.[block]||`Block ${block}`);
  for(const [i,s] of slots.entries()){
   out.push('BEGIN:VEVENT',`UID:${userId}-${date}-${i}@wickcentral.local`,`DTSTAMP:${utc(new Date())}`,`DTSTART:${utc(zonedInstant(date,s.start))}`,`DTEND:${utc(zonedInstant(date,s.end))}`,`SUMMARY:${escape(settings.blockNames?.[s.block]||s.label)}`,`DESCRIPTION:${escape((day.verified?'':'UNVERIFIED SCHEDULE. ')+(day.reason||'')+(s.block?' Block '+s.block:''))}`,...(settings.rooms?.[s.block]?[`LOCATION:${escape(settings.rooms[s.block])}`]:[]),'END:VEVENT');
  }
 }
 out.push('END:VCALENDAR');return out.map(fold).join('\r\n')+'\r\n';
}
