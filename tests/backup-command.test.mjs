import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync,writeFileSync,mkdirSync,copyFileSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {DatabaseSync} from 'node:sqlite';
const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
test('documented npm backup loads env and snapshots the selected database without overwrite',()=>{
 assert.equal(pkg.scripts.backup,'node --env-file-if-exists=.env scripts/backup.mjs');
 const dir=mkdtempSync(join(tmpdir(),'wick-backup-'));
 try{
  writeFileSync(join(dir,'package.json'),JSON.stringify({scripts:{backup:pkg.scripts.backup}}));
  mkdirSync(join(dir,'scripts'));copyFileSync(new URL('../scripts/backup.mjs',import.meta.url),join(dir,'scripts/backup.mjs'));
  const db=new DatabaseSync(join(dir,'source.db'));db.exec("CREATE TABLE example(value TEXT); INSERT INTO example VALUES ('fictional')");db.close();
  writeFileSync(join(dir,'.env'),'DATABASE_PATH=./source.db\n');
  const env={...process.env,npm_config_cache:join(dir,'cache')};delete env.DATABASE_PATH;
  const run=()=>spawnSync('npm',['run','backup','--','./backups/copy.db'],{cwd:dir,encoding:'utf8',env,shell:process.platform==='win32'});
  const first=run();assert.equal(first.status,0,first.stderr);
  const snapshot=new DatabaseSync(join(dir,'backups/copy.db'));assert.equal(snapshot.prepare('SELECT value FROM example').get().value,'fictional');snapshot.close();
  if(process.platform!=='win32')assert.equal(statSync(join(dir,'backups/copy.db')).mode&0o777,0o600);
  assert.notEqual(run().status,0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
