import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
const start=source.includes('let modalGeneration=')?source.indexOf('let modalGeneration='):source.indexOf('function openModal(');
const code=source.slice(start,source.indexOf('function stopChatRefresh()')).replace('\nsyncHash();','');
for(const kind of ['showClassmates','showClubRoster','runAccountDiagnostic'])for(const action of ['close','replace','navigate','repeat'])test(`${kind} ignores ${action} stale results`,async()=>{
 const pending=[];const modal={open:false,innerHTML:'',showModal(){this.open=true;},close(){this.open=false;}};
 const ctx={configureAppsScriptLinks(){},clearTimeout(){},searchTimer:null,history:{pushState(){}},modal,tab:'classes',data:{courses:[{id:'one',name:'Original'}],clubs:[{id:'one',name:'Original'}],settings:{discoverable:true}},adminState:null,h:String,icon:()=>'',initials:()=>'',empty:()=>'',api:()=>new Promise(resolve=>pending.push(resolve)),profileMenuOpen:false,expandedLunchDate:'',location:{},stopChatRefresh(){},render(){},window:{scrollTo(){}}};
 vm.runInNewContext(code,ctx);
 const first=vm.runInNewContext(`${kind}('one')`,ctx);
 if(action==='close'){vm.runInNewContext(typeof ctx.closeModal==='function'?'closeModal();':'modal.close();',ctx);}
 if(action==='replace')ctx.openModal('Replacement','New content');
 if(action==='navigate')ctx.switchTab('today');
 if(action==='repeat')vm.runInNewContext(`${kind}('one')`,ctx);
 const before=modal.innerHTML;
 pending[0]({members:[],scope:'old result',account:{id:'one',name:'Old account'},summary:{status:'pass'},checks:[],limits:[]});
 await first;
 assert.equal(modal.innerHTML,before);
 if(action==='close')assert.equal(modal.open,false);
});
for(const kind of ['showClassmates','showClubRoster','runAccountDiagnostic'])test(`${kind} renders a current result`,async()=>{
 const modal={open:false,innerHTML:'',showModal(){this.open=true;}};
 const ctx={configureAppsScriptLinks(){},modal,tab:'classes',data:{courses:[{id:'one',name:'Original'}],clubs:[{id:'one',name:'Original'}],settings:{discoverable:true}},adminState:null,h:String,icon:()=>'',initials:()=>'',empty:()=>'',api:async()=>({members:[],scope:'current result',account:{id:'one',name:'Current account'},summary:{status:'pass'},checks:[],limits:[]})};
 vm.runInNewContext(code,ctx);await vm.runInNewContext(`${kind}('one')`,ctx);assert.equal(modal.open,true);assert.doesNotMatch(modal.innerHTML,/Checking shared|Checking the account|Loading roster/);
});
