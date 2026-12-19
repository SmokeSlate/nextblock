import test from 'node:test';
import assert from 'node:assert/strict';
import {performanceReport} from './performance-report.mjs';

const base={all:0.25,upcoming:1,completed:1};

test('assignment budgets apply even without a base checkout',()=>{
  assert.equal(performanceReport({all:2,upcoming:4,completed:4}).failed,false);
  const report=performanceReport({...base,completed:4.1});
  assert.equal(report.failed,true);
  assert.match(report.markdown,/completed .*Over budget/);
});

test('regression requires both a relative and absolute slowdown',()=>{
  assert.equal(performanceReport({all:0.5,upcoming:1.5,completed:0.2},base).failed,false);
  const report=performanceReport({...base,upcoming:1.6},base);
  assert.equal(report.failed,true);
  assert.match(report.markdown,/upcoming .*\+60\.0% .*Regression/);
  assert.match(report.markdown,/completed .*Pass/);
});
