import {generateKeyPairSync} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';

const directory=path.join(process.env.USERPROFILE||process.env.HOME,'.wickcentral');
await mkdir(directory,{recursive:true});
const privatePath=path.join(directory,'native-update-signing-key.pem');
const publicPath=path.join(directory,'native-update-public-key.pem');
const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
await writeFile(privatePath,privateKey.export({type:'pkcs8',format:'pem'}),{flag:'wx',mode:0o600});
await writeFile(publicPath,publicKey.export({type:'spki',format:'pem'}),{flag:'wx'});
console.log(`Created signing key at ${privatePath}`);
console.log(`Public key at ${publicPath}. Copy it into WickCentral.Core/Updates.cs before building any releases.`);
