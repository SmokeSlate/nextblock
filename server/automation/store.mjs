/** Private, per-student calendar publication state. */
import {hash,randomToken,seal,unseal} from '../security.mjs';

export function initAutomation(db){
 db.exec(`
 CREATE TABLE IF NOT EXISTS auto_profiles(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,prefs TEXT NOT NULL,secrets TEXT NOT NULL,feed_hash TEXT UNIQUE,calendar_id TEXT,owner_tag TEXT NOT NULL,status TEXT NOT NULL DEFAULT '{}');
 CREATE TABLE IF NOT EXISTS auto_events(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,uid TEXT NOT NULL,category TEXT NOT NULL,date TEXT NOT NULL,body TEXT NOT NULL,fingerprint TEXT NOT NULL,sequence INTEGER NOT NULL,changed_at INTEGER NOT NULL,status TEXT NOT NULL,epoch INTEGER NOT NULL,google_id TEXT NOT NULL,remote_hash TEXT,last_verified INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,uid));
 CREATE TABLE IF NOT EXISTS auto_deletions(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,event_id TEXT NOT NULL,PRIMARY KEY(user_id,event_id));
 `);
}

export const defaultPrefs=()=>({mirrorEnabled:false,scheduleConfirmed:false,includeAssignments:true});

export function profile(db,env,userId){
 let row=db.prepare('SELECT * FROM auto_profiles WHERE user_id=?').get(userId);
 if(!row){
  db.prepare('INSERT INTO auto_profiles(user_id,prefs,secrets,owner_tag) VALUES(?,?,?,?)').run(userId,JSON.stringify(defaultPrefs()),seal({},env.key,'automation:'+userId),randomToken());
  row=db.prepare('SELECT * FROM auto_profiles WHERE user_id=?').get(userId);
 }
 const saved=JSON.parse(row.prefs),prefs={...defaultPrefs(),mirrorEnabled:!!saved.mirrorEnabled,scheduleConfirmed:!!saved.scheduleConfirmed,includeAssignments:saved.includeAssignments!==false};
 const storedSecrets=unseal(row.secrets,env.key,'automation:'+userId),secrets={...(storedSecrets.feedToken?{feedToken:storedSecrets.feedToken}:{})};
 return {...row,prefs,secrets,status:JSON.parse(row.status)};
}

export function saveProfile(db,env,userId,{prefs,secrets}={}){
 const current=profile(db,env,userId),value=prefs||current.prefs,raw=secrets||current.secrets;
 const clean={...defaultPrefs(),mirrorEnabled:!!value.mirrorEnabled,scheduleConfirmed:!!value.scheduleConfirmed,includeAssignments:value.includeAssignments!==false};
 const cleanSecrets={...(raw.feedToken?{feedToken:raw.feedToken}:{})};
 db.prepare('UPDATE auto_profiles SET prefs=?,secrets=? WHERE user_id=?').run(JSON.stringify(clean),seal(cleanSecrets,env.key,'automation:'+userId),userId);
}

export function setStatus(db,env,userId,key,value){
 const current=profile(db,env,userId);
 db.prepare('UPDATE auto_profiles SET status=? WHERE user_id=?').run(JSON.stringify({...current.status,[key]:value}),userId);
}

export function rotateFeed(db,env,userId){
 const current=profile(db,env,userId),token=randomToken();
 current.secrets.feedToken=token;
 saveProfile(db,env,userId,{secrets:current.secrets});
 db.prepare('UPDATE auto_profiles SET feed_hash=? WHERE user_id=?').run(hash(token),userId);
 return token;
}
