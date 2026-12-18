import {addDays,schoolDate,validDate} from './schedule.js?v=71';

export const COMPLETE_ASSIGNMENT_STATES=new Set(['TURNED_IN','RETURNED','EXCUSED','MANUALLY_COMPLETED']);

export function assignmentDeadline({due_at}){
 if(!due_at)return null;
 if(/^\d{4}-\d{2}-\d{2}$/.test(due_at))return validDate(due_at)?{date:due_at,due:null}:null;
 const due=new Date(due_at);
 return Number.isFinite(+due)?{date:schoolDate(due),due}:null;
}

export function assignmentBucket(assignment,today,now=new Date()){
 if(COMPLETE_ASSIGNMENT_STATES.has(assignment.state))return 'completed';
 if(assignment.late)return 'missing';
 const deadline=assignmentDeadline(assignment);
 if(!deadline)return 'later';
 const {date:due,due:dueTime}=deadline;
 if(dueTime&&dueTime.getTime()<new Date(now).getTime())return 'missing';
 if(due<today)return 'missing';
 if(due===today)return 'today';
 if(due===addDays(today,1))return 'tomorrow';
 if(due<=addDays(today,7))return 'week';
 return 'later';
}

export function assignmentGroups(assignments,today,now=new Date()){
 const groups={missing:[],today:[],tomorrow:[],week:[],later:[],completed:[]};
 for(const assignment of assignments)groups[assignmentBucket(assignment,today,now)].push(assignment);
 for(const items of Object.values(groups))items.sort((a,b)=>(a.due_at||'z').localeCompare(b.due_at||'z')||a.title.localeCompare(b.title));
 return groups;
}

export function assignmentCounts(groups){
 return Object.fromEntries(Object.entries(groups).map(([key,items])=>[key,items.length]));
}
