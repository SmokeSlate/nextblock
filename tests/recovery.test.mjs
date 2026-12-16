import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import recovery from '../ops/recovery/recovery.cjs';

test('recovery bundles reject corruption, truncation and wrong keys before extraction',()=>{
  const key=randomBytes(32),data=randomBytes(1024);
  const archive=recovery.seal(data,key);
  assert.deepEqual(recovery.unseal(archive,key),data);
  assert.throws(()=>recovery.unseal(archive,randomBytes(32)));
  assert.throws(()=>recovery.unseal(archive.subarray(0,-1),key));
  for (const i of [0,4,16,32]) {
    const damaged=Buffer.from(archive);
    damaged[i]^=1;
    assert.throws(()=>recovery.unseal(damaged,key));
  }
});

test('retain every copy for 24 hours and one per UTC day for seven days',()=>{
  const now=Date.parse('2026-12-16T12:00:00Z');
  const names=['16T10','16T11','15T13','15T08','14T08','14T09','09T11']
    .map(part=>'2026-12-'+part+'-00-00-000Z.nbak');
  assert.deepEqual(recovery.expired([...names,'legacy.tar.gz','notes.txt'],now),
    [names[3],names[4],names[6]]);
});

test('restore selection only accepts an archive basename',()=>{
  assert.throws(()=>recovery.main('--verify','../outside.nbak'),/Invalid archive name/);
});
