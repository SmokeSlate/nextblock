import {addDays,schoolDate,validDate} from './schedule.js?v=72';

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

function webUrl(value){
 try{
  const url=new URL(value);
  if(['http:','https:'].includes(url.protocol)&&!url.username&&!url.password)return url;
 }catch{}
 return null;
}

export function linkedText(text,h,fallback=''){
 if(!text?.trim())return h(fallback);
 const links=/(?:https?:\/\/|www\.)[^\s<>"]+/gi;
 let output='',cursor=0;
 for(const match of text.matchAll(links)){
  if(/[\w@]/.test(text[match.index-1]||''))continue;
  let link=match[0];
  const pairs={')':'(',']':'[','}':'{'};
  const balance={')':0,']':0,'}':0};
  for(const char of link){
   for(const end of Object.keys(pairs)){
    if(char===end)balance[end]++;
    if(char===pairs[end])balance[end]--;
   }
  }
  while(link){
   const end=link.at(-1);
   if(balance[end]>0)balance[end]--;
   else if(!/[.,!?;:'’”]/.test(end))break;
   link=link.slice(0,-1);
  }
  const url=webUrl(/^https?:\/\//i.test(link)?link:'https://'+link);
  if(!url)continue;
  output+=h(text.slice(cursor,match.index))+`<a href="${h(url.href)}" target="_blank" rel="noopener noreferrer">${h(link)}</a>`;
  cursor=match.index+link.length;
 }
 return output+h(text.slice(cursor));
}

export function attachmentLinks(files,h){
 if(!Array.isArray(files))return '';
 const links=[];
 for(const file of files){
  const url=webUrl(file?.url);
  if(!url)continue;
  links.push(`<a href="${h(url.href)}" target="_blank" rel="noopener noreferrer">${h(file.title||url.hostname)} <small>${h(url.hostname)}</small></a>`);
 }
 return links.length?`<div class="attachments"><strong>Attachments</strong>${links.join('')}</div>`:'';
}
