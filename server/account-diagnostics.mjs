import {HttpError} from './validation.mjs';

const STALE_AFTER=15*60*1000;
const statuses=new Set(['pass','warning','fail','unknown']);

function parsed(value,fallback={}){try{return JSON.parse(value||'')||fallback;}catch{return fallback;}}
function check(id,label,status,detail,action=''){
 if(!statuses.has(status))throw new Error('Invalid account diagnostic status');
 return {id,label,status,detail,...(action&&status!=='pass'?{action}:{})};
}
function ageLabel(timestamp,now){
 if(!timestamp)return 'never';
 const minutes=Math.max(0,Math.round((now-timestamp)/60000));
 if(minutes<2)return 'less than 2 minutes ago';
 if(minutes<120)return `${minutes} minutes ago`;
 const hours=Math.round(minutes/60);if(hours<48)return `${hours} hours ago`;
 return `${Math.round(hours/24)} days ago`;
}
function firstAction(checks){return checks.find(item=>item.status==='fail'&&item.action)?.action||checks.find(item=>['warning','unknown'].includes(item.status)&&item.action)?.action||'No repair action is needed right now. Run the check again if the student reports missing work.';}
function summary(checks){
 const status=checks.some(item=>item.status==='fail')?'fail':checks.some(item=>item.status==='warning'||item.status==='unknown')?'warning':'pass';
 const headline=status==='pass'?'All server-observable Classroom checks passed.':status==='fail'?'Google Classroom is not syncing correctly for this account.':'The account is connected, but part of the sync needs attention.';
 return {status,headline,nextAction:firstAction(checks)};
}

export function runAccountDiagnostic(db,env,studentId,{now=Date.now(),bridgeReports=[]}={}){
 const user=db.prepare('SELECT * FROM users WHERE id=?').get(studentId);if(!user)throw new HttpError(404,'Student not found');
 const connection=db.prepare('SELECT email,last_seen,last_success,revoked_at,paired_at,health_state,health_changed_at FROM apps_script_connections WHERE user_id=?').get(studentId);
 const classroom=db.prepare(`SELECT COUNT(*) courses,MAX(verified_at) latest FROM courses WHERE user_id=? AND source='classroom'`).get(studentId);
 const assignments=db.prepare(`SELECT COUNT(*) assignments FROM assignments a JOIN courses c ON c.user_id=a.user_id AND c.id=a.course_id WHERE a.user_id=? AND c.source='classroom'`).get(studentId);
 const automation=db.prepare('SELECT prefs,status FROM auto_profiles WHERE user_id=?').get(studentId),prefs=parsed(automation?.prefs),automationStatus=parsed(automation?.status);
 const configured=!!(env.appsScriptUrl&&env.appsScriptSecret),domainAllowed=(env.domains||[]).includes(String(user.domain||'').toLowerCase()),connected=!!connection&&!connection.revoked_at&&connection.email===user.email&&String(user.google_sub||'').startsWith('apps-script:');
 const lastSuccess=connection?.last_success||null,bridgeState=connection?.revoked_at?'revoked':connection?.health_state||'disconnected',stale=['silent','stale'].includes(bridgeState)||!lastSuccess||now-lastSuccess>STALE_AFTER,relevantReports=(bridgeReports||[]).filter(report=>report.source==='apps-script').slice(0,10);
 const latestReport=relevantReports[0]||null,latestContext=latestReport?.context||{},reportAfterSuccess=latestReport&&(!lastSuccess||latestReport.last_seen>lastSuccess);
 const checks=[];
 checks.push(check('server','Bridge configuration',configured?'pass':'fail',configured?'The WickCentral server has an Apps Script URL and signing secret.':'The server is missing its Apps Script URL or signing secret.',configured?'':'An administrator must repair the server Apps Script configuration.'));
 checks.push(check('account','WickCentral account',user.account_status==='active'?'pass':'fail',user.account_status==='active'?'The WickCentral account is active.':'The WickCentral account is suspended. It cannot use signed-in APIs.','Reactivate the student in Administration, then run this check again.'));
 checks.push(check('domain','School email domain',domainAllowed?'pass':'fail',domainAllowed?`${user.domain} is an approved school domain.`:`${user.domain||'This account domain'} is not in the server's approved domain list.`,domainAllowed?'':'Add the school domain to the server configuration before reconnecting the student.'));
 checks.push(check('bridge','Apps Script connection',connected?'pass':'fail',connected?`The signed bridge is connected. Its last server contact was ${ageLabel(connection.last_seen,now)}.`:connection?.revoked_at?'The Apps Script connection was revoked.':'There is no active signed Apps Script connection for this account.','Ask the student to open Settings and reconnect Google Classroom.'));
 if(!connected)checks.push(check('google-start','Google trigger and authorization','unknown','WickCentral cannot observe the student trigger until the signed bridge connects.','Reconnect Google Classroom from the student account, then run the diagnostic again.'));
 else if(bridgeState==='silent')checks.push(check('google-start','Google trigger and authorization','fail','The account paired, but no first verified Classroom cycle arrived within five minutes. Google may be rejecting the trigger before its handler starts.','Ask the student to use Repair Google sync in Settings and approve the requested school permissions.'));
 else if(bridgeState==='stale')checks.push(check('google-start','Google trigger and authorization','fail','A previously healthy bridge stopped sending signed Classroom cycles for more than fifteen minutes.','Ask the student to use Repair Google sync in Settings. This recreates the minute trigger and renews Google permission.'));
 else if(bridgeState==='error'&&!reportAfterSuccess)checks.push(check('google-start','Google trigger and authorization','fail','The latest bridge contact reported an error and no later successful cycle has cleared it.','Have the student repair Google sync in Settings, then run the diagnostic again.'));
 else if(reportAfterSuccess&&['authorization','configuration'].includes(latestContext.category))checks.push(check('google-start','Google trigger and authorization','fail',latestContext.category==='authorization'?'Apps Script reported expired or denied Google permission.':'Apps Script reported a bridge configuration error.',latestContext.category==='authorization'?'Ask the student to use Repair Google sync in Settings and approve the requested school permissions.':'Repair the Apps Script deployment configuration, then have the student reconnect.'));
 else if(stale&&!reportAfterSuccess)checks.push(check('google-start','Google trigger and authorization','unknown',lastSuccess?'No signed sync cycle or error report has reached WickCentral since the last success. The trigger may have stopped or Google may be rejecting it before the script starts.':'No signed sync cycle or error report has reached WickCentral since this connection was created. The trigger may have stopped or Google may be rejecting it before the script starts.','Ask the student to use Repair Google sync in Settings. This recreates the minute trigger and renews Google permission.'));
 else if(reportAfterSuccess)checks.push(check('google-start','Google trigger and authorization',latestContext.retryable==='true'||latestContext.retryable===true?'warning':'fail',`Apps Script reached WickCentral and reported a ${latestContext.category||'sync'} error ${ageLabel(latestReport.last_seen,now)}.`,latestContext.retryable==='true'||latestContext.retryable===true?'Wait for the automatic retry. If the next cycle fails, have the student repair Google sync.':'Have the student repair Google sync in Settings.'));
 else checks.push(check('google-start','Google trigger and authorization','pass',latestReport?'A successful signed Classroom cycle reached WickCentral after the most recent reported bridge error.':'A successful signed Classroom cycle reached WickCentral.'));
 checks.push(check('freshness','Latest Classroom sync',!lastSuccess?'fail':stale?'fail':'pass',lastSuccess?`The last successful Classroom import was ${ageLabel(lastSuccess,now)}.`:'This account has never completed a Classroom import.',!lastSuccess||stale?'Ask the student to use Repair Google sync in Settings, wait one minute, then run this check again.':''));
 checks.push(check('snapshot','Saved Classroom snapshot',lastSuccess&&Number(classroom.courses)>0?'pass':lastSuccess?'warning':'unknown',lastSuccess?`${Number(classroom.courses)} courses and ${Number(assignments.assignments)} assignments are saved from Classroom.`:'No successful Classroom snapshot exists yet.',lastSuccess&&Number(classroom.courses)===0?'Confirm that the student is enrolled in at least one active Google Classroom course.':''));
 if(user.sync_error)checks.push(check('last-result','Last import result',stale?'fail':'warning',String(user.sync_error).slice(0,500),stale?'Repair Google sync, then check whether a new successful import clears this message.':'Review the warning with the student. A later successful cycle may clear it.'));
 else checks.push(check('last-result','Last import result','pass','WickCentral has no saved Classroom import error for this account.'));
 const reporting=parsed(user.settings,{automaticBugReports:true}).automaticBugReports!==false;
 checks.push(check('reporting','Automatic bridge reports',reporting?'pass':'warning',reporting?`${relevantReports.length} recent scrubbed bridge report ${relevantReports.length===1?'group is':'groups are'} available for this account.`:'The student turned automatic bug reports off, so failures may have less detail.',reporting?'':'Ask the student to enable automatic bug reports in Settings while troubleshooting.'));
 const googleCalendar=automationStatus.google,localCalendar=automationStatus.calendar,calendarEnabled=prefs.mirrorEnabled===true;
 if(!calendarEnabled)checks.push(check('calendar','Calendar automation','pass','Calendar automation is off for this account. It does not block Classroom imports.'));
 else if(googleCalendar?.ok===false||localCalendar?.ok===false)checks.push(check('calendar','Calendar automation','warning','Classroom data can sync, but the latest calendar automation step reported an error.','Open the student calendar automation settings after Classroom sync is healthy.'));
 else if(googleCalendar?.ok===true&&localCalendar?.ok===true)checks.push(check('calendar','Calendar automation','pass','The latest Google and local calendar steps completed.'));
 else checks.push(check('calendar','Calendar automation','unknown','Calendar automation is enabled but has not recorded a complete result yet.','Run another Classroom cycle, then check calendar automation again.'));
 return {
  checkedAt:now,
  account:{id:user.id,name:user.name,email:user.email},
  summary:summary(checks),
  checks,
  evidence:{
   bridge:{connected,state:bridgeState,lastContact:connection?.last_seen||null,lastStateChange:connection?.health_changed_at||null,revokedAt:connection?.revoked_at||null},
   classroom:{courses:Number(classroom.courses),assignments:Number(assignments.assignments),lastSuccess,latestSnapshot:classroom.latest||null},
   reports:relevantReports.map(report=>({category:report.context?.category||'unknown',retryable:report.context?.retryable==='true'||report.context?.retryable===true,runtimeVersion:report.context?.runtimeVersion||'',occurrences:report.occurrences,lastSeen:report.last_seen})),
   calendar:{enabled:calendarEnabled,google:googleCalendar?.ok??null,local:localCalendar?.ok??null}
  },
  limits:["WickCentral cannot call Google as this student because the student's Google credential stays inside Apps Script.","A failure before Apps Script starts may leave no bridge report. Repair Google sync recreates the student's trigger and renews permission."]
 };
}
