import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { assets } from '../beta/assets.mjs';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
};

// Same-origin web deployment. No OAuth proxy or secondary session database.
export function nextBlockSite(origin) {
  const files = new Map();
  for (const [route, path] of Object.entries(assets)) {
    let body = readFileSync(new URL('../' + path, import.meta.url));
    const ext = extname(path);
    if (ext === '.html') {
      body = Buffer.from(body.toString()
        .replace('__ISSUER__', origin).replace('__API_ORIGIN__', origin)
        .replace('<html lang="en"', '<html lang="en" data-first-party')
        .replace('Next Block · Beta', 'Next Block')
        .replace('<meta name="robots" content="noindex,nofollow" />', ''));
    }
    files.set(route, { body, type: types[ext], gzip: ['.png','.woff2'].includes(ext) ? null : gzipSync(body) });
  }
  return (req, res, pathname) => {
    if (pathname === '/automation.html') {
      res.writeHead(302, { Location: '/#settings/calendar', 'Cache-Control': 'no-store' });
      res.end();
      return true;
    }
    const key = pathname === '/' ? '/index.html' : pathname;
    const asset = files.get(key);
    if (!asset) return false;
    const compress = asset.gzip && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    res.setHeader('Cache-Control','no-cache, no-transform');
    res.setHeader('Vary','Accept-Encoding');
    res.setHeader('Content-Type',asset.type);
    if (compress) res.setHeader('Content-Encoding','gzip');
    res.end(req.method === 'HEAD' ? undefined : compress ? asset.gzip : asset.body);
    return true;
  };
}
