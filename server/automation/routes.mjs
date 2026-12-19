/** Calendar-only control plane. */
import {readJson,hash} from '../security.mjs';
import {HttpError,object} from '../validation.mjs';
import {getConfig,audit} from '../db.mjs';
import {profile,saveProfile,rotateFeed} from './store.mjs';
import {readiness,calendarCourses} from './validation.mjs';
import {calendarIcs,reconcileLocal} from './calendar.mjs';

export function disconnectAutomation(db,env,id){const p=profile(db,env,id);saveProfile(db,env,id,{prefs:{...p.prefs,mirrorEnabled:false,scheduleConfirmed:false},secrets:{}});db.prepare('UPDATE auto_profiles SET feed_hash=NULL WHERE user_id=?').run(id);}

export function serveFeed(db,env,url,req,res){
 const match=url.pathname.match(/^\/calendar\/([A-Za-z0-9_-]{40,80})\/(all|class|lunch|assignment)\.ics$/);if(!url.pathname.startsWith('/calendar/'))return false;
 if(!match||req.method!=='GET'&&req.method!=='HEAD')throw new HttpError(404,'Calendar feed not found');const row=db.prepare('SELECT user_id FROM auto_profiles WHERE feed_hash=?').get(hash(match[1]));if(!row)throw new HttpError(404,'Calendar feed not found');
 const p=profile(db,env,row.user_id),u=db.prepare('SELECT settings FROM users WHERE id=?').get(row.user_id),reasons=readiness(getConfig(db),JSON.parse(u.settings),p.prefs,calendarCourses(db,row.user_id));if(reasons.length)throw new HttpError(503,'Calendar publication is paused. Check your Next Block dashboard.');if(!env.automation&&!env.demo)throw new HttpError(503,'Calendar worker is disabled.');if(!p.status.calendar?.ok&&!db.prepare('SELECT 1 FROM auto_events WHERE user_id=? LIMIT 1').get(row.user_id))throw new HttpError(503,'The first calendar generation has not completed.');
 const output=req.method==='HEAD'?undefined:calendarIcs(db,env,row.user_id,match[2]);res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'});res.end(output);return true;
}

export async function automationRoute({db,env,req,res,url,user,session,json,worker}){
 const path=url.pathname,method=req.method,id=user.id;if(!path.startsWith('/api/automation'))return false;const p=profile(db,env,id),kick=()=>worker?.request(id);
 if(path==='/api/automation'&&method==='GET'){
  const feed=p.secrets.feedToken?env.origin+'/calendar/'+p.secrets.feedToken+'/':null;return json(res,{prefs:p.prefs,status:p.status,feed:feed?Object.fromEntries(['all','class','lunch','assignment'].map(key=>[key,feed+key+'.ics'])):null,csrf:session.csrf,enabled:env.automation,demo:env.demo,readiness:readiness(getConfig(db),JSON.parse(user.settings),p.prefs,calendarCourses(db,id)),events:db.prepare("SELECT category,date,body,status FROM auto_events WHERE user_id=? AND status='confirmed' AND (? OR category<>'assignment') AND date>=? ORDER BY date,uid LIMIT 60").all(id,Number(p.prefs.includeAssignments),new Date().toLocaleDateString('en-CA',{timeZone:'America/New_York'})).map(row=>({...row,body:JSON.parse(row.body)}))});
 }
 if(path==='/api/automation'&&method==='PATCH'){
  const body=object(await readJson(req)),incoming=object(body.prefs||{}),allowed=new Set(['mirrorEnabled','scheduleConfirmed','includeAssignments']);if(Object.keys(incoming).some(key=>!allowed.has(key)))throw new HttpError(400,'Unknown calendar setting');const prefs={...p.prefs};for(const key of allowed)if(incoming[key]!==undefined){if(typeof incoming[key]!=='boolean')throw new HttpError(400,key+' must be true or false');prefs[key]=incoming[key];}if(env.demo&&prefs.mirrorEnabled)throw new HttpError(400,'Live calendar sync cannot be enabled in the fictional demo');saveProfile(db,env,id,{prefs});audit(db,id,'calendar.settings','Calendar preferences updated.');kick();return json(res,{ok:true});
 }
 if(path==='/api/automation/feed'&&method==='POST'){
  const body=object(await readJson(req));if(body.action==='revoke'){const secrets={...p.secrets};delete secrets.feedToken;saveProfile(db,env,id,{secrets});db.prepare('UPDATE auto_profiles SET feed_hash=NULL WHERE user_id=?').run(id);}else if(body.action==='create'||body.action==='rotate'){rotateFeed(db,env,id);kick();}else throw new HttpError(400,'Choose create, rotate or revoke');audit(db,id,'calendar.feed',body.action);return json(res,{ok:true});
 }
 if(path==='/api/automation/preview.ics'&&method==='GET'){reconcileLocal(db,env,id);res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Content-Disposition':'attachment; filename="nextblock-automatic.ics"','Cache-Control':'no-store'});res.end(calendarIcs(db,env,id));return true;}
 throw new HttpError(404,'Calendar route not found');
}
