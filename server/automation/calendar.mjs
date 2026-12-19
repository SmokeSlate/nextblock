/** Materialized local calendar with stable logical UIDs and monotonic revisions. */
import {hash} from '../security.mjs';
import {applyAssignmentNames} from '../academic-store.mjs';
import {getConfig,getExceptions,transaction} from '../db.mjs';
import {HttpError} from '../validation.mjs';
import {profile} from './store.mjs';
import {readiness,calendarCourses} from './validation.mjs';
import {daySchedule,schoolDate,addDays,zonedInstant,ZONE} from '../../public/core/schedule.js';
import {assignmentDeadline} from '../../public/core/assignments.js';
import {schedulePresentation} from '../../public/core/schedule-presentation.js';
const stamp=ms=>new Date(ms).toISOString().replace(/[-:]/g,'').replace(/\.\d{3}Z$/,'Z');
const calendarTime=(instant,date,offset=0)=>instant?{dateTime:instant.toISOString(),timeZone:ZONE}:{date:addDays(date,offset)};
const icsTime=value=>value.date?';VALUE=DATE:'+value.date.replaceAll('-',''):':'+stamp(value.dateTime);
const esc=s=>String(s).replace(/\\/g,'\\\\').replace(/\r?\n/g,'\\n').replace(/,/g,'\\,').replace(/;/g,'\\;');
export function fold(line){let out=[],part='',size=0;for(const c of line){const bytes=Buffer.byteLength(c);if(size+bytes>74){out.push(part);part=' '+c;size=1+bytes;}else{part+=c;size+=bytes;}}out.push(part);return out.join('\r\n');}
// Only school wall times are shared across accounts. Never cache event bodies or settings.
const schoolTimes=new Map();
function schoolInstant(date,time){
 const key=date+'T'+time;
 if(!schoolTimes.has(key)){
  const instant=zonedInstant(date,time).getTime();
  if(schoolTimes.size>=4096)schoolTimes.delete(schoolTimes.keys().next().value);
  schoolTimes.set(key,instant);
 }
 return new Date(schoolTimes.get(key));
}
export function desiredEvents(db,env,userId,{now=Date.now(),days=60}={}){
 const user=db.prepare('SELECT * FROM users WHERE id=?').get(userId);if(!user)throw new HttpError(404,'Account not found');
 const p=profile(db,env,userId),config=getConfig(db),settings=JSON.parse(user.settings),courses=calendarCourses(db,userId),problems=readiness(config,settings,p.prefs,courses);
 if(problems.length)throw new HttpError(409,problems.join(' '));
 const today=schoolDate(new Date(now)),start=addDays(today,-7),end=addDays(today,Math.max(1,Math.min(days,90))),exceptions=getExceptions(db);
 const presentation=schedulePresentation(settings,courses),menus=new Map(db.prepare("SELECT date,items,updated_at FROM lunch WHERE school='north' AND date>=? AND date<=?").all(start,end).map(r=>[r.date,r]));
 const events=[];
 const add=(uid,category,date,summary,begin,finish,description='',location='')=>events.push({uid,category,date,body:{summary,description,location,start:calendarTime(begin,date),end:calendarTime(finish,date,1),transparency:category==='assignment'?'transparent':'opaque'}});
 for(let date=start;date<=end;date=addDays(date,1)){
  if(date<config.startDate||date>config.endDate)continue;
  const day=daySchedule(date,config,exceptions,settings),occurrences=new Map();
  for(const slot of presentation.displaySlots(day.slots)){
   const title=slot.block?presentation.nameForBlock(slot.block):slot.label,location=slot.block?presentation.roomForBlock(slot.block):'';
   const isLunch=slot.type==='lunch'||slot.containsLunch,type=isLunch?'lunch':'class',key=slot.type+':'+(slot.block||slot.type),occurrence=occurrences.get(key)||0;occurrences.set(key,occurrence+1);
   const menu=menus.get(date);let description=[slot.block?'Block '+slot.block:'',day.reason||'Verified configured school timetable.'].filter(Boolean).join('\n');
   if(isLunch)description+='\n\n'+(menu?'Official school menu:\n'+JSON.parse(menu.items).join('\n'):'The school has not published a menu for this date in the available feed.')+'\nSource: '+(env.lunchFeed||'North official dining calendar');
   add(date+':'+key+':'+occurrence,type,date,title,schoolInstant(date,slot.start),schoolInstant(date,slot.end),description,location);
  }
 }
 if(p.prefs.includeAssignments){
  const rows=db.prepare("SELECT a.*,c.name AS course_name,c.source FROM assignments a JOIN courses c ON c.user_id=a.user_id AND c.id=a.course_id LEFT JOIN course_preferences p ON p.user_id=c.user_id AND p.canonical_id=c.id LEFT JOIN assignment_overrides o ON o.user_id=a.user_id AND o.course_id=a.course_id AND o.assignment_id=a.id WHERE a.user_id=? AND COALESCE(p.disposition,'visible')<>'hidden' AND a.due_at IS NOT NULL AND a.state NOT IN ('TURNED_IN','RETURNED','EXCUSED') AND o.completed_at IS NULL").all(userId);
  applyAssignmentNames(db,userId,rows);
  for(const a of rows){
   const deadline=assignmentDeadline(a);
   if(!deadline||deadline.date<start||deadline.date>end)continue;
   const {date,due}=deadline;
   add('assignment:'+a.course_id+':'+a.id,'assignment',date,'Due: '+a.title,due,due&&new Date(due.getTime()+60000),(a.source==='canvas'?'Canvas':'Classroom')+' deadline (not a class meeting).\n'+a.course_name+'\n'+a.url+'\n'+a.description.slice(0,4000));
  }
 }
 const unique=new Set();for(const e of events){if(unique.has(e.uid))throw new HttpError(409,'Duplicate logical event id; no calendar changes were saved.');unique.add(e.uid);}
 return {events,start,end};
}
export function reconcileLocal(db,env,userId,options={}){
 // Generate the complete window before changing any stored events. A source/config failure cannot wipe it.
 const {events,start,end}=desiredEvents(db,env,userId,options),now=options.now||Date.now(),p=profile(db,env,userId),wanted=new Set(events.map(e=>e.uid));let changed=0;
 transaction(db,()=>{
  const lookup=db.prepare('SELECT fingerprint,status,category,epoch,sequence FROM auto_events WHERE user_id=? AND uid=?');
  const upsert=db.prepare(`INSERT INTO auto_events(user_id,uid,category,date,body,fingerprint,sequence,changed_at,status,epoch,google_id,remote_hash,last_verified) VALUES(?,?,?,?,?,?,?,?,'confirmed',?,?,NULL,0)
    ON CONFLICT(user_id,uid) DO UPDATE SET category=excluded.category,date=excluded.date,body=excluded.body,fingerprint=excluded.fingerprint,sequence=excluded.sequence,changed_at=excluded.changed_at,status=excluded.status,epoch=excluded.epoch,google_id=excluded.google_id,remote_hash=NULL,last_verified=0`);
  for(const e of events){
   const body=JSON.stringify(e.body),fingerprint=hash('confirmed|'+body),old=lookup.get(userId,e.uid);
   if(old?.fingerprint===fingerprint&&old.status==='confirmed'&&old.category===e.category)continue;
   const epoch=(old?.epoch||0)+(old?.status==='cancelled'?1:0),googleId='ac'+hash(p.owner_tag+'|'+e.uid+'|'+epoch);
   upsert.run(userId,e.uid,e.category,e.date,body,fingerprint,(old?.sequence??-1)+1,now,epoch,googleId);changed++;
  }
  for(const old of db.prepare("SELECT uid,google_id,body FROM auto_events WHERE user_id=? AND status='confirmed' AND date>=? AND date<=?").all(userId,start,end)){
   if(wanted.has(old.uid))continue;
   db.prepare('INSERT OR IGNORE INTO auto_deletions VALUES(?,?)').run(userId,old.google_id);
   db.prepare("UPDATE auto_events SET status='cancelled',fingerprint=?,sequence=sequence+1,changed_at=?,remote_hash=NULL WHERE user_id=? AND uid=?").run(hash('cancelled|'+old.body),now,userId,old.uid);changed++;
  }
 });return {events:events.length,changed,start,end};
}
export function calendarIcs(db,env,userId,category='all',{now=Date.now()}={}){
 if(!['all','class','lunch','assignment'].includes(category))throw new HttpError(404,'Calendar feed not found');
 const p=profile(db,env,userId),today=schoolDate(new Date(now));
 const filters=['user_id=?','date>=?','date<=?'],args=[userId,addDays(today,-30),addDays(today,90)];
 if(category!=='all'){filters.push('category=?');args.push(category);}
 if(!p.prefs.includeAssignments)filters.push("category<>'assignment'");
 const rows=db.prepare(`SELECT uid,sequence,changed_at,body,category,status FROM auto_events WHERE ${filters.join(' AND ')} ORDER BY date,uid`).all(...args);
 const out=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Next Block//Automatic Schedule//EN','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:Next Block - '+category,'X-WR-TIMEZONE:'+ZONE,'REFRESH-INTERVAL;VALUE=DURATION:PT15M'];
 for(const row of rows){const b=JSON.parse(row.body);
  if(row.category==='assignment'&&row.status==='cancelled'){
   b.summary='Cancelled assignment';
   b.description='';
   b.location='';
  }
  out.push('BEGIN:VEVENT','UID:'+hash(p.owner_tag+'|'+row.uid)+'@wickcentral.local','SEQUENCE:'+row.sequence,'DTSTAMP:'+stamp(row.changed_at),'LAST-MODIFIED:'+stamp(row.changed_at),'DTSTART'+icsTime(b.start),'DTEND'+icsTime(b.end),'SUMMARY:'+esc(b.summary),'DESCRIPTION:'+esc(b.description),'LOCATION:'+esc(b.location),'CATEGORIES:'+row.category.toUpperCase(),'STATUS:'+row.status.toUpperCase(),'TRANSP:'+(b.transparency==='transparent'?'TRANSPARENT':'OPAQUE'),'END:VEVENT');}
 out.push('END:VCALENDAR');return out.map(fold).join('\r\n')+'\r\n';
}
