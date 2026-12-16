import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

const require=createRequire(import.meta.url),{chromium}=require('playwright');
const origin=process.env.TEST_ORIGIN||'http://localhost:3000',executablePath=process.env.CHROMIUM||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',out=path.resolve('test-results');
const browser=await chromium.launch({headless:true,executablePath,args:['--no-sandbox']}),context=await browser.newContext(),page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try{
 await page.goto(origin);const status=await page.evaluate(()=>fetch('/api/demo',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}).then(response=>response.status));if(status!==200)throw new Error(`Demo sign-in failed with ${status}`);
 await page.goto(origin+'/#settings');await page.reload();await page.locator('#pwa-form').waitFor({state:'visible'});await mkdir(out,{recursive:true});
 for(const [name,width,height] of [['desktop',1440,1050],['mobile',393,852],['narrow',320,852]]){
  await page.setViewportSize({width,height});await page.locator('#pwa-form').waitFor({state:'visible'});
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);if(overflow)throw new Error(`PWA settings overflow at ${width}px`);
  await page.screenshot({path:path.join(out,`pwa-settings-${name}.png`),fullPage:true});
 }
 const state=await page.evaluate(()=>({title:document.title,name:document.querySelector('#pwa-app-name')?.value,previewWidth:document.querySelector('#pwa-icon-preview')?.naturalWidth,manifest:document.querySelector('link[rel="manifest"]')?.getAttribute('href'),crossorigin:document.querySelector('link[rel="manifest"]')?.getAttribute('crossorigin'),hasFilePicker:document.querySelector('#pwa-icon')?.accept.includes('image/png')}));
 if(state.title!==state.name||state.previewWidth!==192||!state.manifest?.startsWith('/manifest.webmanifest?v=')||state.crossorigin!=='use-credentials'||!state.hasFilePicker)throw new Error(`Unexpected PWA UI state: ${JSON.stringify(state)}`);
 if(errors.length)throw new Error(`Browser errors: ${errors.join('; ')}`);
 console.log(JSON.stringify({ok:true,viewports:[1440,393,320],...state}));
}finally{await browser.close();}
