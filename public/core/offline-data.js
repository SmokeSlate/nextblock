const OFFLINE_SNAPSHOT_VERSION=1;
export const OFFLINE_SNAPSHOT_MAX_AGE=24*60*60*1000;

const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>String(value??'');

export function createOfflineSnapshot({data,includeTasks=false,blockNames={},rooms={},now=Date.now()}){
 const settings=data?.settings||{};
 return {
  version:OFFLINE_SNAPSHOT_VERSION,
  savedAt:now,
  ...(includeTasks && data.user?.id ? {
   taskOwner:data.user.id,
   tasks:(data.tasks||[]).map(({id,title,notes,due_date,due_time,estimate_minutes,done,notify,created_at})=>
    ({id,title,notes,due_date,due_time,estimate_minutes,done:!!done,notify:!!notify,created_at}))
  } : {}),
  config:data.config,
  exceptions:data.exceptions,
  settings:{
   grade:text(settings.grade),lunchVariant:text(settings.lunchVariant),lunchOrderDays:{...(settings.lunchOrderDays||{})},theme:text(settings.theme||'system'),palette:text(settings.palette||'evergreen'),density:settings.density==='compact'?'compact':'comfortable',appName:text(settings.appName||'Next Block'),offlineSchedule:true,fullAssignmentPage:!!settings.fullAssignmentPage,
   blockNames:{...blockNames},rooms:{...rooms},courseBlocks:{},automaticBugReports:false
  },
  firstName:text(data.user?.name).trim().split(/\s+/)[0]||'Student',
  assignments:(data.assignments||[]).filter(item=>item.course_visibility!=='hidden').map(item=>({
   course_id:text(item.course_id),id:text(item.id),title:text(item.title),description:text(item.description),attachments:item.attachments?.map(({title,url})=>({title,url})),due_at:item.due_at||null,url:text(item.url),state:text(item.state),late:!!item.late,
   course_name:text(item.course_name),source:item.source==='canvas'?'canvas':'classroom',course_visibility:'visible',manual_completion_allowed:false,manual_completed_at:null,completion_url:item.completion_url?text(item.completion_url):null
  })),
  lunch:(data.lunch||[]).map(menu=>({school:text(menu.school),date:text(menu.date),items:Array.isArray(menu.items)?menu.items.map(text):[],summary:text(menu.summary),updated_at:Number(menu.updated_at)||0})),
  demo:!!data.demo,serverNow:data.demo?text(data.serverNow):''
 };
}

export function restoreOfflineSnapshot(snapshot,{now=Date.now()}={}){
 if(!object(snapshot)||snapshot.version!==OFFLINE_SNAPSHOT_VERSION||!Number.isFinite(snapshot.savedAt)||now-snapshot.savedAt<0||now-snapshot.savedAt>OFFLINE_SNAPSHOT_MAX_AGE)return null;
 if(!object(snapshot.config)||!object(snapshot.exceptions)||!object(snapshot.settings)||!Array.isArray(snapshot.assignments)||!Array.isArray(snapshot.lunch))return null;
 return {
  config:snapshot.config,exceptions:snapshot.exceptions,settings:snapshot.settings,
  user:{id:'offline',name:text(snapshot.firstName)||'Student',studentVerified:false,admin:false},
  courses:[],assignments:snapshot.assignments,taskOwner:snapshot.taskOwner,tasks:Array.isArray(snapshot.tasks)?snapshot.tasks:[],lunch:snapshot.lunch,announcements:[],feedStatus:[],removedCourses:[],
  demo:!!snapshot.demo,serverNow:text(snapshot.serverNow),savedAt:snapshot.savedAt
 };
}

// A schedule-only opt-in predates personal tasks. Require consent for this account.
const queueKey = 'wickcentral-task-changes';
const ownerKey = 'wickcentral-task-owner';
export function taskConsent(owner) {
 try {
  return !!owner && localStorage.getItem('wickcentral-offline-consent') === '1' &&
   localStorage.getItem(ownerKey) === String(owner);
 } catch { return false; }
}
export function setTaskConsent(owner) {
 if (owner) localStorage.setItem(ownerKey, String(owner));
 else {
  localStorage.removeItem(ownerKey);
  localStorage.removeItem(queueKey);
 }
}
function readQueue() {
 return JSON.parse(localStorage.getItem(queueKey) || '[]');
}
export function pendingTasks(owner) {
 return taskConsent(owner) ? readQueue().filter(change => change.owner === owner) : [];
}
function locked(name, action) {
 // Return a rejected promise on storage or consent errors so the lock is released on Node 24 too.
 return globalThis.navigator?.locks ? navigator.locks.request(name, async () => action()) : action();
}
export async function queueTask(owner, method, id, fields) {
 return locked(queueKey, () => {
  if (!taskConsent(owner)) throw Error('Enable offline tasks on this device first.');
  const change = {owner, key:crypto.randomUUID(), method, id:id || crypto.randomUUID(), fields, created:Date.now()};
  localStorage.setItem(queueKey, JSON.stringify([...readQueue(), change]));
  return change;
 });
}
function applyChanges(tasks, changes) {
 const rows = new Map(tasks.map(task => [task.id, task]));
 for (const {id, method, fields, created} of changes) {
  if (method === 'DELETE') rows.delete(id);
  else {
   const task = {...(rows.get(id) || {id, done:false, created_at:created}), ...fields};
   if (!task.due_date) { task.due_time = null; task.notify = false; }
   rows.set(id, task);
  }
 }
 return [...rows.values()];
}

// Keep appending possible while a request is in flight. Acknowledge only its own key.
export async function syncTasks(owner, tasks, send) {
 const observed = pendingTasks(owner);
 if (!observed.length) return {tasks, pending:0};
 // A local preview needs only one snapshot, even when a different tab is syncing.
 if (!send) return {tasks:applyChanges(tasks, observed), pending:observed.length, failure:''};
 return locked(queueKey + '-sync', async () => {
  if (!taskConsent(owner)) return {tasks, pending:0};
  const changes = pendingTasks(owner);
  // Another tab may have drained part of this queue while we waited.
  // Apply those edits to the pre-lock snapshot without sending them twice.
  const remaining = new Set(changes.map(change => change.key));
  const syncedElsewhere = observed.filter(change => !remaining.has(change.key));
  const blocked = new Set();
  let failure = '';
  const accepted = [];
  for (const change of changes) {
   if (!taskConsent(owner)) break;
   const {id, method, fields, key} = change;
   if (blocked.has(id)) continue;
   let result;
   try {
    result = await send(method, id, method === 'POST' ? {...fields, client_id:id} : fields);
    if (method !== 'DELETE' && result?.id !== id) throw Error('Unexpected task ID');
   } catch (error) {
    if (!(method === 'DELETE' && error.status === 404)) {
     failure = error.status ? 'Sync failed (' + error.status + ').' : 'Waiting for a connection.';
     if (![400,403,404,409,422].includes(error.status)) break;
     blocked.add(id);
     continue;
    }
   }
   accepted.push({...change, fields:result});
   await locked(queueKey, () => {
    if (!taskConsent(owner)) return;
    const rest = readQueue().filter(item => item.key !== key);
    if (rest.length) localStorage.setItem(queueKey, JSON.stringify(rest));
    else localStorage.removeItem(queueKey);
   });
  }
  const pending = pendingTasks(owner);
  return {tasks:applyChanges(tasks, [...syncedElsewhere, ...accepted, ...pending]), pending:pending.length, failure};
 });
}
