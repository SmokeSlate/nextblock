import {defaultConfig} from '../public/core/schedule.js';
import {defaultSettings,transaction} from './db.mjs';
import {preserveStreams} from './classroom-stream.mjs';
export function seedDemo(db){
 const c=defaultConfig(2026);c.verified=true;c.anchorDate='2026-09-08';c.sourceNote='FICTIONAL DEMO DATA — not an official North calendar.';
 const now=Date.now();
 transaction(db,()=>{
 db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(c));
 const names={'A':'English Literature','B':'Honors Chemistry','C':'Precalculus','D':'Modern World History','E':'Spanish III','F':'Studio Art','G':'Computer Science'};
 const settings={...defaultSettings(),grade:'10',lunchVariant:'variant1',discoverable:false,blockNames:names,rooms:{A:'English 204',B:'Science 112',C:'Math 301',D:'History 208',E:'Language 105',F:'Art studio',G:'Computer lab'},courseBlocks:Object.fromEntries(Object.keys(names).map(b=>['demo-'+b,b]))};
 db.prepare('INSERT OR IGNORE INTO users(id,google_sub,email,domain,name,settings,verified_at,last_sync,created_at,last_login) VALUES(?,?,?,?,?,?,?,?,?,?)').run('demo-user','demo-user','student@example.invalid','example.invalid','Alex Student',JSON.stringify(settings),now,now,now,now);
 const people=[['demo-jamie','Jamie Rivera',['A','B','D']],['demo-morgan','Morgan Lee',['A','C','F']],['demo-sam','Sam Taylor',['B','C','D']],['demo-robin','Robin Park',['A','B','G']]];
 for(const [id,name,blocks] of people){db.prepare('INSERT OR IGNORE INTO users(id,google_sub,email,domain,name,settings,verified_at,last_sync,created_at,last_login) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,id,id+'@example.invalid','example.invalid',name,JSON.stringify({...defaultSettings(),discoverable:true}),now,now,now,now);
 for(const b of blocks)db.prepare('INSERT OR REPLACE INTO courses(user_id,id,name,section,room,url,verified_at,source,external_id) VALUES(?,?,?,?,?,?,?,?,?)').run(id,'demo-'+b,names[b],`Block ${b}`,'','https://classroom.google.com/',now,'classroom','demo-'+b);}
 for(const b of Object.keys(names))db.prepare('INSERT OR REPLACE INTO courses(user_id,id,name,section,room,url,verified_at,source,external_id) VALUES(?,?,?,?,?,?,?,?,?)').run('demo-user','demo-'+b,names[b],`Block ${b}`,settings.rooms[b],'https://classroom.google.com/',now,'classroom','demo-'+b);
 const assignments=[['B','1','Lab reflection: reaction rates','Summarize your observations and explain the effect of temperature.','2026-09-09T03:59:00Z'],['A','2','Read chapters 4–6','Annotate two passages to discuss in class.','2026-09-10T12:00:00Z'],['C','3','Functions practice set','Practice problems 1–12.','2026-09-11T03:59:00Z']];
 for(const [block,id,title,desc,due] of assignments)db.prepare('INSERT OR REPLACE INTO assignments VALUES(?,?,?,?,?,?,?,?,?)').run('demo-user','demo-'+block,id,title,desc,due,'https://classroom.google.com/','CREATED',0);
 db.prepare('INSERT OR IGNORE INTO tasks VALUES(?,?,?,?,?,?)').run('demo-task','demo-user','Bring lab notebook','2026-09-08',0,now);
 const exceptions=[{date:'2026-09-07',kind:'closed',label:'Demo: holiday'},{date:'2026-09-11',kind:'special',label:'Demo: early dismissal',dismissal:'12:00'}];
 for(const e of exceptions)db.prepare('INSERT OR REPLACE INTO exceptions VALUES(?,?,?)').run(e.date,JSON.stringify(e),now);
 for(const [school,menus] of [['north',[['03',['Grilled salmon','Wild rice pilaf','Roasted asparagus','Fresh berries']],['04',['Margherita flatbread','Caesar salad','Minestrone soup']],['08',['Lemon herb chicken','Roasted vegetables','Brown rice','Seasonal fruit']],['09',['Pasta with tomato basil sauce','Garden salad','Fresh bread']],['10',['Build-your-own grain bowl','Roasted chickpeas','Steamed broccoli']],['11',['Turkey or hummus sandwich','Tomato soup','Apple slices']]]],['south',[['03',['Teriyaki tofu bowl','Jasmine rice','Steamed edamame']],['04',['Cheese quesadillas','Corn salsa','Refried beans']],['08',['Chicken sandwich','Smash burgers','Waffle fries','Vegetarian chili']],['09',['Chicken parmesan','Penne marinara','Roasted broccoli']],['10',['Beef tacos','Cilantro rice','Black beans']],['11',['Macaroni and cheese','Tomato soup','Garden salad']]]]])for(const [i,items] of menus)db.prepare('INSERT OR REPLACE INTO lunch(school,date,items,updated_at) VALUES(?,?,?,?)').run(school,'2026-09-'+i,JSON.stringify(items),now);
 db.prepare('INSERT OR REPLACE INTO feed_status VALUES(?,?,?,?)').run('lunch',now,now,null);
 db.prepare('INSERT OR REPLACE INTO feed_status VALUES(?,?,?,?)').run('lunch-south',now,now,null);
 db.prepare('INSERT OR REPLACE INTO announcements VALUES(?,?,?,?,?,?)').run('demo-notice','A shorter Friday','Demo: classes finish at noon on Friday. Check the updated schedule.','2026-09-08','2026-09-11','info');
 preserveStreams(db,'demo-user',[
  {courseId:'demo-B',announcement:[{id:'lab',body:'Meet in the science lab tomorrow. Bring your goggles and lab notebook.',postedAt:new Date(now-3600000).toISOString()}],assignment:[],material:[]},
  {courseId:'demo-A',announcement:[],assignment:[],material:[{id:'reading',title:'Discussion questions',body:'Choose one of the prompts for our next seminar.',postedAt:new Date(now-7200000).toISOString()}]},
 ],now)(new Set(['demo-A','demo-B']));
 const clubs=[
  ['demo-club-robotics','robotics','Robotics Team','Build, program, and compete with student-designed robots.','STEM','Tuesdays · 3:15 PM','Innovation Lab','["robots","engineering"]','published','approval'],
  ['demo-club-newspaper','student-newspaper','Student Newspaper','Report school stories, take photos, and publish the weekly edition.','Media','Thursdays · Lunch','Library','["writing","photography"]','published','open'],
  ['demo-club-outdoors','outdoors-club','Outdoors Club','Plan weekend hikes and local conservation projects.','Service','Fridays · 3:10 PM','Student Center','["outdoors","service"]','published','open'],
  ['demo-club-draft','new-club-draft','New Club Draft','A private draft used to test the publishing workflow.','Other','TBD','TBD','[]','draft','approval']
 ];
 for(const club of clubs)db.prepare('INSERT OR IGNORE INTO clubs(id,slug,name,description,category,meeting_schedule,location,tags,visibility,membership_mode,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...club,'demo-user',now,now);
 for(const membership of [['demo-club-robotics','demo-jamie','leader','active'],['demo-club-robotics','demo-user','member','pending'],['demo-club-newspaper','demo-morgan','leader','active'],['demo-club-newspaper','demo-user','member','active'],['demo-club-outdoors','demo-sam','leader','active']])db.prepare('INSERT OR IGNORE INTO club_memberships VALUES(?,?,?,?,?,?)').run(...membership,now,now);
 });
}
