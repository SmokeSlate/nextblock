export function adminOverview({state,config}){
 const services=state.configuration||{};
 const checks=[
  {id:'year',label:'School year',ready:config.verified===true,required:true,detail:config.verified?'Verified against an official source':'Needs administrator verification',tab:'year'},
  {id:'classroom',label:'Google Classroom',ready:services.classroom?.configured===true,required:true,detail:services.classroom?.configured?'Apps Script bridge configured':'Bridge settings are missing on the server',tab:'overview'},
  {id:'canvas',label:'Canvas',ready:services.canvas?.configured===true,required:false,detail:services.canvas?.oauth?'Canvas sign-in and sync configured':services.canvas?.configured?'Personal tokens enabled. Add a developer key for Canvas sign-in.':'Canvas is not configured',tab:'overview'},
  {id:'feeds',label:'School calendar feed',ready:services.schoolFeed?.configured===true,required:false,detail:services.schoolFeed?.configured?'Automatic source configured':'Manual calendar imports remain available',tab:'imports'},
  {id:'notifications',label:'Push notifications',ready:services.notifications?.configured===true,required:false,detail:services.notifications?.configured?'Web push keys configured':'Optional push keys are missing',tab:'overview'},
  {id:'ai',label:'Lunch summaries',ready:services.ai?.configured===true,required:false,detail:services.ai?.configured?`Model configured${services.ai.model?' as '+services.ai.model:''}`:'Optional local model is not configured',tab:'overview'}
 ];
 const actions=[];
 if(!config.verified)actions.push({id:'verify-year',label:'Verify the school year',detail:'Rotation dates and lunch groups should be checked against the current official schedule.',tab:'year',severity:'urgent'});
 if(!services.classroom?.configured)actions.push({id:'configure-classroom',label:'Finish Classroom setup',detail:'Add the Apps Script web app URL and shared secret on the server.',tab:'overview',severity:'urgent'});
 const bridgeAttention=Number(state.bridgeHealth?.attention||0);
 if(bridgeAttention)actions.push({id:'classroom-health',label:`Repair ${bridgeAttention} Classroom ${bridgeAttention===1?'connection':'connections'}`,detail:`${Number(state.bridgeHealth?.silent||0)} never verified, ${Number(state.bridgeHealth?.stale||0)} stopped sending heartbeats, ${Number(state.bridgeHealth?.error||0)} reported errors.`,tab:'students',severity:'urgent'});
 const failedFeeds=(state.feedStatus||[]).filter(item=>item.error);
 if(failedFeeds.length)actions.push({id:'feed-errors',label:`Repair ${failedFeeds.length} failed ${failedFeeds.length===1?'feed':'feeds'}`,detail:failedFeeds.map(item=>item.kind).join(', ')+' could not refresh.',tab:'imports',severity:'urgent'});
 if(state.candidates?.length)actions.push({id:'calendar-review',label:`Review ${state.candidates.length} imported ${state.candidates.length===1?'event':'events'}`,detail:'Imported school dates do not change schedules until an administrator reviews them.',tab:'imports',severity:'review'});
 if(state.bugReports?.length)actions.push({id:'bug-reports',label:`Check ${state.bugReports.length} open bug ${state.bugReports.length===1?'report':'reports'}`,detail:'Reports are scrubbed and grouped by cause.',tab:'diagnostics',severity:'review'});
 const pendingClubs=(state.clubs||[]).reduce((sum,club)=>sum+Number(club.pendingCount||0),0);
 if(pendingClubs)actions.push({id:'club-requests',label:`Review ${pendingClubs} club ${pendingClubs===1?'request':'requests'}`,detail:'Students are waiting for membership approval.',tab:'clubs',severity:'review'});
 const required=checks.filter(check=>check.required);
 return {checks,actions,readyCount:required.filter(check=>check.ready).length,totalCount:required.length};
}
