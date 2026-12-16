import {BLOCKS} from './schedule.js';

export function detectCourseBlock(course={}){
 const name=String(course.name||''),section=String(course.section||'').trim();
 const explicit=[...`${name} ${section}`.matchAll(/\b(?:block|period)\s*[:#-]?\s*([A-G])\b|\b([A-G])\s*(?:block|period)\b/gi)].map(match=>(match[1]||match[2]).toUpperCase());
 if(new Set(explicit).size===1)return explicit[0];
 if(explicit.length)return null;
 if(/^[A-G]$/i.test(section))return section.toUpperCase();
 const delimited=[...section.matchAll(/(?:^|[\s([\]/_-])([A-G])(?:$|[\s)\]/_-])/g)].map(match=>match[1]);
 return new Set(delimited).size===1?delimited[0]:null;
}

export function detectedCourseMappings(courses=[],existing={},manualClasses=[]){
 const reserved=new Set([...Object.values(existing),...manualClasses.map(c=>c.block)].filter(value=>BLOCKS.includes(value)));
 const claims=new Map();
 for(const course of courses){if(Object.hasOwn(existing,course.id))continue;const block=detectCourseBlock(course);if(!block||reserved.has(block))continue;const list=claims.get(block)||[];list.push(course.id);claims.set(block,list);}
 const additions={};for(const [block,ids] of claims)if(ids.length===1)additions[ids[0]]=block;
 return additions;
}
