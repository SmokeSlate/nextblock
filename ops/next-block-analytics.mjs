const website = 'd7b3a080-0ed3-4362-8f80-86e5a04db595';
const hostname = 'nextblock.fyi';
const publicPages = new Map([['/', 'Next Block'], ['/privacy', 'Privacy policy'], ['/terms', 'Terms of use']]);

export function pageView({ method, headers, url }, response) {
  if (method !== 'GET' || response.statusCode !== 200 || headers.dnt === '1' ||
      headers['sec-gpc'] === '1' || headers.authorization) return;

  const session = /(?:^|;\s*)(?:__Host-)?wickcentral_session=[^;\s]+/.test(headers.cookie || '');
  // A session cookie defers the home view until restoreSchool verifies it.
  // Never read the response body or send account information to Umami.
  if (url === '/api/site/session' && session && headers['sec-fetch-dest'] === 'empty' &&
      headers['sec-fetch-site'] === 'same-origin' &&
      /^application\/json(?:;|$)/i.test(response.headers['content-type'] || '')) {
    return { url: '/', title: publicPages.get('/'), tag: 'signed-in' };
  }

  if (headers['sec-fetch-dest'] !== 'document' || !publicPages.has(url)) return;
  if (url === '/' && session) return;
  return { url, title: publicPages.get(url) };
}

export function countPage(req, response) {
  const view = pageView(req, response);
  if (!view) return;
  void fetch('http://127.0.0.1:3878/api/send', {
    method: 'POST', signal: AbortSignal.timeout(2000),
    headers: { 'content-type': 'application/json', 'user-agent': 'Next Block public page counter',
      'x-umami-website-id': website, 'x-umami-hostname': hostname },
    body: JSON.stringify({ type: 'event', payload: { website, hostname, ...view } }),
  }).then(r => r.body?.cancel()).catch(() => {});
}
