import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import * as schedule from '../public/core/schedule.js';
import * as assignments from '../public/core/assignments.js';

const source=readFileSync(new URL('../public/account-app.js',import.meta.url),'utf8');
const view=name=>source.slice(source.indexOf('function '+name+'(')).split(/\n(?=function )/)[0];

function render(due_at){
 const selected='2026-09-22';
 const item={due_at,id:'1',title:'Read',course_id:'2',course_name:'English'};
 let calendar;
 const context={
  ...schedule,...assignments,selected,today:()=>selected,visibleAssignments:()=>[item],item,
  phoneLayout:{matches:false},data:{settings:{density:'compact'},tasks:[{id:'3',title:'Call',due_date:selected}]},
  weekStart:schedule.startOfWeek,displayDay:()=>({slots:[]}),dateLong:String,h:String,
  frame:html=>{calendar=html;},icon:()=>'',scheduleHeader:()=>'',schoolLinks:()=>'',disabled:()=>'',
  canToggleLocalCompletion:()=>true,fmt:String,
 };
 const result=vm.runInNewContext(['dueText','renderMonthCalendar','workPreview'].map(view).join('\n')+
  '\nrenderMonthCalendar(); ({label:dueText(item),panel:workPreview()})',context);
 return {...result,calendar};
}

test('date-only assignments keep their day and assignment actions beside reminders',()=>{
 const {label,panel,calendar}=render('2026-09-22');
 assert.equal(label,'Today');
 assert.match(calendar,/aria-label="2026-09-22, 1 due"/);
 assert.match(panel,/data-action="toggle-assignment"/);
 assert.match(panel,/data-action="assignment"[^>]+data-course="2"\s*><strong>Read<\/strong><small>English<\/small>/);
 assert.match(panel,/data-action="toggle-task"/);
 assert.doesNotMatch(panel,/overdue/);
});

test('timestamps still use school time and invalid deadlines cannot break the calendar',()=>{
 const timed=render('2026-09-23T01:00:00Z');
 assert.equal(timed.label,'Today, 9:00 PM');
 assert.match(timed.calendar,/aria-label="2026-09-22, 1 due"/);
 assert.match(timed.panel,/English · 9:00 PM/);
 const invalid=render('invalid');
 assert.equal(invalid.label,'No due date');
 assert.doesNotMatch(invalid.calendar,/1 due/);
});

test('links preserve punctuation, escape text and skip unsafe attachments',()=>{
 const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;');
 const html=assignments.linkedText('<tag> (https://example.org/a(b)?x=1&y=2). www.example.org',escape);
 assert.ok(html.includes('&lt;tag>'));
 assert.ok(html.includes('href="https://example.org/a(b)?x=1&amp;y=2"'));
 assert.ok(html.includes('</a>). '));
 assert.ok(html.includes('href="https://www.example.org/"'));
 const quoted=assignments.linkedText("[https://example.org/O'Brien]. 'https://example.org/end'",escape);
 assert.ok(quoted.includes("O'Brien</a>]."));
 assert.ok(quoted.includes("end</a>'"));
 const files=assignments.attachmentLinks([{title:'<notes>',url:'https://example.org/file'},{url:'javascript:alert(1)'}],escape);
 assert.ok(files.includes('&lt;notes>'));
 assert.doesNotMatch(files,/javascript:/);
});
