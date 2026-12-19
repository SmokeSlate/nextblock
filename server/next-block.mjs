import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { assets } from '../beta/assets.mjs';

const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8',
};

function encodingFor(header, hasGzip) {
  const weights = new Map();
  for (const item of (header || '').toLowerCase().split(',')) {
    const [name, quality] = item.trim().split(/\s*;\s*q\s*=\s*/);
    weights.set(name, quality === undefined ? 1 : Number(quality));
  }
  const gzip = hasGzip ? weights.get('gzip') ?? weights.get('*') ?? 0 : 0;
  const identity = weights.get('identity') ?? (weights.get('*') === 0 ? 0 : 1);
  if (gzip > 0 && gzip >= (weights.get('identity') ?? 0)) return 'gzip';
  return identity > 0 ? 'identity' : null;
}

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
    // A weak validator covers both wire encodings of the same public file.
    const tag = 'W/"' + createHash('sha256').update(body).digest('base64url') + '"';
    files.set(route, { tag, body, type: types[ext], gzip: ['.png','.woff2'].includes(ext) ? null : gzipSync(body) });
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
    const encoding = encodingFor(req.headers['accept-encoding'], !!asset.gzip);
    res.setHeader('Cache-Control','no-cache, no-transform');
    res.setHeader('Vary','Accept-Encoding');
    if (!encoding) {
      res.statusCode = 406;
      res.end();
      return true;
    }
    res.setHeader('ETag', asset.tag);
    const condition = req.headers['if-none-match'];
    if (condition && (condition.trim() === '*' || condition.split(',').some(value =>
      value.trim().replace(/^W\//, '') === asset.tag.slice(2)))) {
      res.statusCode = 304;
      res.end();
      return true;
    }
    const compress = encoding === 'gzip';
    res.setHeader('Content-Type',asset.type);
    if (compress) res.setHeader('Content-Encoding','gzip');
    res.end(req.method === 'HEAD' ? undefined : compress ? asset.gzip : asset.body);
    return true;
  };
}
