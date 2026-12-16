import {readFileSync} from 'node:fs';
import {gzipSync} from 'node:zlib';

// Only the two policies are public. Repository documentation has no web routes.
const pages = [
  ['/privacy','privacy','Privacy policy','Updated December 15, 2026','What Next Block stores, who can see it and how to remove it.'],
  ['/terms','terms','Terms of use','Updated December 15, 2026','The rules for using Next Block, connecting an app and sharing school information.'],
];
const routes = new Map();
const read = name => readFileSync(new URL('../docs/site/'+name,import.meta.url),'utf8');
function publish(route,html,type='text/html'){
  const body=Buffer.from(html);
  routes.set(route,{body,gzip:gzipSync(body),type:type+'; charset=utf-8'});
}
publish('/guide.css',read('guide.css'),'text/css');
for(const [route,name,title,caption,description] of pages){
  const content=read(name+'.html');
  const sections=[...content.matchAll(/<section id="([a-z0-9-]+)">\s*<h2>([^<]+)<\/h2>/g)];
  if(!sections.length)throw new Error('No section headings in '+name);
  const links=sections.map(([,key,label])=>'<a href="#'+key+'">'+label+'</a>').join('');
  const nav=pages.map(([url,id,label])=>'<a href="'+url+'"'+(url===route?' aria-current="page"':'')+'>'+
    ({privacy:'Privacy',terms:'Terms'}[id]||label)+'</a>').join('');
  publish(route,`<!doctype html>
<html lang="en"><head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} · Next Block</title><meta name="description" content="${description}">
  <link rel="icon" href="/icons/brand-mark.svg"><link rel="stylesheet" href="/guide.css">
</head><body id="top">
  <a href="#main" class="skip">Skip to content</a>
  <header><div class="wrap"><a class="brand" href="/"><img src="/icons/brand-mark.svg" width="32" height="32" alt="">Next Block</a>
  <nav aria-label="Policies">${nav}</nav><a class="open" href="/">Open app <span aria-hidden="true">↗</span></a></div></header>
  <main class="wrap" id="main">
    <div class="intro"><small>${caption}</small><h1>${title}</h1><p>${description}</p></div>
    <nav class="contents" aria-label="On this page"><small>On this page</small>${links}</nav>
    <article>${content}</article>
  </main>
  <footer class="wrap"><a href="#top">Back to top ↑</a><nav aria-label="More from Next Block">${nav}</nav></footer>
</body></html>`);
}
const aliases=new Map([['/privacy-policy','/privacy'],['/terms-of-use','/terms'],['/terms-of-service','/terms']]);

const normalize=path=>path.replace(/\/$/,'');
export function isGuide(path){
  const key=normalize(path);
  return routes.has(key)||aliases.has(key);
}
export function serveGuide(req,res,path,headers={}){
  if(!['GET','HEAD'].includes(req.method)||!isGuide(path))return false;
  const key=normalize(path),route=aliases.get(key)||key;
  if(route!==path){
    res.writeHead(308,{...headers,Location:route});
    res.end();
    return true;
  }
  const file=routes.get(route);
  const gzip=/\bgzip\b/.test(req.headers['accept-encoding']||'');
  res.writeHead(200,{...headers,'Content-Type':file.type,'Cache-Control':'no-cache, no-transform',
    Vary:'Accept-Encoding',...(gzip?{'Content-Encoding':'gzip'}:{})});
  res.end(req.method==='HEAD'?undefined:gzip?file.gzip:file.body);
  return true;
}
