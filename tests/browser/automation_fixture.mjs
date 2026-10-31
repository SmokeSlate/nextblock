/** Fictional UI fixture only: starts no worker and performs no external requests. */
import {writeFile} from 'node:fs/promises';
import {once} from 'node:events';
import {openDatabase} from '../../server/db.mjs';
import {seedDemo} from '../../server/demo.mjs';
import {createApp} from '../../server/app.mjs';
import {profile,saveProfile,rotateFeed} from '../../server/automation/store.mjs';
import {reconcileLocal} from '../../server/automation/calendar.mjs';
import {randomBytes} from 'node:crypto';
import {hash} from '../../server/security.mjs';
const db=openDatabase(':memory:');seedDemo(db);
const env={key:randomBytes(32),origin:'http://127.0.0.1:3000',secure:false,demo:false,automation:true,admins:[],verifiedStudents:[],domains:['example.invalid'],llamaModel:'qwen3-4b-q4_k_m',lunchFeed:'https://my.north.example/calendar/lunch.ics'};
const p=profile(db,env,'demo-user');saveProfile(db,env,'demo-user',{prefs:{...p.prefs,scheduleConfirmed:true,mirrorEnabled:true}});
rotateFeed(db,env,'demo-user');reconcileLocal(db,env,'demo-user',{now:Date.parse('2026-09-08T14:00Z'),days:7});
db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash('fictional-browser-session'),'demo-user','fictional-csrf',Date.now()+3600000);
const server=createApp(db,env);server.listen(0,'127.0.0.1');await once(server,'listening');env.origin='http://127.0.0.1:'+server.address().port;
const response=await fetch(env.origin+'/api/automation',{headers:{Cookie:'wickcentral_session=fictional-browser-session'}}),data=await response.json();
if(!response.ok)throw new Error(JSON.stringify(data));data.feed=Object.fromEntries(Object.keys(data.feed).map(k=>[k,'https://fictional.example/calendar/NOT-A-REAL-TOKEN/'+k+'.ics']));
await writeFile(new URL('./automation-fixture.json',import.meta.url),JSON.stringify(data,null,2));server.closeAllConnections();await new Promise(r=>server.close(r));db.close();
