import test from 'node:test';
import assert from 'node:assert/strict';
import {assignmentCompletionUrl} from '../server/academic-store.mjs';

test('only unfinished Classroom work gets the canonical completion handoff',()=>{
 assert.equal(assignmentCompletionUrl({source:'classroom',course_id:'course id',id:'assignment/id',state:'CREATED'}),'https://classroom.google.com/c/course%20id/a/assignment%2Fid/details?mad=true');
 assert.equal(assignmentCompletionUrl({source:'classroom',course_id:'826136809404',id:'887797835294',state:'CREATED'}),'https://classroom.google.com/c/ODI2MTM2ODA5NDA0/a/ODg3Nzk3ODM1Mjk0/details?mad=true');
 for(const state of ['TURNED_IN','RETURNED','EXCUSED'])assert.equal(assignmentCompletionUrl({source:'classroom',course_id:'1',id:'2',state}),null);
 assert.equal(assignmentCompletionUrl({source:'canvas',course_id:'1',id:'2',state:'NEW'}),null);
});
