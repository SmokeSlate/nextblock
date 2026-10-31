import {addDays,schoolDate} from './schedule.js?v=37';

export const COMPLETE_ASSIGNMENT_STATES=new Set(['TURNED_IN','RETURNED','EXCUSED','MANUALLY_COMPLETED']);

export function assignmentBucket(assignment,today){
 if(COMPLETE_ASSIGNMENT_STATES.has(assignment.state))return 'completed';
 if(assignment.late)return 'missing';
 if(!assignment.due_at)return 'later';
 const due=schoolDate(new Date(assignment.due_at));
 if(due<today)return 'missing';
 if(due===today)return 'today';
 if(due===addDays(today,1))return 'tomorrow';
 if(due<=addDays(today,7))return 'week';
 return 'later';
}

export function assignmentGroups(assignments,today){
 const groups={missing:[],today:[],tomorrow:[],week:[],later:[],completed:[]};
 for(const assignment of assignments)groups[assignmentBucket(assignment,today)].push(assignment);
 for(const items of Object.values(groups))items.sort((a,b)=>(a.due_at||'z').localeCompare(b.due_at||'z')||a.title.localeCompare(b.title));
 return groups;
}

export function assignmentCounts(groups){
 return Object.fromEntries(Object.entries(groups).map(([key,items])=>[key,items.length]));
}
