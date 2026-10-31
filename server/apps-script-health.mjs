export const APPS_SCRIPT_VERIFY_GRACE=5*60*1000;
export const APPS_SCRIPT_STALE_AFTER=15*60*1000;

const unhealthy=new Set(['error','silent','stale']);

export function appsScriptHealthState(connection,{now=Date.now()}={}){
 if(connection.revoked_at)return 'revoked';
 const pairedAt=Number(connection.paired_at||connection.last_seen||0),lastSuccess=Number(connection.last_success||0),lastSeen=Number(connection.last_seen||0);
 if(connection.health_state==='error'&&lastSeen>lastSuccess)return 'error';
 if(!lastSuccess||lastSuccess<pairedAt)return now-pairedAt>=APPS_SCRIPT_VERIFY_GRACE?'silent':'verifying';
 return now-lastSuccess>APPS_SCRIPT_STALE_AFTER?'stale':'healthy';
}

export function detectAppsScriptHealth(db,diagnostics,{now=Date.now()}={}){
 const rows=db.prepare('SELECT c.user_id,c.last_seen,c.last_success,c.revoked_at,c.paired_at,c.health_state,u.settings FROM apps_script_connections c JOIN users u ON u.id=c.user_id WHERE c.revoked_at IS NULL').all(),transitions=[];
 const update=db.prepare('UPDATE apps_script_connections SET health_state=?,health_changed_at=? WHERE user_id=? AND health_state=?');
 for(const row of rows){
  const next=appsScriptHealthState(row,{now}),previous=row.health_state||'verifying';if(next===previous)continue;
  if(!update.run(next,now,row.user_id,previous).changes)continue;
  transitions.push({userId:row.user_id,from:previous,to:next});
  diagnostics?.log?.(unhealthy.has(next)?'warn':'info',{event:'apps_script_health_transition',from:previous,to:next});
  let reporting=true;try{reporting=JSON.parse(row.settings||'{}').automaticBugReports!==false;}catch{}
  if(reporting&&(next==='silent'||next==='stale'))diagnostics?.recordBridgeHealth?.(row.user_id,next,{previousState:previous});
  if(next==='healthy')diagnostics?.resolveBridgeHealth?.(row.user_id);
 }
 return transitions;
}

export function appsScriptHealthSummary(db){
 const counts={total:0,healthy:0,verifying:0,error:0,silent:0,stale:0,revoked:0,attention:0};
 for(const row of db.prepare('SELECT health_state,revoked_at FROM apps_script_connections').all()){
  const state=row.revoked_at?'revoked':row.health_state||'verifying';counts.total++;
  if(Object.hasOwn(counts,state))counts[state]++;
  if(unhealthy.has(state))counts.attention++;
 }
 return counts;
}
