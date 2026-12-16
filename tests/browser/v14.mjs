import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const require=createRequire(import.meta.url);
const {chromium}=require('playwright');
const origin=process.env.TEST_ORIGIN||'http://localhost:3000';
const executablePath=process.env.CHROMIUM||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const output=new URL('../../test-results/',import.meta.url);
await mkdir(output,{recursive:true});

const browser=await chromium.launch({headless:true,executablePath,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1440,height:980}});
const errors=[];
page.on('pageerror',error=>errors.push(String(error)));

async function request(path,options={}){
 return page.evaluate(async({path,options})=>{
  const response=await fetch(path,options),text=await response.text();let body;try{body=JSON.parse(text);}catch{throw new Error(`${path} returned ${response.status} ${response.headers.get('content-type')}: ${text.slice(0,80)}`);}
  if(!response.ok)throw new Error(body.error||`HTTP ${response.status}`);
  return body;
 },{path,options});
}

try{
 await page.goto(origin,{waitUntil:'domcontentloaded'});
 await page.waitForSelector('[data-action="demo"], .hero');
 if(await page.locator('[data-action="demo"]').count())await page.locator('[data-action="demo"]').click();
 try{await page.waitForSelector('.hero',{timeout:7000});}catch(error){console.error(JSON.stringify({errors,body:(await page.locator('body').innerText()).slice(0,1200)},null,2));throw error;}
 const bootstrap=await request('/api/bootstrap'),course=bootstrap.courses[0],wasEnabled=course.chatEnabled;
 const mutation={method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':bootstrap.csrf},body:JSON.stringify({enabled:true})};
 await request('/api/admin/course-chats/'+encodeURIComponent(course.id),mutation);
 await page.reload({waitUntil:'networkidle'});

 assert.equal(await page.locator('nav[aria-label$="navigation"] [data-tab="chat"], nav[aria-label$="navigation"] [data-tab="clubs"]').count(),0);
 await page.locator('[data-action="profile-menu"]').click();
 await page.locator('[data-tab="help"]:visible').click();
 await page.getByRole('heading',{name:'Deprecated features'}).waitFor();
 await page.getByRole('button',{name:'Clubs',exact:true}).click();
 await page.getByText('Clubs are deprecated.',{exact:false}).waitFor();
 await page.waitForSelector('.club-grid .club-card');
 await page.goBack();
 await page.getByRole('button',{name:'Class chat',exact:true}).click();
 await page.getByText('Class chat is deprecated.',{exact:false}).waitFor();
 await page.waitForSelector('.chat-workspace');
 const message='Browser check '+Date.now();
 await page.locator('#chat-message').fill(message);
 await page.locator('#chat-message').press('Enter');
 await page.getByText(message,{exact:true}).waitFor();
 await page.screenshot({path:fileURLToPath(new URL('chat-desktop.png',output)),fullPage:true});
 assert.equal(await page.locator('.chat-panel').count(),1);

 await page.setViewportSize({width:320,height:852});
 await page.waitForTimeout(100);
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await page.screenshot({path:fileURLToPath(new URL('chat-mobile.png',output)),fullPage:false});

 await page.locator('[data-tab="today"]:visible').first().click();
 await page.locator('[data-action="toggle-lunch-order"]').click();
 await page.locator('[data-action="set-lunch-order"][data-order="eat_then_meet"]').click();
 await page.waitForFunction(()=>document.querySelector('[data-action="set-lunch-order"][data-order="eat_then_meet"]')?.classList.contains('active'));
 const updated=await request('/api/bootstrap'),date=Object.keys(updated.settings.lunchOrderDays).find(day=>updated.settings.lunchOrderDays[day]==='eat_then_meet');
 assert.ok(date,'Eat then meet date was not persisted');
 await page.screenshot({path:fileURLToPath(new URL('lunch-order.png',output)),fullPage:false});

 const chat=await request('/api/courses/'+encodeURIComponent(course.id)+'/chat'),posted=chat.messages.find(item=>item.body===message);
 assert.ok(posted,'Posted message was not returned by the chat API');
 await request('/api/admin/course-chat-messages/'+encodeURIComponent(posted.id),{method:'DELETE',headers:{'X-CSRF-Token':updated.csrf}});
 await page.locator('[data-action="set-lunch-order"][data-order=""]').click();
 if(!wasEnabled)await request('/api/admin/course-chats/'+encodeURIComponent(course.id),{...mutation,body:JSON.stringify({enabled:false})});
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({chatSend:true,lunchOrder:true,mobileWidth:320,errors},null,2));
}finally{
 await browser.close();
}
