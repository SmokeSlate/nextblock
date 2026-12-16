'use strict';
// Install only in the private recovery directory, outside the checkout.
const fs = require('node:fs');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const {randomBytes,createHash,createCipheriv,createDecipheriv} = require('node:crypto');
const root = __dirname;
const archives = path.join(root,'next-block-backups');
const keyFile = path.join(root,'next-block-recovery.key');
const statusFile = path.join(root,'status.json');
const magic = Buffer.from('NB01');
const pattern = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.nbak$/;

function seal(bytes,key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,iv);
  const data = Buffer.concat([cipher.update(bytes),cipher.final()]);
  return Buffer.concat([magic,iv,cipher.getAuthTag(),data]);
}
function unseal(bytes,key) {
  if (!bytes.subarray(0,4).equals(magic)) throw Error('Unknown format');
  const cipher = createDecipheriv('aes-256-gcm',key,bytes.subarray(4,16));
  cipher.setAuthTag(bytes.subarray(16,32));
  return Buffer.concat([cipher.update(bytes.subarray(32)),cipher.final()]);
}
function expired(names,now) {
  const days = new Set();
  return names.filter(n=>pattern.test(n)).sort().reverse().filter(name=>{
    const day = name.slice(0,10);
    const time = Date.parse(day+'T'+name.slice(11,19).replaceAll('-',':')+'.'+name.slice(20,24));
    const age = now-time;
    if (age < 86400000 || (age < 7*86400000 && !days.has(day))) {
      days.add(day);
      return false;
    }
    return age >= 0;
  });
}
function run(file,args,options={}) {
  const result = spawnSync(file,args,{windowsHide:true,timeout:120000,maxBuffer:128*1024*1024,...options});
  if (result.error || result.status!==0) throw Error('Child failed');
  return result.stdout;
}
function writeJSON(file,value) {
  fs.writeFileSync(file+'.new',JSON.stringify(value,null,2)+'\n');
  fs.renameSync(file+'.new',file);
}
function main(mode,chosen) {
  if (!['--backup','--verify'].includes(mode)) throw Error('Use --backup or --verify');
  const backup = mode==='--backup';
  if (chosen && (backup || !pattern.test(chosen))) throw Error('Invalid archive name');
  const lock = path.join(root,'next-block.lock');
  if (fs.existsSync(lock) && Date.now()-fs.statSync(lock).mtimeMs>600000) fs.unlinkSync(lock);
  fs.closeSync(fs.openSync(lock,'wx'));
  let temp,stage='initialization',previous={};
  try {
    if (fs.existsSync(statusFile)) previous=JSON.parse(fs.readFileSync(statusFile,'utf8'));
    fs.mkdirSync(archives,{recursive:true});
    const names=fs.readdirSync(archives).filter(n=>pattern.test(n)).sort();
    stage='recovery key';
    if (backup && !names.length && !fs.existsSync(keyFile)) fs.writeFileSync(keyFile,randomBytes(32),{flag:'wx',mode:0o600});
    const key=fs.readFileSync(keyFile);
    const keyId=createHash('sha256').update(key).digest('hex');
    if (backup && previous.key_id && keyId!==previous.key_id) throw Error('Recovery key changed');
    if (backup && !previous.key_id && names.length) unseal(fs.readFileSync(path.join(archives,names.at(-1))),key);
    const name=backup?new Date().toISOString().replace(/[:.]/g,'-')+'.nbak':chosen||names.at(-1);
    const destination=path.join(archives,name);
    temp=fs.mkdtempSync(path.join(root,'next-block-check-'));
    const candidate=backup?path.join(temp,'candidate.nbak'):destination;
    if (backup) {
      stage='SSH export';
      const target=process.env.NEXT_BLOCK_RECOVERY_SSH?.trim();
      if (!target || target.startsWith('-') || /\s/.test(target)) throw Error('Set NEXT_BLOCK_RECOVERY_SSH to the SSH destination');
      const bytes=run('C:/Windows/System32/OpenSSH/ssh.exe',['-T','-o','BatchMode=yes','-o','ConnectTimeout=10',
        target,'python3 -'],{input:fs.readFileSync(path.join(root,'export.py'))});
      stage='archive encryption';
      fs.writeFileSync(candidate,seal(bytes,key));
    }
    stage='archive authentication';
    const data=unseal(fs.readFileSync(candidate),key);
    stage='bundle extraction';
    const tar='C:/Windows/System32/tar.exe';
    run(tar,['-xzf','-','-C',temp],{input:data});
    const app=path.join(temp,'application');
    fs.mkdirSync(app);
    stage='application extraction';
    run(tar,['-xf',path.join(temp,'application.tar'),'-C',app]);
    stage='offline restore';
    const result=JSON.parse(run(process.execPath,[path.join(root,'verify.cjs'),temp],{cwd:temp}));
    if (backup) {
      if (!Number.isFinite(Date.parse(result.created_at)) || Math.abs(Date.now()-Date.parse(result.created_at))>300000) throw Error('Stale snapshot');
      stage='publish';
      fs.renameSync(candidate,destination);
      writeJSON(statusFile,{ok:true,last_success:result.verified_at,key_id:keyId,archive:name,...result});
    }
    writeJSON(path.join(root,'restore-check.json'),{ok:true,archive:name,...result,workers_started:false});
    if (backup) {
      stage='retention';
      for(const old of expired([...names,name],Date.now())) fs.unlinkSync(path.join(archives,old));
    }
    console.log('Verified Next Block recovery archive '+name);
  } catch {
    if (backup) writeJSON(statusFile,{...previous,ok:false,last_failure:new Date().toISOString(),error:stage});
    console.error('Recovery failed during '+stage);
    process.exitCode=1;
  } finally {
    if (temp && path.dirname(temp)===root && path.basename(temp).startsWith('next-block-check-')) {
      fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
    }
    fs.unlinkSync(lock);
  }
}
module.exports={seal,unseal,expired,main};
if(require.main===module) main(process.argv[2],process.argv[3]);
