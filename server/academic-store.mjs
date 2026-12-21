import {zonedInstant} from '../public/core/schedule.js';
import {preserveEstimates} from './estimates.mjs';
import {preserveStreams} from './classroom-stream.mjs';
import {transaction} from './db.mjs';
import {HttpError} from './validation.mjs';
import {detectedCourseMappings} from '../public/core/course-mapping.js';

const SOURCES=new Set(['classroom','canvas']);
const DISPOSITIONS=new Set(['hidden','removed']);
const COMPLETED_STATES=new Set(['TURNED_IN','RETURNED','EXCUSED']);

function classroomWebId(value){
 const id=String(value||'');
 return /^\d+$/.test(id)?Buffer.from(id,'utf8').toString('base64url'):encodeURIComponent(id);
}

export function assignmentCompletionUrl({source,course_id:courseId,id,state}={}){
 if(source!=='classroom'||COMPLETED_STATES.has(String(state||'')))return null;
 const course=String(courseId||''),assignment=String(id||'');
 if(!course||!assignment||course.length>200||assignment.length>200)return null;
 return `https://classroom.google.com/c/${classroomWebId(course)}/a/${classroomWebId(assignment)}/details?mad=true`;
}

function source(value){if(!SOURCES.has(value))throw new HttpError(400,'Unsupported learning source');return value;}
export function cleanSettings(db,userId){
 const row=db.prepare('SELECT settings FROM users WHERE id=?').get(userId);if(!row)return;
 const settings=JSON.parse(row.settings),ids=new Set(db.prepare('SELECT id FROM courses WHERE user_id=?').all(userId).map(x=>x.id));
 settings.courseBlocks=Object.fromEntries(Object.entries(settings.courseBlocks||{}).filter(([id])=>ids.has(id)));
 if(settings.courseNames)settings.courseNames=Object.fromEntries(Object.entries(settings.courseNames).filter(([id])=>ids.has(id)));
 db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(settings),userId);
}
function autoMapCourses(db,userId){
 const row=db.prepare('SELECT settings FROM users WHERE id=?').get(userId);if(!row)return;
 const settings=JSON.parse(row.settings),courses=db.prepare('SELECT id,name,section FROM courses WHERE user_id=?').all(userId);
 const additions=detectedCourseMappings(courses,settings.courseBlocks||{},settings.manualClasses);if(!Object.keys(additions).length)return;
 settings.courseBlocks={...(settings.courseBlocks||{}),...additions};db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(settings),userId);
}
function refreshVerification(db,userId,now){
 const any=db.prepare('SELECT 1 FROM courses WHERE user_id=? LIMIT 1').get(userId);
 db.prepare('UPDATE users SET verified_at=? WHERE id=?').run(any?now:null,userId);
}

export function replaceAcademicSnapshot(db,userId,provider,snapshot,{now=Date.now()}={}){
 source(provider);const courses=Array.isArray(snapshot.courses)?snapshot.courses:[],assignments=Array.isArray(snapshot.assignments)?snapshot.assignments:[];
 return transaction(db,()=>{
  const restoreEstimates=preserveEstimates(db,userId,provider);
  const restoreStreams=provider==='classroom' ? preserveStreams(db,userId,snapshot.streams,now) : null;
  const completed=provider==='canvas'
   ? db.prepare('SELECT course_id,assignment_id,completed_at FROM assignment_overrides WHERE user_id=?').all(userId)
   : [];
  const removed=new Set(db.prepare("SELECT canonical_id FROM course_preferences WHERE user_id=? AND source=? AND disposition='removed'").all(userId,provider).map(x=>x.canonical_id));
  const accepted=courses.filter(c=>!removed.has(c.id)),acceptedIds=new Set(accepted.map(c=>c.id));
  for(const c of courses)if(removed.has(c.id))db.prepare('UPDATE course_preferences SET name=?,updated_at=? WHERE user_id=? AND canonical_id=?').run(c.name,now,userId,c.id);
  db.prepare('DELETE FROM courses WHERE user_id=? AND source=?').run(userId,provider);
  const addCourse=db.prepare('INSERT INTO courses(user_id,id,name,section,room,url,verified_at,source,external_id) VALUES(?,?,?,?,?,?,?,?,?)');
  for(const c of accepted)addCourse.run(userId,c.id,c.name,c.section||'',c.room||'',c.url,now,provider,String(c.externalId));
  const addAssignment=db.prepare('INSERT INTO assignments(user_id,course_id,id,title,description,due_at,url,state,late) VALUES(?,?,?,?,?,?,?,?,?)');
  const addFiles=db.prepare('INSERT INTO assignment_attachments(user_id,course_id,assignment_id,files) VALUES(?,?,?,?)');
  const addCapability=db.prepare('INSERT INTO assignment_capabilities(user_id,course_id,assignment_id,manual_completion_allowed) VALUES(?,?,?,?)');
  let assignmentCount=0;
  for(const a of assignments){
   if(!acceptedIds.has(a.courseId))continue;
   addAssignment.run(userId,a.courseId,a.id,a.title,a.description||'',a.dueAt||null,a.url,a.state||'NEW',a.late?1:0);
   if(a.attachments?.length)addFiles.run(userId,a.courseId,a.id,JSON.stringify(a.attachments));
   addCapability.run(userId,a.courseId,a.id,Number(provider==='canvas'&&a.manualCompletionAllowed===true));
   assignmentCount++;
  }
  if(completed.length){
   const restore=db.prepare(`INSERT INTO assignment_overrides(user_id,course_id,assignment_id,completed_at)
    SELECT user_id,course_id,assignment_id,? FROM assignment_capabilities
    WHERE user_id=? AND course_id=? AND assignment_id=? AND manual_completion_allowed=1`);
   for(const row of completed)restore.run(row.completed_at,userId,row.course_id,row.assignment_id);
  }
  restoreEstimates();
  restoreStreams?.(acceptedIds);
  cleanSettings(db,userId);autoMapCourses(db,userId);refreshVerification(db,userId,now);
  if(provider==='classroom')db.prepare('UPDATE users SET last_sync=?,sync_error=? WHERE id=?').run(now,(snapshot.warnings||[]).join(' ')||null,userId);
  return {courses:accepted.length,assignments:assignmentCount,suppressed:courses.length-accepted.length,warnings:snapshot.warnings||[]};
 });
}

const assignmentState = "CASE WHEN o.completed_at IS NOT NULL THEN 'MANUALLY_COMPLETED' ELSE a.state END";
const overrideJoin = 'LEFT JOIN assignment_overrides o ON o.user_id=a.user_id AND o.course_id=a.course_id AND o.assignment_id=a.id';
const assignmentSelect = `SELECT a.*,f.files,c.name AS course_name,c.source,c.url AS course_url,COALESCE(p.disposition,'visible') course_visibility,
  COALESCE(cap.manual_completion_allowed,0) manual_completion_allowed,o.completed_at manual_completed_at,
  e.estimate_minutes,${assignmentState} AS effective_state
  FROM assignments a JOIN courses c ON a.user_id=c.user_id AND a.course_id=c.id
  ${overrideJoin}
  LEFT JOIN assignment_attachments f ON f.user_id=a.user_id AND f.course_id=a.course_id AND f.assignment_id=a.id
  LEFT JOIN assignment_estimates e ON e.user_id=a.user_id AND e.course_id=a.course_id AND e.assignment_id=a.id
  LEFT JOIN course_preferences p ON p.user_id=c.user_id AND p.canonical_id=c.id
  LEFT JOIN assignment_capabilities cap ON cap.user_id=a.user_id AND cap.course_id=a.course_id AND cap.assignment_id=a.id`;
const assignmentOrder = 'ORDER BY a.due_at IS NULL,a.due_at,a.id,a.course_id';
const assignmentView = ({user_id,files,...row})=>({...row,attachments:JSON.parse(files||'[]'),state:row.effective_state,manual_completion_allowed:!!row.manual_completion_allowed,manual_completed_at:row.manual_completed_at||null,completion_url:assignmentCompletionUrl({...row,state:row.effective_state})});

// Apply personal names only to the query result, keeping the imported course intact.
export function applyAssignmentNames(db,userId,rows){
 if(!rows.length)return;
 const raw=db.prepare("SELECT json_extract(settings,'$.courseNames') AS names FROM users WHERE id=?").get(userId)?.names;
 if(!raw)return;
 const names=JSON.parse(raw);
 for(const row of rows)if(Object.hasOwn(names,row.course_id)&&names[row.course_id])row.course_name=names[row.course_id];
}

export function assignmentViews(db,userId){
 const rows=db.prepare(`${assignmentSelect} WHERE a.user_id=? ${assignmentOrder}`).all(userId);
 applyAssignmentNames(db,userId,rows);
 return rows.map(assignmentView);
}

export function assignmentPage(db,userId,{status,courseId,from,until,limit,offset}){
 const where=['a.user_id=?'],args=[userId];
 if(courseId){where.push('a.course_id=?');args.push(courseId);}
 if(status!=='all')where.push(`${assignmentState} ${status==='completed'?'IN':'NOT IN'} ('TURNED_IN','RETURNED','EXCUSED','MANUALLY_COMPLETED')`);
 // Date-only deadlines are school dates. Only timestamps need a UTC boundary.
 for(const [day,operator] of [[from,'>='],[until,'<']]){
  if(!day)continue;
  where.push(`julianday(a.due_at) ${operator} julianday(CASE WHEN length(a.due_at)=10 THEN ? ELSE ? END)`);
  args.push(day,zonedInstant(day,'00:00').toISOString());
 }
 const filter='WHERE '+where.join(' AND ');
 // The foreign key guarantees a course. Only status filters need completion overrides.
 const countJoin=status==='all'?'':overrideJoin;
 const count=db.prepare(`SELECT COUNT(*) n FROM assignments a ${countJoin} ${filter}`).get(...args).n;
 const data=db.prepare(`${assignmentSelect} ${filter} ${assignmentOrder} LIMIT ? OFFSET ?`).all(...args,limit,offset)
  .map(row=>assignmentView({...row,late:!!row.late}));
 applyAssignmentNames(db,userId,data);
 return {data,meta:{count,limit,offset}};
}

export function setAssignmentCompletion(db,userId,courseId,assignmentId,done,{now=Date.now()}={}){
 if(typeof done!=='boolean')throw new HttpError(400,'done must be true or false');
 const assignment=db.prepare(`SELECT c.source,COALESCE(cap.manual_completion_allowed,0) allowed FROM assignments a JOIN courses c ON c.user_id=a.user_id AND c.id=a.course_id LEFT JOIN assignment_capabilities cap ON cap.user_id=a.user_id AND cap.course_id=a.course_id AND cap.assignment_id=a.id WHERE a.user_id=? AND a.course_id=? AND a.id=?`).get(userId,courseId,assignmentId);
 if(!assignment)throw new HttpError(404,'Assignment not found');if(assignment.source!=='canvas'||!assignment.allowed)throw new HttpError(409,'This assignment must be completed in its learning system');
 if(done)db.prepare('INSERT INTO assignment_overrides VALUES(?,?,?,?) ON CONFLICT(user_id,course_id,assignment_id) DO UPDATE SET completed_at=excluded.completed_at').run(userId,courseId,assignmentId,now);
 else db.prepare('DELETE FROM assignment_overrides WHERE user_id=? AND course_id=? AND assignment_id=?').run(userId,courseId,assignmentId);
 return {ok:true,done};
}

export function setCourseDisposition(db,userId,courseId,disposition,{now=Date.now()}={}){
 return transaction(db,()=>applyCourseDisposition(db,userId,courseId,disposition,now));
}

// The caller owns the transaction so a combined course edit commits as one unit.
export function applyCourseDisposition(db,userId,courseId,disposition,now=Date.now()){
  if(disposition!=='visible'&&!DISPOSITIONS.has(disposition))throw new HttpError(400,'Invalid course visibility');
  const course=db.prepare('SELECT * FROM courses WHERE user_id=? AND id=?').get(userId,courseId);
  const pref=db.prepare('SELECT * FROM course_preferences WHERE user_id=? AND canonical_id=?').get(userId,courseId);
  if(disposition==='visible'){
   if(!course&&!pref)throw new HttpError(404,'Course not found');
   db.prepare('DELETE FROM course_preferences WHERE user_id=? AND canonical_id=?').run(userId,courseId);
   return {ok:true,restored:!course,source:course?.source||pref.source};
  }
  if(!course)throw new HttpError(404,'Course not found');
  db.prepare('INSERT INTO course_preferences(user_id,canonical_id,source,external_id,name,disposition,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,canonical_id) DO UPDATE SET source=excluded.source,external_id=excluded.external_id,name=excluded.name,disposition=excluded.disposition,updated_at=excluded.updated_at').run(userId,course.id,course.source,course.external_id,course.name,disposition,now);
  if(disposition==='removed')db.prepare('DELETE FROM courses WHERE user_id=? AND id=?').run(userId,courseId);
  cleanSettings(db,userId);refreshVerification(db,userId,now);
  return {ok:true,removed:disposition==='removed',source:course.source};
}

// Keep personal labels independent of the rows replaced by each school import.
export function mergeCourseNames(db,userId,before,patch){
 if(!patch.courseNames)return;
 const own=new Set(db.prepare('SELECT id FROM courses WHERE user_id=?').all(userId).map(row=>row.id));
 const names=new Map(Object.entries(before.courseNames||{}).filter(([id])=>own.has(id)));
 for(const [id,name] of Object.entries(patch.courseNames)){
  if(!own.has(id))throw new HttpError(403,'Only your imported courses can be renamed');
  if(name)names.set(id,name);else names.delete(id);
 }
 patch.courseNames=Object.fromEntries(names);
}

export function courseViews(db,userId){
 const courses=db.prepare("SELECT c.id,c.name,c.section,c.room,c.url,c.verified_at,c.source,COALESCE(p.disposition,'visible') visibility FROM courses c LEFT JOIN course_preferences p ON p.user_id=c.user_id AND p.canonical_id=c.id WHERE c.user_id=? ORDER BY c.name").all(userId);
 const removed=db.prepare("SELECT canonical_id id,name,source,updated_at removedAt FROM course_preferences WHERE user_id=? AND disposition='removed' ORDER BY updated_at DESC").all(userId);
 return {courses,removed};
}
