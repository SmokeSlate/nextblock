const COMPLETE=new Set(['TURNED_IN','RETURNED','EXCUSED','MANUALLY_COMPLETED']);
const HISTORY_DATE=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric',year:'numeric'});

export function outstandingWorkCount(assignments=[],tasks=[]){
 let count=0;
 for(const item of assignments)if(item.course_visibility!=='hidden'&&!COMPLETE.has(item.state))count++;
 for(const item of tasks)if(!item.done)count++;
 return count;
}

function isCalendarDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const date=new Date(value+'T12:00:00Z');
 return !Number.isNaN(date.getTime())&&date.toISOString().startsWith(value);
}

// Build once per offline snapshot and school day. Only index text when someone searches.
export function lunchHistory(menus=[],today){
 const days=new Map();
 if(isCalendarDate(today))for(const menu of menus){
  if(!menu||menu.date>=today||!Array.isArray(menu.items)||!menu.items.length)continue;
  if(menu.school!=='north'&&menu.school!=='south')continue;
  if(!days.has(menu.date)){
   if(!isCalendarDate(menu.date))continue;
   days.set(menu.date,{date:menu.date,north:null,south:null});
  }
  days.get(menu.date)[menu.school]=menu;
 }
 const all=[...days.values()].sort((a,b)=>b.date.localeCompare(a.date));
 let selected='all',rows=all,text;
 function search({school='all',query=''}={}){
  if(school!==selected){
   selected=school;
   rows=school==='all'?all:school==='north'||school==='south'
    ?all.filter(day=>day[school]).map(day=>({date:day.date,north:null,south:null,[school]:day[school]})):[];
   text=null;
  }
  const words=String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if(!words.length)return rows;
  text??=rows.map(({date,north,south})=>[
   date,HISTORY_DATE.format(new Date(date+'T12:00:00Z')),...(north?.items||[]),...(south?.items||[])
  ].join(' ').toLowerCase());
  return rows.filter((_,i)=>words.every(word=>text[i].includes(word)));
 }
 return {count:all.length,search};
}
