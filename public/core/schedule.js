/** Date-only arithmetic is UTC-based; the school clock is explicitly New York. */
export const ZONE = 'America/New_York';
export const dueTime=new Intl.DateTimeFormat('en-US',{timeZone:ZONE,hour:'numeric',minute:'2-digit'});
const schoolDateFormat = new Intl.DateTimeFormat('en-US', {timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit'});
const schoolClockFormat = new Intl.DateTimeFormat('en-US', {timeZone:ZONE,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
// Callers supply a fixed set of display styles. Cache formats, never user dates.
const displayFormats=new Map();
export function displayDate(day,options) {
  const key=JSON.stringify(options);
  let format=displayFormats.get(key);
  if(!format){
    format=new Intl.DateTimeFormat('en-US',options);
    displayFormats.set(key,format);
  }
  return Number.isNaN(day.getTime())?'Invalid Date':format.format(day);
}
export const BLOCKS = ['A','B','C','D','E','F','G'];
const LUNCH_ORDERS = {meet_then_eat:'variant1',eat_then_meet:'variant2'};
export const ROTATION = [ ['A','B','C','D','E'], ['F','G','A','B','C'], ['D','E','F','G','A'], ['B','C','D','E','F'], ['G','A','B','C','D'], ['E','F','G','A','B'], ['C','D','E','F','G'] ];
export function validDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s+'T12:00:00Z').toISOString().slice(0,10) === s;
}
export function addDays(s,n) {
  if (!validDate(s)) throw new Error('Invalid date');
  const d=new Date(s+'T12:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10);
}
export function weekday(s) { return new Date(s+'T12:00:00Z').getUTCDay(); }
export function startOfWeek(s) { return addDays(s,-weekday(s)); }
export function schoolDate(now=new Date()) {
  const p=Object.fromEntries(schoolDateFormat.formatToParts(now).map(x=>[x.type,x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}
export function schoolMinutes(now=new Date()) {
  const p=Object.fromEntries(schoolClockFormat.formatToParts(now).map(x=>[x.type,x.value]));
  return Number(p.hour)*60+Number(p.minute)+Number(p.second)/60;
}
export function minutes(t) {
  if (typeof t!=='string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Error('Use a 24-hour time such as 13:20');
  const [h,m]=t.split(':').map(Number); return h*60+m;
}
export function timeLabel(t) {
  if (!t) return ''; const [h,m]=t.split(':').map(Number); return `${h%12||12}:${String(m).padStart(2,'0')} ${h>=12?'PM':'AM'}`;
}
const hhmm = n => `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
export function defaultConfig(year=new Date().getUTCFullYear()) {
  const planner=year===2026;
  return {schoolName:'North Campus', timeZone:ZONE, startDate:planner?'2026-09-08':`${year}-09-01`, endDate:planner?'2027-06-08':`${year+1}-06-15`, anchorDate:planner?'2026-09-14':`${year}-09-08`, anchorIndex:0, verified:planner,
    sourceNote:planner?'2026–27 bell times, grade lunch groups, school-year dates, and Day 1 anchor transcribed from the North Campus Daily Planner supplied by the operator.':'School-year dates and rotation anchor must be verified against the current planner.',
    gradeLunchMap:planner?{'9':'variant1','10':'variant1','11':'variant2','12':'variant2'}:{}, resourceLinks:[{title:'Google Classroom',url:'https://classroom.google.com/'}]};
}
export function isInstructional(date,config,exceptions={}) {
  if (date<config.startDate || date>config.endDate) return false;
  const e=exceptions[date];
  if (e?.kind==='closed') return false;
  if (weekday(date)===0 || weekday(date)===6) return !!e?.instructional;
  return true;
}
function advances(date,c,e) { return isInstructional(date,c,e) && e[date]?.countsForRotation!==false; }
function rotationSteps(start,end,c,e) {
  const first=start<c.startDate?c.startDate:start;
  const stop=end>c.endDate?addDays(c.endDate,1):end;
  if(first>=stop)return 0;
  const days=(Date.parse(stop)-Date.parse(first))/86400000, firstWeekday=weekday(first);
  let steps=Math.floor(days/7)*5;
  for(let i=0;i<days%7;i++){const day=(firstWeekday+i)%7;if(day>=1&&day<=5)steps++;}
  for(const date of Object.keys(e)){
    if(date<first||date>=stop)continue;
    const day=weekday(date);
    steps+=Number(advances(date,c,e))-Number(day>=1&&day<=5);
  }
  return steps;
}
const mod = n => ((n%7)+7)%7;
export function rotationIndex(date,c,e={}) {
  if (!validDate(date)) throw new Error('Invalid date');
  // An explicit rotation index is a reset anchor for subsequent days, not just a label.
  const reset=Object.keys(e).filter(d=>d<=date && d>=c.anchorDate && Number.isInteger(e[d].rotationIndex)).sort().at(-1);
  const at=reset||c.anchorDate, base=reset?e[reset].rotationIndex:c.anchorIndex;
  if(Math.abs(Date.parse(date)-Date.parse(at))>801*86400000)throw new Error('Date outside supported school-year window');
  const idx=base+(date>=at?rotationSteps(at,date,c,e):-rotationSteps(date,at,c,e));
  return Number.isInteger(e[date]?.rotationIndex)?e[date].rotationIndex:mod(idx);
}
function baseline(day,variant,blocks) {
  const out=[];
  const slot=(label,start,end,type='class',block)=>out.push({label,start,end,type,...(block?{block}:{})});
  const cls=(i,s,e)=>slot(blocks[i],s,e,'class',blocks[i]);
  const lunch=(start,end)=>out.push({label:'Lunch',start,end,type:'lunch',pairedBlock:blocks[3]});
  const laterLunch=variant==='variant1';
  if(day===3) {
    slot('Advisory','08:45','09:00','advisory');cls(0,'09:10','10:00');cls(1,'10:10','11:00');cls(2,'11:10','12:00');
    if(laterLunch){cls(3,'12:10','13:00');lunch('13:00','13:30');}
    else {lunch('12:00','12:30');cls(3,'12:30','13:20');}
    cls(4,'13:30','14:20');
  } else if(day===1) {
    slot('Morning Meeting','07:45','08:00','assembly');cls(0,'08:10','09:10');cls(1,'09:20','10:20');slot('Flex','10:30','10:55','other');cls(2,'11:05','11:55');
    if(laterLunch){cls(3,'12:05','13:05');lunch('13:05','13:30');}
    else{lunch('11:55','12:20');cls(3,'12:30','13:30');}
    cls(4,'13:40','14:40');
  } else if(day===5) {
    slot('Advisory','07:45','08:00','advisory');cls(0,'08:10','09:10');cls(1,'09:20','10:20');cls(2,'10:30','11:30');
    if(laterLunch){cls(3,'11:40','12:40');lunch('12:40','13:10');}
    else{lunch('11:30','11:55');cls(3,'12:05','13:05');}
    cls(4,'13:15','14:15');
  } else {
    slot('Advisory','07:45','08:00','advisory');cls(0,'08:10','09:10');cls(1,'09:20','10:20');slot(day===4?'Assembly':'Flex','10:30','10:55',day===4?'assembly':'other');cls(2,'11:05','11:55');
    if(laterLunch){cls(3,'12:05','13:05');lunch('13:05','13:30');}
    else{lunch('11:55','12:20');cls(3,'12:30','13:30');}
    cls(4,'13:40','14:40');
  }
  return out;
}
function lunchMeetingBlock(variants) {
  function adjacentClass(slots,offset) {
    const lunch=slots?.findIndex(slot=>slot.type==='lunch')??-1;
    const meeting=lunch<0?null:slots[lunch+offset];
    return meeting?.type==='class'?meeting.block:null;
  }
  // On an adjusted schedule, the paired class switches sides of lunch.
  const before=adjacentClass(variants.variant1,-1),after=adjacentClass(variants.variant2,1);
  return before===after?before:null;
}
export function daySchedule(date,c,exceptions={},settings={}) {
  if(!validDate(date)) throw new Error('Invalid date');
  const ex=exceptions[date];
  const inYear=date>=c.startDate&&date<=c.endDate;
  const open=isInstructional(date,c,exceptions);
  if(!open) return {date,open:false,verified:c.verified,reason:ex?.label || (!inYear?'Outside the configured school year':'No classes today'),blocks:[],slots:[],exception:ex||null};
  const index=rotationIndex(date,c,exceptions);
  const scheduledBlocks=ex?.blocks||ROTATION[index];
  const personalOrder=settings.lunchOrderDays?.[date];
  const variant=LUNCH_ORDERS[personalOrder||ex?.lunchOrder]||settings.lunchVariant||c.gradeLunchMap?.[settings.grade]||'variant1';
  const variantSlots=ex?.variants?.[variant],pairedBlock=variantSlots?lunchMeetingBlock(ex.variants):null;
  let slots=(variantSlots||ex?.slots||baseline(ex?.templateWeekday??weekday(date),variant,scheduledBlocks))
    .map(slot=>pairedBlock&&slot.type==='lunch'&&!slot.pairedBlock?{...slot,pairedBlock}:{...slot});
  if(ex?.omittedBlocks?.length){const omitted=new Set(ex.omittedBlocks);slots=slots.filter(slot=>!slot.block||!omitted.has(slot.block));}
  if(ex?.notBefore) {const floor=minutes(ex.notBefore); slots=slots.filter(x=>minutes(x.end)>floor).map(x=>({...x,start:hhmm(Math.max(floor,minutes(x.start)))}));}
  if(ex?.dismissal) {const ceil=minutes(ex.dismissal); slots=slots.filter(x=>minutes(x.start)<ceil).map(x=>({...x,end:hhmm(Math.min(ceil,minutes(x.end)))}));}
  const blocks=[...new Set(slots.filter(slot=>slot.block).map(slot=>slot.block))];
  return {date,open:true,verified:c.verified,rotationIndex:index,blocks,slots,exception:ex||null,reason:ex?.label||''};
}
export function currentSlot(slots,nowMinutes) {
  const current=slots.find(s=>minutes(s.start)<=nowMinutes && nowMinutes<minutes(s.end));
  const next=slots.find(s=>minutes(s.start)>nowMinutes);
  return {current:current||null,next:next||null,progress:current?Math.min(1,Math.max(0,(nowMinutes-minutes(current.start))/(minutes(current.end)-minutes(current.start)))):0};
}
export function guessBlock(course) {
  const text=`${course.name||''} ${course.section||''}`;
  const matches=[...text.matchAll(/\b(?:block|period)\s*[:\-]?\s*([A-G])\b|\b([A-G])\s*(?:block|period)\b/gi)].map(m=>(m[1]||m[2]).toUpperCase());
  return new Set(matches).size===1?matches[0]:null;
}
const wallClocks=new Map();
function wallClock(zone) {
  if(wallClocks.has(zone))return wallClocks.get(zone);
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  // Imported calendars can supply their own time zones.
  if(wallClocks.size>=16)wallClocks.delete(wallClocks.keys().next().value);
  wallClocks.set(zone,fmt);
  return fmt;
}
export function zonedInstant(date,time,zone=ZONE) {
  // Find the UTC instant for a local wall clock, including DST; reject impossible clocks.
  const target=new Date(date+'T'+time+':00Z').getTime(); let guess=target;
  const fmt=wallClock(zone);
  for(let i=0;i<4;i++) {
    const p=Object.fromEntries(fmt.formatToParts(new Date(guess)).map(x=>[x.type,x.value]));
    const actual=Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    const diff=target-actual; if(diff===0)return new Date(guess);guess+=diff;
  }
  throw new Error('That local time does not exist because of a daylight-saving change');
}
