import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';

const HOP_HEADERS=new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization','te','trailer','transfer-encoding','upgrade']);
export function cleanHeaders(headers){
 const removed=new Set(HOP_HEADERS);
 for(const name of String(headers.connection||'').split(','))if(name.trim())removed.add(name.trim().toLowerCase());
 return Object.fromEntries(Object.entries(headers).filter(([name])=>!removed.has(name.toLowerCase())));
}

export function createEdgeProxy({backends,host='127.0.0.1',port=3012,probePath='/readyz',probeIntervalMs=2000,probeTimeoutMs=7000,cacheMaxMs=10000,requestTimeoutMs=240000,connectTimeoutMs=2000,now=()=>performance.now()}={}){
 if(!Array.isArray(backends)||backends.length<1||backends.length>2)throw new Error('One or two WC app backends are required');
 if(host!=='127.0.0.1')throw new Error('WC native edge must bind to IPv4 loopback');
 if(!Number.isInteger(port)||port<0||port>65535)throw new Error('Invalid edge port');
 if(!['/readyz','/healthz'].includes(probePath))throw new Error('Invalid backend readiness path');
 const endpoints=backends.map(value=>{
  const url=new URL(value);
  if(url.protocol!=='http:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw new Error('WC backend must be a private HTTP origin');
  return url;
 });
 if(endpoints.length===2&&endpoints[0].origin===endpoints[1].origin)throw new Error('WC backends must be distinct');
 const states=endpoints.map((url,index)=>({index,url,ready:false,checked:-Infinity,inflight:0,pending:null,controller:null,agent:new http.Agent({keepAlive:false,maxSockets:128})}));
 let closing=false,nextTie=0;
 function unavailable(res){if(res.headersSent){res.destroy();return;}res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'2'});res.end('{"error":"WickCentral is temporarily unavailable. Please retry."}');}
 function probe(state){
  if(state.pending)return state.pending;
  state.pending=new Promise(resolve=>{
   const controller=new AbortController();state.controller=controller;let settled=false;
   const timer=setTimeout(()=>controller.abort(),probeTimeoutMs);timer.unref();
   function finish(ready){if(settled)return;settled=true;clearTimeout(timer);state.ready=!closing&&ready;state.checked=now();state.controller=null;resolve();}
   const req=http.request({hostname:state.url.hostname,port:state.url.port||80,path:probePath,method:'GET',headers:{Host:'wc.smke.gg',Connection:'close'},agent:false,signal:controller.signal},res=>{
    let length=0;res.on('data',chunk=>{length+=chunk.length;if(length>65536){req.destroy();finish(false);}});
    res.once('end',()=>finish(res.statusCode===200));res.once('error',()=>finish(false));res.once('aborted',()=>finish(false));
   });
   req.once('error',()=>finish(false));req.end();
  }).finally(()=>{state.pending=null;});
  return state.pending;
 }
 async function probeAll(){if(closing)return;await Promise.all(states.map(probe));}
 function choose(){
  const eligible=states.filter(state=>state.ready&&now()-state.checked<=cacheMaxMs);
  if(!eligible.length)return null;
  const minimum=Math.min(...eligible.map(state=>state.inflight));const tied=eligible.filter(state=>state.inflight===minimum);
  return tied[(nextTie++)%tied.length];
 }
 const server=http.createServer((req,res)=>{
  if(closing){unavailable(res);return;}
  const selected=choose();if(!selected){req.resume();unavailable(res);return;}
  selected.inflight++;let finalized=false,clientGone=false;const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),requestTimeoutMs);timer.unref();let connectTimer=null;
  function finish(){if(finalized)return;finalized=true;clearTimeout(timer);if(connectTimer)clearTimeout(connectTimer);selected.inflight--;}
  const upstream=http.request({hostname:selected.url.hostname,port:selected.url.port||80,path:req.url,method:req.method,headers:cleanHeaders(req.headers),agent:selected.agent,signal:controller.signal},response=>{
   res.writeHead(response.statusCode,cleanHeaders(response.headers));
   response.once('error',()=>res.destroy());response.once('aborted',()=>res.destroy());response.pipe(res);
  });
  upstream.once('socket',socket=>{if(!socket.connecting)return;connectTimer=setTimeout(()=>upstream.destroy(new Error('Backend connect deadline')),connectTimeoutMs);connectTimer.unref();socket.once('connect',()=>{clearTimeout(connectTimer);connectTimer=null;});});
  upstream.once('error',()=>{
   if(!clientGone){selected.ready=false;selected.checked=now();unavailable(res);}
   else if(!res.destroyed)res.destroy();finish();
  });
  req.once('aborted',()=>{clientGone=true;upstream.destroy();finish();});
  req.once('error',()=>{clientGone=true;upstream.destroy();finish();});
  res.once('finish',finish);
  res.once('error',()=>{clientGone=true;upstream.destroy();finish();});
  res.once('close',()=>{if(!res.writableFinished){clientGone=true;upstream.destroy();}finish();});
  // Exactly one upstream per request. A failed or ambiguous POST is never replayed.
  req.pipe(upstream);
 });
 server.requestTimeout=requestTimeoutMs;server.headersTimeout=15000;
 server.on('upgrade',(_req,socket)=>socket.end('HTTP/1.1 501 Not Implemented\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'));
 const interval=setInterval(()=>void probeAll(),probeIntervalMs);interval.unref();void probeAll();
 async function close({graceMs=250000}={}){
  closing=true;clearInterval(interval);for(const state of states)state.controller?.abort();
  await new Promise(resolve=>{
   const timer=setTimeout(()=>{server.closeAllConnections();resolve();},graceMs);timer.unref();
   if(!server.listening){clearTimeout(timer);resolve();return;}
   server.close(()=>{clearTimeout(timer);resolve();});
  });
  for(const state of states)state.agent.destroy();
 }
 return {server,probeAll,close,listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,()=>{server.removeListener('error',reject);resolve(server.address());});}),snapshot:()=>states.map(({index,ready,checked,inflight,pending})=>({index,ready,ageMs:now()-checked,inflight,probing:!!pending}))};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const index=process.argv.indexOf('--config');if(index<0||!process.argv[index+1])throw new Error('--config is required');
 const config=JSON.parse(await readFile(process.argv[index+1],'utf8'));
 const edge=createEdgeProxy(config);await edge.listen();console.log(JSON.stringify({event:'wickcentral_native_edge_started',port:config.port||3012}));
 let stopping=false;const stop=async()=>{if(stopping)return;stopping=true;await edge.close();process.exit(0);};
 process.on('SIGTERM',()=>void stop());process.on('SIGINT',()=>void stop());
}
