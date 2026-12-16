// Personal tokens stay on this device. IndexedDB can store a non-extractable
// CryptoKey without converting either the key or token to a Web Storage string.
const key = 'nextblock.beta.login';
const lifetime = 30 * 86400000;
function store(action) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('nextblock.beta', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('sessions');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('sessions', 'readwrite');
      db.close();
      transaction.onabort = () => reject(transaction.error);
      try {
        const result = action(transaction.objectStore('sessions'));
        transaction.oncomplete = () => resolve(result.result);
      } catch (e) {
        transaction.abort();
        reject(e);
      }
    };
  });
}

export async function rememberToken(token, signal) {
  const secret = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    secret,
    new TextEncoder().encode(token),
  );
  const expires = Date.now() + lifetime;
  await store((s) => {
    signal.throwIfAborted();
    return s.put({ secret, iv, encrypted, expires }, 'personal');
  });
}

export const forgetToken = () => store((s) => s.delete('personal'));
export async function savedToken() {
  const record = await store((s) => s.get('personal'));
  if (!record) return;
  if (record.expires <= Date.now()) {
    await forgetToken();
    return;
  }
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: record.iv },
    record.secret,
    record.encrypted,
  );
  return new TextDecoder().decode(plaintext);
}

// Only publish a change marker. Each tab restores its own authorized session.
function version() {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
let current = version();
export function loginChanged() {
  try {
    current = crypto.randomUUID();
    localStorage.setItem(key, current);
  } catch {}
}
function sync() {
  if (version() !== current) location.reload();
}
window.addEventListener('storage', (event) => {
  if (event.key === key) sync();
});
window.addEventListener('pageshow', (event) => {
  if (event.persisted) sync();
});

export function takeLegacyToken() {
  try {
    const previous = sessionStorage.getItem('nextblock.beta.session');
    sessionStorage.removeItem('nextblock.beta.session');
    if (!version()) return previous;
  } catch {}
}
