import {createHash,createPrivateKey,createPublicKey,sign} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {copyFile,mkdir,readFile,rename,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';

// Stage all three signed installers before replacing stable.json on the release host.
const [version,buildText,notesPath,outputDirectory,...entries]=process.argv.slice(2);
if(!/^\d+\.\d+\.\d+$/.test(version||'')||!/^\d+$/.test(buildText||'')||!notesPath||!outputDirectory||entries.length<1||entries.length>3){
 console.error('Usage: node scripts/stage-native-update.mjs VERSION BUILD notes.txt OUTPUT_DIR [windows=installer.exe] [macos=installer.pkg] [android=installer.apk]');
 process.exit(2);
}
const build=Number(buildText),expected={windows:'.exe',macos:'.pkg',android:'.apk'};
if(!Number.isSafeInteger(build)||build<1)throw new Error('Build must be a positive integer');
const notes=(await readFile(notesPath,'utf8')).trim();
if(!notes||notes.length>4000)throw new Error('Release notes must contain 1 to 4000 characters');
const privateKeyPath=process.env.WICKCENTRAL_UPDATE_SIGNING_KEY;
if(!privateKeyPath)throw new Error('Set WICKCENTRAL_UPDATE_SIGNING_KEY to the release signing key path');
const key=createPrivateKey(await readFile(privateKeyPath));
const fingerprint=createHash('sha256').update(createPublicKey(key).export({type:'spki',format:'der'})).digest('hex');
if(fingerprint!=='79b61a571fb05a2bfa4f8712639da84e61149017cc6952d18ec538ed1ca014fc')throw new Error('Signing key does not match the public key pinned in the apps');
await mkdir(outputDirectory,{recursive:true});
const platforms={};
for(const entry of entries){
 const separator=entry.indexOf('='),platform=entry.slice(0,separator),source=entry.slice(separator+1);
 if(!expected[platform]||platform in platforms||path.extname(source).toLowerCase()!==expected[platform])throw new Error(`Invalid platform artifact: ${entry}`);
 const info=await stat(source);
 if(!info.isFile()||info.size<100000||info.size>2_000_000_000)throw new Error(`Invalid artifact size: ${source}`);
 const hash=createHash('sha256');
 for await(const chunk of createReadStream(source))hash.update(chunk);
 const digest=hash.digest('hex'),name=`wickcentral-${platform}-${version}-${build}-${digest.slice(0,12)}${expected[platform]}`;
 await copyFile(source,path.join(outputDirectory,name));
 platforms[platform]={url:`https://nextblock.fyi/native-releases/${name}`,sha256:digest,size:info.size};
}
if(Object.keys(platforms).length!==entries.length)throw new Error('An installer for each named platform is required');
const manifest={version,build,notes,platforms};
const payload=Buffer.from(JSON.stringify(manifest));
const envelope={payload:payload.toString('base64'),signature:sign('sha256',payload,key).toString('base64')};
const temporary=path.join(outputDirectory,'stable.json.new');
await writeFile(temporary,JSON.stringify(envelope,null,2)+'\n');
await rename(temporary,path.join(outputDirectory,'stable.json'));
console.log(`Staged ${version} (${build}) with ${entries.length} installer(s) in ${outputDirectory}`);
