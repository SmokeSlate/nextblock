import {profile,setStatus} from './store.mjs';
import {reconcileLocal} from './calendar.mjs';
export function createAutomationWorker(db,env){
 let timer=null,busy=false,stopping=false;const requested=new Set(),lastRun=new Map();
 async function tick(){
  if(stopping||busy||!env.automation)return;busy=true;
  try{
   const now=Date.now(),users=db.prepare('SELECT user_id,prefs FROM auto_profiles').all().filter(r=>{const p=JSON.parse(r.prefs);return p.mirrorEnabled||requested.has(r.user_id)||p.scheduleConfirmed;});
   for(const {user_id:id} of users){
    if(stopping)break;
    const urgent=requested.delete(id);if(!urgent&&(lastRun.get(id)||0)>now-(env.pollSeconds||60)*1000)continue;lastRun.set(id,now);
    profile(db,env,id);
    try{const r=reconcileLocal(db,env,id);setStatus(db,env,id,'calendar',{ok:true,at:Date.now(),...r});}
    catch(e){setStatus(db,env,id,'calendar',{ok:false,at:Date.now(),error:e.message});continue;}
   }
  }catch(e){console.error('Automation cycle needs attention:',e.message);}
  finally{busy=false;}
 }
 return {
  start(){if(timer||!env.automation)return;timer=setInterval(()=>{void tick();},5000);timer.unref();void tick();},
  request(id){requested.add(id);queueMicrotask(()=>{void tick();});},
  async stop(){stopping=true;if(timer)clearInterval(timer);const until=Date.now()+200000;while(busy&&Date.now()<until)await new Promise(r=>setTimeout(r,50));},
  tick,get busy(){return busy;}
 };
}
