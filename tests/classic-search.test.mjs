import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validDate,schoolDate,addDays} from '../public/core/schedule.js';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8');
function section(start,end){
 const i=source.indexOf(start),j=source.indexOf(end,i);
 assert.ok(i>=0&&j>i);
 return source.slice(i,j);
}

// Run the classic account's search functions with just the dialog elements they use.
function searchDialog(lunch=[]){
 const data={user:{},settings:{courseNames:{c:'Biology',hidden:'Private'}},
  courses:[{id:'c',name:'Life sciences'},{id:'hidden',name:'Secret',visibility:'hidden'}],
  assignments:[],tasks:[],announcements:[],exceptions:{},lunch};
 const elements={'#universal-search':{focus(){}},'.search-status':{},'#search-results':{}};
 const ui={querySelector:key=>elements[key]};
 let reads=0;
 const today=()=>{reads++;return schoolDate(new Date('2026-12-19T18:00Z'));};
 const build=new Function('data','ui','today','validDate',`
  const modal={},nav=[],openModal=()=>{},icon=()=>'',h=String,switchTab=()=>{};
  let searchEntries,searchResults,courseSearch;
  ${section('const fmt=','const phoneLayout=')}
  ${section('const dateLong','const nav=')}
  ${section('const visibleCourses=','const courseForBlock=')}
  ${section('function activeNotices','function shiftMonth')}
  ${section('function openSearch','function searchKeydown')}
  return {openSearch,query(value){renderSearchResults(value);return searchResults;},
   get filter(){return courseSearch;}};
 `);
 return {dialog:build(data,ui,today,validDate),reads:()=>reads};
}

test('classic search finds a renamed class under both names and excludes hidden classes',()=>{
 const {dialog}=searchDialog();
 dialog.openSearch();
 assert.deepEqual(dialog.query('biology').map(r=>r.title),['Biology']);
 const [course]=dialog.query('life sciences');
 assert.equal(course.title,'Biology');
 course.open();
 assert.equal(dialog.filter,'Biology');
 for(const term of ['private','secret'])assert.deepEqual(dialog.query(term),[]);
});

test('classic search uses one school date for notices and lunch ordering',()=>{
 const lunch=[-1,2,-2,0,1].map(offset=>({school:'north',date:addDays('2026-12-19',offset),items:['Rice']}));
 const {dialog,reads}=searchDialog(lunch);
 dialog.openSearch();
 assert.deepEqual(dialog.query('rice').map(r=>[r.kind,r.description]),[
  ['Lunch','Saturday, December 19'],['Lunch','Sunday, December 20'],['Lunch','Monday, December 21'],
  ['Past lunch','Friday, December 18'],['Past lunch','Thursday, December 17']]);
 assert.equal(reads(),1);
});

if(process.env.BENCH_CLASSIC){
 const lunch=Array.from({length:730},(_,i)=>({school:'north',date:addDays('2026-01-01',i*193%730),items:['Rice']}));
 const {dialog}=searchDialog(lunch);
 const times=Array.from({length:13},()=>{
  const start=performance.now();
  dialog.openSearch();
  return performance.now()-start;
 }).slice(2).sort((a,b)=>a-b);
 console.log('Median search open, 730 menus, ms',times[5]);
}
