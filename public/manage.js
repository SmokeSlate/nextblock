import { APP_VERSION } from './core/release-notes.js';
import { icon } from './icons.js';
import { forgetToken, loginChanged } from './remember.js';
const root = document.querySelector('#app');
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('nextblock-account') : null;
channel?.addEventListener('message', ({data}) => {
  if (data === 'locked') location.replace('/');
});
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

export function updated() { channel?.postMessage('updated'); }
export async function signedOut() {
  await forgetToken().catch(()=>{});
  channel?.postMessage('locked');
  loginChanged();
  location.replace('/');
}
export function login(error = '') {
  const admin = location.hash === '#admin';
  root.innerHTML = `<main class="unlock"><div class="card">
    <img src="/icons/brand-mark.svg" width="42" height="42" alt="Next Block">
    <h1>${admin ? 'Administration' : 'Account settings'}</h1>
    <p>Sign in with your school account to continue.</p>
    <p role="alert"></p>
    <button class="btn primary">Sign in to Next Block</button>
    <a class="btn" href="/">Back to Next Block</a>
  </div></main>`;
  const button = root.querySelector('button');
  button.onclick = () => location.assign('/?' + new URLSearchParams({return_to:location.pathname+location.search+location.hash}));
  root.querySelector('[role="alert"]').textContent = error;
}
export function frame(body, data, tab, offline) {
  if (!offline && tab !== 'admin') {
    const key = new URLSearchParams(location.search).get('section');
    const aliases = new Map([['developer','access'],['blocks','classes']]);
    const section = tab === 'classes' ? 'classes' : aliases.get(key) || key || 'profile';
    location.replace('/#settings/' + encodeURIComponent(section));
    return;
  }
  const nav = (id, label) => `<a href="#${id}" ${tab === id ? 'aria-current="page"' : ''}>${label}</a>`;
  const links = offline
    ? nav('today', 'Today') + nav('planner', 'Work') + nav('reminders', 'Tasks') + nav('lunch', 'Lunch')
    : '<a href="/#settings">Settings</a>' +
      (data.user.admin ? nav('admin', 'Administration') : '');
  root.innerHTML = `<header class="manageBar"><div>
    <a class="homeLink" href="/">${icon('left')} Next Block</a>
    <nav aria-label="Account">${links}</nav>
    <span class="owner"></span>
    <button class="btn" id="lock" data-action="logout">Sign out</button>
    </div></header>
    <main id="main" tabindex="-1">${body}</main><footer>Next Block ${APP_VERSION} · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>`;
  root.querySelector('.owner').textContent = data.user.email || data.user.name;
}
