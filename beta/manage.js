import { APP_VERSION } from './core/release-notes.js';
import { icon } from './icons.js';
import { forgetToken, loginChanged } from './remember.js';
import { auth, firstParty } from './api.js';

const root = document.querySelector('#app');
const issuer = document.documentElement.dataset.accountSite;
const sections = {
  connections: ['Connections', '#classroom-sync', '#canvas-sync', '#canvas-token-form'],
  blocks: ['Block names & rooms', '#blocks-form'],
  developer: ['Developer API', '[data-action="new-api-token"]'],
  devices: ['App & notifications', '[data-action="install"]', '#pwa-form', '.notification-card', '#full-assignment-page'],
  privacy: ['Privacy & data', '#discovery', '[data-action="delete-account"]'],
  profile: ['Profile', '#profile-form'],
};
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('nextblock-account') : null;
channel?.addEventListener('message', ({data}) => {
  if (data === 'locked') location.replace('/');
});
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });

export function updated() { channel?.postMessage('updated'); }
export async function signedOut() {
  const session = firstParty ? null : await auth('session').catch(() => null);
  await Promise.allSettled([forgetToken(), session && auth('logout', session.binding)]);
  channel?.postMessage('locked');
  loginChanged();
  location.replace('/');
}
export function login(error = '') {
  const admin = location.hash === '#admin';
  root.innerHTML = `<main class="unlock"><div class="card">
    <img src="/icons/brand-mark.svg" width="42" height="42" alt="Next Block">
    <h1>${admin ? 'Administration' : 'Account settings'}</h1>
    <p>Approve full account access to manage ${admin ? 'your school' : 'private settings'}. Your schedule sign-in stays separate.</p>
    <p role="alert"></p>
    <button class="btn primary" data-action="native-sign-in">Continue to approval ${icon('arrow')}</button>
    <a class="btn" href="/">Back to Next Block</a>
  </div></main>`;
  if (firstParty) {
    root.querySelector('p').textContent = 'Sign in with your school account to continue.';
    const button = root.querySelector('[data-action="native-sign-in"]');
    button.removeAttribute('data-action');
    button.textContent = 'Sign in to Next Block';
    button.onclick = () => location.assign('/?' + new URLSearchParams({return_to:location.pathname+location.search+location.hash}));
  }
  root.querySelector('[role="alert"]').textContent = error;
}
export function frame(body, data, tab, offline) {
  if (firstParty && !offline && tab !== 'admin') {
    const key = new URLSearchParams(location.search).get('section');
    const aliases = new Map([['developer','access'],['blocks','classes']]);
    const section = tab === 'classes' ? 'classes' : aliases.get(key) || key || 'profile';
    location.replace('/#settings/' + encodeURIComponent(section));
    return;
  }
  const nav = (id, label) => `<a href="#${id}" ${tab === id ? 'aria-current="page"' : ''}>${label}</a>`;
  const links = offline
    ? nav('today', 'Today') + nav('planner', 'Work') + nav('lunch', 'Lunch')
    : (firstParty ? '<a href="/#settings">Settings</a>' : nav('settings', 'Settings') + nav('classes', 'Class links')) +
      (data.user.admin ? nav('admin', 'Administration') : '');
  root.innerHTML = `<header class="manageBar"><div>
    <a class="homeLink" href="/">${icon('left')} Next Block</a>
    <nav aria-label="Account">${links}</nav>
    <span class="owner"></span>
    ${offline ? '' : '<button class="btn" id="lock">Lock</button>'}
    </div></header>
    <main id="main" tabindex="-1">${body}</main><footer>Next Block ${APP_VERSION} · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a></footer>`;
  root.querySelector('.owner').textContent = data.user.email || data.user.name;
  if (firstParty && !offline) {
    const lock = root.querySelector('#lock');
    lock.textContent = 'Sign out';
    lock.dataset.action = 'logout';
    return;
  }
  root.querySelector('#lock')?.addEventListener('click', async (e) => {
    const response = await fetch('/api/logout', { method:'POST', headers: { 'X-CSRF-Token':data.csrf } });
    if (!response.ok && response.status !== 401) { e.target.textContent = 'Retry lock'; return; }
    channel?.postMessage('locked');
    location.replace('/');
  });
}
export function settings() {
  if (firstParty) return;
  const grid = root.querySelector('.settings-grid');
  const groups = new Map();
  for (const card of grid.querySelectorAll('section.card')) {
    let id = Object.keys(sections).find((key) => sections[key].slice(1).some((selector) =>
      card.matches(selector) || card.querySelector(selector)));
    if (!id && card.previousElementSibling?.id === 'classroom-sync') id = 'connections';
    id ||= 'devices';
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(card);
  }
  const section = new URL(location.href).searchParams.get('section');
  const current = groups.has(section) ? section : 'connections';
  const nav = document.createElement('nav');
  nav.className = 'accountNav';
  nav.setAttribute('aria-label','Settings sections');
  for (const [key, [label]] of Object.entries(sections)) {
    if (!groups.has(key)) continue;
    const a = document.createElement('a');
    a.textContent = label;
    a.href = '/manage?section=' + key + '#settings';
    if (key === current) a.setAttribute('aria-current', 'page');
    nav.append(a);
  }
  const cards = document.createElement('div');
  cards.className = 'accountCards';
  cards.append(...groups.get(current));
  if (current === 'connections') {
    const calendar = document.createElement('section');
    calendar.className = 'card';
    calendar.innerHTML = '<h2>Calendar sync</h2><p>Publish your schedule and due work to Google Calendar or create a private subscription link.</p><a class="btn" href="/automation.html">Calendar settings →</a>';
    cards.append(calendar);
  }
  grid.replaceChildren(nav, cards);
  if (!firstParty) for (const button of grid.querySelectorAll('[data-action="link-provider"]')) {
    // Each provider must return to the origin where its authorization started.
    const a = document.createElement('a');
    a.href = issuer + '/#settings';
    a.textContent = button.textContent.trim() + ' ↗';
    a.className = button.className;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    button.replaceWith(a);
  }
  const title = root.querySelector('h1');
  if (title) title.textContent = sections[current][0];
  const intro = root.querySelector('.page-heading p');
  if (intro) intro.textContent = 'Account settings';
}
