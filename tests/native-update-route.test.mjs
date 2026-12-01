import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomBytes} from 'node:crypto';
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
