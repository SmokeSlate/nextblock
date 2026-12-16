// Run from the project root. The shared prototype contains public feeds only.
// --rebuild-personal packages the cached snapshot without credentials or network access.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {addDays,schoolDate,weekday,daySchedule} from '../public/core/schedule.js';
import {parseIcal} from '../server/ical.mjs';
import {fetchSouthLunch} from '../server/lunch.mjs';
import {northHighlightItems,parseNorthMenuLines} from '../public/core/lunch-menu.js';
import {plannerConfig,plannerExceptions} from '../server/planner-2026-27.mjs';
import {COMPLETE_ASSIGNMENT_STATES} from '../public/core/assignments.js';

const path='docs/design/next-block-sidebar-prototype.html';
const privatePath='docs/design/next-block-personal.html';
const cachePath='data/sidebar-account.js';
const marker='<script id="account-data" type="application/json">null</script>';
const today=schoolDate(),start=addDays(today,-((weekday(today)+6)%7)),days=21;
const dates=Array.from({length:days},(_,i)=>addDays(start,i));
const json=value=>JSON.stringify(value).replaceAll('<','\\u003c');
const cleanDay=({date,open,reason,slots})=>({date,open,reason,slots:slots.map(
  ({block,type,label,start,end,containsLunch})=>({block,type,label,start,end,containsLunch})
)});

async function publicSnapshot(){
  const [res,south]=await Promise.all([
    fetch(process.env.LUNCH_ICS_URL,{signal:AbortSignal.timeout(15000)}),
    fetchSouthLunch({weeks:days/7,baseUrl:process.env.SOUTH_LUNCH_URL})
  ]);
  if(!res.ok)throw Error('North calendar returned HTTP '+res.status);
  const {events,warnings}=parseIcal(await res.text(),{startDate:start,endDate:dates.at(-1)});
  if(warnings.length)throw Error('Incomplete dining calendar. Keeping the last snapshot.');
  const north={};
  for(const e of events){
    const {items,closed}=parseNorthMenuLines(e.description,e.title);
    for(let date=e.start;date<e.end;date=addDays(date,1)){
      if(!dates.includes(date))continue;
      north[date]=[...new Set([...(north[date]||[]),...(closed?['Closed']:items)])];
    }
  }
  const menus=[{},{}];
  for(const [date,items] of Object.entries(north)){
    if(items.length)menus[0][date]={title:northHighlightItems(items)[0]||items[0],items};
  }
  for(const {date,items} of south.menus)menus[1][date]={title:items[0],items};
  const counts=menus.map(m=>Object.keys(m).length);
  if(counts.includes(0))throw Error('Missing menu feed. Keeping the last snapshot.');
  const exceptions=Object.fromEntries(plannerExceptions.map(row=>[row.date,row]));
  const schedule=dates.map(d=>cleanDay(daySchedule(d,plannerConfig,exceptions)));
  const html=await readFile(path,'utf8');
  const pattern=/<script id="school-data" type="application\/json">.*?<\/script>/s;
  if(!pattern.test(html))throw Error('Missing snapshot element');
  const content=json({today,menus,schedule});
  await writeFile(path,html.replace(pattern,()=>'<script id="school-data" type="application/json">'+content+'</script>'));
  console.log({today,start,days,menuCounts:counts});
}

async function packagePersonal(snapshot){
  const html=await readFile(path,'utf8');
  const school=JSON.parse(html.match(/<script id="school-data" type="application\/json">(.*?)<\/script>/s)[1]);
  if(!html.includes(marker)||school.today!==snapshot.today||
    school.schedule.length!==snapshot.schedule.length||
    !school.schedule.every((day,i)=>day.date===snapshot.schedule[i].date)){
    throw Error('The school and account dates must match. Keeping the previous personal preview.');
  }
  const personal=html.replace(marker,()=>marker.replace('>null<',()=>'>'+json(snapshot)+'<'))
    .replace('<title>Next Block · Sidebar studio</title>','<title>Next Block · My school week</title>');
  await writeFile(privatePath,personal,{mode:0o600});
  console.log({privatePath,days:snapshot.schedule.length,courses:snapshot.courses.length,work:snapshot.work.length});
}

async function fromCache(){
  // Parse the previous local cache as data. Do not execute it.
  const cached=(await readFile(cachePath,'utf8')).trim();
  const prefix='window.loadSidebarAccount(';
  if(!cached.startsWith(prefix)||!cached.endsWith(');'))throw Error('Unexpected snapshot format');
  await packagePersonal(JSON.parse(cached.slice(prefix.length,-2)));
}

// Optional local snapshot. Never copy credentials, account identifiers, links,
// descriptions, task notes or other students' information into the preview.
async function accountSnapshot(tokenFile,email){
  if(!tokenFile||!email)throw Error('Provide the token file and expected account email.');
  const token=(await readFile(tokenFile,'utf8')).trim();
  if(!token.startsWith('wc_pat_'))throw Error('Expected a Next Block personal token.');
  async function get(resource){
    const res=await fetch('https://nextblock.fyi/api/v1/'+resource,{
      headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)
    });
    if(!res.ok)throw Error(resource.split('?')[0]+' returned HTTP '+res.status);
    return (await res.json()).data;
  }
  const me=await get('me');
  if(me.email?.toLowerCase()!==email.toLowerCase())throw Error('Wrong account. No school data read.');
  const [daysData,settings,allCourses,assignments,tasks]=await Promise.all([
    get('schedule?start='+start+'&days='+days),get('settings'),get('courses?limit=500'),
    get('assignments?status=all&dueFrom='+start+'&dueThrough='+dates.at(-1)+'&limit=500'),get('tasks?limit=500')
  ]);
  const visible=allCourses.filter(c=>!['removed','hidden'].includes(c.visibility));
  const courses=visible.map(c=>({name:c.name,block:c.block,room:settings.rooms?.[c.block]||c.room||''}));
  const work=assignments.filter(a=>visible.some(c=>c.id===a.course_id)).map(a=>({
    title:a.title,course:visible.findIndex(c=>c.id===a.course_id),date:schoolDate(new Date(a.due_at)),
    time:new Date(a.due_at).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/New_York'}),
    done:COMPLETE_ASSIGNMENT_STATES.has(a.state)
  }));
  for(const t of tasks)work.push({title:t.title,course:-1,date:t.due_date,done:t.done});
  const snapshot={today,work,courses,schedule:daysData.map(cleanDay),names:settings.blockNames,rooms:settings.rooms};
  await mkdir('data',{recursive:true});
  await writeFile(cachePath,'window.loadSidebarAccount('+json(snapshot)+');\n',{mode:0o600});
  await packagePersonal(snapshot);
}
if(process.argv[2]==='--account')await accountSnapshot(process.argv[3],process.argv[4]);
else if(process.argv[2]==='--rebuild-personal')await fromCache();
else await publicSnapshot();
