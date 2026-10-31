import {randomUUID} from 'node:crypto';
import {publicUser} from './db.mjs';
import {HttpError,text} from './validation.mjs';

const FRESH=24*60*60*1000;

function requireMembership(db,env,user,courseId){
 if(!publicUser(user,env).studentVerified)throw new HttpError(403,'Student verification expired. Sync a learning system to refresh it.');
 const course=db.prepare('SELECT id,name,source FROM courses WHERE user_id=? AND id=? AND verified_at>?').get(user.id,courseId,Date.now()-FRESH);if(!course)throw new HttpError(403,'Current class membership is required');
 const approval=db.prepare('SELECT enabled FROM course_chat_approvals WHERE course_id=?').get(courseId);if(!approval?.enabled)throw new HttpError(403,'Chat has not been approved for this class');return course;
}

export function courseChatFlags(db,userId){
 return new Map(db.prepare('SELECT c.id,COALESCE(a.enabled,0) enabled FROM courses c LEFT JOIN course_chat_approvals a ON a.course_id=c.id WHERE c.user_id=?').all(userId).map(row=>[row.id,!!row.enabled]));
}

export function adminChatCourses(db){
 return db.prepare(`SELECT c.id,c.source,MIN(c.name) name,COUNT(DISTINCT c.user_id) members,COALESCE(a.enabled,0) enabled,a.approved_at
  FROM courses c LEFT JOIN course_chat_approvals a ON a.course_id=c.id GROUP BY c.id,c.source,a.enabled,a.approved_at ORDER BY name`).all().map(row=>({...row,enabled:!!row.enabled}));
}

export function setCourseChatApproval(db,adminId,courseId,enabled,{now=Date.now()}={}){
 if(typeof enabled!=='boolean')throw new HttpError(400,'enabled must be true or false');const course=db.prepare('SELECT id,name,source FROM courses WHERE id=? LIMIT 1').get(courseId);if(!course)throw new HttpError(404,'Course not found');
 db.prepare(`INSERT INTO course_chat_approvals(course_id,source,name,enabled,approved_by,approved_at) VALUES(?,?,?,?,?,?)
  ON CONFLICT(course_id) DO UPDATE SET source=excluded.source,name=excluded.name,enabled=excluded.enabled,approved_by=excluded.approved_by,approved_at=excluded.approved_at`).run(courseId,course.source,course.name,Number(enabled),adminId,now);return {ok:true,enabled};
}

export function listCourseChat(db,env,user,courseId){
 const course=requireMembership(db,env,user,courseId),messages=db.prepare(`SELECT m.id,m.body,m.created_at,u.name author,m.user_id=? mine FROM course_chat_messages m JOIN users u ON u.id=m.user_id WHERE m.course_id=? ORDER BY m.created_at DESC,m.id DESC LIMIT 100`).all(user.id,courseId).reverse().map(row=>({...row,mine:!!row.mine}));return {course,messages};
}

export function postCourseChat(db,env,user,courseId,body,{now=Date.now()}={}){
 requireMembership(db,env,user,courseId);const message=text(String(body||''),1000),recent=db.prepare('SELECT COUNT(*) n FROM course_chat_messages WHERE user_id=? AND created_at>?').get(user.id,now-60000).n;if(recent>=10)throw new HttpError(429,'Wait a moment before sending another message');
 const id=randomUUID();db.prepare('INSERT INTO course_chat_messages VALUES(?,?,?,?,?)').run(id,courseId,user.id,message,now);return {id,body:message,created_at:now,author:user.name,mine:true};
}

export function deleteCourseChatMessage(db,messageId){const changed=db.prepare('DELETE FROM course_chat_messages WHERE id=?').run(messageId).changes;if(!changed)throw new HttpError(404,'Message not found');return {ok:true};}
