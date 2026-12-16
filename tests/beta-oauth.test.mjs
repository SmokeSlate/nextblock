import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { handleAuth } from '../beta/oauth.mjs';

const random = () => randomBytes(32).toString('base64url');
const origin = 'https://beta.nextblock.fyi';

test('beta binds approval to this browser, shares a single refresh and revokes the rotated grant', async (t) => {
  let now = Date.now(),
    cookie = '',
    state,
    challenge,
    refresh,
    rotations = 0,
    revoked = false;
  t.mock.method(Date, 'now', () => now);
  const id = random(),
    poll = random();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const form = Object.fromEntries(options.body);
    assert.equal(new URL(url).origin, 'https://nextblock.fyi');
    switch (new URL(url).pathname) {
      case '/oauth/native/start':
        state = form.state;
        challenge = form.code_challenge;
        return Response.json({ id, poll_token: poll });
      case '/oauth/native/poll':
        assert.deepEqual(form, { id, poll_token: poll });
        return Response.json({ state, status: 'approved', code: 'wc_oc_' + random() });
      case '/oauth/token':
        if (form.grant_type === 'authorization_code') {
          assert.equal(createHash('sha256').update(form.code_verifier).digest('base64url'), challenge);
        } else {
          assert.equal(form.refresh_token, refresh);
          rotations++;
        }
        refresh = 'wc_ort_' + random();
        return Response.json({ access_token: 'wc_oat_' + random(), refresh_token: refresh, expires_in: 900 });
      case '/oauth/revoke':
        assert.equal(form.token, refresh);
        revoked = true;
        return new Response();
      default:
        assert.fail('Unexpected upstream route');
    }
  });
  async function call(route, binding, withCookie = true) {
    const headers = {
      origin,
      'x-next-block': 'beta',
      cookie: withCookie ? cookie : '',
      'x-binding': binding,
    };
    const result = {};
    await handleAuth(
      { method: 'POST', headers, socket: { remoteAddress: '127.0.0.1' } },
      {
        writeHead(code) {
          result.status = code;
        },
        setHeader(name, value) {
          if (name !== 'Set-Cookie') return;
          assert.match(value, /^__Host-nbBeta=.*; Path=\/; HttpOnly; SameSite=Lax; Secure/);
          result.setCookie = value;
          cookie = value.split(';')[0];
        },
        end(raw) {
          assert.doesNotMatch(raw || '', /wc_ort_/);
          result.value = raw && JSON.parse(raw);
        },
      },
      '/auth/' + route,
      {},
    );
    return result;
  }
  const start = await call('start');
  assert.equal(start.status, 200);
  const { binding } = start.value;
  const first = cookie;
  assert.equal((await call('poll', binding, false)).status, 401);
  assert.equal((await call('poll', random())).status, 401);
  const approved = await call('poll', binding);
  assert.equal(approved.status, 200);
  assert.notEqual(cookie, first);
  assert.match(approved.setCookie, /Max-Age=2592000$/);
  assert.doesNotMatch(start.setCookie, /Max-Age/);
  now += 870000;
  const sessions = await Promise.all(Array.from({ length: 8 }, () => call('session', binding)));
  assert.equal(rotations, 1);
  assert.ok(sessions.every((r) => r.status === 200 && r.value.access === sessions[0].value.access));
  assert.notEqual(sessions[0].value.access, approved.value.access);
  const signedOut = await call('logout', binding);
  assert.equal(signedOut.status, 204);
  assert.match(signedOut.setCookie, /Max-Age=0$/);
  assert.equal(revoked, true);
  assert.equal((await call('session')).status, 204);
  const second = await call('start');
  state = random();
  assert.equal((await call('poll', second.value.binding)).status, 401);
  const third = await call('start');
  now += 601000;
  assert.equal((await call('poll', third.value.binding)).status, 401);
  const fresh = await call('start');
  assert.equal((await call('poll', fresh.value.binding)).status, 200);
  now += 30 * 86400000;
  assert.equal((await call('session')).status, 204);
});
