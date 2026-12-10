const COMPLETE=new Set(['TURNED_IN','RETURNED','EXCUSED','MANUALLY_COMPLETED']);
const HISTORY_DATE=new Intl.DateTimeFormat('en-US',{timeZone:'UTC',weekday:'long',month:'long',day:'numeric',year:'numeric'});

export function outstandingWorkCount(assignments=[],tasks=[]){
 return assignments.filter(item=>item.course_visibility!=='hidden'&&!COMPLETE.has(item.state)).length+tasks.filter(item=>!item.done).length;
}

export function navigationAccess({admin=false,clubs=[],courses=[]}={}){
 return {clubs:!!admin||clubs.length>0,chat:!!admin||courses.some(course=>course.chatEnabled)};
}

export function scheduleShareText({schoolName,dateLabel,dayLabel,slots=[],assignmentCount=0,lunchSummary=''}){
 const heading=[dateLabel,dayLabel].filter(Boolean).join(' · '),lines=[heading,schoolName,''];
 for(const slot of slots)lines.push(`${slot.time}  ${slot.name}${slot.room?' · '+slot.room:''}`);
 if(!slots.length)lines.push('No classes scheduled');
 if(assignmentCount||lunchSummary)lines.push('');
 if(assignmentCount)lines.push(`${assignmentCount} ${assignmentCount===1?'assignment':'assignments'} due`);
 if(lunchSummary)lines.push(`Lunch: ${lunchSummary}`);
 return lines.join('\n');
}

const isCalendarDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;

export function pastLunchHistory(menus=[],{today,school='all',query=''}={}){
 if(!isCalendarDate(today))return [];
 const days=new Map();
 for(const menu of menus){
  if(!menu||!isCalendarDate(menu.date)||menu.date>=today||!Array.isArray(menu.items)||!menu.items.length)continue;
  if(!['north','south'].includes(menu.school))continue;
  if(school!=='all'&&menu.school!==school)continue;
  if(!days.has(menu.date))days.set(menu.date,{date:menu.date,north:null,south:null});
  days.get(menu.date)[menu.school]=menu;
 }
 const words=String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean);
 return [...days.values()]
  .sort((a,b)=>b.date.localeCompare(a.date))
  .filter(entry=>{
   if(!words.length)return true;
   const parsed=Date.parse(entry.date+'T12:00:00Z');
   const dateText=Number.isNaN(parsed)?'':HISTORY_DATE.format(new Date(parsed));
   const haystack=[entry.date,dateText,...(entry.north?.items||[]),...(entry.south?.items||[])].join(' ').toLowerCase();
   return words.every(word=>haystack.includes(word));
  });
}
