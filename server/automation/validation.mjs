/** Calendar publication readiness. Mail and bus automation were removed in v1.3. */
export function readiness(config,settings,prefs){
 const reasons=[];
 if(!config.verified)reasons.push('An administrator must verify the school-year dates, rotation anchor, holidays, and bell times.');
 if(!prefs.scheduleConfirmed)reasons.push('Confirm that your classes and lunch timing are correct.');
 if(!settings.lunchVariant&&!config.gradeLunchMap?.[settings.grade])reasons.push('Select your lunch timing in Next Block Settings.');
 const mapped=[...Object.values(settings.courseBlocks||{}),...(settings.manualClasses||[]).map(course=>course.block)].filter(Boolean);
 if(new Set(mapped).size!==mapped.length)reasons.push('Resolve multiple courses assigned to the same block before publishing.');
 return reasons;
}
