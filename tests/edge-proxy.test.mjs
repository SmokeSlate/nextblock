import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {createEdgeProxy} from '../ops/edge-proxy.mjs';

test('single SQLite backend is probed and receives requests',async t=>{
 const backend=http.createServer((req,res)=>{
  if(req.url==='/healthz'){res.writeHead(200);res.end('ok');return;}
  res.writeHead(200);res.end('local SQLite app');
 });
 backend.listen(0,'127.0.0.1');await once(backend,'listening');
 t.after(()=>backend.close());
 const edge=createEdgeProxy({backends:[`http://127.0.0.1:${backend.address().port}`],probePath:'/healthz',port:0});
 await edge.listen();t.after(()=>edge.close());
 await edge.probeAll();
 const response=await fetch(`http://127.0.0.1:${edge.server.address().port}/api/public/config`);
 assert.equal(response.status,200);
 assert.equal(await response.text(),'local SQLite app');
});

test('standby uses the production site origin and the local SQLite edge',()=>{
 const read=name=>readFileSync(new URL('../ops/'+name,import.meta.url),'utf8');
 const script=read('activate-sqlite-fallback.ps1');
 assert.equal(script.match(/'APP_ORIGIN=([^']+)'/)?.[1],'https://nextblock.fyi');
 const config=JSON.parse(read('sqlite-edge-production.json'));
 assert.deepEqual(config,{host:'127.0.0.1',port:3012,probePath:'/healthz',backends:['http://127.0.0.1:3010']});
});
