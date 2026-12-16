import {HttpError,object,text} from './validation.mjs';
import {isAdmin} from './db.mjs';

const studentFilter=`(? IS NULL OR u.id=?) AND (?='' OR instr(lower(u.name),?) OR instr(lower(u.email),?)
  OR instr(COALESCE(json_extract(u.settings,'$.grade'),''),?) OR instr(u.account_status,?))`;
function searchParameters(search,id=null){
 const needle=String(search??'').trim().toLowerCase().slice(0,100);
 return [id,id,needle,needle,needle,needle,needle];
}

function selectStudents(db,env,parameters,{limit=250,offset=0}={}){
 return db.prepare(`WITH course_counts AS (SELECT user_id,COUNT(*) n FROM courses GROUP BY user_id),club_counts AS (SELECT user_id,COUNT(*) n FROM club_memberships WHERE status='active' GROUP BY user_id)
  SELECT u.id,u.name,u.email,u.domain,u.google_sub,u.account_status,u.verification_override,u.admin_note,u.verified_at,u.last_sync,u.last_login,u.created_at,u.settings,COALESCE(c.n,0) course_count,COALESCE(m.n,0) club_count,b.health_state bridge_state,b.last_success bridge_last_success,b.last_seen bridge_last_seen
  FROM users u LEFT JOIN course_counts c ON c.user_id=u.id LEFT JOIN club_counts m ON m.user_id=u.id LEFT JOIN apps_script_connections b ON b.user_id=u.id AND b.revoked_at IS NULL WHERE ${studentFilter} ORDER BY u.name COLLATE NOCASE,u.id LIMIT ? OFFSET ?`).all(...parameters,limit,offset).map(row=>{const settings=JSON.parse(row.settings);return {id:row.id,name:row.name,email:row.email,domain:row.domain,grade:settings.grade||'',status:row.account_status,verificationOverride:row.verification_override,note:row.admin_note||'',verifiedAt:row.verified_at||null,lastSync:row.bridge_last_success||null,lastBridgeContact:row.bridge_last_seen||null,bridgeState:row.bridge_state||'disconnected',lastLogin:row.last_login,createdAt:row.created_at,courseCount:row.course_count,clubCount:row.club_count,admin:isAdmin(row,env)};});
}
export function studentDirectory(db,env,{search}={}){return selectStudents(db,env,searchParameters(search));}
export function studentDirectoryPage(db,env,{search,limit,offset}){
 if(!Number.isInteger(limit)||limit<1||limit>250||!Number.isSafeInteger(offset)||offset<0)throw new HttpError(400,'Use a limit from 1 to 250 and a nonnegative offset');
 const parameters=searchParameters(search);
 const {total}=db.prepare(`SELECT COUNT(*) total FROM users u WHERE ${studentFilter}`).get(...parameters);
 return {students:selectStudents(db,env,parameters,{limit,offset}),total,limit,offset};
}
export function updateStudentPolicy(db,env,actor,targetId,input){
 const target=db.prepare('SELECT * FROM users WHERE id=?').get(targetId);if(!target)throw new HttpError(404,'Student not found');const v=object(input),status=v.status===undefined?target.account_status:v.status,verification=v.verificationOverride===undefined?target.verification_override:v.verificationOverride,note=v.note===undefined?target.admin_note:text(String(v.note),1000,true);
 if(!['active','suspended'].includes(status)||!['inherit','verified','unverified'].includes(verification))throw new HttpError(400,'Invalid student policy');if(targetId===actor&&status==='suspended')throw new HttpError(400,'You cannot suspend your own account');
 db.prepare('UPDATE users SET account_status=?,verification_override=?,admin_note=?,managed_at=?,managed_by=? WHERE id=?').run(status,verification,note,Date.now(),actor,targetId);
 return selectStudents(db,env,searchParameters('',targetId),{limit:1})[0];
}
