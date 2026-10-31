/** Creates a NEW PRIVATE repository. Never overwrites a repository or changes visibility. */
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('..',import.meta.url)));
const owner='SmokeSlate',name=process.argv[2]||'wickcentral';
if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,80}$/.test(name))throw new Error('Invalid repository name');
function run(program,args,{optional=false,capture=false}={}){const r=spawnSync(program,args,{encoding:'utf8',stdio:capture?'pipe':'inherit',shell:false});if(r.error||r.status!==0){if(optional)return null;throw new Error(r.error?.code==='ENOENT'?`${program} is not installed. See README.md.`:`${program} ${args[0]} failed. No public repository was created.`);}return capture?r.stdout.trim():true;}
run('gh',['auth','status']);const login=run('gh',['api','user','--jq','.login'],{capture:true});
if(login.toLowerCase()!==owner.toLowerCase())throw new Error(`Sign in to gh as ${owner}, not ${login}.`);
const full=`${owner}/${name}`;
if(run('gh',['repo','view',full,'--json','name'],{capture:true,optional:true}))throw new Error(`${full} already exists. Choose another name; existing repositories are not modified.`);
if(!existsSync('.git'))run('git',['init','-b','main']);
const remote=run('git',['remote','get-url','origin'],{optional:true,capture:true});if(remote)throw new Error('An origin remote already exists. Refusing to publish to a different destination.');
run('git',['add','.']);
const tracked=run('git',['ls-files'],{capture:true}).split('\n');
if(tracked.some(p=>/^\.env($|\.)/.test(p)&&p!=='.env.example'||/^(data|node_modules)\//.test(p)||/\.(db|sqlite|pem|key)$/.test(p)))throw new Error('A sensitive or runtime file is tracked. Remove it before publishing.');
if(!run('git',['config','user.name'],{optional:true,capture:true}))run('git',['config','user.name',owner]);
if(!run('git',['config','user.email'],{optional:true,capture:true}))run('git',['config','user.email',`${owner}@users.noreply.github.com`]);
const status=run('git',['status','--porcelain'],{capture:true});if(status)run('git',['commit','-m','Build WickCentral: private student PWA, Classroom sync, calendars and Docker']);
run('gh',['repo','create',full,'--private','--source=.','--remote=origin','--push']);
const info=JSON.parse(run('gh',['repo','view',full,'--json','url,isPrivate'],{capture:true}));
if(!info.isPrivate)throw new Error('Privacy verification failed. Check the repository immediately.');
console.log(`Published and verified PRIVATE: ${info.url}`);
