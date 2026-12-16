import { icon } from './icons.js';

// Section IDs are shared with the native app and bookmarked account links.
const sections = {
  profile: ['Profile', 'users', 'name email grade lunch period account sign out refresh'],
  appearance: ['Appearance', 'sun', 'theme contrast spacing font motion sidebar dark light vivid accent'],
  colors: ['Block & tile colors', 'grid', 'palette dashboard blocks tiles custom'],
  schedule: ['Schedule & layouts', 'calendar', 'day week work classes rooms lunch assignments view next school'],
  classes: ['Classes & rooms', 'book', 'block names mapping links visibility courses hidden manual add edit rename'],
  connections: ['Connections', 'link', 'Google Classroom Apps Script Canvas token sync login'],
  calendar: ['Calendar sync', 'sync', 'Google Apple iCal feed export subscription links'],
  devices: ['App & notifications', 'bell', 'install device push reminders icon name alerts'],
  access: ['App access', 'shield', 'developer api OAuth tokens permissions connected apps'],
  privacy: ['Privacy & data', 'settings', 'classmates matching discovery offline reports reset export delete account diagnostics'],
};
export const settingsHash = () => /^#settings(?:\/|$)/.test(location.hash);
export function currentSection() {
  const id = location.hash.split('/')[1];
  return Object.hasOwn(sections,id) ? id : 'profile';
}
export function settingsMenu(id) {
  const entries = Object.entries(sections);
  return `<nav class="settingsMenu accountNav" aria-label="Settings sections">
    <label class="settingsSearch">${icon('search')}<input type="search" placeholder="Find a setting" aria-label="Find a setting"></label>
    <div class="settingsLinks">${entries.map(([key,[title,symbol]]) =>
      `<a href="#settings/${key}" ${key===id?'aria-current="page"':''}>${icon(symbol)}${title}</a>`).join('')}</div>
    <p hidden role="status">No settings match.</p>
    <label class="settingsSelect">${icon(sections[id][1])}<select aria-label="Settings section">${entries.map(([key,[title]]) =>
      `<option value="${key}" ${id===key?'selected':''}>${title}</option>`).join('')}</select></label>
  </nav>`;
}
export function bindMenu(menu) {
  const input = menu.querySelector('input');
  const links = [...menu.querySelectorAll('a')];
  menu.querySelector('select').onchange = e => location.hash = 'settings/' + e.target.value;
  input.oninput = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/);
    for (const link of links) {
      const [label,,terms] = sections[link.hash.split('/')[1]];
      link.hidden = !words.every(word => (label+' '+terms).toLowerCase().includes(word));
    }
    menu.querySelector('p').hidden = links.some(a => !a.hidden);
  };
  input.onkeydown = e => {
    if (e.key === 'Enter') links.find(a => !a.hidden)?.click();
  };
}
let prompt;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); prompt=event; });
window.addEventListener('appinstalled', () => { prompt=null; });

export async function mountSection(host, options) {
  const { section, csrf } = options;
  const root = host.querySelector('[data-account-content]');
  const lifetime = new AbortController();
  const signal = AbortSignal.any([options.signal,lifetime.signal]);
  function failure(message) {
    root.innerHTML = '<section class="panel stack"><p role="alert"></p><button class="btn" data-retry>Try again</button></section>';
    root.querySelector('p').textContent = message;
    root.querySelector('button').onclick = options.retry;
  }
  // Imports can hang before the first API request. Never leave an empty pane indefinitely.
  const timeout = setTimeout(() => {
    if (signal.aborted) return;
    lifetime.abort();
    failure('Settings took too long to load. Check your connection and try again.');
  },12000);
  try {
    if (section === 'calendar') {
      const { mountCalendar } = await import('./automation.js');
      if (!signal.aborted) await mountCalendar(root,host.querySelector('.toast'),csrf,signal);
      return;
    }
    const { mountAccount } = await import('./account-app.js');
    if (signal.aborted) return;
    await mountAccount(host, {
      ...options, signal, installPrompt:prompt,
      frame(body) {
        if (signal.aborted) return;
        root.innerHTML=body;
        root.querySelector('.page-heading')?.remove();
      },
      consumePrompt() { prompt=null; },
      navigate(tab) { location.hash = tab==='admin' ? 'admin' : 'settings/privacy'; },
    });
  } catch (error) {
    if (signal.aborted) return;
    lifetime.abort();
    failure(error.message || 'Could not load settings.');
  } finally {
    clearTimeout(timeout);
  }
}
