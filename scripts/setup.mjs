import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import webpush from 'web-push';
if(existsSync('.env')){console.error('.env already exists. It was not overwritten. Edit it to configure the Apps Script bridge.');process.exit(1);}
const example=readFileSync(new URL('../.env.example',import.meta.url),'utf8');
const vapid=webpush.generateVAPIDKeys();
const configured=example
 .replace('TOKEN_ENCRYPTION_KEY=','TOKEN_ENCRYPTION_KEY='+randomBytes(32).toString('base64'))
 .replace('APPS_SCRIPT_SHARED_SECRET=','APPS_SCRIPT_SHARED_SECRET='+randomBytes(48).toString('base64url'))
 .replace('VAPID_PUBLIC_KEY=','VAPID_PUBLIC_KEY='+vapid.publicKey)
 .replace('VAPID_PRIVATE_KEY=','VAPID_PRIVATE_KEY='+vapid.privateKey);
writeFileSync('.env',configured,{mode:0o600,flag:'wx'});
console.log('Created .env with a new encryption key. Keep the key backed up securely, separate from the database.');
console.log('Set APP_ORIGIN, APPS_SCRIPT_WEB_APP_URL, ADMIN_EMAILS and CLOUDFLARE_TUNNEL_TOKEN. Copy the generated Apps Script secret into Script Properties.');
console.log('After completing DEPLOY.md: docker compose -f compose.tunnel.yml up -d --build');
