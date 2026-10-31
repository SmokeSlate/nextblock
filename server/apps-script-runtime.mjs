import {createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../google-apps-script/Runtime.gs',import.meta.url),'utf8');
const match=source.match(/^\/\* WICKCENTRAL_RUNTIME:([0-9]+\.[0-9]+\.[0-9]+) \*\//);
if(!match)throw new Error('Google Apps Script runtime is missing its version marker');

export const appsScriptRuntimeVersion=match[1];

export function appsScriptRuntime(secret){
 return {source,version:appsScriptRuntimeVersion,signature:createHmac('sha256',secret).update(source).digest('hex')};
}
