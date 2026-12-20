import { createServer, request } from 'node:http';


const loopback = '127.0.0.1';
function clean(headers) {
  const drop = new Set(['connection','keep-alive','proxy-authenticate','proxy-authorization',
    'te','trailer','transfer-encoding','upgrade',...(headers.connection || '').split(',').map(x => x.trim().toLowerCase())]);
  return Object.fromEntries(Object.entries(headers).filter(([key]) => !drop.has(key)));
}
const proxy = (port,host) => createServer((req,res) => {
  if (!req.url.startsWith('/') || req.url.startsWith('//')) return res.writeHead(400).end();
  const upstream = request({
    hostname:loopback, port, method:req.method, path:req.url,
    headers:{ ...clean(req.headers), host }, timeout:90000,
  }, response => {
    if (req.url === '/bridge/v1/cycle' && response.statusCode === 200)
      console.info('Next Block Classroom cycle accepted');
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
proxy(3010,'nextblock.fyi').listen(3005,loopback);
proxy(3016,'beta.nextblock.fyi').listen(3015,loopback);
