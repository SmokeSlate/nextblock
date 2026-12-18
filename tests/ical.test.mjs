import test from 'node:test';import assert from 'node:assert/strict';
import {parseIcal,scheduleIcal} from '../server/ical.mjs';import {importFeed,publicAddress,schoolCalendarSignal} from '../server/feeds.mjs';
import {openDatabase,getExceptions} from '../server/db.mjs';import {defaultConfig} from '../public/core/schedule.js';
const wrap=lines=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+lines+'\r\nEND:VCALENDAR\r\n';
const event=lines=>'BEGIN:VEVENT\r\n'+lines+'\r\nEND:VEVENT';
const window={startDate:'2026-09-01',endDate:'2027-06-15'};
const parse=raw=>parseIcal(raw,window);
const holiday=wrap(event('UID:thanksgiving\r\nDTSTART;VALUE=DATE:20261125\r\nDTEND;VALUE=DATE:20261130\r\nSUMMARY:Thanksgiving break'));
test('multi-day all-day events retain exclusive end date',()=>{const p=parse(holiday);assert.equal(p.warnings.length,0);assert.deepEqual([p.events[0].start,p.events[0].end],['2026-11-25','2026-11-30']);});
test('folded descriptions, escaped delimiters and HTML become safe text',()=>{const p=parse(wrap(event('DTSTART;VALUE=DATE:20260908\r\nSUMMARY:Lunch\r\nDESCRIPTION:Chicken\\, rice\\nRoasted veget\r\n ables\\n&lt;Fresh&gt; &amp; fruit')));assert.match(p.events[0].description,/Chicken, rice\nRoasted vegetables\n<Fresh> & fruit/);});
test('weekly recurrence respects count and EXDATE',()=>{const p=parse(wrap(event('UID:r\r\nDTSTART;VALUE=DATE:20260908\r\nSUMMARY:Recurring\r\nRRULE:FREQ=WEEKLY;COUNT=4;BYDAY=TU\r\nEXDATE;VALUE=DATE:20260915')));assert.deepEqual(p.events.map(e=>e.start),['2026-09-08','2026-09-22','2026-09-29']);});
test('monthly ordinal BYDAY and yearly BYMONTH recurrence',()=>{const p=parse(wrap(event('DTSTART;VALUE=DATE:20260907\r\nSUMMARY:First Monday\r\nRRULE:FREQ=MONTHLY;COUNT=3;BYDAY=1MO')));assert.deepEqual(p.events.map(e=>e.start),['2026-09-07','2026-10-05','2026-11-02']);});
test('RECURRENCE-ID moves one occurrence and cancellations omit another',()=>{const p=parse(wrap([event('UID:r\r\nDTSTART;VALUE=DATE:20260908\r\nSUMMARY:Original\r\nRRULE:FREQ=WEEKLY;COUNT=3'),event('UID:r\r\nRECURRENCE-ID;VALUE=DATE:20260915\r\nDTSTART;VALUE=DATE:20260916\r\nSUMMARY:Moved'),event('UID:r\r\nRECURRENCE-ID;VALUE=DATE:20260922\r\nDTSTART;VALUE=DATE:20260922\r\nSTATUS:CANCELLED')].join('\r\n')));assert.deepEqual(p.events.map(e=>e.start),['2026-09-08','2026-09-16']);assert.equal(p.events[1].title,'Moved');});
test('unsupported RRULE and timed recurrence are warnings, not fabricated single occurrences',()=>{for(const line of ['DTSTART;VALUE=DATE:20260908\r\nRRULE:FREQ=MONTHLY;BYSETPOS=1','DTSTART;TZID=America/New_York:20260908T090000\r\nRRULE:FREQ=WEEKLY']){const p=parse(wrap(event(line+'\r\nSUMMARY:Unsupported')));assert.equal(p.events.length,0);assert.equal(p.warnings.length,1);}});
test('timezone-aware timed event converts to New York calendar date',()=>{const p=parse(wrap(event('DTSTART:20260909T020000Z\r\nDTEND:20260909T030000Z\r\nSUMMARY:Evening')));assert.equal(p.events[0].start,'2026-09-08');});
test('nested alarms do not replace event description or title',()=>{const p=parse(wrap(event('DTSTART;VALUE=DATE:20260908\r\nSUMMARY:School\r\nBEGIN:VALARM\r\nDESCRIPTION:Alarm\r\nEND:VALARM\r\nDESCRIPTION:Real description')));assert.equal(p.events[0].description,'Real description');});
test('malformed or oversized iCalendar is rejected',()=>{assert.throws(()=>parse('Not ICS'),e=>e.status===400);assert.throws(()=>parse('x'.repeat(2100000)),e=>e.status===413);});

test('live school iCal sync identifies likely holidays and special schedules without ordinary-event noise',()=>{
 assert.equal(schoolCalendarSignal({title:'Yom Kippur - No School'}),'closure');
 assert.equal(schoolCalendarSignal({title:'Thanksgiving Vacation'}),'closure');
 assert.equal(schoolCalendarSignal({title:'Early Dismissal'}),'special');
 assert.equal(schoolCalendarSignal({title:'Two Hour Delayed Opening'}),'special');
 assert.equal(schoolCalendarSignal({title:'Gr. 11 Class Coffee'}),null);
 const db=openDatabase(':memory:');try{db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(defaultConfig(2026)));const raw=wrap([event('UID:h\r\nDTSTART;VALUE=DATE:20260921\r\nSUMMARY:Yom Kippur - No School'),event('UID:c\r\nDTSTART;VALUE=DATE:20260923\r\nSUMMARY:Gr. 12 Class Coffee'),event('UID:e\r\nDTSTART;VALUE=DATE:20261124\r\nSUMMARY:Early Dismissal')].join('\r\n'));const r=importFeed(db,'school',raw,'https://school.example/calendar.ics',{significantOnly:true});assert.equal(r.count,2);assert.deepEqual(db.prepare('SELECT title FROM feed_candidates ORDER BY start_date').all().map(x=>x.title),['Yom Kippur - No School','Early Dismissal']);assert.equal(db.prepare('SELECT COUNT(*) n FROM exceptions').get().n,0);}finally{db.close();}
});
test('school imports are review-only, idempotent, and changed events return to review',()=>{const db=openDatabase(':memory:');try{db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(defaultConfig(2026)));const r=importFeed(db,'school',holiday);assert.equal(r.reviewRequired,true);assert.deepEqual(getExceptions(db),{});importFeed(db,'school',holiday);assert.equal(db.prepare('SELECT COUNT(*) n FROM feed_candidates').get().n,1);db.exec("UPDATE feed_candidates SET status='approved'");importFeed(db,'school',holiday);assert.equal(db.prepare('SELECT status FROM feed_candidates').get().status,'approved');importFeed(db,'school',holiday.replace('Thanksgiving break','Updated break'));assert.equal(db.prepare('SELECT status FROM feed_candidates').get().status,'pending');}finally{db.close();}});
test('lunch import publishes North menu but failed or empty import preserves good data',()=>{const db=openDatabase(':memory:');try{db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(defaultConfig(2026)));importFeed(db,'lunch',wrap(event('DTSTART;VALUE=DATE:20260908\r\nSUMMARY:Lunch\r\nDESCRIPTION:Lunch\\nPasta\\nSalad')),'upload',{now:'2026-09-08T12:00:00Z'});const row=db.prepare('SELECT school,items FROM lunch').get();assert.equal(row.school,'north');assert.deepEqual(JSON.parse(row.items),['Pasta','Salad']);assert.throws(()=>importFeed(db,'lunch',wrap('')),e=>e.status===422);assert.throws(()=>importFeed(db,'lunch',wrap(event('DTSTART;VALUE=DATE:20260909\r\nSUMMARY:Lunch\r\nDESCRIPTION:Lunch'))),e=>e.status===422);assert.equal(db.prepare('SELECT COUNT(*) n FROM lunch').get().n,1);}finally{db.close();}});
test('subsequent North lunch imports retain past and same-day menus when they roll off the feed',()=>{
 const db=openDatabase(':memory:');
 try{
  db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(defaultConfig(2026)));
  importFeed(db,'lunch',wrap([
   event('DTSTART;VALUE=DATE:20260908\r\nSUMMARY:Lunch\r\nDESCRIPTION:Pasta\\nSalad'),
   event('DTSTART;VALUE=DATE:20260909\r\nSUMMARY:Lunch\r\nDESCRIPTION:Roast Chicken'),
   event('DTSTART;VALUE=DATE:20260910\r\nSUMMARY:Lunch\r\nDESCRIPTION:Tacos'),
   event('DTSTART;VALUE=DATE:20260911\r\nSUMMARY:Lunch\r\nDESCRIPTION:Canceled Future Meal')
  ].join('\r\n')),'https://north.example/lunch.ics',{now:'2026-09-08T14:00:00Z'});
  importFeed(db,'lunch',wrap([
   event('DTSTART;VALUE=DATE:20260910\r\nSUMMARY:Lunch\r\nDESCRIPTION:Fish Tacos'),
   event('DTSTART;VALUE=DATE:20260914\r\nSUMMARY:Lunch\r\nDESCRIPTION:Burgers')
  ].join('\r\n')),'https://north.example/lunch.ics',{now:'2026-09-09T19:00:00Z'});
  const rows=db.prepare("SELECT date,items FROM lunch WHERE school='north' ORDER BY date").all().map(r=>[r.date,JSON.parse(r.items)]);
  assert.deepEqual(rows,[
   ['2026-09-08',['Pasta','Salad']],
   ['2026-09-09',['Roast Chicken']],
   ['2026-09-10',['Fish Tacos']],
   ['2026-09-14',['Burgers']]
  ]);
 }finally{db.close();}
});
test('uploading a North history-only ICS backfill preserves upcoming menus',()=>{
 const db=openDatabase(':memory:');
 try{
  db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(defaultConfig(2026)));
  importFeed(db,'lunch',wrap([
   event('DTSTART;VALUE=DATE:20260914\r\nSUMMARY:Lunch\r\nDESCRIPTION:Upcoming Pasta'),
   event('DTSTART;VALUE=DATE:20260915\r\nSUMMARY:Lunch\r\nDESCRIPTION:Upcoming Tacos')
  ].join('\r\n')),'https://north.example/lunch.ics',{now:'2026-09-11T14:00:00Z'});
  importFeed(db,'lunch',wrap(event('DTSTART;VALUE=DATE:20260908\r\nSUMMARY:Lunch\r\nDESCRIPTION:Archived Salmon')),'upload',{now:'2026-09-11T15:00:00Z'});
  const rows=db.prepare("SELECT date,items FROM lunch WHERE school='north' ORDER BY date").all().map(r=>[r.date,JSON.parse(r.items)]);
  assert.deepEqual(rows,[
   ['2026-09-08',['Archived Salmon']],
   ['2026-09-14',['Upcoming Pasta']],
   ['2026-09-15',['Upcoming Tacos']]
  ]);
 }finally{db.close();}
});
test('feed address filter rejects local, loopback, metadata and private networks',()=>{for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','172.16.0.1','192.168.1.1','100.64.0.1','::1','fd00::1','::ffff:127.0.0.1'])assert.equal(publicAddress(ip),false,ip);assert.equal(publicAddress('8.8.8.8'),true);assert.equal(publicAddress('2606:4700:4700::1111'),true);});
test('export emits UTC events, custom class labels, escaped text and UTF-8 bounded lines',()=>{const output=scheduleIcal({start:'2026-09-14',end:'2026-09-14',config:defaultConfig(2026),exceptions:{},settings:{blockNames:{A:'English, literature; '+ 'é'.repeat(80)},rooms:{A:'Room 5'}}});assert.match(output,/DTSTART:20260914T121000Z/);assert.match(output,/SUMMARY:English\\, literature\\;/);assert.match(output,/LOCATION:Room 5/);assert.doesNotMatch(output,/UNVERIFIED SCHEDULE/);assert.ok(output.split('\r\n').every(s=>Buffer.byteLength(s)<=75));assert.equal((output.match(/BEGIN:VEVENT/g)||[]).length,8);});
test('export respects closures and caps requested window',()=>{assert.ok(!scheduleIcal({start:'2026-09-08',end:'2026-09-08',config:defaultConfig(2026),exceptions:{'2026-09-08':{kind:'closed'}}}).includes('BEGIN:VEVENT'));assert.throws(()=>scheduleIcal({start:'2026-09-08',end:'2027-06-01',config:defaultConfig(2026),exceptions:{}}),e=>e.status===400);});
test('bundled year-calendar dates remain review-only before the supplied planner is seeded',async()=>{const{seedReferenceCalendar}=await import('../server/seed-calendar.mjs');const db=openDatabase(':memory:');try{db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(defaultConfig(2026)));seedReferenceCalendar(db);seedReferenceCalendar(db);assert.equal(db.prepare('SELECT COUNT(*) n FROM feed_candidates').get().n,9);assert.equal(db.prepare('SELECT COUNT(*) n FROM exceptions').get().n,0);const data=JSON.parse(db.prepare("SELECT value FROM settings WHERE key='school'").get().value);assert.equal(data.startDate,'2026-09-08');assert.equal(data.verified,true);assert.equal(db.prepare("SELECT start_date FROM feed_candidates WHERE title='Thanksgiving vacation'").get().start_date,'2026-11-25');assert.equal(db.prepare('SELECT COUNT(*) n FROM announcements').get().n,2);}finally{db.close();}});

test('a closure overrides conflicting meals in either order and clears an existing menu',t=>{
 const db=openDatabase(':memory:');
 t.after(()=>db.close());
 db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(defaultConfig(2026)));
 const meal=event('DTSTART;VALUE=DATE:20260910\r\nSUMMARY:Lunch\r\nDESCRIPTION:Chicken and rice');
 const closed=event('DTSTART;VALUE=DATE:20260910\r\nSUMMARY:Lunch\r\nDESCRIPTION:School closed');
 const menu=db.prepare("SELECT items FROM lunch WHERE school='north' AND date='2026-09-10'");
 for(const now of ['2026-09-08T14:00:00Z','2026-09-10T14:00:00Z']){
  const summaries=[closed,closed.replace('SUMMARY:Lunch','SUMMARY:School closed').replace('DESCRIPTION:School closed','DESCRIPTION:Weather closure'),closed.replace('DESCRIPTION:','DESCRIPTION:❄️ ')];
  for(const entries of summaries.flatMap(item=>[[item,meal],[meal,item]])){
   importFeed(db,'lunch',wrap(meal),'upload',{now});
   assert.ok(menu.get());
   importFeed(db,'lunch',wrap(entries.join('\r\n')),'upload',{now});
   assert.equal(menu.get(),undefined);
  }
 }
});

test('moved recurrences use their own dates even across import boundaries',()=>{
 const raw=wrap([
  event('UID:r\r\nDTSTART;VALUE=DATE:20260908\r\nRRULE:FREQ=WEEKLY;COUNT=3'),
  event('UID:r\r\nRECURRENCE-ID;VALUE=DATE:20260915\r\nDTSTART;VALUE=DATE:20260916\r\nDTEND;VALUE=DATE:20260919'),
  event('UID:r\r\nRECURRENCE-ID;VALUE=DATE:20260922\r\nDTSTART:20260917T170000Z\r\nDTEND:20260917T180000Z'),
 ].join('\r\n'));
 for(const range of [window,{startDate:'2026-09-17',endDate:'2026-09-17'}]){
  const {events,warnings}=parseIcal(raw,range);
  assert.deepEqual(warnings,[]);
  assert.deepEqual(events.map(e=>[e.start,e.end,e.allDay]),[
   ...(range===window?[['2026-09-08','2026-09-09',true]]:[]),
   ['2026-09-16','2026-09-19',true],
   ['2026-09-17','2026-09-18',false],
  ]);
 }
 assert.deepEqual(parseIcal(raw,{startDate:'2026-09-15',endDate:'2026-09-15'}).events,[]);
});

test('yearly BYMONTHDAY expands across months unless BYMONTH limits it',()=>{
 const dates=rule=>parse(wrap(event('DTSTART;VALUE=DATE:20260908\r\nRRULE:FREQ=YEARLY;COUNT=3'+rule))).events.map(e=>e.start);
 assert.deepEqual(dates(';BYMONTHDAY=8'),['2026-09-08','2026-10-08','2026-11-08']);
 assert.deepEqual(dates(';BYMONTHDAY=8;BYMONTH=9,11'),['2026-09-08','2026-11-08']);
 assert.deepEqual(dates(''),['2026-09-08']);
});
