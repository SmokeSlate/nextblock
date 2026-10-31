import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

const require=createRequire(import.meta.url),{chromium}=require('playwright');
const origin=process.env.TEST_ORIGIN||'http://localhost:3000',executablePath=process.env.CHROMIUM||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',out=path.resolve('test-results');
const browser=await chromium.launch({headless:true,executablePath,args:['--no-sandbox']}),context=await browser.newContext(),page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
await page.addInitScript(()=>{
 const nativeFetch=window.fetch.bind(window);
 window.fetch=async(...args)=>{const response=await nativeFetch(...args),url=new URL(String(args[0] instanceof Request?args[0].url:args[0]),location.href);if(url.pathname!=='/api/bootstrap'||!response.ok)return response;const body=await response.clone().json();body.beta=true;return new Response(JSON.stringify(body),{status:response.status,headers:response.headers});};
});
try{
 await page.goto(origin);const status=await page.evaluate(()=>fetch('/api/demo',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(response=>response.status));if(status!==200)throw new Error(`Demo sign-in failed with ${status}`);
 await page.goto(origin+'/#planner');await page.locator('.assignment-row').first().waitFor();await mkdir(out,{recursive:true});
 await page.locator('[data-action="assignment"]').first().click();await page.locator('.assignment-detail-layout').waitFor();
 for(const [name,width,height] of [['desktop',1440,1050],['mobile',393,852],['narrow',320,852]]){await page.setViewportSize({width,height});if(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1))throw new Error(`Assignment detail overflow at ${width}px`);await page.screenshot({path:path.join(out,`assignment-detail-${name}.png`),fullPage:true});}
 const detail=await page.locator('.assignment-detail-layout').innerText();if(!detail.includes('Instructions')||!/your work/i.test(detail)||!/(Google Classroom|Canvas)/.test(detail))throw new Error('Assignment detail is missing its core sections.');
 await page.locator('[data-action="assignment-back"]').click();await page.locator('[data-action="profile-menu"]').click();await page.locator('.account-menu [data-tab="settings"]').click();await page.locator('#offline-schedule').check();await page.getByText('Your schedule, assignments, and lunch can be viewed offline on this device.').waitFor();
 await context.setOffline(true);await page.reload({waitUntil:'domcontentloaded'});await page.getByText('You’re offline').waitFor();
 await page.locator('[data-tab="planner"]:visible').first().click();await page.locator('.assignment-row').first().waitFor();if(await page.locator('.assignment-row').count()===0)throw new Error('Assignments were not restored offline.');
 await page.locator('[data-action="assignment"]').first().click();await page.getByText(/Reconnect to open/).waitFor();
 await page.locator('[data-tab="lunch"]:visible').first().click();await page.locator('.dining-card').first().waitFor();if(await page.locator('.dining-card .dining-list').count()===0)throw new Error('Lunch menu items were not restored offline.');
 await page.locator('[data-tab="today"]:visible').first().click();await page.locator('.hero').waitFor();if(await page.locator('.date-strip').count()!==1)throw new Error('Schedule controls were not restored offline.');await page.screenshot({path:path.join(out,'offline-schedule.png'),fullPage:true});
 if(errors.length)throw new Error(`Browser errors: ${errors.join('; ')}`);
 console.log(JSON.stringify({ok:true,assignmentDetail:true,offlineAssignments:true,offlineLunch:true,offlineSchedule:true,viewports:[1440,393,320]}));
}finally{await context.setOffline(false);await browser.close();}
