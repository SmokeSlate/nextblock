import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

// The existing Next Block app approval endpoint returns a single-use code via
// polling. Pending approvals and in-flight refreshes stay in this process.
const client_id = 'wickcentral-native';
const redirect_uri = 'gg.smke.wickcentral:/oauth2redirect';
const random = () => randomBytes(32).toString('base64url');
const valid = (v) => typeof v === 'string' && /^[\w-]{43}$/.test(v);
const sessions = new Map();
const starts = new Map();
const sessionLife = 30 * 86400000;

// Only the random HttpOnly cookie can decrypt the corresponding session.
// Persist completed sessions, never pending approvals or browser cookie values.
const db = new DatabaseSync(process.env.BETA_SESSION_DB || ':memory:');
db.exec(
  'CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL, sealed BLOB NOT NULL)',
);
const digest = (id) => createHash('sha256').update(id).digest('hex');
const read = db.prepare('SELECT sealed FROM sessions WHERE digest=? AND expires>?');
const remove = db.prepare('DELETE FROM sessions WHERE digest=?');
const purge = db.prepare('DELETE FROM sessions WHERE expires<=?');
const save = db.prepare('INSERT OR REPLACE INTO sessions VALUES(?,?,?)');
function persist(id, { access, refresh, until, binding, expires }) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(id, 'base64url'), nonce);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify({ access, refresh, until, binding, expires })),
    cipher.final(),
  ]);
  save.run(digest(id), expires, Buffer.concat([nonce, cipher.getAuthTag(), encrypted]));
}
function lookup(id) {
  if (!valid(id)) return;
  if (sessions.has(id)) return sessions.get(id);
  const row = read.get(digest(id), Date.now());
  if (!row) return;
  try {
    const bytes = Buffer.from(row.sealed);
    const decipher = createDecipheriv('aes-256-gcm', Buffer.from(id, 'base64url'), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    const entry = JSON.parse(
      Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString(),
    );
    sessions.set(id, entry);
    return entry;
  } catch {
    remove.run(digest(id));
  }
}
export const local =
  process.env.HOST === '127.0.0.1' && /^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.BETA_TEST_ISSUER);
export const issuer = local ? process.env.BETA_TEST_ISSUER : process.env.NEXT_BLOCK_ISSUER || 'https://nextblock.fyi';
if (!local && !['https://nextblock.fyi', 'https://accounts.nextblock.fyi'].includes(issuer))
  throw new Error('Unexpected account service origin');
export const origin = local ? 'http://127.0.0.1:' + process.env.PORT : process.env.NEXT_BLOCK_ORIGIN || 'https://beta.nextblock.fyi';
if (!local && !['https://beta.nextblock.fyi', 'https://nextblock.fyi'].includes(origin))
  throw new Error('Unexpected Next Block site origin');
const cookie = local ? 'nbTest' : '__Host-nbBeta';
const failure = (status) => Object.assign(new Error('OAuth request failed'), { status });

async function oauth(path, fields) {
  const response = await fetch(issuer + '/oauth/' + path, {
    method: 'POST',
    body: new URLSearchParams(fields),
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok)
    throw failure([400, 401, 404].includes(response.status) ? 401 : response.status === 429 ? 429 : 502);
  if (path !== 'revoke') return response.json();
}
async function getTokens(fields) {
  const pair = await oauth('token', { client_id, ...fields });
  if (
    !/^wc_oat_[\w-]{43}$/.test(pair.access_token) ||
    !/^wc_ort_[\w-]{43}$/.test(pair.refresh_token) ||
    !(Number.isInteger(pair.expires_in) && pair.expires_in > 0)
  )
    throw failure(502);
  return {
    access: pair.access_token,
    refresh: pair.refresh_token,
    until: Date.now() + pair.expires_in * 1000,
  };
}
const revoke = (token) => oauth('revoke', { client_id, token });
function discard(id) {
  const entry = sessions.get(id);
  sessions.delete(id);
  remove.run(digest(id));
  if (entry?.refresh) return revoke(entry.refresh);
  return Promise.resolve();
}
setInterval(() => {
  for (const [id, entry] of sessions) if (entry.expires <= Date.now()) discard(id).catch(() => {});
  purge.run(Date.now());
  for (const [ip, bucket] of starts) if (bucket.until <= Date.now()) starts.delete(ip);
}, 60000).unref();

export async function handleAuth(req, res, route, headers) {
  const send = (status, data) => {
    res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-next-block'] !== 'beta')
    return send(403);
  const id = (req.headers.cookie || '')
    .split(/;\s*/)
    .find((x) => x.startsWith(cookie + '='))
    ?.slice(cookie.length + 1);
  const setCookie = (value, seconds = 0) =>
    res.setHeader(
      'Set-Cookie',
      cookie +
        '=' +
        value +
        '; Path=/; HttpOnly; SameSite=Lax' +
        (local ? '' : '; Secure') +
        (value && !seconds ? '' : '; Max-Age=' + seconds),
    );
  const entry = lookup(id);
  const access = (session) =>
    send(200, {
      access: session.access,
      expiresIn: Math.max(0, session.until - Date.now()),
      binding: session.binding,
    });
  try {
    if (route === '/auth/start') {
      const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
      let bucket = starts.get(ip);
      if (!bucket || bucket.until <= Date.now())
        starts.set(ip, (bucket = { count: 0, until: Date.now() + 60000 }));
      if (++bucket.count > 20 || sessions.size >= 5000) return send(429);
      const state = random(),
        verifier = random(),
        key = random();
      const result = await oauth('native/start', {
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      });
      if (!valid(result.id) || !valid(result.poll_token)) return send(502);
      if (entry) discard(id).catch(() => {});
      const binding = random();
      sessions.set(key, {
        state,
        verifier,
        binding,
        attempt: result.id,
        poll: result.poll_token,
        expires: Date.now() + 600000,
      });
      setCookie(key);
      return send(200, {
        binding,
        display: result.id.slice(0, 6).toUpperCase(),
        url: issuer + '/oauth/native/connect?id=' + result.id,
      });
    }
    if (!entry || entry.expires <= Date.now()) {
      if (entry) discard(id).catch(() => {});
      if (id && entry) setCookie('');
      return send(route === '/auth/session' && !req.headers['x-binding'] ? 204 : 401);
    }
    if ((route !== '/auth/session' || req.headers['x-binding']) && req.headers['x-binding'] !== entry.binding)
      return send(401);
    if (route === '/auth/logout') {
      setCookie('');
      await discard(id);
      return send(204);
    }
    if (route === '/auth/poll') {
      if (!entry.attempt) return access(entry);
      if (entry.busy || Date.now() < entry.nextPoll) return send(202);
      entry.busy = true;
      entry.nextPoll = Date.now() + 1500;
      try {
        const result = await oauth('native/poll', { id: entry.attempt, poll_token: entry.poll });
        if (result.status === 'pending') return send(202);
        if (result.status === 'denied') {
          sessions.delete(id);
          setCookie('');
          return send(403);
        }
        if (
          result.status !== 'approved' ||
          result.state !== entry.state ||
          !/^wc_oc_[\w-]{43}$/.test(result.code)
        )
          throw failure(401);
        const tokens = await getTokens({
          grant_type: 'authorization_code',
          code: result.code,
          code_verifier: entry.verifier,
          redirect_uri,
        });
        if (!sessions.has(id)) {
          await revoke(tokens.refresh);
          return send(401);
        }
        // Rotate the session cookie at the authentication boundary.
        sessions.delete(id);
        const key = random(),
          session = { ...tokens, binding: entry.binding, expires: Date.now() + sessionLife };
        persist(key, session);
        sessions.set(key, session);
        setCookie(key, sessionLife / 1000);
        return access(session);
      } finally {
        entry.busy = false;
      }
    }
    if (route === '/auth/session') {
      if (entry.attempt) return send(204);
      if (entry.until <= Date.now() + 60000) {
        // Concurrent tabs and parallel API loads must share one rotation.
        entry.renewing ??= getTokens({ grant_type: 'refresh_token', refresh_token: entry.refresh })
          .then(async (tokens) => {
            if (sessions.get(id) !== entry) {
              await revoke(tokens.refresh);
              throw failure(401);
            }
            Object.assign(entry, tokens);
            persist(id, entry);
          })
          .finally(() => {
            delete entry.renewing;
          });
        await entry.renewing;
        if (!sessions.has(id)) return send(401);
      }
      return access(entry);
    }
    return send(404);
  } catch (error) {
    if (error.status === 401 && entry && sessions.get(id) === entry) {
      sessions.delete(id);
      remove.run(digest(id));
      setCookie('');
    }
    return send(error.status || 502);
  }
}
