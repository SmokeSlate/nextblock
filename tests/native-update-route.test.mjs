import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {signedManifests} from '../scripts/native-manifests.mjs';
import {releaseFile} from '../server/native-releases.mjs';
import {randomBytes,generateKeyPairSync,verify} from 'node:crypto';
import {mkdir,writeFile,rm} from 'node:fs/promises';
import {openDatabase} from '../server/db.mjs';
import {createApp} from '../server/app.mjs';

test('native release files stream publicly with stable cache rules',async t=>{
 const releaseDir=new URL('../public/native-releases/',import.meta.url);
 const name=`wickcentral-windows-1.0.1-2-${randomBytes(6).toString('hex')}.exe`;
 const file=new URL(name,releaseDir),bytes=randomBytes(131072);
 await mkdir(releaseDir,{recursive:true});await writeFile(file,bytes);
 t.after(async()=>await rm(file,{force:true}));
 const db=openDatabase(':memory:');
 const env={demo:true,secure:false,key:randomBytes(32),origin:'http://127.0.0.1',domains:[],admins:[],verifiedStudents:[]};
 const server=createApp(db,env);server.listen(0,'127.0.0.1');await once(server,'listening');
 const origin=`http://127.0.0.1:${server.address().port}`;
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));db.close();});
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
 const feeds=new Map(signedManifests({version:'2.0.2',build:27,platforms:{windows:installer}},privateKey));
 assert.equal(feeds.size,2);
 for(const host of ['wc.smke.gg','nextblock.fyi']){
  const {payload,signature}=feeds.get(releaseFile('stable.json',host));
  const bytes=Buffer.from(payload,'base64');
  assert(verify('sha256',bytes,publicKey,Buffer.from(signature,'base64')));
  assert.deepEqual(JSON.parse(bytes).platforms.windows,{...installer,url:'https://'+host+'/native-releases/test.exe'});
 }
 assert.equal(releaseFile('stable.json','wc.smke.gg.example'),'stable.json');
 assert.equal(releaseFile('test.exe','wc.smke.gg'),'test.exe');
});
