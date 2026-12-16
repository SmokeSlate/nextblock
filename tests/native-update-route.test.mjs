import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {signedManifests} from '../scripts/native-manifests.mjs';
import {releaseFile} from '../server/native-releases.mjs';
import {randomBytes,generateKeyPairSync,verify} from 'node:crypto';
import {get} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {openDatabase} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';

test('native release files stream publicly with stable cache rules',async t=>{
 const releaseDir=await mkdtemp(join(tmpdir(),'nb-releases-'));
 t.after(()=>rm(releaseDir,{recursive:true,force:true}));
 const name=`wickcentral-windows-1.0.1-2-${randomBytes(6).toString('hex')}.exe`;
 const file=join(releaseDir,name),bytes=randomBytes(131072);
 await writeFile(file,bytes);
 await writeFile(join(releaseDir,'stable.json'),'{"origin":"current"}');
 await writeFile(join(releaseDir,'stable-wc.json'),'{"origin":"legacy"}');
 const db=openDatabase(':memory:');
 const env={demo:true,secure:false,key:randomBytes(32),origin:'http://127.0.0.1',domains:[],admins:[],verifiedStudents:[]};
 const server=createApp(db,env,{releaseDir});server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin=`http://127.0.0.1:${server.address().port}`;
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
 for(const [host,expected] of [['wc.smke.gg','legacy'],['nextblock.fyi','current']]){
  const res=await new Promise((resolve,reject)=>{
   get(origin+'/native-releases/stable.json',{headers:{Host:host}},resolve).on('error',reject);
  });
  assert.equal(res.statusCode,200);
  assert.equal(res.headers['cache-control'],'no-store');
  let body='';
  for await(const chunk of res)body+=chunk;
  assert.equal(JSON.parse(body).origin,expected);
 }
 assert.equal((await fetch(origin+'/native-releases/stable-wc.json')).status,404);
 let response=await fetch(`${origin}/native-releases/${name}`);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('cache-control'),'public, max-age=31536000, immutable');
 assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes);
 response=await fetch(`${origin}/native-releases/${name}`,{method:'HEAD'});
 assert.equal(response.status,200);assert.equal(response.headers.get('content-length'),String(bytes.length));
 response=await fetch(`${origin}/native-releases/stable.json.new`);
 assert.equal(response.status,404);
});

test('both native updater generations get a signed installer on their pinned host',()=>{
 const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
 const installer={url:'https://nextblock.fyi/native-releases/test.exe',size:11,sha256:'abc'};
 const feeds=new Map(signedManifests({version:'2.0.2',build:27,platforms:{windows:installer,macos:{...installer,url:'https://nextblock.fyi/native-releases/test.pkg'}}},privateKey));
 assert.equal(feeds.size,2);
 for(const host of ['wc.smke.gg','nextblock.fyi']){
  const {payload,signature}=feeds.get(releaseFile('stable.json',host));
  const bytes=Buffer.from(payload,'base64');
  assert(verify('sha256',bytes,publicKey,Buffer.from(signature,'base64')));
  assert.equal(!!JSON.parse(bytes).platforms.macos,host==='nextblock.fyi');
  assert.deepEqual(JSON.parse(bytes).platforms.windows,{...installer,url:'https://'+host+'/native-releases/test.exe'});
 }
 assert.equal(releaseFile('stable.json','wc.smke.gg.example'),'stable.json');
 assert.equal(releaseFile('test.exe','wc.smke.gg'),'test.exe');
});
