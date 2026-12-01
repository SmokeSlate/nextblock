import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultConfig,daySchedule} from '../public/core/schedule.js';
import {settings as validateSettings} from '../server/validation.mjs';

const lunchBeforeFourthBlock=day=>day.slots.findIndex(slot=>slot.type==='lunch')<day.slots.findIndex(slot=>slot.block===day.blocks[3]);

test('a student lunch-order day overrides grade and operator defaults for only that date',()=>{
 const config=defaultConfig(2026),date='2026-09-14',next='2026-09-15';
 const exceptions={[date]:{date,kind:'special',label:'Operator default',lunchOrder:'meet_then_eat'}};
 const settings={grade:'9',lunchVariant:'variant1',lunchOrderDays:{[date]:'eat_then_meet'}};
 assert.equal(lunchBeforeFourthBlock(daySchedule(date,config,exceptions,settings)),true);
 assert.equal(lunchBeforeFourthBlock(daySchedule(next,config,exceptions,settings)),false);
});

test('personal lunch-order days are validated as a bounded date-to-order map',()=>{
 assert.deepEqual(validateSettings({lunchOrderDays:{'2026-09-14':'eat_then_meet','2026-09-15':'meet_then_eat'}}),{lunchOrderDays:{'2026-09-14':'eat_then_meet','2026-09-15':'meet_then_eat'}});
 assert.throws(()=>validateSettings({lunchOrderDays:{tomorrow:'eat_then_meet'}}),/Invalid personal lunch-order day/);
 assert.throws(()=>validateSettings({lunchOrderDays:{'2026-09-14':'early_lunch'}}),/Invalid personal lunch-order day/);
 assert.throws(()=>validateSettings({lunchOrderDays:Object.fromEntries(Array.from({length:401},(_,index)=>[`2026-${String(Math.floor(index/28)%12+1).padStart(2,'0')}-${String(index%28+1).padStart(2,'0')}-${index}`,'eat_then_meet']))}),/Too many personal lunch-order days/);
});

test('class chat is a first-class page rather than a modal',()=>{
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(source,/id:'chat'.*label:'Chat'/);
 assert.match(source,/function renderChat\(\)/);
 assert.match(source,/class="chat-workspace"/);
 assert.doesNotMatch(source,/function showCourseChat/);
});

test('admin-provided clubs and chats control their navigation entries',()=>{
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(source,/const availableNav=.*navigationAccess/);
 assert.match(source,/const items=availableNav\(\)/);
 assert.match(source,/mobile-nav.*items\.filter\(item=>item\.mobile\)\.map/);
 assert.match(source,/if\(!availableNav\(\)\.some.*tab='today'/);
});

test('personal lunch order expands from the lunch period instead of occupying page chrome',()=>{
 const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(source,/data-action="toggle-lunch-order"/);
 assert.match(source,/class="lunch-order-panel"/);
 assert.match(source,/aria-expanded="\$\{lunchOrderOpen\}"/);
 assert.doesNotMatch(source,/dateStrip\(\)\+lunchOrderPicker/);
});
