import assert from 'node:assert/strict';
import test from 'node:test';
import { countPage, pageView } from '../ops/next-block-analytics.mjs';

const html = { statusCode: 200, headers: { 'content-type': 'text/html' } };
const json = { statusCode: 200, headers: { 'content-type': 'application/json; charset=utf-8' } };
const document = { method: 'GET', url: '/', headers: { 'sec-fetch-dest': 'document' } };
const session = { method: 'GET', url: '/api/site/session', headers: {
  'sec-fetch-dest': 'empty', 'sec-fetch-site': 'same-origin',
  cookie: 'theme=blue; __Host-wickcentral_session=private', referer: 'https://nextblock.fyi/?private',
} };

test('one signed-in open sends just the home view with a tag', t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({url, init});
    return {body: null};
  });
  countPage({...document, headers: {...document.headers, cookie: session.headers.cookie}}, html);
  countPage(session, json);
  assert.equal(calls.length, 1);
  assert.deepEqual(JSON.parse(calls[0].init.body), {type: 'event', payload: {
    hostname: 'nextblock.fyi', website: 'd7b3a080-0ed3-4362-8f80-86e5a04db595',
    url: '/', title: 'Next Block', tag: 'signed-in',
  }});
  assert.doesNotMatch(JSON.stringify(calls), /private|session|referer|cookie/i);
});

test('only successful browser session checks count as signed-in opens', () => {
  for (const statusCode of [301, 401, 403, 500]) {
    assert.equal(pageView(session, {...json, statusCode}), undefined);
  }
  assert.equal(pageView(session, html), undefined);
  assert.equal(pageView({...session, method:'POST'}, json), undefined);
  for (const headers of [{cookie:''}, {cookie:'wickcentral_session='}, {'sec-fetch-site':'cross-site'},
    {'sec-fetch-dest':'document'}, {authorization:'Bearer secret'}, {dnt:'1'}, {'sec-gpc':'1'}]) {
    assert.equal(pageView({...session, headers:{...session.headers, ...headers}}, json), undefined);
  }
  for (const url of ['/api/bootstrap', '/api/site/v1/me', '/api/site/session?token=abc', '/manage']) {
    assert.equal(pageView({...session, url}, json), undefined);
    assert.equal(pageView({...document, url}, html), undefined);
  }
});

test('signed-out views stay limited to public documents', () => {
  assert.deepEqual(pageView(document, html), {url: '/', title: 'Next Block'});
  for (const url of ['/terms', '/privacy']) assert.equal(pageView({...document, url}, html).url, url);
  assert.equal(pageView({...document, url: '/?code=secret'}, html), undefined);
  assert.equal(pageView({...document, headers: {...document.headers, dnt:'1'}}, html), undefined);
});
