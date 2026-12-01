import {readdirSync,statSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
let count=0;
function walk(dir){for(const entry of readdirSync(dir)){if(['.git','data','node_modules','test-results','bin','obj'].includes(entry))continue;const p=path.join(dir,entry);if(statSync(p).isDirectory())walk(p);else if(/\.(mjs|js)$/.test(entry)){const r=spawnSync(process.execPath,['--check',p],{stdio:'inherit'});if(r.status!==0)process.exit(1);count++;}}}
walk(root);JSON.parse(readFileSync(path.join(root,'public/manifest.webmanifest'),'utf8'));
console.log(`Syntax and manifest checks passed: ${count} JavaScript modules.`);
