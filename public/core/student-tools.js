const COMPLETE=new Set(['TURNED_IN','RETURNED','EXCUSED','MANUALLY_COMPLETED']);

export function outstandingWorkCount(assignments=[],tasks=[]){
 return assignments.filter(item=>item.course_visibility!=='hidden'&&!COMPLETE.has(item.state)).length+tasks.filter(item=>!item.done).length;
}

export function navigationAccess({admin=false,clubs=[],courses=[]}={}){
 return {clubs:!!admin||clubs.length>0,chat:!!admin||courses.some(course=>course.chatEnabled)};
}

export function scheduleShareText({schoolName,dateLabel,dayLabel,slots=[],assignmentCount=0,lunchSummary=''}){
 const heading=[dateLabel,dayLabel].filter(Boolean).join(' · '),lines=[heading,schoolName,''];
 for(const slot of slots)lines.push(`${slot.time}  ${slot.name}${slot.room?' · '+slot.room:''}`);
 if(!slots.length)lines.push('No classes scheduled');
 if(assignmentCount||lunchSummary)lines.push('');
 if(assignmentCount)lines.push(`${assignmentCount} ${assignmentCount===1?'assignment':'assignments'} due`);
 if(lunchSummary)lines.push(`Lunch: ${lunchSummary}`);
 return lines.join('\n');
}
