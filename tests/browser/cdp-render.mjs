import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const port=Number(process.env.CDP_PORT||9223),origin=process.env.TEST_ORIGIN||'http://127.0.0.1:3000',out=path.resolve('test-results');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let pages;
for(let attempt=0;attempt<30;attempt++){
 try{pages=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();break;}catch{await pause(200);}
}
const page=pages?.find(item=>item.type==='page');if(!page)throw new Error('No browser page exposed by Edge');
const socket=new WebSocket(page.webSocketDebuggerUrl),pending=new Map(),exceptions=[];let id=0;
await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject;});
socket.onmessage=event=>{const message=JSON.parse(event.data);if(message.method==='Runtime.exceptionThrown')exceptions.push(message.params.exceptionDetails.text||'Browser exception');if(message.id&&pending.has(message.id)){const {resolve,reject}=pending.get(message.id);pending.delete(message.id);message.error?reject(new Error(message.error.message)):resolve(message.result);}};
const call=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params}));});
await call('Page.enable');await call('Runtime.enable');
await call('Network.enable');await call('Network.clearBrowserCookies');await call('Page.navigate',{url:origin});await pause(200);
const login=await call('Runtime.evaluate',{expression:'fetch("/api/demo",{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"}).then(response=>response.status)',awaitPromise:true,returnByValue:true});if(login.result.value!==200)throw new Error('Demo sign-in failed: '+login.result.value);
await call('Page.addScriptToEvaluateOnNewDocument',{source:`{
 const nativeFetch=window.fetch.bind(window);
 window.fetch=async(...args)=>{
  const response=await nativeFetch(...args),url=String(args[0]?.url||args[0]||'');
  if(!url.endsWith('/api/bootstrap')||!response.ok)return response;
  const body=await response.json();body.canvas={configured:true,connected:false,name:null,lastSync:null,error:null};
  return new Response(JSON.stringify(body),{status:response.status,statusText:response.statusText,headers:response.headers});
 };
}`});
await call('Page.reload');await pause(250);
// Ignore errors emitted by whatever page occupied this reusable CDP tab before WickCentral loaded.
exceptions.length=0;
await mkdir(out,{recursive:true});
for(const [view,selector] of [['planner','.assignment-summary'],['help','.help-grid'],['settings','#classroom-sync']]){
 await call('Page.navigate',{url:origin+'/#'+view});
 for(let attempt=0;attempt<40;attempt++){await pause(150);const result=await call('Runtime.evaluate',{expression:`Boolean(document.querySelector(${JSON.stringify(selector)}))`,returnByValue:true});if(result.result.value)break;if(attempt===39){const detail=await call('Runtime.evaluate',{expression:`JSON.stringify({href:location.href,title:document.title,text:document.body.innerText.slice(0,2000)})`,returnByValue:true});throw new Error(`${view} did not render: `+detail.result.value);}}
 for(const [size,width,height] of [['desktop',1440,1050],['mobile',393,852],['narrow',320,852]]){
  await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});await pause(150);
  const overflow=await call('Runtime.evaluate',{expression:'document.documentElement.scrollWidth>innerWidth+1',returnByValue:true});if(overflow.result.value)throw new Error(`${view} has horizontal overflow at ${width}px`);
  const metrics=await call('Page.getLayoutMetrics'),content=metrics.cssContentSize;
  const shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:Math.min(content.width,width),height:Math.min(content.height,10000),scale:1}});
  await writeFile(path.join(out,view+'-'+size+'.png'),Buffer.from(shot.data,'base64'));
 }
}
await call('Page.navigate',{url:origin+'/#settings'});await pause(150);
const canvasForm=await call('Runtime.evaluate',{expression:'Boolean(document.querySelector("#canvas-token-form input[name=accessToken]"))',returnByValue:true});if(!canvasForm.result.value)throw new Error('Per-user Canvas key form did not render');
await call('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true});
const canvasOverflow=await call('Runtime.evaluate',{expression:'document.documentElement.scrollWidth>innerWidth+1',returnByValue:true});if(canvasOverflow.result.value)throw new Error('Canvas key settings have horizontal overflow');
const canvasMetrics=await call('Page.getLayoutMetrics'),canvasContent=canvasMetrics.cssContentSize,canvasShot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:Math.min(canvasContent.width,393),height:Math.min(canvasContent.height,10000),scale:1}});await writeFile(path.join(out,'canvas-key-settings-mobile.png'),Buffer.from(canvasShot.data,'base64'));
await call('Page.navigate',{url:origin+'/#help'});await pause(250);await call('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:true});
await call('Runtime.evaluate',{expression:'document.querySelector(\'[data-action="start-setup"]\').click()'});await pause(150);
for(const [step,number,next] of [['profile','1','document.querySelector("#setup-profile-form").requestSubmit()'],['classes','2','document.querySelector("#setup-classes-form").requestSubmit()'],['schedule','3',null]]){
 let visible=false;for(let attempt=0;attempt<40;attempt++){const state=await call('Runtime.evaluate',{expression:'document.querySelector("dialog[open] .setup-progress .current b")?.textContent',returnByValue:true});if(state.result.value===number){visible=true;break;}await pause(100);}if(!visible){const detail=await call('Runtime.evaluate',{expression:'JSON.stringify({current:document.querySelector("dialog[open] .setup-progress .current b")?.textContent,toast:document.querySelector("#toast")?.textContent,dialog:document.querySelector("dialog")?.innerText.slice(0,1000)})',returnByValue:true});throw new Error('Setup '+step+' did not render: '+detail.result.value);}
 const overflow=await call('Runtime.evaluate',{expression:'document.querySelector("dialog").scrollWidth>document.querySelector("dialog").clientWidth+1',returnByValue:true});if(overflow.result.value)throw new Error('Setup '+step+' has horizontal overflow');
 const shot=await call('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,'setup-'+step+'-mobile.png'),Buffer.from(shot.data,'base64'));
 if(next)await call('Runtime.evaluate',{expression:next});
}
await call('Runtime.evaluate',{expression:'document.querySelector("dialog[open]")?.close()'});
await call('Page.navigate',{url:origin+'/#admin'});await pause(300);
for(let attempt=0;attempt<40;attempt++){const result=await call('Runtime.evaluate',{expression:'Boolean(document.querySelector(".admin-overview-hero"))',returnByValue:true});if(result.result.value)break;if(attempt===39)throw new Error('Admin overview did not render');await pause(100);}
const adminSummary=await call('Runtime.evaluate',{expression:'JSON.stringify({services:document.querySelectorAll(".admin-config-row").length,actions:document.querySelectorAll(".admin-action-row").length})',returnByValue:true});const adminCounts=JSON.parse(adminSummary.result.value);if(adminCounts.services!==7||adminCounts.actions<1)throw new Error('Admin overview is missing configuration or action rows');
const adminTabs=['overview','calendar','year','imports','students','clubs','chats','notices','diagnostics'];
for(const [size,width,height] of [['desktop',1440,1050],['mobile',393,852],['narrow',320,852]]){
 await call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<600});
 for(const adminTab of adminTabs){
  await call('Runtime.evaluate',{expression:`document.querySelector('[data-admin-tab="${adminTab}"]').click()`});await pause(110);
  const overflow=await call('Runtime.evaluate',{expression:'document.documentElement.scrollWidth>innerWidth+1',returnByValue:true});if(overflow.result.value)throw new Error(`Admin ${adminTab} has horizontal overflow at ${width}px`);
  if(adminTab==='overview'){
   const metrics=await call('Page.getLayoutMetrics'),content=metrics.cssContentSize,shot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip:{x:0,y:0,width:Math.min(content.width,width),height:Math.min(content.height,10000),scale:1}});
   await writeFile(path.join(out,'admin-overview-'+size+'.png'),Buffer.from(shot.data,'base64'));
  }
 }
}
await call('Runtime.evaluate',{expression:'document.querySelector(\'[data-admin-tab="students"]\').click()'});await pause(100);
const adminSearch=await call('Runtime.evaluate',{expression:'const input=document.querySelector("#admin-search");input.value="alex";input.dispatchEvent(new Event("input",{bubbles:true}));Boolean(input)',returnByValue:true});if(!adminSearch.result.value)throw new Error('Admin student search did not render');await pause(300);
if(exceptions.length)throw new Error('Browser exceptions: '+exceptions.join('; '));
socket.close();console.log('Assignments, Help, Settings, Canvas keys, setup, and every admin panel rendered without browser errors or horizontal overflow.');
