// Preserve the two existing local cloudflared targets. The main hostname goes
// to the single production backend, and the old beta serves redirects only.
import { createServer, request } from 'node:http';
import { countPage } from './next-block-analytics.mjs';

const origin = 'https://nextblock.fyi';
const loopback = '127.0.0.1';
function clean(headers) {
  const drop = new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization',
    'te','trailer','transfer-encoding','upgrade',...(headers.connection || '').split(',').map(x => x.trim().toLowerCase())]);
  return Object.fromEntries(Object.entries(headers).filter(([key]) => !drop.has(key)));
}
const main = createServer((req,res) => {
  if (!req.url.startsWith('/') || req.url.startsWith('//')) return res.writeHead(400).end();
  const upstream = request({
    hostname:loopback, port:3010, method:req.method, path:req.url,
    headers:{ ...clean(req.headers), host:'nextblock.fyi' }, timeout:90000,
  }, response => {
    if (req.url === '/bridge/v1/cycle' && response.statusCode === 200)
      console.info('Next Block Classroom cycle accepted');
    countPage(req, response);
    res.writeHead(response.statusCode,clean(response.headers));
    response.on('error', () => res.destroy());
    response.pipe(res);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (res.headersSent) return res.destroy();
    res.writeHead(503,{'Cache-Control':'no-store','Retry-After':'5'}).end();
  });
  req.on('aborted', () => upstream.destroy());
  res.on('close', () => { if (!res.writableEnded) upstream.destroy(); });
  req.pipe(upstream);
});
main.listen(3005,loopback);
createServer((req,res) => {
  // Beta approvals and cookies do not transfer to the production hostname.
  const path = /^\/(manage|privacy|privacy-policy|terms|terms-of-use|terms-of-service|automation\.html)(\?|$)/.test(req.url) ? req.url : '/';
  if (req.url === '/sw.js') {
    res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});
    return res.end("self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()));");
  }
  res.writeHead(301,{ Location:origin + path,'Cache-Control':'no-store' }).end();
}).listen(3015,loopback);
