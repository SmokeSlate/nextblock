/** Private, per-student calendar publication state. */
import {hash,randomToken,seal,unseal} from '../security.mjs';

export function initAutomation(db){
 db.exec(`
 CREATE TABLE IF NOT EXISTS auto_profiles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,prefs TEXT NOT NULL,secrets TEXT NOT NULL,feed_hash TEXT UNIQUE,owner_tag TEXT NOT NULL,status TEXT NOT NULL DEFAULT '{}');
 CREATE TABLE IF NOT EXISTS auto_events(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,uid TEXT NOT NULL,category TEXT NOT NULL,date TEXT NOT NULL,body TEXT NOT NULL,fingerprint TEXT NOT NULL,sequence INTEGER NOT NULL,changed_at INTEGER NOT NULL,status TEXT NOT NULL,epoch INTEGER NOT NULL,google_id TEXT NOT NULL,PRIMARY KEY(user_id,uid));
 `);
}

const calendarPrefs=(value={})=>({
 mirrorEnabled:!!value.mirrorEnabled,
 scheduleConfirmed:!!value.scheduleConfirmed,
 includeAssignments:value.includeAssignments!==false
});
const feedSecrets=value=>value.feedToken?{feedToken:value.feedToken}:{};

export function profile(db,env,userId){
 let row=db.prepare('SELECT * FROM auto_profiles WHERE user_id=?').get(userId);
 if(!row){
  db.prepare('INSERT INTO auto_profiles(user_id,prefs,secrets,owner_tag) VALUES(?,?,?,?)').run(userId,JSON.stringify(calendarPrefs()),seal({},env.key,'automation:'+userId),randomToken());
  row=db.prepare('SELECT * FROM auto_profiles WHERE user_id=?').get(userId);
 }
 const prefs=calendarPrefs(JSON.parse(row.prefs));
 const secrets=feedSecrets(unseal(row.secrets,env.key,'automation:'+userId));
 return {...row,prefs,secrets,status:JSON.parse(row.status)};
}

export function saveProfile(db,env,userId,{prefs,secrets}={}){
 const current=profile(db,env,userId),value=prefs||current.prefs,raw=secrets||current.secrets;
 const clean=calendarPrefs(value),cleanSecrets=feedSecrets(raw);
 db.prepare('UPDATE auto_profiles SET prefs=?,secrets=? WHERE user_id=?').run(JSON.stringify(clean),seal(cleanSecrets,env.key,'automation:'+userId),userId);
}

export function setStatus(db,env,userId,key,value){
 const current=profile(db,env,userId);
 db.prepare('UPDATE auto_profiles SET status=? WHERE user_id=?').run(JSON.stringify({...current.status,[key]:value}),userId);
}

export function rotateFeed(db,env,userId){
 const token=randomToken();
 saveProfile(db,env,userId,{secrets:{feedToken:token}});
 db.prepare('UPDATE auto_profiles SET feed_hash=? WHERE user_id=?').run(hash(token),userId);
 return token;
}
