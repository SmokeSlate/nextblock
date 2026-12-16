import test from 'node:test';
import assert from 'node:assert/strict';
import {assignmentBucket,assignmentGroups,assignmentCounts} from '../public/core/assignments.js';

const TODAY='2026-09-22';
const item=(id,dueAt,state='NEW',late=false)=>({id,title:id,due_at:dueAt,state,late});

test('assignments separate missing, today, tomorrow, this week, later, and completed work',()=>{
 const values=[
  item('overdue','2026-09-21T20:00:00Z'),item('late-next-week','2026-09-29T20:00:00Z','NEW',true),
  item('today','2026-09-22T20:00:00Z'),item('tomorrow','2026-09-23T20:00:00Z'),item('week','2026-09-27T20:00:00Z'),
  item('later','2026-10-02T20:00:00Z'),item('undated',null),item('done','2026-09-21T20:00:00Z','TURNED_IN')
 ];
 const groups=assignmentGroups(values,TODAY,new Date(TODAY+'T12:00:00Z')),counts=assignmentCounts(groups);
 assert.deepEqual(counts,{missing:2,today:1,tomorrow:1,week:1,later:2,completed:1});
 assert.equal(assignmentBucket(values[3],TODAY,new Date(TODAY+'T12:00:00Z')),'tomorrow');
 assert.deepEqual(groups.missing.map(value=>value.id),['overdue','late-next-week']);
});


test('same-day deadlines use the current instant while preserving completion and date-only semantics',()=>{
 const now=new Date('2026-09-18T20:00:00Z'),day='2026-09-18';
 assert.equal(assignmentBucket(item('past','2026-09-18T12:00:00Z'),day,now),'missing');
 assert.equal(assignmentBucket(item('future','2026-09-18T21:00:00Z'),day,now),'today');
 assert.equal(assignmentBucket(item('exact','2026-09-18T20:00:00Z'),day,now),'today');
 assert.equal(assignmentBucket(item('complete','2026-09-18T12:00:00Z','TURNED_IN'),day,now),'completed');
 assert.equal(assignmentBucket(item('date','2026-09-18'),day,now),'today');
 assert.equal(assignmentBucket(item('invalid','invalid'),day,now),'later');
 assert.equal(assignmentGroups([item('past','2026-09-18T12:00:00Z')],day,now).missing.length,1);
});
