import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { extname } from 'node:path';
import { handleAuth, issuer, local } from './oauth.mjs';
import { assets as files } from './assets.mjs';
import { serveGuide } from './guides.mjs';
import { isAccountRoute, accountRequest } from './private.mjs';
import { APP_VERSION } from '../public/core/release-notes.js';

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
};
const assets = new Map();
for (const [route, file] of Object.entries(files)) {
  let body = await readFile(new URL('../' + file, import.meta.url));
  if (route === '/index.html') body = Buffer.from(body.toString().replace('__API_ORIGIN__', local ? 'https://nextblock.fyi' : issuer));
  if (route === '/manage') body = Buffer.from(body.toString().replace('__ISSUER__', issuer));
  assets.set(route, {
    body,
    gzip: file.endsWith('woff2') ? null : gzipSync(body),
    type: types[extname(file)],
  });
}
const security = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; worker-src 'self'; manifest-src 'self'; font-src 'self'; connect-src 'self' https://nextblock.fyi https://accounts.nextblock.fyi; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cache-Control': 'no-store, no-transform',
};
createServer((req, res) => {
  const route = req.url.split('?')[0];
  if (isAccountRoute(route)) return accountRequest(req, res, security).catch(() => res.writeHead(400, security).end());
  if (route === '/.well-known/oauth-authorization-server' && req.method === 'GET')
    return res.writeHead(302, { ...security, Location: issuer + route }).end();
  if (route === '/auth/apps-script' && req.method === 'GET')
    return res.writeHead(302, { ...security, Location: issuer + '/auth/apps-script?mode=sync&newtab=1' }).end();
  if (req.url.startsWith('/auth/')) return handleAuth(req, res, req.url, security);
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405, security).end();
  if (route === '/healthz')
    return res
      .writeHead(200, { ...security, 'Content-Type': 'application/json' })
      .end(JSON.stringify({ ok: true, app: 'next-block-beta', version: APP_VERSION }));
  if (serveGuide(req,res,route,security)) return;
  const asset = assets.get(route === '/' ? '/index.html' : route);
  if (!asset) return res.writeHead(404, security).end();
  const compressed = asset.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, {
    ...security,
    'Content-Type': asset.type,
    Vary: 'Accept-Encoding',
    ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
  });
  res.end(compressed ? asset.gzip : asset.body);
}).listen(Number(process.env.PORT || 3015), process.env.HOST || '127.0.0.1');
