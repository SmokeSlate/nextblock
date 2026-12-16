import {createAutomationWorker} from './automation/engine.mjs';
import {environment} from './config.mjs';
import {openDatabase,cleanExpired} from './db.mjs';
import {createApp} from './app.mjs';
import {seedDemo} from './demo.mjs';
import {seedReferenceCalendar,seedPlannerCalendar} from './seed-calendar.mjs';
import {syncFeeds} from './feeds.mjs';
import {createCanvasService} from './canvas.mjs';
import {createNotificationService} from './notifications.mjs';
import {createNativePush} from './native-push.mjs';
import {formatNextLunchMonth} from './lunch-ai.mjs';
import {createDiagnostics} from './diagnostics.mjs';
import {detectAppsScriptHealth} from './apps-script-health.mjs';
const env=environment();const db=openDatabase(env.dbPath);if(env.demo)seedDemo(db);else{seedReferenceCalendar(db);seedPlannerCalendar(db);}
const diagnostics=createDiagnostics(db),backgroundLogger={log:(...parts)=>diagnostics.log('info',{event:'background',message:parts.join(' ')}),warn:(...parts)=>diagnostics.log('warn',{event:'background',message:parts.join(' ')}),error:(...parts)=>diagnostics.log('error',{event:'background',message:parts.join(' ')})};
const worker=createAutomationWorker(db,env);worker.start();
const canvas=createCanvasService(db,env,{logger:backgroundLogger});canvas.start();
const notifications=createNotificationService(db,env,{logger:backgroundLogger});
const nativePush=createNativePush(db,env,{logger:backgroundLogger});
const server=createApp(db,env,{worker,canvas,notifications,nativePush,diagnostics});server.listen(env.port,env.host,()=>diagnostics.log('info',{event:'server_started',origin:env.origin,demo:env.demo}));
let busy=false,lastFeeds=0;
async function runBackground({aiOnly=false}={}){
 if(busy)return;busy=true;
 try{
  cleanExpired(db);
  const now=Date.now();
  detectAppsScriptHealth(db,diagnostics,{now});
  if(env.background&&!aiOnly){if(now-lastFeeds>15*60000){lastFeeds=now;await syncFeeds(db,env);}await notifications.tick();await nativePush.tick();}
  if(env.aiBackground){
   await formatNextLunchMonth(db,env,{now});
   if(aiOnly&&env.beta)await formatNextLunchMonth(db,env,{now:Date.now()});
  }
 }catch(error){diagnostics.recordServerError(error,{operation:aiOnly?'background-ai':'background-sync'});}finally{busy=false;}
}
const timer=setInterval(()=>void runBackground(),60000);timer.unref();
const initialTimer=setTimeout(()=>void runBackground({aiOnly:true}),1000);initialTimer.unref();
let closing=false;
async function close(){if(closing)return;closing=true;clearInterval(timer);clearTimeout(initialTimer);await Promise.all([new Promise(resolve=>server.close(resolve)),worker.stop(),canvas.stop()]);while(busy)await new Promise(r=>setTimeout(r,50));db.close();process.exit(0);}
process.on('SIGTERM',()=>{void close();});process.on('SIGINT',()=>{void close();});
process.on('unhandledRejection',error=>diagnostics.recordServerError(error,{operation:'unhandled-rejection'}));
