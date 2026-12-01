import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase,defaultSettings} from '../server/db.mjs';
import {defaultConfig,daySchedule} from '../public/core/schedule.js';
import {schedulePresentation} from '../public/core/schedule-presentation.js';
import {plannerConfig,plannerExceptions} from '../server/planner-2026-27.mjs';
import {exception as validateException} from '../server/validation.mjs';
import {detectCourseBlock,detectedCourseMappings} from '../public/core/course-mapping.js';
import {assignmentViews,replaceAcademicSnapshot,setAssignmentCompletion} from '../server/academic-store.mjs';
import {defaultDisplayName,syncIdentityName} from '../server/profile.mjs';
import {listCourseChat,postCourseChat,setCourseChatApproval} from '../server/course-chat.mjs';

test('named lunch-order days override the normal grade choice',()=>{const config=defaultConfig(2026),date='2026-09-14';const meet=daySchedule(date,config,{[date]:{date,kind:'special',label:'Meet then eat',lunchOrder:'meet_then_eat'}},{lunchVariant:'variant2'}),eat=daySchedule(date,config,{[date]:{date,kind:'special',label:'Eat then meet',lunchOrder:'eat_then_meet'}},{lunchVariant:'variant1'});assert.ok(meet.slots.findIndex(slot=>slot.type==='lunch')>meet.slots.findIndex(slot=>slot.block===meet.blocks[3]));assert.ok(eat.slots.findIndex(slot=>slot.type==='lunch')<eat.slots.findIndex(slot=>slot.block===eat.blocks[3]));});

test('eat then meet does not merge the Study Hall before lunch',()=>{const date='2026-11-04',config=defaultConfig(2026),day=daySchedule(date,config,{}, {lunchOrderDays:{[date]:'eat_then_meet'}}),beforeLunch=day.slots[day.slots.findIndex(slot=>slot.type==='lunch')-1],meetingBlock=day.blocks[3],shown=schedulePresentation({blockNames:{[beforeLunch.block]:'Study Hall',[meetingBlock]:'Geometry'}},[]).displaySlots(day.slots);assert.equal(shown.find(slot=>slot.block===beforeLunch.block)?.label,beforeLunch.label);assert.equal(shown.some(slot=>slot.type==='free'),false);assert.equal(shown.find(slot=>slot.type==='lunch')?.label,'Lunch');});
test('eat then meet merges lunch with a Study Hall in the meeting block',()=>{const date='2026-11-04',config=defaultConfig(2026),day=daySchedule(date,config,{}, {lunchOrderDays:{[date]:'eat_then_meet'}}),lunch=day.slots.find(slot=>slot.type==='lunch'),meeting=day.slots.find(slot=>slot.block===day.blocks[3]),shown=schedulePresentation({blockNames:{[meeting.block]:'Study Hall'}},[]).displaySlots(day.slots),free=shown.find(slot=>slot.type==='free');assert.deepEqual(free,{label:'Free',type:'free',start:lunch.start,transition:meeting.start,end:meeting.end,containsLunch:true});assert.equal(shown.some(slot=>slot.type==='lunch'),false);assert.equal(shown.some(slot=>slot.block===meeting.block),false);});

test('saved assembly schedules combine the paired Study Hall and Lunch in either order',()=>{
 const date='2026-12-03';
 const saved=validateException(plannerExceptions.find(item=>item.date===date));
 const presentation=schedulePresentation({blockNames:{C:'Study Hall'}});
 for(const [lunchVariant,start,transition,end] of [['variant1','12:05','13:05','13:30'],['variant2','11:55','12:30','13:30']]){
  const day=daySchedule(date,plannerConfig,{[date]:saved},{lunchVariant});
  const shown=presentation.displaySlots(day.slots);
  assert.equal(shown.length,day.slots.length-1);
  assert.deepEqual(shown.find(slot=>slot.type==='free'),{label:'Free',type:'free',start,transition,end,containsLunch:true});
  assert.ok(!shown.some(slot=>slot.type==='lunch'||slot.block==='C'));
 }
 const earlier=daySchedule(date,plannerConfig,{[date]:saved},{lunchVariant:'variant2'});
 const otherStudyHall=schedulePresentation({blockNames:{B:'Study Hall'}}).displaySlots(earlier.slots);
 assert.deepEqual(otherStudyHall,earlier.slots);
});

test('class detection accepts strong labels and declines collisions',()=>{assert.equal(detectCourseBlock({name:'Chemistry',section:'Block C'}),'C');assert.equal(detectCourseBlock({name:'English',section:'A'}),'A');assert.equal(detectCourseBlock({name:'A History of Art',section:''}),null);assert.deepEqual(detectedCourseMappings([{id:'one',name:'Math Block B'},{id:'two',name:'Biology Block B'},{id:'three',name:'French',section:'D'}],{}),{three:'D'});});

test('display name defaults to first name and a custom edit survives identity sync',()=>{const db=openDatabase(':memory:');try{db.prepare('INSERT INTO users(id,google_sub,email,domain,name,google_name,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?,?)').run('u','g','student@example.org','example.org','Old','',JSON.stringify(defaultSettings()),1,1);syncIdentityName(db,'u',{name:'Alexandra Student',email:'student@example.org',photoUrl:null});assert.equal(db.prepare("SELECT name FROM users WHERE id='u'").get().name,'Alexandra');db.prepare("UPDATE users SET name='Lex',display_name_customized=1 WHERE id='u'").run();syncIdentityName(db,'u',{name:'Alexandra Smith',email:'student@example.org',photoUrl:null});assert.equal(db.prepare("SELECT name FROM users WHERE id='u'").get().name,'Lex');assert.equal(defaultDisplayName('', 'first.last@example.org'),'first.last');}finally{db.close();}});

test('Canvas assignments without an online turn-in can be marked done locally',()=>{const db=openDatabase(':memory:');try{db.prepare('INSERT INTO users(id,google_sub,email,domain,name,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?)').run('u','g','student@example.org','example.org','Student',JSON.stringify(defaultSettings()),1,1);replaceAcademicSnapshot(db,'u','canvas',{courses:[{id:'canvas:t:1',externalId:'1',name:'Art',section:'Block A',room:'',url:'https://canvas.example/courses/1'}],assignments:[{courseId:'canvas:t:1',id:'a',title:'Bring sketchbook',url:'https://canvas.example/a',state:'NEW',manualCompletionAllowed:true}]});setAssignmentCompletion(db,'u','canvas:t:1','a',true,{now:5});let item=assignmentViews(db,'u')[0];assert.equal(item.state,'MANUALLY_COMPLETED');assert.equal(item.manual_completed_at,5);setAssignmentCompletion(db,'u','canvas:t:1','a',false);item=assignmentViews(db,'u')[0];assert.equal(item.state,'NEW');}finally{db.close();}});

test('class chat requires individual admin approval and current membership',()=>{const db=openDatabase(':memory:');try{const now=Date.now();for(const id of ['admin','student'])db.prepare('INSERT INTO users(id,google_sub,email,domain,name,settings,verified_at,created_at,last_login) VALUES(?,?,?,?,?,?,?,?,?)').run(id,id,id+'@example.org','example.org',id==='admin'?'Admin':'Sam',JSON.stringify(defaultSettings()),now,now,now);for(const id of ['admin','student'])db.prepare('INSERT INTO courses(user_id,id,name,section,room,url,verified_at,source,external_id) VALUES(?,?,?,?,?,?,?,?,?)').run(id,'course','Physics','','','https://classroom.google.com/',now,'classroom','course');const env={verifiedStudents:[],admins:['admin@example.org'],demo:false},student=db.prepare("SELECT * FROM users WHERE id='student'").get();assert.throws(()=>listCourseChat(db,env,student,'course'),/not been approved/);setCourseChatApproval(db,'admin','course',true,{now});const sent=postCourseChat(db,env,student,'course','Anyone understand question 4?',{now});assert.equal(sent.author,'Sam');assert.equal(listCourseChat(db,env,student,'course').messages[0].body,'Anyone understand question 4?');}finally{db.close();}});
