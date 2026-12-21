import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { displayDate } from '../public/core/schedule.js';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
function section(start, end) {
  const offset = source.indexOf(start);
  const limit = source.indexOf(end, offset);
  assert.ok(offset >= 0 && limit > offset);
  return source.slice(offset, limit);
}

test('Upcoming leaves room for future work when earlier deadlines have passed', () => {
  const date = '2026-09-22';
  const work = [
    ...Array.from({length: 4}, (_, i) => ({title: 'Expired', date, dueMinute: 480 + i})),
    {title: 'Late', late: true},
    {title: 'Done', date, done: true},
    {title: 'Right now', date, dueMinute: 600},
    {title: 'Tonight', date, dueMinute: 1200},
    {title: 'Date only', date},
    {title: 'Tomorrow', date: '2026-09-23'},
    {title: 'Fifth', date: '2026-09-24'},
  ];
  const html = runInNewContext(
    section('const activeWork =', 'function daySide') +
    section('function isOverdue', 'function workRows') + 'upcoming()', {
      data: {work, courses: []}, schoolDate: () => date, schoolMinutes: () => 600,
      panel: value => value, button: (label, action) => action + label,
      D: (_, content) => content, esc: String, indexOfCourse: () => -1,
      ...Object.fromEntries(['head','btn','icon','paint','small','due'].map(key => [key, () => ''])),
    });
  assert.equal(html, 'task:6Right nowtask:7Tonighttask:8Date onlytask:9Tomorrow');
});

test('Work redraws when a deadline passes and leaves open dialogs alone', () => {
  const renders = [];
  const date = '2026-09-22';
  let minute = 600;
  let open = false;
  const tick = runInNewContext(section('function isOverdue', 'function workRows') +
    section('function tick()', 'function scheduleTick') + 'tick', {
    data: {updated: new Date(), work: [{date, dueMinute: 600}]},
    workDay: date, workMinute: 599, schoolDate: () => date, schoolMinutes: () => minute,
    loading: false, writePending: false, document: {},
    $: selector => open && selector === 'dialog[open]', page: 'work',
    render: keep => renders.push(keep),
  });
  tick();
  assert.deepEqual(renders, []);
  minute++;
  open = true;
  tick();
  assert.deepEqual(renders, []);
  open = false;
  tick();
  assert.deepEqual(renders, [true]);
});

test('work dates retain the short default and custom heading formats', () => {
  const pretty = runInNewContext(section('const dueDateFormat', 'const dayName') + 'pretty', { displayDate });
  assert.equal(pretty('2026-09-22'), 'Tue, Sep 22');
  assert.equal(pretty('2026-09-22', { weekday: 'long' }), 'Tuesday');
});
