import test from 'node:test';
import assert from 'node:assert/strict';
import {gunzipSync} from 'node:zlib';
import {nextBlockSite} from '../server/next-block.mjs';

const serve=nextBlockSite('https://nextblock.fyi');
function get(encoding,tag,method='GET',path='/app.js'){
 const headers={};
 const response={statusCode:200,headers,setHeader(k,v){headers[k]=v;},end(body){this.body=body;}};
 serve({method,headers:{'accept-encoding':encoding,'if-none-match':tag}},response,path);
 return response;
}

test('the dashboard honors gzip exclusions and quality weights',()=>{
 const plain=get('gzip;q=0, *;q=1');
 assert.equal(plain.headers['Content-Encoding'],undefined);
 assert.equal(get('gzip;q=0.3,identity;q=1').headers['Content-Encoding'],undefined);
 const compressed=get('GZip');
 assert.equal(compressed.headers['Content-Encoding'],'gzip');
 assert.deepEqual(gunzipSync(compressed.body),plain.body);
 assert.equal(get('gzip;q=0,identity;q=0').statusCode,406);
});

test('unchanged public assets revalidate without a response body',()=>{
 const first=get('gzip');
 const tag=first.headers.ETag;
 assert.ok(tag);
 for(const method of ['GET','HEAD']){
  const cached=get('gzip','"other", '+tag,method);
  assert.equal(cached.statusCode,304);
  assert.equal(cached.body,undefined);
  assert.equal(cached.headers.Vary,'Accept-Encoding');
  assert.equal(cached.headers.ETag,tag);
 }
 assert.equal(get('gzip',tag,'GET','/site.css').statusCode,200);
 assert.equal(get('identity',tag.replace('W/','')).statusCode,304);
 assert.equal(get('gzip','*').statusCode,304);
});
