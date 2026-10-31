import {createHash,randomUUID} from 'node:crypto';

const MAX_MESSAGE=500,MAX_STACK=4000,MAX_CONTEXT=2000;
const email=/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const secret=/\b(?:bearer\s+)?[A-Za-z0-9_-]{24,}\b/gi;
const url=/https?:\/\/[^\s)\]}>'"]+/gi;

export function scrubDiagnostic(value,max=MAX_MESSAGE){
 return String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(email,'[email]').replace(url,match=>{try{const parsed=new URL(match);return parsed.origin+parsed.pathname;}catch{return '[url]';}}).replace(secret,'[secret]').replace(/\s+/g,' ').trim().slice(0,max);
}

export function diagnosticRoute(value){
 let route=String(value||'unknown');
 if(route.startsWith('/calendar/'))return '/calendar/[secret]/[category].ics';
 route=route.replace(/^\/api\/assignments\/[^/]+\/[^/]+/,'/api/assignments/[course]/[assignment]')
  .replace(/^\/api\/courses\/[^/]+/,'/api/courses/[course]')
  .replace(/^\/api\/tasks\/[^/]+/,'/api/tasks/[task]')
  .replace(/^\/api\/clubs\/[^/]+/,'/api/clubs/[club]')
  .replace(/^\/api\/developer\/tokens\/[^/]+/,'/api/developer/tokens/[token]')
  .replace(/^\/api\/admin\/students\/[^/]+/,'/api/admin/students/[student]')
  .replace(/^\/api\/admin\/bug-reports\/[^/]+/,'/api/admin/bug-reports/[report]')
  .replace(/^\/api\/admin\/course-chat-messages\/[^/]+/,'/api/admin/course-chat-messages/[message]')
  .replace(/^\/api\/v1\/(tasks|courses)\/[^/]+/,(_match,type)=>`/api/v1/${type}/[id]`);
 return route.slice(0,300);
}

function fingerprint(input){return createHash('sha256').update(input).digest('hex');}
function actorFingerprint(id){return id?fingerprint('actor:'+id).slice(0,16):'';}
function cleanContext(context={}){
 const allowed={};for(const key of ['method','operation','appVersion','runtimeVersion','browser','category','retryable','failureCount','previousState','healthState'])if(context[key]!==undefined)allowed[key]=scrubDiagnostic(context[key],200);
 if(context.route!==undefined)allowed.route=diagnosticRoute(context.route);
 if(context.requestId!==undefined)allowed.requestId=/^[0-9a-f-]{36}$/i.test(String(context.requestId))?String(context.requestId):scrubDiagnostic(context.requestId,80);
 return JSON.stringify(allowed).slice(0,MAX_CONTEXT);
}
function publicReport(row){return {...row,context:JSON.parse(row.context||'{}')};}

export function createDiagnostics(db,{clock=Date.now,output=console}={}){
 function record(source,error,context={},actorId='',severity='error'){
  const message=scrubDiagnostic(error?.message||error||'Unknown error'),stack=scrubDiagnostic(error?.stack||'',MAX_STACK),route=diagnosticRoute(context.route||''),top=stack.split(' at ').slice(0,2).join(' at ');
  const actorHash=actorFingerprint(actorId),key=fingerprint([source,message,top,route,actorHash].join('\n')),now=clock(),existing=db.prepare('SELECT id FROM bug_reports WHERE fingerprint=?').get(key),id=existing?.id||randomUUID();
  db.prepare(`INSERT INTO bug_reports(id,fingerprint,source,severity,message,stack,context,actor_hash,first_seen,last_seen,occurrences,status)
   VALUES(?,?,?,?,?,?,?,?,?,?,1,'open') ON CONFLICT(fingerprint) DO UPDATE SET last_seen=excluded.last_seen,occurrences=bug_reports.occurrences+1,status='open',resolved_at=NULL,resolved_by=NULL`).run(id,key,source,severity,message,stack,cleanContext(context),actorHash,now,now);
  log(severity==='warning'?'warn':'error',{event:'bug_report',source,reportId:id,requestId:context.requestId||'',route,message});return id;
 }
 function log(level,event){const entry={time:new Date(clock()).toISOString(),level,...event};const line=JSON.stringify(entry);(level==='error'?output.error:level==='warn'?output.warn:output.log).call(output,line);return entry;}
 return {
  log,
  recordServerError:(error,context={},actorId='')=>record('server',error,context,actorId),
  recordClientError:(actorId,payload,context={})=>record('browser',Object.assign(new Error(scrubDiagnostic(payload.message||'Browser error')),{stack:scrubDiagnostic(payload.stack||'',MAX_STACK)}), {...context,route:payload.route,appVersion:payload.appVersion,browser:payload.browser},actorId),
  recordBridgeError:(actorId,payload,context={})=>record('apps-script',Object.assign(new Error(scrubDiagnostic(payload.message||'Apps Script error')),{stack:scrubDiagnostic(payload.stack||'',MAX_STACK)}),{...context,operation:'syncWickCentral',runtimeVersion:payload.runtimeVersion,category:payload.category,retryable:payload.retryable,failureCount:payload.failureCount},actorId),
  recordBridgeHealth:(actorId,state,context={})=>record('apps-script',new Error(state==='silent'?'Apps Script paired but no first verified cycle arrived':'Apps Script heartbeat stopped after a previous successful cycle'),{...context,operation:'health-monitor',category:state,healthState:state,retryable:false},actorId,'warning'),
  resolveBridgeHealth(actorId){const result=db.prepare("UPDATE bug_reports SET status='resolved',resolved_at=? WHERE actor_hash=? AND source='apps-script' AND status='open' AND context LIKE '%\"operation\":\"health-monitor\"%'").run(clock(),actorFingerprint(actorId));return {resolved:result.changes};},
  list({limit=100,status='open'}={}){const safeLimit=Math.max(1,Math.min(200,Number(limit)||100));return db.prepare('SELECT id,source,severity,message,context,actor_hash,first_seen,last_seen,occurrences,status,resolved_at FROM bug_reports WHERE status=? ORDER BY last_seen DESC LIMIT ?').all(status,safeLimit).map(publicReport);},
  forActor(actorId,{source='apps-script',limit=10}={}){const safeLimit=Math.max(1,Math.min(50,Number(limit)||10));return db.prepare('SELECT id,source,severity,context,first_seen,last_seen,occurrences,status,resolved_at FROM bug_reports WHERE actor_hash=? AND source=? ORDER BY last_seen DESC LIMIT ?').all(actorFingerprint(actorId),source,safeLimit).map(publicReport);},
  resolve(id,actorId){const result=db.prepare("UPDATE bug_reports SET status='resolved',resolved_at=?,resolved_by=? WHERE id=? AND status='open'").run(clock(),actorId,id);return {resolved:result.changes===1};}
 };
}
