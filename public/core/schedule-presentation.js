import {BLOCKS} from './schedule.js?v=37';

const FREE_NAME=/^(?:study hall|free|free period|open period)$/i;

export function combineLunchAndFree(slots=[],nameForBlock=block=>`Block ${block}`){
 const out=[];
 for(let index=0;index<slots.length;index++){
  const first=slots[index],second=slots[index+1];
  const pair=second&&first.end===second.start&&second.type==='lunch'&&first.block&&FREE_NAME.test(nameForBlock(first.block).trim());
  if(!pair){out.push({...first});continue;}
  out.push({label:'Free',start:first.start,end:second.end,type:'free',containsLunch:true});index++;
 }
 return out;
}

export function schedulePresentation(settings={},courses=[]){
 const byBlock=new Map(BLOCKS.map(block=>[block,[]]));
 for(const course of courses){
  if(course.visibility==='hidden'||course.visibility==='removed')continue;
  const block=settings.courseBlocks?.[course.id];
  if(byBlock.has(block))byBlock.get(block).push(course);
 }
 const courseForBlock=block=>{const matches=byBlock.get(block)||[];return matches.length===1?matches[0]:null;};
 const nameForBlock=block=>settings.blockNames?.[block]||courseForBlock(block)?.name||`Block ${block}`;
 const roomForBlock=block=>settings.rooms?.[block]||courseForBlock(block)?.room||'';
 const calendarSettings=()=>({...settings,
  blockNames:Object.fromEntries(BLOCKS.map(block=>[block,nameForBlock(block)])),
  rooms:Object.fromEntries(BLOCKS.map(block=>[block,roomForBlock(block)]))
 });
 const displaySlots=slots=>combineLunchAndFree(slots,nameForBlock);
 return {courseForBlock,nameForBlock,roomForBlock,calendarSettings,displaySlots};
}
