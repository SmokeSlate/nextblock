import { issuer, origin, local } from './oauth.mjs';

// Management is a separate, explicitly approved first-party browser session.
// Never translate a personal token or the schedule app's OAuth grant into one.
const sessionName = local ? 'wickcentral_session' : '__Host-wickcentral_session';
const cookie = local ? 'nbManage' : '__Host-nbManage';
const attributes = '; Path=/; HttpOnly; SameSite=Lax' + (local ? '' : '; Secure');
const login = /^\/oauth\/native\/(start|poll|session)$/;
const resources = /^\/api\/(?:bootstrap|admin|settings|account|automation|canvas|clubs|courses|notifications|developer|diagnostics|pwa|sync|logout|export\.ics|public\/config|v1\/openapi\.json)(?:\/|$)/;
const branding = /^\/(?:manifest\.webmanifest|pwa\/icon-(?:192|512)\.png)$/;

export function isAccountRoute(route) {
  return resources.test(route) || login.test(route) || branding.test(route) || route === '/account/lock';
}

export async function accountRequest(req, res, security) {
  const fail = (code, error) =>
    res.writeHead(code, { ...security, 'Content-Type': 'application/json' }).end(JSON.stringify({ error }));
  const clear = () => res.setHeader('Set-Cookie', cookie + '=; Max-Age=0' + attributes);
  const method = req.method;
  const url = new URL(req.url, issuer);
  const route = url.pathname;
  if (url.origin !== issuer || !isAccountRoute(route)) return fail(404, 'Unknown route');
  const read = method === 'GET' || method === 'HEAD';
  if (!read && !['POST', 'PATCH', 'DELETE', 'PUT'].includes(method)) return fail(405, 'Method unavailable');
  if ((!read && req.headers.origin !== origin) ||
      (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])))
    return fail(403, 'Open this page in Next Block.');
  if (route === '/account/lock') {
    if (method !== 'POST') return fail(405, 'Use POST');
    clear();
    return res.writeHead(204, security).end();
  }
  const auth = login.test(route);
  const headers = {};
  if (auth && method !== 'POST') return fail(405, 'Use POST');
  if (!auth) {
    const key = req.headers.cookie?.split(/;\s*/).find((entry) => entry.startsWith(cookie + '='))?.slice(cookie.length + 1);
    if (/^[\w-]{43}$/.test(key || '')) headers.cookie = sessionName + '=' + key;
    else if (!branding.test(route) && !['/api/public/config', '/api/v1/openapi.json'].includes(route))
      return fail(401, 'Approve access to account settings.');
  }
  let body;
  if (!read) {
    if (!auth && !req.headers['x-csrf-token']) return fail(403, 'Refresh your account settings.');
    headers.origin = issuer;
    if (!auth) headers['X-CSRF-Token'] = req.headers['x-csrf-token'];
    headers['Content-Type'] = auth ? 'application/x-www-form-urlencoded' : 'application/json';
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > (route === '/api/pwa' ? 3000000 : 1000000)) return fail(413, 'File too large');
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks);
    if (route === '/oauth/native/start' && new URLSearchParams(body.toString()).get('browser_session') !== '1')
      return fail(400, 'Expected browser approval');
  }
  try {
    const response = await fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(45000) });
    if (route === '/oauth/native/session' && response.ok) {
      const entry = response.headers.getSetCookie().find((s) => s.startsWith(sessionName + '='));
      const id = entry?.split(';')[0].slice(sessionName.length + 1);
      if (!/^[\w-]{43}$/.test(id || '')) return fail(502, 'Could not open account settings.');
      res.setHeader('Set-Cookie', cookie + '=' + id + attributes);
    }
    if (response.status === 401 || (response.ok && (route === '/api/logout' || (route === '/api/account' && method === 'DELETE')))) clear();
    const output = Buffer.from(await response.arrayBuffer());
    const reply = { ...security, 'Content-Type': response.headers.get('content-type') || 'application/json' };
    const download = response.headers.get('content-disposition');
    if (download) reply['Content-Disposition'] = download;
    res.writeHead(response.status, reply).end(output);
  } catch {
    fail(502, 'Account services are unavailable. Try again shortly.');
  }
}
