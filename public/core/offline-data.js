export const OFFLINE_SNAPSHOT_VERSION=1;
export const OFFLINE_SNAPSHOT_MAX_AGE=24*60*60*1000;

const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>String(value??'');

export function createOfflineSnapshot({data,blockNames={},rooms={},now=Date.now()}){
 const settings=data?.settings||{};
 return {
  version:OFFLINE_SNAPSHOT_VERSION,
  savedAt:now,
  config:data.config,
  exceptions:data.exceptions,
  settings:{
   grade:text(settings.grade),lunchVariant:text(settings.lunchVariant),lunchOrderDays:{...(settings.lunchOrderDays||{})},theme:text(settings.theme||'system'),palette:text(settings.palette||'evergreen'),density:settings.density==='compact'?'compact':'comfortable',appName:text(settings.appName||'WickCentral'),offlineSchedule:true,fullAssignmentPage:settings.fullAssignmentPage??!!data.beta,
   blockNames:{...blockNames},rooms:{...rooms},courseBlocks:{},hiddenCourses:[],discoverable:false,automaticBugReports:false
  },
  firstName:text(data.user?.name).trim().split(/\s+/)[0]||'Student',
  assignments:(data.assignments||[]).filter(item=>item.course_visibility!=='hidden').map(item=>({
   course_id:text(item.course_id),id:text(item.id),title:text(item.title),description:text(item.description),due_at:item.due_at||null,url:text(item.url),state:text(item.state),late:!!item.late,
   course_name:text(item.course_name),source:item.source==='canvas'?'canvas':'classroom',course_visibility:'visible',manual_completion_allowed:false,manual_completed_at:null,completion_url:item.completion_url?text(item.completion_url):null
  })),
  lunch:(data.lunch||[]).map(menu=>({school:text(menu.school),date:text(menu.date),items:Array.isArray(menu.items)?menu.items.map(text):[],summary:text(menu.summary),updated_at:Number(menu.updated_at)||0})),
  demo:!!data.demo,beta:!!data.beta,serverNow:data.demo?text(data.serverNow):''
 };
}

export function restoreOfflineSnapshot(snapshot,{now=Date.now()}={}){
 if(!object(snapshot)||snapshot.version!==OFFLINE_SNAPSHOT_VERSION||!Number.isFinite(snapshot.savedAt)||now-snapshot.savedAt<0||now-snapshot.savedAt>OFFLINE_SNAPSHOT_MAX_AGE)return null;
 if(!object(snapshot.config)||!object(snapshot.exceptions)||!object(snapshot.settings)||!Array.isArray(snapshot.assignments)||!Array.isArray(snapshot.lunch))return null;
 return {
  config:snapshot.config,exceptions:snapshot.exceptions,settings:snapshot.settings,
  user:{id:'offline',name:text(snapshot.firstName)||'Student',studentVerified:false,admin:false},
  courses:[],assignments:snapshot.assignments,tasks:[],lunch:snapshot.lunch,announcements:[],feedStatus:[],removedCourses:[],clubs:[],
  demo:!!snapshot.demo,beta:!!snapshot.beta,serverNow:text(snapshot.serverNow),savedAt:snapshot.savedAt
 };
}
