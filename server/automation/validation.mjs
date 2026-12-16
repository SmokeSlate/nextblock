/** Calendar publication readiness. Mail and bus automation were removed in v1.3. */
export function calendarCourses(db,userId){
 return db.prepare(`SELECT c.id,c.name,c.room FROM courses c LEFT JOIN course_preferences p
  ON p.user_id=c.user_id AND p.canonical_id=c.id
  WHERE c.user_id=? AND COALESCE(p.disposition,'visible')='visible' ORDER BY c.id`).all(userId);
}
export function readiness(config,settings,prefs,courses){
 const reasons=[];
 if(!config.verified)reasons.push('An administrator must verify the school-year dates, rotation anchor, holidays, and bell times.');
 if(!prefs.scheduleConfirmed)reasons.push('Confirm that your classes and lunch timing are correct.');
 if(!settings.lunchVariant&&!config.gradeLunchMap?.[settings.grade])reasons.push('Select your lunch timing in Next Block Settings.');
 const mapped=[...courses.map(c=>settings.courseBlocks?.[c.id]),...(settings.manualClasses||[]).map(course=>course.block)].filter(Boolean);
 if(new Set(mapped).size!==mapped.length)reasons.push('Resolve multiple courses assigned to the same block before publishing.');
 return reasons;
}
