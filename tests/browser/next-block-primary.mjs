import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { openDatabase } from '../../server/db.mjs';
import { hash } from '../../server/security.mjs';
import { seedDemo } from '../../server/demo.mjs';
import { createApp } from '../../server/app.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const db = openDatabase(':memory:');
seedDemo(db);
const origin = 'http://127.0.0.1:3220';
const env = {
  demo:true,  key:randomBytes(32), origin, domains:['example.invalid'],
  admins:[], verifiedStudents:[], canvasReady:false, automation:false,
};
const api = createApp(db,env);
api.listen(3220,'127.0.0.1');
await once(api,'listening');
let browser;
try {
  // Headless Chromium otherwise hides the scrollbars that change menu geometry on desktop.
  browser = await chromium.launch({executablePath:process.env.CHROMIUM,headless:true,ignoreDefaultArgs:['--hide-scrollbars']});
  const context = await browser.newContext();
  const p=await context.newPage();
  const errors=[];
  context.on('page',page => page.on('pageerror',e=>errors.push(e.message)));
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error') console.log(m.text().slice(0,110));});
  const external=[];
  context.on('request',r=>{if(r.url().startsWith('http')&&!r.url().startsWith(origin+'/'))external.push(new URL(r.url()).origin);});
  p.setDefaultTimeout(6000);
  for(const width of [1366,390]){
    await p.setViewportSize({width,height:800});
    await p.emulateMedia({colorScheme:width===390?'dark':'light'});
    for(const path of ['/privacy','/terms']){
      const res=await p.goto(origin+path);
      assert.equal(res.status(),200);
      assert.equal(await p.locator('header [aria-current=page]').getAttribute('href'),path);
      await p.evaluate(()=>document.fonts.ready);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),path+' overflows at '+width);
      assert.ok(await p.evaluate(()=>[...document.querySelectorAll('.contents a')].every(a=>document.getElementById(a.hash.slice(1)))));
      assert.equal(await p.locator('a[href^="/docs"]').count(),0);
      if(process.env.TEST_SHOTS)await p.screenshot({path:process.env.TEST_SHOTS+path+'-'+width+'.png'});
    }
  }
  await p.setViewportSize({width:1280,height:720});
  await p.emulateMedia({colorScheme:'light'});
  const shell=await browser.newPage({userAgent:'WickCentralTauri',colorScheme:'dark'});
  await shell.route('**/api/public/config',r=>r.fulfill({json:{appsScriptReady:true}}));
  await shell.goto(origin+'/');
  await shell.waitForFunction(()=>!!navigator.serviceWorker.controller,null,{timeout:8000});
  assert.deepEqual(await shell.evaluate(()=>caches.keys().then(keys=>keys.filter(k=>k.includes('private')))),[]);
  await shell.getByRole('button',{name:'Connect Google Classroom'}).click();
  const approval=shell.locator('dialog[open]');
  await approval.waitFor({timeout:6000});
  assert.match(await approval.locator('a').getAttribute('href'),/^\/auth\/external\?next=%2Foauth%2Fnative%2Fconnect/);
  if(process.env.TEST_SHOTS)await shell.screenshot({path:process.env.TEST_SHOTS+'/native-login.png',animations:'disabled'});
  await approval.getByText('Cancel').click();
  await approval.waitFor({state:'hidden',timeout:2000});
  await shell.close();
  await p.goto(origin+'/manage#admin');
  await p.getByRole('button',{name:'Sign in to Next Block'}).click();
  await p.click('#demoLogin');
  await p.waitForSelector('.admin-toolbar');
  await p.goto(origin+'/');
  await p.waitForSelector('.dashboard.kit');
  await p.click('[data-action="profile"]');
  const [admin]=await Promise.all([context.waitForEvent('page'),p.click('#profileMenu a[href="/manage#admin"]')]);
  admin.setDefaultTimeout(6000);
  await admin.waitForSelector('.admin-toolbar');
  await admin.setViewportSize({width:1536,height:864});
  await admin.evaluate(()=>document.fonts.ready);
  const adminTabs=admin.locator('.admin-toolbar .tabs');
  const adminPosition=await adminTabs.boundingBox();
  await admin.click('[data-admin-tab="diagnostics"]');
  await admin.getByText('Automatic bug reports',{exact:true}).first().waitFor();
  assert.deepEqual(await adminTabs.boundingBox(),adminPosition,'Admin tabs moved on a short page');
  await admin.click('[data-admin-tab="overview"]');
  await admin.evaluate(()=>window.scrollTo({top:640,behavior:'instant'}));
  const pinned=await adminTabs.boundingBox();
  assert.ok(pinned.y<20,'Admin tabs should stick while scrolling');
  await admin.click('.admin-toolbar [data-admin-tab="diagnostics"]');
  assert.deepEqual(await adminTabs.boundingBox(),pinned,'Pinned admin tabs jumped on a short page');
  await admin.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
  for (const section of ['students']) {
    await admin.click('[data-admin-tab="'+section+'"]');
    await admin.fill('#admin-search','alex');
    await admin.waitForTimeout(300);
    assert.equal(await admin.inputValue('#admin-search'),'alex');
    assert.equal(await admin.locator('#admin-search').count(),1);
    if(section==='students') await admin.waitForSelector('#student-directory-results [data-action="manage-student"]');
  }
  await admin.goto(origin+'/manage?section=developer#settings');
  await admin.waitForSelector('[data-action="new-api-token"]');
  await p.reload();
  await p.waitForSelector('.dashboard.kit');
  await p.setViewportSize({width:1366,height:768});
  await p.evaluate(()=>document.fonts.ready);
  const alerts=()=>p.click('[data-action="notices"]');
  await alerts();
  const post=p.locator('.streamPost');
  assert.equal(await post.count(),2);
  if(process.env.TEST_SHOTS)await p.screenshot({path:process.env.TEST_SHOTS+'/classroom-alerts.png',animations:'disabled'});
  await post.first().getByRole('button',{name:/Dismiss/}).click();
  await p.waitForFunction(()=>document.querySelectorAll('.streamPost').length===1);
  await post.first().getByRole('button',{name:/Dismiss/}).click();
  await post.first().waitFor({state:'detached'});
  await p.click('[data-action="notices:stream"]');
  assert.equal(await post.count(),2);
  assert.equal(await p.locator('.dismissPost').count(),0);
  await p.keyboard.press('Escape');
  await p.reload();
  await p.waitForSelector('.dashboard.kit');
  await alerts();
  assert.equal(await post.count(),0);
  await p.keyboard.press('Escape');
  await p.click('[data-action="go:classes"]');
  await p.locator('.boardcard').filter({hasText:'Honors Chemistry'}).first().click();
  await p.waitForSelector('.classHero');
  assert.equal(new URL(p.url()).hash,'#classes/course/demo-B');
  assert.equal(await p.locator('dialog[open]').count(),0);
  await p.goBack();
  await p.waitForSelector('.boardcard');
  await p.goForward();
  await p.waitForSelector('.classHero');
  await p.reload();
  await p.waitForSelector('#classQuery');
  if(process.env.TEST_SHOTS) await p.screenshot({path:process.env.TEST_SHOTS+'/class-page.png',animations:'disabled'});
  await p.click('[data-action="filter:Done"]');
  assert.equal(await p.locator('.classResults .workItem:not(.done)').count(),0);
  await p.click('[data-action="filter:All"]');
  await p.locator('.classResults .workItem').first().waitFor();
  await p.fill('#classQuery','no matches here');
  await p.getByText('No matching work.').waitFor();
  await p.click('[data-action="classTab:stream"]');
  assert.equal(await post.count(),1);
  await post.getByText(/science lab tomorrow/).waitFor();
  await p.click('.coursePage [data-action="add"]');
  await p.fill('#taskname','Keep this draft');
  const beforeDismissal = await p.waitForSelector('.coursePage .streamView');
  await p.evaluate(() => {
    const channel = new BroadcastChannel('nextblock-account');
    channel.postMessage({type:'dismissPosts',user:'demo-user',ids:[]});
    channel.close();
  });
  await p.waitForFunction(node => !node.isConnected, beforeDismissal);
  assert.equal(await p.inputValue('#taskname'),'Keep this draft');
  await p.keyboard.press('Escape');
  await p.locator('.coursePage [data-action^="day:"]').first().click();
  await p.waitForSelector('.dashboard.kit');
  await p.goBack();
  await p.waitForSelector('.coursePage .streamView');
  await p.click('[data-action="classTab:work"]');
  await p.waitForSelector('[data-action="filter:All"][aria-pressed=true]');
  assert.equal(await p.inputValue('#classQuery'),'no matches here');
  await p.click('.workarea [data-action="go:classes"]');
  await p.waitForSelector('.boardcard');
  await p.setViewportSize({width:390,height:844});
  await p.locator('.boardcard').first().click();
  await p.waitForSelector('dialog[open]');
  await p.keyboard.press('Escape');
  await p.setViewportSize({width:1366,height:768});
  await p.click('.iconrail [data-action="go:day"].square');
  await p.waitForSelector('.dashboard.kit');
  const toolbar=p.locator('.pagehead .switch');
  const dayPosition=await toolbar.boundingBox();
  await p.click('[data-action="go:week"]');
  assert.deepEqual(await toolbar.boundingBox(),dayPosition,'Day and Week controls moved');
  await p.click('[data-action="go:settings"]');
  await p.fill('#accountSettings [name="displayName"]','Next Block test');
  await p.click('#accountSettings button[type=submit]');
  await p.getByText('Account settings saved').waitFor();
  assert.equal(db.prepare("SELECT name FROM users WHERE id='demo-user'").get().name,'Next Block test');
  assert.equal(await p.evaluate(async()=> (await fetch('/api/site/v1/settings',{method:'PATCH',body:'{}'})).status),403);
  // The installed app's saved name must never replace the site's title.
  db.prepare("UPDATE users SET settings=json_set(settings,'$.appName',?) WHERE id='demo-user'").run('My School Day');
  const settingsSections = {
    profile: '#accountSettings',
    appearance: '.themeChoice',
    colors: '[data-pref="blockA"]',
    schedule: '#full-assignment-page',
    classes: '#course-search',
    connections: '#classroom-sync',
    calendar: '#prefs',
    devices: '#pwa-form',
    privacy: '#automatic-bug-reports',
    access: '[data-action="new-api-token"]',
  };
  for (const [width,height] of [[1536,864],[1366,844],[1024,600],[390,844]]) {
    await p.setViewportSize({width,height});
    let anchors;
    for (const [key,selector] of Object.entries(settingsSections)) {
      if (width === 390) await p.selectOption('.settingsSelect select', key);
      else await p.click(`.settingsMenu a[href="#settings/${key}"]`);
      await p.waitForSelector(selector);
      assert.equal(await p.title(),'Next Block',key+' changed the browser title');
      if (key==='devices') assert.equal(await p.inputValue('#pwa-app-name'),'My School Day');
      await p.evaluate(()=>document.fonts.ready);
      if (process.env.TEST_SHOTS) await p.screenshot({path:`${process.env.TEST_SHOTS}/settings-${key}-${width}.png`});
      const overflow = await p.locator('.workarea').evaluate(el => el.scrollWidth-el.clientWidth);
      assert.ok(overflow<=1,`${key} at ${width} overflowed by ${overflow} pixels`);
      if (width>820) {
        const positions=await p.evaluate(()=>{
          const panel=document.querySelector('.settingsContent');
          const main=document.querySelector('.workarea');
          const menu=document.querySelector('.settingsMenu');
          const measure=()=>['.pagehead','.settingsMenu','.settingsContent','.settingsLinks a:last-child'].map(selector=>{
            const {x,y,width,height}=document.querySelector(selector).getBoundingClientRect();
            return [x,y+ (selector.endsWith('last-child') ? menu.scrollTop : 0),width,height];
          });
          const initial=measure();
          panel.scrollTop=panel.scrollHeight;
          const scrolled=measure();
          panel.scrollTop=0;
          return {initial,scrolled,overflow:Math.max(document.documentElement.scrollHeight-innerHeight,
            main.scrollHeight-main.clientHeight,panel.scrollWidth-panel.clientWidth)};
        });
        anchors??=positions.initial;
        assert.deepEqual(positions.initial,anchors,`Settings moved on ${key} at ${width}`);
        assert.deepEqual(positions.scrolled,anchors,`Settings moved while scrolling ${key} at ${width}`);
        assert.ok(positions.overflow<=1,`Extra scrollbar on ${key} at ${width}`);
        if(key==='appearance'){
          const menu=p.locator('.settingsMenu');
          const before=await menu.boundingBox();
          for(let i=0;i<2;i++){
            await p.click('[data-pref="compact"]');
            assert.deepEqual(await menu.boundingBox(),before,'Compact mode shifted the settings menu');
          }
        }
      }
      if (key==='access') {
        await p.click(selector);
        await p.waitForSelector('#api-token-form');
        await p.keyboard.press('Escape');
      }
    }
  }
  assert.equal(context.pages().length,2);
  // A status POST must not cause two Devices tabs to refresh each other.
  const devices=[await context.newPage(),await context.newPage()];
  const checks=[0,0];
  for(const [i,tab] of devices.entries()){
    tab.setDefaultTimeout(8000);
    await tab.addInitScript(()=>{
      PushManager.prototype.getSubscription=async()=>({
        endpoint:'https://push.example/test', unsubscribe:async()=>true
      });
    });
    await tab.route('**/api/notifications',r=>r.fulfill({json:{available:true,deviceCount:1,preferences:{}}}));
    await tab.route('**/api/notifications/device',r=>{
      checks[i]++;
      return r.fulfill({json:{enabled:true}});
    });
    await tab.route('**/api/notifications/subscriptions',r=>r.fulfill({json:{removed:true,deviceCount:0}}));
    await tab.goto(origin+'/#settings/devices');
    await tab.waitForSelector('[data-action="disable-notifications"]');
  }
  await devices[1].waitForTimeout(450);
  assert.deepEqual(checks,[1,1]);
  const recheck=devices[1].waitForRequest('**/api/notifications/device');
  await devices[0].click('[data-action="disable-notifications"]');
  await recheck;
  await devices[1].waitForTimeout(450);
  assert.deepEqual(checks,[1,2]);
  await Promise.all(devices.map(tab=>tab.close()));
  const heading = text => p.locator('.pagehead').getByText(text,{exact:true}).first().waitFor();
  await p.goto(origin+'/#today');
  await p.waitForSelector('.dashboard.kit');
  await p.click('[data-action="shift:7"]');
  await p.waitForSelector('.daybutton.active:not(.today)');
  await p.click('[data-action="go:classes"]');
  await heading('Classes');
  await p.evaluate(()=>location.hash='today');
  await p.waitForSelector('.dashboard.kit');
  await p.waitForSelector('.daybutton.active.today');
  await p.click('[data-action="shift:7"]');
  await p.waitForSelector('.daybutton.active:not(.today)');
  await p.evaluate(()=>location.hash='lunch');
  await heading('Lunch');
  await p.waitForSelector('.daybutton.active.today');
  await p.goto(origin+'/#planner');
  await heading('Work');
  await p.evaluate(()=>location.hash='lunch');
  await heading('Lunch');
  await p.evaluate(()=>location.hash='reminders');
  await heading('Work');
  await p.evaluate(()=>sessionStorage.setItem('nextblock.return',JSON.stringify({path:'/#lunch',expires:Date.now()+60000})));
  await p.goto(origin+'/?login=complete');
  await heading('Lunch');
  await p.evaluate(()=>sessionStorage.setItem('nextblock.return',JSON.stringify({path:'/#settings/connections',expires:Date.now()+60000})));
  await p.goto(origin+'/?login=complete');
  await p.waitForSelector('#classroom-sync');
  assert.equal(new URL(p.url()).hash,'#settings/connections');
  await p.locator('#classroom-sync a[href="#settings/calendar"]').click();
  await p.waitForSelector('#prefs');
  await p.locator('#prefs .calendarOption').first().evaluate(el => {
    if (el.offsetWidth<200 || el.scrollWidth>el.clientWidth+1) throw Error('Calendar label is clipped');
  });
  await p.setViewportSize({width:1366,height:844});
  await p.fill('.settingsSearch input','notifications');
  await p.press('.settingsSearch input','Enter');
  await p.waitForSelector('#pwa-form');
  await p.click('.settingsMenu a[href="#settings/schedule"]');
  await p.waitForSelector('#full-assignment-page');
  const original=await p.isChecked('#full-assignment-page');
  await p.click('#full-assignment-page');
  await p.getByText('Assignment view saved.').waitFor();
  await p.reload();
  await p.waitForSelector('#full-assignment-page');
  assert.equal(await p.isChecked('#full-assignment-page'),!original);
  await p.goto(origin+'/automation.html');
  await p.waitForSelector('#prefs');
  await p.click('#prefs button[type=submit]');
  await p.getByText('Calendar settings saved.').waitFor();
  await p.click('.settingsMenu a[href="#settings/profile"]');
  await p.waitForSelector('#accountSettings');
  await p.click('.settingsMenu a[href="#settings/privacy"]');
  await p.waitForSelector('#offline-schedule');
  await p.evaluate(() => navigator.serviceWorker.ready);
  await p.check('#offline-schedule');
  await p.waitForFunction(async()=> !!await caches.match('/__wickcentral_private_snapshot__'));
  const savedAt=await p.evaluate(async()=> (await (await caches.match('/__wickcentral_private_snapshot__')).json()).savedAt);
  await p.goto(origin+'/');
  await p.waitForSelector('.dashboard.kit');
  await p.waitForFunction(async t=> (await (await caches.match('/__wickcentral_private_snapshot__')).json()).savedAt>t,savedAt,{timeout:8000});
  await p.goto(origin+'/#settings/privacy');
  await p.waitForSelector('#offline-schedule');
  await p.click('.settingsMenu a[href="#settings/profile"]');
  await p.waitForSelector('#accountSettings');
  await p.click('[data-action="go:classes"]');
  // A stalled school request must leave local editors usable. Retrying keeps unsaved changes.
  let releaseBootstrap;
  const gate=new Promise(resolve=>{releaseBootstrap=resolve;});
  await p.route('**/api/bootstrap',async route=>{await gate; await route.abort().catch(()=>{});},{times:1});
  await p.click('[data-action="newClass"]');
  await p.waitForSelector('#blockSettings [name=manualName]');
  assert.equal(await p.locator('.blockSettings summary').count(),0);
  await p.fill('#blockSettings [name=name-A]','English');
  await p.fill('#blockSettings [name=room-A]','A-7');
  await p.fill('#manualRows [name=manualName]','Study studio');
  await p.fill('#manualRows [name=manualRoom]','A-123');
  await p.waitForSelector('[data-retry]',{timeout:16000});
  releaseBootstrap();
  await p.click('[data-retry]');
  await p.waitForSelector('#course-search');
  assert.equal(await p.inputValue('#manualRows [name=manualName]'),'Study studio');
  await p.route('**/api/site/v1/settings',route=>route.abort('failed'),{times:1});
  await p.click('#blockSettings [type=submit]');
  await p.waitForSelector('#blockSettings .error:not(:empty)');
  assert.equal(await p.inputValue('#manualRows [name=manualName]'),'Study studio');
  assert.equal(await p.inputValue('#manualRows [name=manualRoom]'),'A-123');
  assert.equal(await p.inputValue('#blockSettings [name=room-A]'),'A-7');
  // Changing sections during a rejected save must leave the original draft editable.
  const conflict=Promise.withResolvers();
  await p.route('**/api/site/v1/settings',async route=>{
    await conflict.promise;
    await route.fulfill({status:409,json:{error:'Class changed'}});
  },{times:1});
  const saving=p.waitForRequest(req=>req.method()==='PATCH' && req.url().endsWith('/settings'));
  await p.click('#blockSettings [type=submit]');
  await saving;
  await p.click('.settingsMenu a[href="#settings/profile"]');
  await p.waitForURL('**/#settings/profile');
  await p.click('[data-action="go:work"]');
  conflict.resolve();
  await p.locator('#blockSettings .error').filter({hasText:'Copy your edits'}).waitFor();
  assert.equal(new URL(p.url()).hash,'#settings/classes');
  assert.equal(await p.inputValue('#manualRows [name=manualName]'),'Study studio');
  assert.equal(await p.inputValue('#blockSettings [name=room-A]'),'A-7');
  assert.equal(await p.locator('#blockSettings').evaluate(el=>el.inert),false);
  await p.click('#blockSettings [type=submit]');
  await p.getByText('Classes and blocks saved').waitFor();
  let finishRoom;
  const roomGate=new Promise(resolve=>{finishRoom=resolve;});
  await p.route('**/api/site/v1/settings',async route=>{await roomGate;await route.continue();},{times:1});
  await p.fill('#blockSettings [name=room-A]','A-8');
  const roomSave=p.waitForRequest(req=>req.method()==='PATCH' && req.url().endsWith('/settings'));
  await p.click('#blockSettings [type=submit]');
  const roomPatch=(await roomSave).postDataJSON();
  assert.equal(await p.locator('#blockSettings').evaluate(el=>el.inert),true);
  await p.evaluate(()=>{location.hash='settings/profile';});
  finishRoom();
  assert.deepEqual(roomPatch,{rooms:{A:'A-8'}});
  await p.waitForSelector('#accountSettings');
  await p.click('.settingsMenu a[href="#settings/classes"]');
  await p.waitForFunction(()=>document.querySelector('#blockSettings [name=room-A]')?.defaultValue==='A-8');
  db.prepare("UPDATE users SET settings=json_set(settings,'$.rooms.A','A-9') WHERE id='demo-user'").run();
  await p.locator('[data-rename-course="demo-A"]').fill('Creative writing');
  const rename=p.waitForRequest(req=>req.method()==='PATCH' && req.url().endsWith('/settings'));
  await p.click('#blockSettings [type=submit]');
  assert.deepEqual((await rename).postDataJSON(),{courseNames:{'demo-A':'Creative writing'}});
  await p.waitForFunction(()=>document.querySelector('[data-rename-course="demo-A"]')?.defaultValue==='Creative writing');
  assert.equal(await p.inputValue('#blockSettings [name=room-A]'),'A-9');
  await p.click('[data-action="go:classes"]');
  await p.locator('.boardcard').filter({hasText:'Creative writing'}).waitFor();
  await p.locator('.boardcard').filter({hasText:'Study studio'}).click();
  await p.click('.workarea [data-action^="editManual:"]');
  await p.fill('#manualRows [name=manualName]','Independent study');
  await p.setViewportSize({width:390,height:844});
  await p.waitForSelector('#course-search');
  assert.ok(await p.locator('.workarea').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  if(process.env.TEST_SHOTS) await p.screenshot({path:`${process.env.TEST_SHOTS}/settings-manual-390.png`});
  await p.click('#blockSettings [type=submit]');
  await p.getByText('Classes and blocks saved').waitFor();
  await p.reload();
  await p.waitForSelector('#course-search');
  assert.equal(await p.inputValue('[data-rename-course="demo-A"]'),'Creative writing');
  assert.equal(await p.inputValue('#manualRows [name=manualName]'),'Independent study');
  assert.equal(await p.inputValue('#blockSettings [name=name-A]'),'English');
  await p.click('[data-action="go:classes"]');
  await p.locator('.boardcard').filter({hasText:'Independent study'}).waitFor();
  await p.setViewportSize({width:1366,height:844});
  await p.click('[data-action="go:settings"]');
  await p.waitForSelector('#accountSettings');
  env.demo=false;
  await admin.goto(origin+'/manage#admin');
  await admin.waitForSelector('.accountNav');
  assert.equal(await admin.locator('a[href="#admin"]').count(),0);
  assert.equal(await admin.evaluate(async()=> (await fetch('/api/admin/state')).status),403);
  await p.evaluate(()=>{
    PushManager.prototype.getSubscription=async()=>({
      endpoint:'https://push.example/test',
      unsubscribe:async()=>{window.unsubscribed=true;return true;}
    });
  });
  let removed=false;
  await p.route('**/api/notifications/subscriptions',async route=>{
    removed=route.request().method()==='DELETE' && route.request().postDataJSON().endpoint==='https://push.example/test';
    await route.fulfill({json:{ok:true}});
  });
  await p.click('[data-action="logout"]:visible');
  await p.waitForSelector('#tokenMode');
  assert.equal(await p.evaluate(async()=> (await fetch('/api/site/session')).status),401);
  assert(removed);
  assert(await p.evaluate(()=> window.unsubscribed));
  assert(!await p.evaluate(async()=> (await caches.keys()).includes('wickcentral-private-v1')));
  env.demo=true;
  // A sign-out from the cached account shell must also finish on the main site.
  await p.reload();
  await p.click('#demoLogin');
  await p.waitForSelector('.dashboard.kit');
  await p.evaluate(()=>localStorage.setItem('wickcentral-pending-logout',JSON.stringify({endpoint:'https://push.example/device'})));
  await p.reload();
  await p.waitForSelector('#tokenMode');
  assert.equal(await p.evaluate(()=>localStorage.getItem('wickcentral-pending-logout')),null);
  assert.equal(await p.evaluate(async()=> (await fetch('/api/site/session')).status),401);
  env.demo=false;
  // Another tab replaces the session during a dashboard read or between Work pages.
  const addTask=db.prepare("INSERT INTO tasks VALUES(?, 'demo-user', 'Private', NULL, 0, ?)");
  for(let i=0;i<501;i++)addTask.run('paged-'+i,i);
  for(const [index,needle] of ['/api/site/v1/settings','/api/site/v1/tasks?limit=500&offset=500'].entries()){
    const isolated=await browser.newContext();
    const tab=await isolated.newPage();
    tab.setDefaultTimeout(8000);
    const switchTo=async id=>{
      const value='student-'+index+'-'+id;
      db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hash(value),id,'bind-'+value,Date.now()+60000);
      await isolated.addCookies([{url:origin,name:'wickcentral_session',value,httpOnly:true}]);
    };
    await switchTo('demo-user');
    await tab.exposeFunction('switchSession',()=>switchTo('demo-jamie'));
    await tab.addInitScript(target=>{
      const send=window.fetch.bind(window);
      window.fetch=async (url,opts)=>{
        if(String(url).endsWith(target)) await window.switchSession();
        return send(url,opts);
      };
    },needle);
    const denied=tab.waitForResponse(r=>r.url().endsWith(needle));
    await tab.goto(origin);
    assert.equal((await denied).status(),401);
    await tab.waitForSelector('.signin .error');
    assert.match(await tab.innerText('.signin .error'),/Reload to reconnect/);
    assert.equal(await tab.locator('.dashboard').count(),0);
    assert.equal(await tab.evaluate(async()=> (await(await fetch('/api/site/session')).json()).user.id),'demo-jamie');
    await isolated.close();
  }
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
  console.log('Same-origin sign-in, role checks, admin, CSRF, settings and logout passed.');
} finally {
  await browser?.close();
  api.close();
  db.close();
}
