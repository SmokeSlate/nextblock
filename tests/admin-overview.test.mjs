import test from 'node:test';
import assert from 'node:assert/strict';
import {adminConfigurationView} from '../server/admin-configuration.mjs';
import {adminOverview} from '../public/core/admin-overview.js';

test('admin configuration reports readiness without returning secret values',()=>{
 const secret='do-not-return-this-secret';
 const view=adminConfigurationView({
  appsScriptUrl:'https://script.google.com/macros/s/example/exec',appsScriptSecret:secret,
  canvasReady:true,canvasOrigin:'https://school.instructure.com',pushPublicKey:'public',pushPrivateKey:secret,
  schoolFeed:'https://example.org/school.ics',lunchFeed:'https://example.org/lunch.ics',
  llamaUrl:'http://127.0.0.1:11435',llamaModel:'qwen3-4b-q4_k_m',automation:true
 });
 assert.equal(view.classroom.configured,true);
 assert.equal(view.canvas.host,'school.instructure.com');
 assert.equal(view.notifications.configured,true);
 assert.equal(view.ai.model,'qwen3-4b-q4_k_m');
 assert.doesNotMatch(JSON.stringify(view),new RegExp(secret));
 assert.doesNotMatch(JSON.stringify(view),/school\.ics|lunch\.ics/);
});

test('admin overview prioritizes real work and treats optional services as optional',()=>{
 const state={
  configuration:{classroom:{configured:true},canvas:{configured:false},notifications:{configured:false},schoolFeed:{configured:false},ai:{configured:true,model:'qwen'}},
  feedStatus:[{kind:'lunch',error:'Timed out'}],candidates:[{id:'one'}],bugReports:[{id:'bug'}],clubs:[{pendingCount:2}]
 };
 const result=adminOverview({state,config:{verified:false}});
 assert.equal(result.readyCount,1);
 assert.equal(result.totalCount,2);
 assert.deepEqual(result.actions.map(item=>item.id),['verify-year','feed-errors','calendar-review','bug-reports','club-requests']);
 assert.equal(result.checks.find(item=>item.id==='canvas').required,false);
 assert.equal(result.checks.find(item=>item.id==='notifications').required,false);
});

test('admin overview is clear when required setup and operations are healthy',()=>{
 const result=adminOverview({state:{configuration:{classroom:{configured:true}},feedStatus:[],candidates:[],bugReports:[],clubs:[]},config:{verified:true}});
 assert.equal(result.readyCount,result.totalCount);
 assert.deepEqual(result.actions,[]);
});

test('admin overview raises one repair action for unhealthy Classroom bridges',()=>{
 const result=adminOverview({state:{configuration:{classroom:{configured:true}},bridgeHealth:{attention:3,silent:2,stale:1,error:0},feedStatus:[],candidates:[],bugReports:[],clubs:[]},config:{verified:true}});
 assert.equal(result.actions[0].id,'classroom-health');assert.match(result.actions[0].detail,/2 never verified/);assert.equal(result.actions[0].tab,'students');
});
