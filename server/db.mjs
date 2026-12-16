import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {initAutomation} from './automation/store.mjs';
import {defaultConfig} from '../public/core/schedule.js';
export const defaultSettings=()=>({grade:'',lunchVariant:'',lunchOrderDays:{},theme:'system',density:'comfortable',appName:'Next Block',discoverable:false,offlineSchedule:false,automaticBugReports:true,setupVersion:0,setupStage:'profile',blockNames:{},rooms:{},courseBlocks:{},hiddenCourses:[]});
export function openDatabase(file){
 if(file!==':memory:')mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
 const db=new DatabaseSync(file);db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
 db.exec(`
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, google_sub TEXT UNIQUE NOT NULL, email TEXT NOT NULL, domain TEXT NOT NULL, name TEXT NOT NULL, photo_url TEXT NOT NULL DEFAULT '', settings TEXT NOT NULL, tokens TEXT, verified_at INTEGER, last_sync INTEGER, sync_error TEXT, created_at INTEGER NOT NULL, last_login INTEGER NOT NULL, account_status TEXT NOT NULL DEFAULT 'active', verification_override TEXT NOT NULL DEFAULT 'inherit', admin_note TEXT NOT NULL DEFAULT '', managed_at INTEGER, managed_by TEXT);
 CREATE TABLE IF NOT EXISTS user_pwa_icons(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,png_192 BLOB NOT NULL,png_512 BLOB NOT NULL,digest TEXT NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,csrf TEXT NOT NULL,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS api_tokens(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,token_hash TEXT UNIQUE NOT NULL,prefix TEXT NOT NULL,created_at INTEGER NOT NULL,last_used_at INTEGER,expires_at INTEGER NOT NULL,revoked_at INTEGER);
 CREATE INDEX IF NOT EXISTS api_token_users ON api_tokens(user_id,revoked_at,expires_at);
 CREATE TABLE IF NOT EXISTS oauth_clients(id TEXT PRIMARY KEY,owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,redirect_uris TEXT NOT NULL,created_at INTEGER NOT NULL,revoked_at INTEGER);
 CREATE INDEX IF NOT EXISTS oauth_client_owners ON oauth_clients(owner_user_id,revoked_at);
 CREATE TABLE IF NOT EXISTS oauth_codes(code_hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,client_id TEXT NOT NULL,redirect_uri TEXT NOT NULL,code_challenge TEXT NOT NULL,scope TEXT NOT NULL,expires_at INTEGER NOT NULL,used_at INTEGER);
 CREATE TABLE IF NOT EXISTS oauth_native_attempts(id TEXT PRIMARY KEY,poll_hash TEXT NOT NULL,code_challenge TEXT NOT NULL,state TEXT NOT NULL,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,code TEXT,status TEXT NOT NULL CHECK(status IN ('pending','approved','denied')),expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS provider_oauth_attempts(state_hash TEXT PRIMARY KEY,provider TEXT NOT NULL,browser_hash TEXT NOT NULL,proof TEXT NOT NULL,session_id TEXT,return_to TEXT NOT NULL,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS canvas_identities(origin TEXT NOT NULL,subject TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(origin,subject),UNIQUE(origin,user_id));
 CREATE TABLE IF NOT EXISTS oauth_grants(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,client_id TEXT NOT NULL,scope TEXT NOT NULL,created_at INTEGER NOT NULL,revoked_at INTEGER);
 CREATE INDEX IF NOT EXISTS oauth_grant_users ON oauth_grants(user_id,revoked_at);
 CREATE TABLE IF NOT EXISTS oauth_access_tokens(token_hash TEXT PRIMARY KEY,grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS oauth_refresh_tokens(token_hash TEXT PRIMARY KEY,grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL,used_at INTEGER);
 CREATE TABLE IF NOT EXISTS apps_script_pairings(id TEXT PRIMARY KEY,browser_hash TEXT NOT NULL,user_id TEXT REFERENCES users(id) ON DELETE CASCADE,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS apps_script_connections(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,email TEXT NOT NULL,last_seen INTEGER NOT NULL,last_success INTEGER,revoked_at INTEGER,paired_at INTEGER NOT NULL DEFAULT 0,health_state TEXT NOT NULL DEFAULT 'verifying',health_changed_at INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS apps_script_nonces(id TEXT PRIMARY KEY,expires_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS courses(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,id TEXT NOT NULL,name TEXT NOT NULL,section TEXT NOT NULL,room TEXT NOT NULL,url TEXT NOT NULL,verified_at INTEGER NOT NULL,source TEXT NOT NULL DEFAULT 'classroom',external_id TEXT NOT NULL DEFAULT '',PRIMARY KEY(user_id,id));
 CREATE INDEX IF NOT EXISTS course_members ON courses(id,verified_at);
 CREATE TABLE IF NOT EXISTS classroom_streams(
  user_id TEXT NOT NULL,course_id TEXT NOT NULL,kind TEXT NOT NULL,posts TEXT NOT NULL,available INTEGER NOT NULL,
  PRIMARY KEY(user_id,course_id,kind),
  FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE
 );
 CREATE TABLE IF NOT EXISTS assignments(user_id TEXT NOT NULL,course_id TEXT NOT NULL,id TEXT NOT NULL,title TEXT NOT NULL,description TEXT NOT NULL,due_at TEXT,url TEXT NOT NULL,state TEXT NOT NULL,late INTEGER NOT NULL,PRIMARY KEY(user_id,course_id,id),FOREIGN KEY(user_id,course_id) REFERENCES courses(user_id,id) ON DELETE CASCADE);
 CREATE INDEX IF NOT EXISTS assignments_by_user_due ON assignments(user_id,due_at IS NULL,due_at,id);
 CREATE TABLE IF NOT EXISTS assignment_capabilities(user_id TEXT NOT NULL,course_id TEXT NOT NULL,assignment_id TEXT NOT NULL,manual_completion_allowed INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,course_id,assignment_id),FOREIGN KEY(user_id,course_id,assignment_id) REFERENCES assignments(user_id,course_id,id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS assignment_estimates(user_id TEXT NOT NULL,course_id TEXT NOT NULL,assignment_id TEXT NOT NULL,estimate_minutes INTEGER NOT NULL CHECK(estimate_minutes BETWEEN 1 AND 1440),PRIMARY KEY(user_id,course_id,assignment_id),FOREIGN KEY(user_id,course_id,assignment_id) REFERENCES assignments(user_id,course_id,id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS assignment_overrides(user_id TEXT NOT NULL,course_id TEXT NOT NULL,assignment_id TEXT NOT NULL,completed_at INTEGER NOT NULL,PRIMARY KEY(user_id,course_id,assignment_id),FOREIGN KEY(user_id,course_id,assignment_id) REFERENCES assignments(user_id,course_id,id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS course_preferences(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,canonical_id TEXT NOT NULL,source TEXT NOT NULL,external_id TEXT NOT NULL,name TEXT NOT NULL,disposition TEXT NOT NULL CHECK(disposition IN ('hidden','removed')),updated_at INTEGER NOT NULL,PRIMARY KEY(user_id,canonical_id));
 CREATE TABLE IF NOT EXISTS canvas_connections(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,origin TEXT NOT NULL,canvas_user_id TEXT NOT NULL,canvas_name TEXT NOT NULL,credentials TEXT,connected_at INTEGER NOT NULL,last_sync INTEGER,sync_error TEXT,revoked_at INTEGER,connection_revision INTEGER NOT NULL DEFAULT 1,sync_state TEXT NOT NULL DEFAULT 'idle',next_attempt_at INTEGER,failure_count INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,title TEXT NOT NULL,due_date TEXT,done INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS tasks_by_user_due ON tasks(user_id,done,due_date IS NULL,due_date,created_at,id);
 CREATE TABLE IF NOT EXISTS task_details(task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,due_time TEXT,estimate_minutes INTEGER CHECK(estimate_minutes BETWEEN 1 AND 1440),notes TEXT NOT NULL,notify INTEGER NOT NULL CHECK(notify IN (0,1)));
 CREATE TABLE IF NOT EXISTS analytics_daily(day TEXT NOT NULL,channel TEXT NOT NULL,requests INTEGER NOT NULL,errors INTEGER NOT NULL,elapsed_ms INTEGER NOT NULL,PRIMARY KEY(day,channel));
 CREATE TABLE IF NOT EXISTS analytics_activity(day TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,PRIMARY KEY(day,user_id));
 CREATE INDEX IF NOT EXISTS analytics_activity_user ON analytics_activity(user_id);
 CREATE TABLE IF NOT EXISTS exceptions(date TEXT PRIMARY KEY,value TEXT NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS announcements(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,start_date TEXT NOT NULL,end_date TEXT NOT NULL,severity TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS native_push_devices(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,grant_id TEXT NOT NULL REFERENCES oauth_grants(id) ON DELETE CASCADE,provider TEXT NOT NULL,token TEXT,enabled INTEGER NOT NULL DEFAULT 1,UNIQUE(provider,token));
 CREATE TABLE IF NOT EXISTS native_push_deliveries(device_id TEXT NOT NULL REFERENCES native_push_devices(id) ON DELETE CASCADE,event_key TEXT NOT NULL,state TEXT NOT NULL,next_attempt INTEGER NOT NULL,attempts INTEGER NOT NULL,PRIMARY KEY(device_id,event_key));
 CREATE TABLE IF NOT EXISTS notification_preferences(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,assignments INTEGER NOT NULL DEFAULT 1,announcements INTEGER NOT NULL DEFAULT 1,lunch INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS push_subscriptions(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,endpoint TEXT UNIQUE NOT NULL,p256dh TEXT NOT NULL,auth TEXT NOT NULL,created_at INTEGER NOT NULL,last_seen INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS push_subscription_users ON push_subscriptions(user_id);
 CREATE TABLE IF NOT EXISTS notification_deliveries(subscription_id TEXT NOT NULL REFERENCES push_subscriptions(id) ON DELETE CASCADE,event_key TEXT NOT NULL,sent_at INTEGER NOT NULL,PRIMARY KEY(subscription_id,event_key));
 CREATE INDEX IF NOT EXISTS notification_delivery_age ON notification_deliveries(sent_at);
 CREATE TABLE IF NOT EXISTS feed_candidates(id TEXT PRIMARY KEY,source TEXT NOT NULL,start_date TEXT NOT NULL,end_date TEXT NOT NULL,title TEXT NOT NULL,description TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS lunch(school TEXT NOT NULL,date TEXT NOT NULL,items TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(school,date));
 CREATE TABLE IF NOT EXISTS lunch_ai_months(school TEXT NOT NULL,month TEXT NOT NULL,source_hash TEXT NOT NULL,formatted TEXT,updated_at INTEGER,error TEXT,failure_count INTEGER NOT NULL DEFAULT 0,next_attempt_at INTEGER,PRIMARY KEY(school,month));
 CREATE TABLE IF NOT EXISTS feed_status(kind TEXT PRIMARY KEY,last_attempt INTEGER,last_success INTEGER,error TEXT);
 CREATE TABLE IF NOT EXISTS audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,detail TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS bug_reports(id TEXT PRIMARY KEY,fingerprint TEXT UNIQUE NOT NULL,source TEXT NOT NULL CHECK(source IN ('server','browser','apps-script')),severity TEXT NOT NULL CHECK(severity IN ('warning','error','fatal')),message TEXT NOT NULL,stack TEXT NOT NULL,context TEXT NOT NULL,actor_hash TEXT NOT NULL,first_seen INTEGER NOT NULL,last_seen INTEGER NOT NULL,occurrences INTEGER NOT NULL DEFAULT 1,status TEXT NOT NULL CHECK(status IN ('open','resolved')),resolved_at INTEGER,resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL);
 CREATE INDEX IF NOT EXISTS bug_report_queue ON bug_reports(status,last_seen DESC);
 CREATE TABLE IF NOT EXISTS course_chat_approvals(course_id TEXT PRIMARY KEY,source TEXT NOT NULL,name TEXT NOT NULL,enabled INTEGER NOT NULL DEFAULT 1,approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,approved_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS course_chat_messages(id TEXT PRIMARY KEY,course_id TEXT NOT NULL,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,body TEXT NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS course_chat_message_order ON course_chat_messages(course_id,created_at);
 CREATE TABLE IF NOT EXISTS clubs(id TEXT PRIMARY KEY,slug TEXT UNIQUE NOT NULL,name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',category TEXT NOT NULL DEFAULT '',meeting_schedule TEXT NOT NULL DEFAULT '',location TEXT NOT NULL DEFAULT '',website_url TEXT NOT NULL DEFAULT '',tags TEXT NOT NULL DEFAULT '[]',visibility TEXT NOT NULL CHECK(visibility IN ('draft','published','archived')),membership_mode TEXT NOT NULL CHECK(membership_mode IN ('open','approval')),created_by TEXT REFERENCES users(id) ON DELETE SET NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS club_memberships(club_id TEXT NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL CHECK(role IN ('member','leader')),status TEXT NOT NULL CHECK(status IN ('pending','active','declined')),joined_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(club_id,user_id));
 CREATE INDEX IF NOT EXISTS club_membership_users ON club_memberships(user_id,status);
 CREATE INDEX IF NOT EXISTS club_directory ON clubs(visibility,name);
 CREATE INDEX IF NOT EXISTS club_membership_roster ON club_memberships(club_id,status,role);
 PRAGMA user_version=1;
 `);
 for(const table of ['api_tokens','oauth_clients']){
  if(!db.prepare('PRAGMA table_info('+table+')').all().some(x=>x.name==='scope'))db.exec("ALTER TABLE "+table+" ADD COLUMN scope TEXT NOT NULL DEFAULT 'api'");
 }
 if(!db.prepare('PRAGMA table_info(task_details)').all().some(x=>x.name==='due_time'))db.exec('ALTER TABLE task_details ADD COLUMN due_time TEXT');
 if(!db.prepare('PRAGMA table_info(task_details)').all().some(x=>x.name==='estimate_minutes'))db.exec('ALTER TABLE task_details ADD COLUMN estimate_minutes INTEGER CHECK(estimate_minutes BETWEEN 1 AND 1440)');
 const userColumns=new Set(db.prepare('PRAGMA table_info(users)').all().map(x=>x.name));
 if(!db.prepare('PRAGMA table_info(oauth_native_attempts)').all().some(x=>x.name==='browser_session'))db.exec('ALTER TABLE oauth_native_attempts ADD COLUMN browser_session INTEGER NOT NULL DEFAULT 0');
 if(!db.prepare('PRAGMA table_info(apps_script_pairings)').all().some(x=>x.name==='expected_user_id'))db.exec('ALTER TABLE apps_script_pairings ADD COLUMN expected_user_id TEXT REFERENCES users(id) ON DELETE CASCADE');
 if(!userColumns.has('photo_url'))db.exec("ALTER TABLE users ADD COLUMN photo_url TEXT NOT NULL DEFAULT ''");
 if(!userColumns.has('google_name'))db.exec("ALTER TABLE users ADD COLUMN google_name TEXT NOT NULL DEFAULT ''");
 if(!userColumns.has('display_name_customized'))db.exec('ALTER TABLE users ADD COLUMN display_name_customized INTEGER NOT NULL DEFAULT 0');
 if(!userColumns.has('account_status'))db.exec("ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active'");
 if(!userColumns.has('verification_override'))db.exec("ALTER TABLE users ADD COLUMN verification_override TEXT NOT NULL DEFAULT 'inherit'");
 if(!userColumns.has('admin_note'))db.exec("ALTER TABLE users ADD COLUMN admin_note TEXT NOT NULL DEFAULT ''");
 if(!userColumns.has('managed_at'))db.exec('ALTER TABLE users ADD COLUMN managed_at INTEGER');
 if(!userColumns.has('managed_by'))db.exec('ALTER TABLE users ADD COLUMN managed_by TEXT');
 db.exec("UPDATE users SET google_name=name WHERE google_name='' OR google_name IS NULL");
 db.exec("UPDATE users SET name=CASE WHEN instr(trim(google_name),' ')>0 THEN substr(trim(google_name),1,instr(trim(google_name),' ')-1) ELSE trim(google_name) END WHERE display_name_customized=0 AND trim(google_name)<>''");
 const courseColumns=new Set(db.prepare('PRAGMA table_info(courses)').all().map(x=>x.name));
 if(!courseColumns.has('source'))db.exec("ALTER TABLE courses ADD COLUMN source TEXT NOT NULL DEFAULT 'classroom'");
 if(!courseColumns.has('external_id'))db.exec("ALTER TABLE courses ADD COLUMN external_id TEXT NOT NULL DEFAULT ''");
 db.exec("UPDATE courses SET external_id=id WHERE external_id='' OR external_id IS NULL");
 const appsScriptColumns=new Set(db.prepare('PRAGMA table_info(apps_script_connections)').all().map(x=>x.name));
 const migrateAppsScriptHealth=!appsScriptColumns.has('paired_at')||!appsScriptColumns.has('health_state')||!appsScriptColumns.has('health_changed_at');
 if(!appsScriptColumns.has('last_success'))db.exec('ALTER TABLE apps_script_connections ADD COLUMN last_success INTEGER');
 if(!appsScriptColumns.has('paired_at'))db.exec('ALTER TABLE apps_script_connections ADD COLUMN paired_at INTEGER NOT NULL DEFAULT 0');
 if(!appsScriptColumns.has('health_state'))db.exec("ALTER TABLE apps_script_connections ADD COLUMN health_state TEXT NOT NULL DEFAULT 'verifying'");
 if(!appsScriptColumns.has('health_changed_at'))db.exec('ALTER TABLE apps_script_connections ADD COLUMN health_changed_at INTEGER NOT NULL DEFAULT 0');
 db.exec("UPDATE apps_script_connections SET last_success=(SELECT MAX(verified_at) FROM courses WHERE courses.user_id=apps_script_connections.user_id AND courses.source='classroom') WHERE last_success IS NULL");
 if(migrateAppsScriptHealth)db.exec("UPDATE apps_script_connections SET paired_at=last_seen WHERE paired_at=0; UPDATE apps_script_connections SET health_changed_at=last_seen WHERE health_changed_at=0; UPDATE apps_script_connections SET health_state=CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN last_success IS NOT NULL THEN 'healthy' ELSE 'verifying' END");
 const lunchColumns=new Set(db.prepare('PRAGMA table_info(lunch)').all().map(x=>x.name));
 if(!lunchColumns.has('school'))db.exec("ALTER TABLE lunch RENAME TO lunch_legacy; CREATE TABLE lunch(school TEXT NOT NULL,date TEXT NOT NULL,items TEXT NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(school,date)); INSERT INTO lunch(school,date,items,updated_at) SELECT 'north',date,items,updated_at FROM lunch_legacy; DROP TABLE lunch_legacy;");
 if(!db.prepare('PRAGMA table_info(push_subscriptions)').all().some(column=>column.name==='origin'))
  db.exec('ALTER TABLE push_subscriptions ADD COLUMN origin TEXT');
 const notificationColumns=new Set(db.prepare('PRAGMA table_info(notification_preferences)').all().map(x=>x.name));
 if(!notificationColumns.has('lunch'))db.exec('ALTER TABLE notification_preferences ADD COLUMN lunch INTEGER NOT NULL DEFAULT 1');
 const canvasColumns=new Set(db.prepare('PRAGMA table_info(canvas_connections)').all().map(x=>x.name));
 if(!canvasColumns.has('connection_revision'))db.exec("ALTER TABLE canvas_connections ADD COLUMN connection_revision INTEGER NOT NULL DEFAULT 1");
 if(!canvasColumns.has('sync_state'))db.exec("ALTER TABLE canvas_connections ADD COLUMN sync_state TEXT NOT NULL DEFAULT 'idle'");
 if(!canvasColumns.has('next_attempt_at'))db.exec('ALTER TABLE canvas_connections ADD COLUMN next_attempt_at INTEGER');
 if(!canvasColumns.has('failure_count'))db.exec('ALTER TABLE canvas_connections ADD COLUMN failure_count INTEGER NOT NULL DEFAULT 0');
 db.exec("UPDATE canvas_connections SET next_attempt_at=COALESCE(next_attempt_at,last_sync+1800000,connected_at) WHERE credentials IS NOT NULL AND revoked_at IS NULL AND sync_state!='blocked'");
 if(!db.prepare("SELECT key FROM settings WHERE key='school'").get())db.prepare('INSERT INTO settings VALUES(?,?)').run('school',JSON.stringify(defaultConfig(new Date().getUTCMonth()<7?new Date().getUTCFullYear()-1:new Date().getUTCFullYear())));
 initAutomation(db);
 return db;
}
export function transaction(db,fn){db.exec('BEGIN IMMEDIATE');try{const out=fn();db.exec('COMMIT');return out;}catch(e){db.exec('ROLLBACK');throw e;}}
export const getConfig=db=>JSON.parse(db.prepare("SELECT value FROM settings WHERE key='school'").get().value);
export const getExceptions=db=>Object.fromEntries(db.prepare('SELECT date,value FROM exceptions').all().map(r=>[r.date,JSON.parse(r.value)]));
export function audit(db,actor,action,detail=''){db.prepare('INSERT INTO audit VALUES(?,?,?,?,?)').run(randomUUID(),actor,action,detail.slice(0,500),Date.now());}
let nextOAuthCleanup=Date.now()+24*60*60*1000;
export function cleanExpired(db){
 const now=Date.now();
 db.prepare('DELETE FROM sessions WHERE expires_at<?').run(now);
 db.prepare('DELETE FROM apps_script_pairings WHERE expires_at<?').run(now);
 db.prepare('DELETE FROM provider_oauth_attempts WHERE expires_at<?').run(now);
 db.prepare('DELETE FROM apps_script_nonces WHERE expires_at<?').run(now);
 db.prepare('DELETE FROM oauth_native_attempts WHERE expires_at<?').run(now);
 db.prepare('DELETE FROM audit WHERE created_at<?').run(now-90*86400000);
 db.prepare("DELETE FROM bug_reports WHERE (status='resolved' AND resolved_at<?) OR (status='open' AND last_seen<?)").run(now-30*86400000,now-90*86400000);
 if(now<nextOAuthCleanup)return;
 nextOAuthCleanup=now+24*60*60*1000;
 db.prepare('DELETE FROM oauth_codes WHERE expires_at<?').run(now);
 db.prepare('DELETE FROM oauth_access_tokens WHERE expires_at<?').run(now);
 db.prepare('DELETE FROM oauth_grants WHERE (revoked_at IS NOT NULL AND revoked_at<?) OR (revoked_at IS NULL AND NOT EXISTS (SELECT 1 FROM oauth_refresh_tokens r WHERE r.grant_id=oauth_grants.id AND r.used_at IS NULL AND r.expires_at>?))').run(now-30*86400000,now);
}
export const hasSchoolEmailIdentity=u=>!String(u.google_sub).startsWith('canvas:');
export const isAdmin=(u,env)=>hasSchoolEmailIdentity(u)&&env.admins.includes(u.email)||(env.demo&&u.id==='demo-user');
export function publicUser(u,env){
 const inherited=hasSchoolEmailIdentity(u)&&env.verifiedStudents.includes(u.email)||(u.verified_at&&u.verified_at>Date.now()-86400000),verified=u.verification_override==='verified'||u.verification_override!=='unverified'&&inherited;
 const joined=Object.hasOwn(u,'bridge_health_state'),fallbackConnected=!!u.google_sub?.startsWith('apps-script:'),bridgeState=env.demo?'healthy':joined?(u.bridge_revoked_at?'revoked':u.bridge_health_state||'disconnected'):fallbackConnected&&(!u.last_sync||Date.now()-u.last_sync>15*60000)?'stale':fallbackConnected?'healthy':'disconnected';
 const bridgeConnected=env.demo||bridgeState!=='disconnected'&&bridgeState!=='revoked',lastSync=joined?u.bridge_last_success||null:u.last_sync||null,syncStale=!!bridgeConnected&&!env.demo&&(bridgeState==='silent'||bridgeState==='stale'||!joined&&!lastSync);
 const stateError=bridgeState==='silent'?'Google Classroom connected, but its first verified sync never arrived. Reopen Apps Script from Settings to finish authorization.':bridgeState==='stale'?'Google Classroom sync has stopped. Reconnect Apps Script to renew permission and repair the background trigger.':null;
 return {id:u.id,name:u.name,photoUrl:u.photo_url||'',email:u.email,domain:u.domain,studentVerified:!!verified,accountStatus:u.account_status||'active',admin:isAdmin(u,env),lastSync,syncError:stateError||u.sync_error||null,syncStale,bridgeConnected,bridgeState};
}
export function classmates(db,user,courseId,env){
 const settings=JSON.parse(user.settings);if(!settings.discoverable)return [];
 const fresh=Date.now()-86400000;
 const member=db.prepare('SELECT id FROM courses WHERE user_id=? AND id=? AND verified_at>?').get(user.id,courseId,fresh);
 if(!member||settings.hiddenCourses?.includes(courseId))return [];
 return db.prepare('SELECT u.id,u.name,u.settings FROM users u JOIN courses c ON c.user_id=u.id WHERE c.id=? AND c.verified_at>? AND u.domain=? AND u.id<>? AND u.verified_at>? ORDER BY u.name').all(courseId,fresh,user.domain,user.id,fresh)
 .filter(u=>{const s=JSON.parse(u.settings);return s.discoverable&&!s.hiddenCourses?.includes(courseId);}).map(u=>({id:u.id,name:u.name}));
}
