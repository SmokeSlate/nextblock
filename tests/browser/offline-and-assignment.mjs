import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

const require=createRequire(import.meta.url),{chromium}=require('playwright');
const origin=process.env.TEST_ORIGIN||'http://localhost:3000',executablePath=process.env.CHROMIUM||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',out=path.resolve('test-results');
const browser=await chromium.launch({headless:true,executablePath,args:['--no-sandbox']}),context=await browser.newContext(),page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
 await page.goto(origin);const status=await page.evaluate(()=>fetch('/api/demo',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(response=>response.status));if(status!==200)throw new Error(`Demo sign-in failed with ${status}`);
 await page.setViewportSize({width:1440,height:980});
 let resumeNotifications;
 const pending=new Promise(resolve=>resumeNotifications=resolve);
 await page.route('**/api/notifications',async route=>{await pending;await route.continue();},{times:1});
 await page.reload();
 try {await page.locator('.date-strip').waitFor({timeout:4000});}
 finally {resumeNotifications();}
 await page.locator('.daybook').waitFor();
 const summary=page.locator('.day-summary');
 if(!(await summary.innerText()).includes('Ends at 2:40 PM'))throw new Error('Day view must show the actual dismissal time.');
 const upcoming=page.locator('.upcoming-work');
 if(!(await upcoming.innerText()).includes('Functions practice set'))throw new Error('The work preview must include upcoming assignments.');
 await upcoming.locator('.work-date').first().click();
 await page.locator('.week-day.selected[data-date="2026-09-10"]').waitFor();
 await page.locator('.next-day [data-open-day]').click();
 if(!(await summary.innerText()).includes('Ends at 12:00 PM'))throw new Error('The next school day must honor the early dismissal.');
 await page.locator('.week-day[data-date="2026-09-12"]').click();
 await page.locator('.open-next[data-date="2026-09-14"]').waitFor();
 if(await page.locator('.lunch-period,.day-lunch').count())throw new Error('Weekend previews must not offer lunch changes for a closed day.');
 await page.locator('.week-ahead [data-date="2026-09-14"]').click();
 await page.locator('.week-day.selected[data-date="2026-09-14"]').waitFor();
 await page.locator('[data-action="jump-today"]').click();
 const selectedDate='Thursday, December 3';
 for(const density of ['compact','comfortable']){
  await page.getByRole('button',{name:'Open account menu'}).click();
  await page.locator('.account-menu [data-tab="settings"]').click();
  await page.getByLabel('Display density').selectOption(density);
  await page.getByRole('button',{name:'Save profile'}).click();
  await page.waitForFunction(value=>document.documentElement.dataset.density===value,density);
  await page.locator('[data-tab="today"]:visible').first().click();

  const compact=density==='compact',heading=page.locator('main .page-heading h1');
  if(!compact){
   for(const name of ['Add task','Today','Choose a date']){
    await page.locator('main .heading-actions').getByRole('button',{name,exact:true}).waitFor();
   }
   await page.locator('main .date-strip .week-day').first().waitFor();
   await page.locator('.daily-section .section-head .schedule-view').waitFor();
  }
  for(const width of [1920,1440,1280,1150,1024,393,320]){
   await page.setViewportSize({width,height:980});
   if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw new Error(`${density} schedule overflow at ${width}px`);
   if(width>=1150){
    const bounds=await page.locator('.dashboard').boundingBox();
    if(!bounds||bounds.width<Math.min(width,1600)-96)throw new Error(`${density} dashboard leaves excessive margins at ${width}px`);
    const [schedule,work,campus]=await Promise.all(['.primary-col','.day-work','.campus-column'].map(selector=>page.locator(selector).boundingBox()));
    if(schedule.width>bounds.width/2||work.x<schedule.x+schedule.width-1||campus.x<work.x+work.width-1||Math.abs(work.y-campus.y)>1)
     throw new Error(`${density} desktop must show three distinct columns at ${width}px`);
    if(await page.locator('.dashboard .period-time>span:last-child').first().evaluate(el=>el.getBoundingClientRect().width<10))throw new Error('Desktop schedule must show the end time.');
   }
  }
  await page.setViewportSize({width:1440,height:980});
  await page.locator('[data-action="date-picker"]').click();
  await page.locator('#chosen-date').fill('2026-12-03');
  await page.locator('#date-form [type="submit"]').click();
  const pinnedDate=page.locator(compact?'.schedule-date-button':'.day-heading h1');
  if(await pinnedDate.innerText()!==(compact?'Thu, Dec 3':selectedDate))throw new Error(`${density} header did not follow the selected date.`);
  if(await page.locator('[data-action=share-day]').count())throw new Error('Day sharing is retired.');
  await page.evaluate(()=>window.scrollTo(0,500));
  const stickyHeader=page.locator(compact?'.schedule-controls':'.topbar');
  if(await stickyHeader.evaluate(el=>el.getBoundingClientRect().top>100))throw new Error(`${density} header must stay visible while scrolling.`);
  await page.getByRole('button',{name:'Week',exact:true}).click();
  await page.locator('.planner-slot').first().waitFor();
  await page.locator('.planner-layout .day-work').waitFor();
  if(await page.locator('.week-column:visible').count()!==5)throw new Error('Week view should fit five school days.');
  for(const width of [1440,1024,950,768,393,320,370,1440]){
   await page.setViewportSize({width,height:980});
   await page.waitForFunction(expected=>{
    const grid=document.querySelector('.week-overview');
    const left=grid.querySelector('.week-times').getBoundingClientRect().right;
    const right=grid.getBoundingClientRect().right;
    const visible=[...grid.querySelectorAll('.week-column:not([hidden])')].filter(column=>{
     const rect=column.getBoundingClientRect();
     return rect.left>=left-1&&rect.right<=right+1;
    });
    return right<=innerWidth+1&&visible.length===expected&&visible.some(column=>column.matches('.selected'));
   },width<=760?3:5,{timeout:2500}).catch(error=>{throw new Error(`${density} week layout failed at ${width}px`,{cause:error});});
  }
  await page.getByRole('button',{name:'Show weekends'}).click();
  if(await page.locator('.week-column:visible').count()!==7)throw new Error('Weekends must be accessible.');
  await page.getByRole('button',{name:'Hide weekends'}).click();
  await page.locator('.week-column.selected h2 [data-open-day]').click();
  if(await page.locator('[data-mode="day"]').getAttribute('aria-pressed')!=='true')throw new Error('Opening a date in Week must return to Day view.');
  await page.click('[data-mode="month"]');
  if(await page.locator('.calendar-day').count()!==42)throw new Error('Month view must render the complete calendar grid.');
  const monthTitle=compact?pinnedDate:heading;
  await page.getByRole('button',{name:'Previous month',exact:true}).click();
  if(await monthTitle.innerText()!=='November 2026')throw new Error('Previous month must update the month heading.');
  await page.getByRole('button',{name:'Next month',exact:true}).click();
  if(await monthTitle.innerText()!=='December 2026')throw new Error('Next month must restore the original month.');
  await page.locator('[data-action="date-picker"]').click();
  await page.locator('#chosen-date').fill('2026-12-03');
  await page.locator('#date-form [type="submit"]').click();
  if(await page.locator('[data-mode="day"]').getAttribute('aria-pressed')!=='true')throw new Error('Choosing a date from Month must open Day.');
 }
 await page.locator('[data-tab="lunch"]:visible').first().click();
 if(await page.locator('.page-heading p').innerText()!==selectedDate)throw new Error('The lunch header did not follow the selected date.');
 await page.locator('[data-action="jump-today"]').click();
 if(await page.locator('.page-heading p').innerText()!=='Tuesday, September 8')throw new Error('The header did not return to the current school date.');
 await page.goto(origin+'/#planner');await page.reload();await page.locator('.assignment-row').first().waitFor();await mkdir(out,{recursive:true});
 await page.locator('[data-action="assignment"]').first().click();
 await page.locator('#modal[open]').waitFor();
 await page.keyboard.press('Escape');
 await page.locator('[data-action="profile-menu"]').click();
 await page.locator('.account-menu [data-tab="settings"]').click();
 await page.locator('#full-assignment-page').check();
 await page.getByText('Assignment view saved.').waitFor();
 await page.locator('[data-tab="planner"]:visible').first().click();
 await page.locator('[data-action="assignment"]').first().click();await page.locator('.assignment-detail-layout').waitFor();
 await page.reload();await page.locator('.assignment-detail-layout').waitFor();
 for(const [name,width,height] of [['desktop',1440,1050],['mobile',393,852],['narrow',320,852]]){await page.setViewportSize({width,height});if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw new Error(`Assignment detail overflow at ${width}px`);await page.screenshot({path:path.join(out,`assignment-detail-${name}.png`),fullPage:true});}
 const detail=await page.locator('.assignment-detail-layout').innerText();if(!detail.includes('Instructions')||!/your work/i.test(detail)||!/(Google Classroom|Canvas)/.test(detail))throw new Error('Assignment detail is missing its core sections.');
 await page.locator('[data-action="assignment-back"]').click();
 await page.locator('[data-action="new-task"]').click();
 await page.locator('#task-title').fill('Pack hiking shoes');
 await page.locator('#task-notes').fill('Check the side pocket');
 await page.locator('#task-due').fill('2026-09-08');
 await page.locator('#task-notify').check();
 await page.locator('#task-form [type="submit"]').click();
 const reminder=page.locator('.reminder-row').filter({hasText:'Pack hiking shoes'});
 await reminder.getByText('Check the side pocket').waitFor();
 await page.keyboard.press('Control+k');
 await page.locator('#universal-search').fill('side pocket');
 await page.keyboard.press('ArrowDown');
 await page.keyboard.press('Enter');
 await page.locator('#task-form #task-title').waitFor();
 if(await page.locator('#task-title').inputValue()!=='Pack hiking shoes')throw new Error('Search opened the wrong reminder');
 await page.keyboard.press('Escape');
 await reminder.getByRole('button',{name:'Complete Pack hiking shoes',exact:true}).click();
 await reminder.getByRole('button',{name:'Reopen Pack hiking shoes',exact:true}).waitFor();
 await reminder.getByRole('button',{name:'Delete Pack hiking shoes',exact:true}).click();
 await page.getByRole('button',{name:'Delete reminder',exact:true}).click();
 await reminder.waitFor({state:'detached'});
 await page.locator('[data-action="profile-menu"]').click();
 await page.locator('.account-menu [data-tab="settings"]').click();
 await page.locator('[data-tab="admin"]:visible').first().click();
 await page.locator('[data-admin-tab="analytics"]').click();
 await page.getByRole('table',{name:'Daily usage'}).waitFor();
 await page.locator('[data-action="profile-menu"]').click();
 await page.locator('.account-menu [data-tab="settings"]').click();
 await page.locator('#offline-schedule').check();
 await page.getByText('Your schedule, assignments, and lunch can be viewed offline on this device.').waitFor();
 await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await page.getByText('You’re offline').waitFor();
 await page.locator('[data-tab="planner"]:visible').first().click();await page.locator('.assignment-row').first().waitFor();if(await page.locator('.assignment-row').count()===0)throw new Error('Assignments were not restored offline.');
 await page.locator('[data-action="assignment"]').first().click();await page.getByText(/Reconnect to open/).waitFor();
 await page.locator('[data-tab="lunch"]:visible').first().click();await page.locator('.dining-card').first().waitFor();if(await page.locator('.dining-card .dining-list').count()===0)throw new Error('Lunch menu items were not restored offline.');
 await page.locator('[data-tab="today"]:visible').first().click();await page.locator('.hero').waitFor();if(await page.locator('.date-strip').count()!==1)throw new Error('Schedule controls were not restored offline.');await page.screenshot({path:path.join(out,'offline-schedule.png'),fullPage:true});
 if(errors.length)throw new Error(`Browser errors: ${errors.join('; ')}`);
 console.log(JSON.stringify({ok:true,assignmentDetail:true,reminders:true,search:true,analytics:true,offlineAssignments:true,offlineLunch:true,offlineSchedule:true,viewports:[1440,393,320]}));
}finally{await context.setOffline(false);await browser.close();}
