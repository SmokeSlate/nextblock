import {BLOCKS} from './schedule.js?v=71';

const FREE_NAME=/^(?:study hall|free|free period|open period)$/i;

export function combineLunchAndFree(slots=[],nameForBlock=block=>`Block ${block}`){
 const lunchIndex=slots.findIndex(slot=>slot.type==='lunch'&&slot.pairedBlock);
 if(lunchIndex<0)return slots.map(slot=>({...slot}));
 const lunch=slots[lunchIndex],meetingIndex=slots.findIndex(slot=>slot.block===lunch.pairedBlock);
 if(meetingIndex<0||Math.abs(meetingIndex-lunchIndex)!==1||!FREE_NAME.test(nameForBlock(lunch.pairedBlock).trim()))return slots.map(slot=>({...slot}));
 const firstIndex=Math.min(lunchIndex,meetingIndex),lastIndex=Math.max(lunchIndex,meetingIndex);
 return slots.flatMap((slot,index)=>{
  if(index===firstIndex)return [{label:'Free',start:slot.start,transition:slots[lastIndex].start,end:slots[lastIndex].end,type:'free',containsLunch:true}];
  return index===lastIndex?[]:[{...slot}];
 });
}

export function schedulePresentation(settings={},courses=[]){
 const byBlock=new Map(BLOCKS.map(block=>[block,[]]));
 const manual=(settings.manualClasses||[]).filter(entry=>!courses.some(course=>course.id===entry.id));
 for(const course of [...courses,...manual]){
  if(course.visibility==='hidden'||course.visibility==='removed')continue;
  const block=course.source==='manual'||manual.includes(course)?course.block:settings.courseBlocks?.[course.id];
  if(byBlock.has(block))byBlock.get(block).push(course);
 }
 const courseForBlock=block=>{const matches=byBlock.get(block)||[];return matches.length===1?matches[0]:null;};
 const nameForBlock=block=>{
  const course=courseForBlock(block);
  return settings.blockNames?.[block]||(course&&settings.courseNames?.[course.id])||course?.name||`Block ${block}`;
 };
 const roomForBlock=block=>settings.rooms?.[block]||courseForBlock(block)?.room||'';
 const calendarSettings=()=>({...settings,
  blockNames:Object.fromEntries(BLOCKS.map(block=>[block,nameForBlock(block)])),
  rooms:Object.fromEntries(BLOCKS.map(block=>[block,roomForBlock(block)]))
 });
 const displaySlots=slots=>combineLunchAndFree(slots,nameForBlock);
 return {courseForBlock,nameForBlock,roomForBlock,calendarSettings,displaySlots};
}
