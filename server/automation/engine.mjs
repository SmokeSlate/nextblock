import {setStatus} from './store.mjs';
import {reconcileLocal} from './calendar.mjs';
export function createAutomationWorker(db,env){
 let timer=null,stopping=false;const requested=new Set(),lastRun=new Map();
 function tick(){
  if(stopping||!env.automation)return;
  try{
   const now=Date.now(),users=db.prepare('SELECT user_id,prefs FROM auto_profiles').all().filter(r=>{const p=JSON.parse(r.prefs);return p.mirrorEnabled||requested.has(r.user_id)||p.scheduleConfirmed;});
   for(const {user_id:id} of users){
    const urgent=requested.delete(id);if(!urgent&&(lastRun.get(id)||0)>now-(env.pollSeconds||60)*1000)continue;lastRun.set(id,now);
    try{const r=reconcileLocal(db,env,id);setStatus(db,env,id,'calendar',{ok:true,at:Date.now(),...r});}
    catch(e){setStatus(db,env,id,'calendar',{ok:false,at:Date.now(),error:e.message});continue;}
   }
  }catch(e){console.error('Automation cycle needs attention:',e.message);}
 }
 return {
  start(){if(timer||!env.automation)return;timer=setInterval(tick,5000);timer.unref();tick();},
  request(id){if(stopping||!env.automation)return;requested.add(id);queueMicrotask(tick);},
  stop(){stopping=true;clearInterval(timer);}
 };
}
