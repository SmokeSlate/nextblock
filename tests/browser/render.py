"""Offline Chromium rendering harness. No browser networking or real Google calls.
Requires Python Playwright + Chromium (optional developer tools, not app dependencies).
The live API is independently covered by tests/api.test.mjs.
Run from project root after: node scripts/demo.mjs
"""
from pathlib import Path
import urllib.parse
import json, urllib.request, http.cookiejar, re, os
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[2]
ORIGIN=os.environ.get('TEST_ORIGIN','http://localhost:3000')
# Only fictional demo fixtures may enter this rendering harness.
jar=http.cookiejar.CookieJar(); client=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def read(url,body=None):
    req=urllib.request.Request(ORIGIN+url, data=None if body is None else json.dumps(body).encode(), headers={'Origin':ORIGIN,'Content-Type':'application/json'})
    return json.load(client.open(req))
public=read('/api/public/config')
assert public['demo'], 'Use a separate local demo server, never a real student deployment.'
read('/api/demo',{})
bootstrap=read('/api/bootstrap'); admin=read('/api/admin/state'); automation=read('/api/automation')
bootstrap['courses'][0]['chatEnabled']=True
fixture={'public':public,'bootstrap':bootstrap,'admin':admin,'automation':automation}
shim="""
const FIXTURE=__FIXTURE__;
const CHAT_MESSAGES=[
 {id:'chat-1',body:'Does anyone know which problems are due?',created_at:Date.parse('2026-09-08T13:31:00Z'),author:'Jamie Rivera',mine:false},
 {id:'chat-2',body:'I think it is 12 through 18.',created_at:Date.parse('2026-09-08T13:34:00Z'),author:'Alex Morgan',mine:true}
];
const stored=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,String(v)),removeItem:k=>stored.delete(k)}});
window.__offlineSnapshot=null;const fakeServiceWorker={postMessage(message,ports){if(message.type==='SAVE_OFFLINE_SNAPSHOT')window.__offlineSnapshot=message.snapshot;if(message.type==='CLEAR_OFFLINE_SNAPSHOT')window.__offlineSnapshot=null;ports[0].postMessage({ok:true,snapshot:message.type==='READ_OFFLINE_SNAPSHOT'?window.__offlineSnapshot:undefined});}};
Object.defineProperty(navigator,'serviceWorker',{value:{addEventListener(){},removeEventListener(){},register:async()=>({active:fakeServiceWorker}),ready:Promise.resolve({active:fakeServiceWorker}),controller:fakeServiceWorker}});
window.__requests=[];
window.fetch=async(input,options={})=>{
 const path=String(input);window.__requests.push({path,method:options.method||'GET'});
 let payload;
 if(path==='/api/public/config')payload=FIXTURE.public;
 else if(path==='/api/bootstrap')payload=FIXTURE.bootstrap;
 else if(path.startsWith('/api/admin/students?')){
  const query=new URL(path,location.origin).searchParams.get('search').toLowerCase();
  const students=FIXTURE.admin.students.filter(s=>s.name.toLowerCase().includes(query));
  payload={students,total:students.length,limit:100};
 }
 else if(path==='/api/admin/state'){FIXTURE.admin.exceptions=FIXTURE.bootstrap.exceptions;payload=FIXTURE.admin;}
 else if(path==='/api/automation')payload=FIXTURE.automation;
 else if(path==='/api/settings'){
  const b=JSON.parse(options.body);if(b.displayName)FIXTURE.bootstrap.user.name=b.displayName;
  Object.assign(FIXTURE.bootstrap.settings,b);payload={ok:true};
 }
 else if(path==='/api/tasks'&&options.method==='POST'){const b=JSON.parse(options.body);FIXTURE.bootstrap.tasks.push({id:'browser-test',...b,done:0});payload={task:FIXTURE.bootstrap.tasks.at(-1)};}
 else if(path.startsWith('/api/tasks/')){const id=path.split('/').pop();if(options.method==='DELETE')FIXTURE.bootstrap.tasks=FIXTURE.bootstrap.tasks.filter(t=>t.id!==id);else Object.assign(FIXTURE.bootstrap.tasks.find(t=>t.id===id),JSON.parse(options.body));payload={ok:true};}
 else if(path.endsWith('/classmates'))payload={members:FIXTURE.bootstrap.settings.discoverable?[{id:'fictional-jamie',name:'Jamie Rivera'},{id:'fictional-morgan',name:'Morgan Lee'}]:[],scope:'Fictional participating classmates for interface testing.'};
 else if(path.endsWith('/chat')&&(!options.method||options.method==='GET'))payload={course:FIXTURE.bootstrap.courses[0],messages:CHAT_MESSAGES};
 else if(path.endsWith('/chat')&&options.method==='POST'){const b=JSON.parse(options.body),message={id:'chat-'+(CHAT_MESSAGES.length+1),body:b.body,created_at:Date.now(),author:FIXTURE.bootstrap.user.name,mine:true};CHAT_MESSAGES.push(message);payload={message};}
 else if(path==='/api/admin/exceptions'){const b=JSON.parse(options.body);FIXTURE.bootstrap.exceptions[b.date]=b;payload={ok:true};}
 else if(path==='/api/sync')payload={demo:true,courses:7,assignments:3,warnings:[]};
 else if(path==='/api/logout')payload={ok:true};
 else return new Response(JSON.stringify({error:'Not implemented in rendering fixture: '+path}),{status:501});
 return new Response(JSON.stringify(payload),{headers:{'Content-Type':'application/json'}});
};
""".replace('__FIXTURE__',json.dumps(fixture))
module_paths=['public/app.js','public/core/device.js','public/core/lunch-menu.js','public/core/schedule.js','public/core/schedule-presentation.js','public/core/student-tools.js','public/core/assignments.js','public/core/offline-data.js','public/core/release-notes.js','public/core/onboarding.js','public/core/admin-overview.js','public/icons.js']
assets={'/'+path[7:]:ROOT/path for path in module_paths+['public/style.css']}
assets['/']=ROOT/'public/index.html'
def offline_route(route):
    url=urllib.parse.urlsplit(route.request.url)
    file=assets.get(url.path)
    if url.scheme!='https' or url.netloc!='fixture.invalid' or not file:
        return route.abort()
    route.fulfill(path=file,content_type={'.html':'text/html','.css':'text/css','.js':'text/javascript'}[file.suffix])

def run():
    out=ROOT/'test-results';out.mkdir(exist_ok=True)
    report={'method':'Offline Chromium rendering of original app modules with fictional API responses. Not a browser-network or service-worker test.','checks':[],'errors':[]}
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),headless=True,args=['--no-sandbox'])
        page=browser.new_page(viewport={'width':1440,'height':1050},device_scale_factor=1)
        page.route('**/*',offline_route)
        page.set_default_timeout(5000)
        page.on('pageerror',lambda e:report['errors'].append(str(e)))
        page.add_init_script(script=shim)
        page.goto('https://fixture.invalid/')
        page.wait_for_selector('.hero')
        page.wait_for_timeout(200)
        page.screenshot(path=str(out/'desktop.png'),full_page=True)
        def visit(tab):
            if tab in ('help','settings','admin'):
                page.locator('[data-action="profile-menu"]').first.click()
            page.locator(f'[data-tab="{tab}"]:visible').first.click()
        for width in [320,393,768,1440]:
            page.set_viewport_size({'width':width,'height':852 if width<760 else 1050})
            for tab in ['today','planner','classes','lunch','settings','help']:
                visit(tab)
                if tab=='settings': page.wait_for_selector('#classroom-sync')
                page.wait_for_timeout(120)
                overflow=page.evaluate('document.documentElement.scrollWidth>innerWidth+1')
                assert not overflow,f'Horizontal overflow: {tab} at {width}px'
                report['checks'].append(f'{tab} renders without horizontal overflow at {width}px')
                if width==393 and tab=='today':
                    page.screenshot(path=str(out/'mobile.png'),full_page=True)
                    page.screenshot(path=str(out/'mobile-screen.png'),full_page=False)
        page.locator('[data-tab="planner"]:visible').first.click()
        page.locator('[data-action="new-task"]:visible').first.click()
        page.locator('#task-title').fill('Browser rendering check')
        page.locator('#task-due').fill('2026-09-10')
        page.locator('#task-form [type=submit]').click()
        page.wait_for_selector('[data-action="toggle-task"][data-id="browser-test"]')
        report['checks'].append('Task form submits and new task renders with returned ID')
        page.locator('[data-tab="classes"]:visible').first.click()
        page.locator('.course-menu summary').first.click()
        page.wait_for_selector('.course-menu[open] .course-menu-popover')
        assert page.locator('.course-card .course-open').first.get_attribute('target')=='_blank'
        report['checks'].append('Course overflow actions and visible new-tab source button render')
        page.locator('[data-action="classmates"]:visible').first.click()
        page.locator('[data-action="enable-discovery"]').click()
        page.wait_for_timeout(150)
        page.locator('[data-action="classmates"]:visible').first.click()
        page.wait_for_selector('.member')
        assert 'Jamie Rivera' in page.locator('#modal').inner_text()
        page.locator('[data-action="close-modal"]').click()
        report['checks'].append('Discovery consent flow and classmate modal render')
        page.locator('[data-action="profile-menu"]').click()
        page.locator('[data-tab="help"]:visible').click()
        page.get_by_role('heading', name='Deprecated features').wait_for()
        page.get_by_role('button', name='Class chat', exact=True).click()
        page.wait_for_selector('.chat-message-row')
        assert 'Does anyone know which problems are due?' in page.locator('[data-chat-thread]').inner_text()
        page.locator('#chat-message').fill('The review sheet says through 18.')
        page.locator('#chat-message').press('Enter')
        page.wait_for_selector('.chat-message-row',state='visible')
        page.wait_for_timeout(120)
        assert 'The review sheet says through 18.' in page.locator('[data-chat-thread]').inner_text()
        report['checks'].append('Class chat loads messages and Enter sends through the persistent composer')
        visit('settings')
        page.locator('#offline-schedule').check()
        page.wait_for_timeout(100)
        snapshot=page.evaluate("window.__offlineSnapshot")
        assert snapshot['firstName']=='Alex'
        assert all(k not in snapshot for k in ['email','csrf','courses','members','tasks'])
        assert len(snapshot['assignments'])==len(bootstrap['assignments'])
        assert len(snapshot['lunch'])==len(bootstrap['lunch'])
        assert snapshot['settings']['courseBlocks']=={}
        page.locator('#offline-schedule').uncheck()
        page.wait_for_function("document.querySelector('#toast').textContent.includes('Offline data removed')")
        assert page.evaluate("window.__offlineSnapshot") is None
        report['checks'].append('Device-local offline consent stores a restricted schedule, assignment, and lunch snapshot and clears it when disabled')
        page.locator('#profile-form select[name=theme]').select_option('dark')
        page.locator('#profile-form [type=submit]').click()
        page.wait_for_timeout(150)
        page.wait_for_selector('html[data-theme=dark]')
        page.locator('[data-tab="today"]:visible').first.click()
        page.locator('[data-mode="month"]').click()
        assert page.locator('.calendar-day').count()==42
        report['checks'].append('Full-width month calendar renders six complete weeks')
        page.locator('[data-mode="day"]').click()
        page.locator('[data-action="toggle-lunch-order"]').click()
        page.locator('[data-action="set-lunch-order"][data-order="eat_then_meet"]').click()
        page.wait_for_timeout(150)
        assert page.locator('[data-action="set-lunch-order"][data-order="eat_then_meet"]').get_attribute('class').endswith('active')
        report['checks'].append('A student can save Eat then meet on the selected date')
        page.screenshot(path=str(out/'dark.png'),full_page=True)
        report['checks'].append('Theme preference updates interface')
        visit('settings')
        page.locator('#profile-form select[name=theme]').select_option('light')
        page.locator('#profile-form [type=submit]').click()
        page.wait_for_timeout(150)
        visit('admin')
        page.wait_for_selector('.admin-overview-hero')
        assert page.locator('.admin-config-row').count()==8
        assert page.locator('.admin-action-row').count()>=1
        page.screenshot(path=str(out/'admin-overview.png'),full_page=True)
        report['checks'].append('Admin overview shows readiness, operator work, and server configuration')
        admin_tabs=['overview','calendar','year','imports','students','clubs','chats','notices','diagnostics']
        for tab in admin_tabs:
            page.locator(f'[data-admin-tab="{tab}"]').first.click()
            page.wait_for_timeout(120)
            report['checks'].append(f'Admin {tab} panel renders')
        page.locator('[data-admin-tab="students"]').first.click()
        page.locator('#admin-search').fill('alex')
        page.wait_for_timeout(250)
        assert page.locator('.student-admin-list article').count()==1
        report['checks'].append('Admin directory search filters student records')
        page.locator('[data-admin-tab="calendar"]').first.click()
        page.locator('#exception-kind').select_option('custom')
        assert page.locator('#exception-custom-field').is_visible()
        page.locator('#exception-kind').select_option('closed')
        assert not page.locator('#exception-custom-field').is_visible()
        assert not page.locator('#rotation-controls').is_visible()
        report['checks'].append('Special-schedule form shows/hides custom period and rotation inputs correctly')
        for width in [320,393,768,1440]:
            page.set_viewport_size({'width':width,'height':852})
            for tab in admin_tabs:
                page.locator(f'[data-admin-tab="{tab}"]').first.click()
                page.wait_for_timeout(75)
                assert not page.evaluate('document.documentElement.scrollWidth>innerWidth+1'),f'Admin overflow {tab} {width}'
        report['checks'].append('Every admin panel fits 320/393/768/1440px widths')
        assert not report['errors'],report['errors']
        report['requests']=page.evaluate('window.__requests')
        browser.close()
    (out/'browser-report.json').write_text(json.dumps(report,indent=2))
    print(json.dumps({'checks':len(report['checks']),'errors':report['errors']},indent=2))
if __name__=='__main__':run()
