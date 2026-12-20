import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {environment} from '../server/config.mjs';
import {connectCanvasAccessToken,syncCanvas,disconnectCanvas,canvasConnectionView,createCanvasService} from '../server/canvas.mjs';
import {courseViews,setCourseDisposition} from '../server/academic-store.mjs';

const NOW=Date.parse('2026-09-11T20:00:00Z');
function setup(t){const db=openDatabase(':memory:');seedDemo(db);t.after(()=>db.close());return {db,env:{key:randomBytes(32),canvasReady:true,canvasOrigin:'https://school.instructure.com'}};}
const json=(value,{status=200,headers={}}={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...headers}});
function canvasFetch({crossOriginNext=false,onRequest=()=>{},token='access-secret-value',description='<p>Read &amp; respond</p>'}={}){return async(input,options={})=>{const url=new URL(input);onRequest(url,options);assert.equal(options.headers.Authorization,`Bearer ${token}`);if(url.pathname==='/api/v1/users/self/profile')return json({id:'42',name:'Alex Canvas'});if(url.pathname==='/api/v1/courses')return json([{id:'101',name:'Biology','course_code':'BIO-1',html_url:'https://school.instructure.com/courses/101'}],crossOriginNext?{headers:{link:'<https://evil.example/api/v1/courses?page=2>; rel="next"'}}:{});if(url.pathname==='/api/v1/courses/101/assignments')return json([{id:'501',name:'Cells',description,due_at:'2026-09-12T18:00:00Z',html_url:'https://school.instructure.com/courses/101/assignments/501',submission:{workflow_state:'submitted',late:false}}]);if(url.pathname==='/api/v1/courses/101/discussion_topics'&&url.searchParams.get('only_announcements')==='true')return json([]);throw new Error('Unexpected Canvas request '+url.href);};}
const connect=(db,env,options={})=>connectCanvasAccessToken(db,env,'demo-user',{accessToken:'access-secret-value'},{fetcher:canvasFetch(options),now:NOW});

test('Canvas personal-token mode uses one server origin and accepts per-user keys',()=>{const base={DEMO_MODE:'false',APP_ORIGIN:'https://wc.smke.gg',TOKEN_ENCRYPTION_KEY:randomBytes(32).toString('base64'),ALLOWED_GOOGLE_DOMAINS:'example.invalid'};assert.equal(environment(base).canvasReady,false);assert.throws(()=>environment({...base,CANVAS_ORIGIN:'https://school.instructure.com/path'}),/exact HTTPS origin/);const env=environment({...base,CANVAS_ORIGIN:'https://school.instructure.com'});assert.equal(env.canvasReady,true);assert.equal(env.canvasOrigin,'https://school.instructure.com');});

test('connect validates the official profile, encrypts the token, and imports without erasing Classroom',async t=>{const {db,env}=setup(t);let requests=0;const result=await connect(db,env,{onRequest(){requests++;}});assert.deepEqual(result,{courses:1,assignments:1,suppressed:0,warnings:[]});assert.equal(requests,4);assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE user_id='demo-user' AND source='classroom'").get().n,7);const course=db.prepare("SELECT * FROM courses WHERE user_id='demo-user' AND source='canvas'").get();assert.match(course.id,/^canvas:/);assert.equal(course.external_id,'101');const assignment=db.prepare('SELECT * FROM assignments WHERE user_id=? AND course_id=?').get('demo-user',course.id);assert.equal(assignment.description,'Read & respond');assert.equal(assignment.state,'TURNED_IN');const connection=db.prepare("SELECT * FROM canvas_connections WHERE user_id='demo-user'").get();assert.doesNotMatch(connection.credentials,/access-secret-value/);assert.deepEqual(canvasConnectionView(db,env,'demo-user'),{configured:true,connected:true,name:'Alex Canvas',lastSync:NOW,error:null,origin:'https://school.instructure.com'});});

test('each user can connect a separate encrypted Canvas key',async t=>{const {db,env}=setup(t);const now=Date.now();db.prepare('INSERT INTO users(id,google_sub,email,domain,name,settings,created_at,last_login) VALUES(?,?,?,?,?,?,?,?)').run('second-user','second','second@example.invalid','example.invalid','Second',JSON.stringify({}),now,now);await connect(db,env);await connectCanvasAccessToken(db,env,'second-user',{accessToken:'second-access-secret'},{fetcher:canvasFetch({token:'second-access-secret'}),now:NOW});const rows=db.prepare('SELECT user_id,credentials FROM canvas_connections ORDER BY user_id').all();assert.equal(rows.length,2);assert.notEqual(rows[0].credentials,rows[1].credentials);assert.ok(rows.every(row=>!row.credentials.includes('access-secret')));});

test('connection rejects unknown users and malformed tokens',async t=>{const {db,env}=setup(t);await assert.rejects(connectCanvasAccessToken(db,env,'missing-user',{accessToken:'access-secret-value'}),/account is not available/);await assert.rejects(connectCanvasAccessToken(db,env,'demo-user',{accessToken:' short '}),/valid Canvas access token/);});

test('user input cannot override the server-configured Canvas origin',async t=>{const {db,env}=setup(t);const origins=[];await connectCanvasAccessToken(db,env,'demo-user',{origin:'https://evil.example',accessToken:'access-secret-value'},{fetcher:canvasFetch({onRequest(url){origins.push(url.origin);}}),now:NOW});assert.deepEqual(new Set(origins),new Set(['https://school.instructure.com']));assert.equal(db.prepare("SELECT origin FROM canvas_connections WHERE user_id='demo-user'").get().origin,env.canvasOrigin);});

test('hidden and removed courses remain local-only choices across Canvas sync',async t=>{const {db,env}=setup(t);await connect(db,env);const id=db.prepare("SELECT id FROM courses WHERE source='canvas'").get().id;setCourseDisposition(db,'demo-user',id,'hidden',{now:NOW+1});assert.equal(courseViews(db,'demo-user').courses.find(c=>c.id===id).visibility,'hidden');setCourseDisposition(db,'demo-user',id,'removed',{now:NOW+2});assert.equal(db.prepare('SELECT id FROM courses WHERE user_id=? AND id=?').get('demo-user',id),undefined);assert.equal(courseViews(db,'demo-user').removed[0].name,'Biology');const report=await syncCanvas(db,env,'demo-user',{fetcher:canvasFetch(),now:NOW+3});assert.equal(report.suppressed,1);assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE source='canvas'").get().n,0);const restored=setCourseDisposition(db,'demo-user',id,'visible',{now:NOW+4});assert.equal(restored.restored,true);await syncCanvas(db,env,'demo-user',{fetcher:canvasFetch(),now:NOW+5});assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE source='canvas'").get().n,1);});

test('Canvas pagination rejects cross-origin next links and preserves the last snapshot',async t=>{const {db,env}=setup(t);await connect(db,env);await assert.rejects(syncCanvas(db,env,'demo-user',{fetcher:canvasFetch({crossOriginNext:true}),now:NOW+1}),/cross-origin/);assert.equal(db.prepare("SELECT COUNT(*) n FROM courses WHERE source='canvas'").get().n,1);assert.match(db.prepare("SELECT sync_error FROM canvas_connections WHERE user_id='demo-user'").get().sync_error,/cross-origin/);});

test('disconnect forgets only the local encrypted token and does not make a Canvas request',async t=>{const {db,env}=setup(t);await connect(db,env);assert.deepEqual(disconnectCanvas(db,env,'demo-user'),{ok:true});const row=db.prepare("SELECT credentials,revoked_at FROM canvas_connections WHERE user_id='demo-user'").get();assert.equal(row.credentials,null);assert.ok(row.revoked_at);assert.equal(canvasConnectionView(db,env,'demo-user').connected,false);});

test('background service refreshes due Canvas data and persists paced retries',async t=>{
 const {db,env}=setup(t);env.background=true;let now=NOW,requests=0;
 const service=createCanvasService(db,env,{clock:()=>now,fetcher:canvasFetch({onRequest(){requests++;}}),logger:{error(){}}});t.after(()=>service.stop());
 await service.connect('demo-user',{accessToken:'access-secret-value'});
 let row=db.prepare("SELECT sync_state,next_attempt_at,failure_count FROM canvas_connections WHERE user_id='demo-user'").get();
 assert.deepEqual({...row},{sync_state:'idle',next_attempt_at:NOW+30*60000,failure_count:0});
 assert.equal(service.view('demo-user').automatic,true);assert.equal(service.view('demo-user').syncEveryMinutes,30);
 now=row.next_attempt_at;assert.equal(await service.tick(),true);assert.equal(requests,7);
 row=db.prepare("SELECT next_attempt_at FROM canvas_connections WHERE user_id='demo-user'").get();assert.equal(row.next_attempt_at,now+30*60000);
 await service.stop();

 now=row.next_attempt_at;const failing=createCanvasService(db,env,{clock:()=>now,fetcher:async()=>json({message:'Canvas temporarily unavailable'},{status:503}),logger:{error(){}}});t.after(()=>failing.stop());
 assert.equal(await failing.tick(),true);row=db.prepare("SELECT sync_state,next_attempt_at,failure_count,sync_error FROM canvas_connections WHERE user_id='demo-user'").get();
 assert.equal(row.sync_state,'retry');assert.equal(row.failure_count,1);assert.equal(row.next_attempt_at,now+5*60000);assert.match(row.sync_error,/temporarily unavailable/);
 now=row.next_attempt_at-1;assert.equal(await failing.tick(),false);
 await failing.stop();now=row.next_attempt_at;const denied=createCanvasService(db,env,{clock:()=>now,fetcher:async()=>json({message:'Access token expired'},{status:401}),logger:{error(){}}});t.after(()=>denied.stop());
 assert.equal(await denied.tick(),true);row=db.prepare("SELECT sync_state,next_attempt_at FROM canvas_connections WHERE user_id='demo-user'").get();assert.equal(row.sync_state,'blocked');assert.equal(row.next_attempt_at,null);now+=86400000;assert.equal(await denied.tick(),false);
});

test('Canvas stores safe assignment link destinations alongside their labels',async t=>{
 const {db,env}=setup(t);
 await connect(db,env,{description:'<p><a href="/handout?a=1&amp;b=2">Read the handout</a> <a href="javascript:alert(1)">Unsafe target</a></p>'});
 const row=db.prepare("SELECT description FROM assignments WHERE id='501' AND user_id='demo-user'").get();
 assert.equal(row.description,'Read the handout (https://school.instructure.com/handout?a=1&b=2) Unsafe target');
});

test('study search loads Canvas course resources only for a connected class', async t=>{
 const {canvasStudyPosts}=await import('../server/canvas.mjs');
 const {db,env}=setup(t);
 await connect(db,env);
 const {id}=db.prepare("SELECT id FROM courses WHERE source='canvas'").get();
 const fetcher=async url=>{
   assert.match(url.pathname,/courses\/101\//);
   return json([{title:'Materials',html_url:'/courses/101/pages/cells'},
     {title:'Unavailable',locked_for_user:true},{title:'Bad link',html_url:'https://other.example'}]);
 };
 const posts=await canvasStudyPosts(db,env,'demo-user',id,{fetcher});
 assert.equal(posts.length,4);
 assert.ok(posts.every(p=>p.title==='Materials' && p.courseId===id));
 assert.deepEqual(await canvasStudyPosts(db,env,'demo-user','wrong',{fetcher}),[]);
});

test('Canvas assignment files and announcement attachments survive sync and are scoped to their course',async t=>{
 const {assignmentViews}=await import('../server/academic-store.mjs');
 const {readStream}=await import('../server/classroom-stream.mjs');
 const {db,env}=setup(t);
 await connect(db,env);
 const fallback=canvasFetch({description:'<a href="/courses/101/files/7">Diagram</a>'});
 const fetcher=(url,options)=>url.searchParams.get('only_announcements')==='true'?
  json([{id:9,title:'Reading',posted_at:new Date(NOW).toISOString(),attachments:[{display_name:'Notes',url:'/files/9'}]}]):fallback(url,options);
 await syncCanvas(db,env,'demo-user',{fetcher,now:NOW+1});
 const item=assignmentViews(db,'demo-user').find(a=>a.id==='501');
 assert.equal(item.attachments[0].url,env.canvasOrigin+'/courses/101/files/7');
 const post=readStream(db,'demo-user').data.find(p=>p.courseId===item.course_id);
 assert.equal(post.attachments[0].title,'Notes');
 assert.equal(post.url,env.canvasOrigin+'/courses/101/discussion_topics/9');
});
