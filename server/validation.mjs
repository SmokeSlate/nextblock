import {validDate,minutes,BLOCKS} from '../public/core/schedule.js';
export class HttpError extends Error { constructor(status,message) { super(message);this.status=status; } }
export const fail=(message,status=400)=>{throw new HttpError(status,message);};
export function text(v,max=200,empty=false) { if(typeof v!=='string'||v.length>max||(!empty&&!v.trim())) fail('Invalid or missing text'); return v.trim(); }
export function date(v) { if(!validDate(v)) fail('Use a valid YYYY-MM-DD date');return v; }
export function object(v) {if(!v||typeof v!=='object'||Array.isArray(v)) fail('Expected an object');return v;}
function boolean(v){if(typeof v!=='boolean')fail('Expected true or false');return v;}
function slots(v){
 if(!Array.isArray(v)||v.length>30) fail('Use up to 30 periods');
 let end=0;
 return v.map(s=>{object(s);let start,stop;try{start=minutes(s.start);stop=minutes(s.end);}catch{fail('Use 24-hour times for each period');}if(start>=stop||start<end)fail('Periods must be chronological, nonoverlapping, and have positive durations');end=stop;
 const type=['class','lunch','advisory','assembly','other'].includes(s.type)?s.type:fail('Invalid period type');
 if(s.block&&!BLOCKS.includes(s.block))fail('Invalid block');
 return {label:text(s.label,100),start:s.start,end:s.end,type,...(s.block?{block:s.block}:{})}; });
}
export function config(v){object(v); const out={schoolName:text(v.schoolName,100),timeZone:'America/New_York',startDate:date(v.startDate),endDate:date(v.endDate),anchorDate:date(v.anchorDate),anchorIndex:v.anchorIndex,verified:boolean(v.verified),sourceNote:text(v.sourceNote||'',1000,true),gradeLunchMap:{},resourceLinks:[]};
 if(out.endDate<out.startDate||Date.parse(out.endDate)-Date.parse(out.startDate)>400*86400000)fail('School year must be at most 400 days');
 if(out.anchorDate<out.startDate||out.anchorDate>out.endDate)fail('Rotation anchor must be inside the school year');
 if(!Number.isInteger(out.anchorIndex)||out.anchorIndex<0||out.anchorIndex>6)fail('Rotation index must be 0–6');
 for(const [g,b] of Object.entries(v.gradeLunchMap||{})){if(!['9','10','11','12'].includes(g)||!['variant1','variant2'].includes(b))fail('Invalid grade/lunch mapping');out.gradeLunchMap[g]=b;}
 if(!Array.isArray(v.resourceLinks)||v.resourceLinks.length>12)fail('Use at most 12 resource links');
 out.resourceLinks=v.resourceLinks.map(l=>({title:text(l.title,80),url:httpsUrl(l.url)}));return out;
}
export function httpsUrl(s){text(s,2048);let u;try{u=new URL(s);}catch{fail('Invalid URL');}if(u.protocol!=='https:'||u.username||u.password)fail('Use an HTTPS URL without credentials');return u.href;}
export function exception(v){object(v);const out={date:date(v.date),label:text(v.label,200),kind:v.kind};
 if(!['closed','special'].includes(v.kind))fail('Invalid exception kind');
 for(const k of ['countsForRotation','instructional'])if(v[k]!==undefined)out[k]=boolean(v[k]);
 for(const k of ['notBefore','dismissal'])if(v[k]){try{minutes(v[k]);}catch{fail('Use 24-hour times');}out[k]=v[k];}
 if(out.notBefore&&out.dismissal&&minutes(out.notBefore)>=minutes(out.dismissal))fail('Dismissal must follow the start time');
 if(v.rotationIndex!==undefined&&v.rotationIndex!==null&&v.rotationIndex!==''){if(!Number.isInteger(v.rotationIndex)||v.rotationIndex<0||v.rotationIndex>6)fail('Invalid rotation index');out.rotationIndex=v.rotationIndex;}
 if(v.templateWeekday!==undefined){if(!Number.isInteger(v.templateWeekday)||v.templateWeekday<1||v.templateWeekday>5)fail('Invalid weekday template');out.templateWeekday=v.templateWeekday;}
 if(v.lunchOrder!==undefined){if(!['eat_then_meet','meet_then_eat'].includes(v.lunchOrder))fail('Invalid lunch order');out.lunchOrder=v.lunchOrder;}
 if(v.blocks){if(!Array.isArray(v.blocks)||v.blocks.length!==5||new Set(v.blocks).size!==5||v.blocks.some(b=>!BLOCKS.includes(b)))fail('Provide five different blocks');out.blocks=v.blocks;}
 if(v.omittedBlocks!==undefined){if(!Array.isArray(v.omittedBlocks)||new Set(v.omittedBlocks).size!==v.omittedBlocks.length||v.omittedBlocks.some(b=>!BLOCKS.includes(b)))fail('Choose each omitted block once from A through G');out.omittedBlocks=v.omittedBlocks;}
 if(v.slots)out.slots=slots(v.slots);
 if(v.midterms!==undefined){
  if(out.kind!=='special'||out.slots?.length!==0||v.variants||out.countsForRotation!==false||!Array.isArray(v.midterms)||v.midterms.length!==2)fail('Midterms require two sessions and no regular classes');
  out.midterms=v.midterms.map(session=>{object(session);return {label:text(session.label,80),time:text(session.time,30)};});
 }
 if(v.variants){object(v.variants);out.variants={};for(const key of ['variant1','variant2'])if(v.variants[key])out.variants[key]=slots(v.variants[key]);}
 if(out.kind==='closed'&&(out.slots||out.variants||out.lunchOrder||out.omittedBlocks||out.notBefore||out.dismissal||out.rotationIndex!==undefined))fail('Closed days cannot contain periods or reset the rotation');
 return out;
}
export function settings(v,{partialBlocks=false}={}){object(v);const out={};
 if(v.displayName!==undefined)out.displayName=text(v.displayName,80);
 if(v.appName!==undefined)out.appName=text(v.appName,40);
 if(v.grade!==undefined){if(!['','9','10','11','12'].includes(String(v.grade)))fail('Choose grade 9–12');out.grade=String(v.grade);}
 if(v.lunchVariant!==undefined){if(!['','variant1','variant2'].includes(v.lunchVariant))fail('Invalid lunch choice');out.lunchVariant=v.lunchVariant;}
 if(v.lunchOrderDays!==undefined){object(v.lunchOrderDays);out.lunchOrderDays={};const entries=Object.entries(v.lunchOrderDays);if(entries.length>400)fail('Too many personal lunch-order days');for(const [day,order] of entries){if(!validDate(day)||!['eat_then_meet','meet_then_eat'].includes(order))fail('Invalid personal lunch-order day');out.lunchOrderDays[day]=order;}}
 if(v.theme!==undefined){if(!['system','light','dark'].includes(v.theme))fail('Invalid theme');out.theme=v.theme;}
 if(v.density!==undefined){if(!['comfortable','compact'].includes(v.density))fail('Invalid display density');out.density=v.density;}
 if(v.palette!==undefined){if(!['evergreen','rose-sage','dusk-gold'].includes(v.palette))fail('Invalid color palette');out.palette=v.palette;}
 for(const key of ['discoverable','offlineSchedule','automaticBugReports','fullAssignmentPage'])if(v[key]!==undefined)out[key]=boolean(v[key]);
 if(v.setupVersion!==undefined){if(!Number.isInteger(v.setupVersion)||v.setupVersion<0||v.setupVersion>1)fail('Invalid setup version');out.setupVersion=v.setupVersion;}
 if(v.setupStage!==undefined){if(!['profile','classes','schedule'].includes(v.setupStage))fail('Invalid setup stage');out.setupStage=v.setupStage;}
 for(const key of ['blockNames','rooms'])if(v[key]!==undefined){
  object(v[key]);out[key]={};
  for(const b of BLOCKS)if(!partialBlocks||Object.hasOwn(v[key],b))out[key][b]=text(v[key][b]||'',100,true);
 }
 if(v.courseNames!==undefined){
  const names=Object.entries(object(v.courseNames));
  if(names.length>200)fail('Too many class names');
  out.courseNames=Object.fromEntries(names.map(([id,name])=>{
   if(!/^[\w:-]{1,100}$/.test(id))fail('Invalid class ID');
   return [id,text(name,100,true)];
  }));
 }
 if(v.manualClasses!==undefined){
  if(!Array.isArray(v.manualClasses)||v.manualClasses.length>100)fail('Use up to 100 manual classes');
  const ids=new Set();
  out.manualClasses=v.manualClasses.map(entry=>{
   const {id,name,block='',room=''}=object(entry);
   if(typeof id!=='string'||!/^manual:[a-f0-9-]{36}$/.test(id)||ids.has(id))fail('Invalid or duplicate manual class ID');
   if(block!==''&&!BLOCKS.includes(block))fail('Invalid manual class block');
   ids.add(id);
   return {id,name:text(name,100),block,room:text(room,100,true)};
  });
 }
 if(v.courseBlocks!==undefined){object(v.courseBlocks);out.courseBlocks={};if(Object.keys(v.courseBlocks).length>200)fail('Too many course mappings');for(const [k,b] of Object.entries(v.courseBlocks)){if(!/^[\w:-]{1,100}$/.test(k)||(!BLOCKS.includes(b)&&b!==''))fail('Invalid course mapping');out.courseBlocks[k]=b;}}
 if(v.hiddenCourses!==undefined){if(!Array.isArray(v.hiddenCourses)||v.hiddenCourses.length>200||v.hiddenCourses.some(x=>typeof x!=='string'||x.length>100))fail('Invalid course privacy choices');out.hiddenCourses=v.hiddenCourses;}
 return out;
}
