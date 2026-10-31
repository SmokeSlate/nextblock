import {randomBytes} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {profile,saveProfile} from '../server/automation/store.mjs';
export const NOW=Date.parse('2026-09-08T14:00:00Z'),ID='demo-user';
export function fixture(t){const db=openDatabase(':memory:');seedDemo(db);const env={key:randomBytes(32),demo:false,automation:true,origin:'http://localhost:3000',secure:false,domains:['example.invalid'],admins:[],verifiedStudents:[],pollSeconds:60,lunchFeed:'https://my.north.example/calendar/lunch.ics'};const p=profile(db,env,ID);saveProfile(db,env,ID,{prefs:{...p.prefs,scheduleConfirmed:true}});t.after(()=>db.close());return{db,env};}
export function prefs(db,env,patch){const p=profile(db,env,ID);saveProfile(db,env,ID,{prefs:{...p.prefs,...patch}});return profile(db,env,ID).prefs;}
