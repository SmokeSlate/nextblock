import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {schedulePresentation} from '../public/core/schedule-presentation.js';

const source=readFileSync(new URL('../public/account-app.js',import.meta.url),'utf8');
const helpers=source.slice(source.indexOf('const visibleCourses='),source.indexOf('const disabled='));

test('offline schedule builds one block index per bootstrap and refreshes names and rooms',()=>{
 let builds=0;
 const render=new Function('schedulePresentation',`
  let data;
  ${helpers}
  return snapshot=>{
   data=snapshot;
   return Array.from({length:42},()=>[slotName({block:'A'}),roomFor('A')]);
  };
 `)((...args)=>{builds++;return schedulePresentation(...args);});
 const snapshot=name=>({settings:{courseBlocks:{a:'A',hidden:'A'}},
  courses:[{id:'a',name,room:name+' room'},{id:'hidden',visibility:'hidden',name:'Hidden'}]});
 assert.deepEqual(render(snapshot('Math'))[41],['Math','Math room']);
 assert.deepEqual(render(snapshot('History'))[0],['History','History room']);
 assert.equal(builds,2);
});
