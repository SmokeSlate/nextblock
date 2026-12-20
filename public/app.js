import { taskConsent, pendingTasks, setTaskConsent } from './core/offline-data.js';
import { APP_VERSION } from './core/release-notes.js';
import { icon } from './icons.js';
import { Account, siteSession, siteLogout } from './api.js';
import { forgetToken, savedToken, loginChanged } from './remember.js';
import {
  BLOCKS,
  schoolDate,
  schoolMinutes,
  timeLabel,
  addDays,
  minutes,
  weekday,
  startOfWeek,
} from './core/schedule.js?v=72';

import { settingsHash, currentSection, settingsMenu, bindMenu, mountSection } from './settings.js';

let panelLifetime, accountChanged = false, savingSettings = false;
function lockSettings(locked) {
  savingSettings = locked;
  app.querySelectorAll('.settingsContent, #blockSettings, #accountSettings').forEach(el => { el.inert = locked; });
}
const $ = (q) => document.querySelector(q),
  app = $('#app'),
  loadingScreen = $('.loading');
const pages = {
  day: ['Schedule', 'calendar'],
  work: ['Work', 'tasks'],
  classes: ['Classes', 'book'],
  lunch: ['Lunch', 'food'],
  search: ['Search', 'search'],
  settings: ['Settings', 'settings'],
};
const schools = [
  ['north', 'North Campus', 'Upper School Dining', '#edc178'],
  ['south', 'South Campus', 'Dining Commons', '#8fc5aa'],
];
// Each palette supplies the app surfaces, A–G plus lunch/flex/other, and the four dashboard tiles.
const blockKeys = [...'ABCDEFG', 'L', 'X', 'H'];
const tileKeys = ['sky', 'lime', 'peach', 'lilac'];
const hexList = (values) => values.split(' ').map((value) => '#' + value);
function scheme(accent, paper, ink, night, blocks, tiles) {
  const blockColors = hexList(blocks),
    tileColors = hexList(tiles);
  return {
    accent,
    paper,
    ink,
    night,
    blocks: Object.fromEntries(blockKeys.map((k, i) => [k, blockColors[i]])),
    tiles: Object.fromEntries(tileKeys.map((k, i) => [k, tileColors[i]])),
  };
}
const palette = {
  Pine: scheme(
    '#214c42',
    '#f8f7f2',
    '#1e342f',
    '#17201f',
    'e6b381 8dc1ae a5bfee c5addf e4a7a2 dfc77f 93ccd6 d1d9a2 e8d9b6 c8d1cb',
    'c1d7ff d2f492 ffdabb e6d6fc',
  ),
  Indigo: scheme(
    '#41448b',
    '#f3f3fb',
    '#202342',
    '#18182c',
    'aba8fa 85bfd4 b9a1d9 f2aeaf 92a2ea ebc282 9ad2bb c1d199 e3cced c7cae0',
    'c5c5ff aae9dc ffd0bc e2c7f8',
  ),
  Cobalt: scheme(
    '#225992',
    '#f0f6fc',
    '#182f4b',
    '#101f31',
    '7ab3eb 76c8cf e7b27f a0b1f3 7ccbb1 e0a7b9 93ccf4 bdd99b c1d9eb b8cbdc',
    'a3d5ff a5ede8 ffe29e ccc9ff',
  ),
  Plum: scheme(
    '#723f64',
    '#fbf4f8',
    '#44253e',
    '#291d2a',
    'dd91b5 bf9add ecb992 a7b1e0 93c5b5 e89b99 c7a0c3 e8cba4 e6cedd d9c9d3',
    'eabedf e3cef9 ffdabe c5dff8',
  ),
  Clay: scheme(
    '#934532',
    '#fcf5ec',
    '#432e26',
    '#2b201d',
    'dd9177 e6b16b 8fb6ad dab3a6 d1a0ac abc58d e1c292 e7c57d f0cfbc d8cbbf',
    'ffbf9d cde1b6 ffdf91 e4c7bb',
  ),
  Ink: scheme(
    '#293038',
    '#f5f6f7',
    '#20262c',
    '#16191f',
    'a1b8d0 ccc1da 9bbfbb edba99 a4a9bd c6cf9f d89593 dbcfac ced4de c4c8cf',
    'c8dbec cde3db f0d6ba d5cee5',
  ),
  Lagoon: scheme(
    '#006566',
    '#eef8f7',
    '#103c3d',
    '#0e2428',
    '7ccac1 80bcdf e7bf77 7dcfa0 a49bd4 f1aa92 8ccedc d9df95 bde6ce b6d1cf',
    '92e4d9 ade4ff fce59d c8e2aa',
  ),
  Rose: scheme(
    '#983c58',
    '#fff4f3',
    '#492837',
    '#301a24',
    'f194ac f7b37b dca7e3 94c7ac e1b666 92bae6 f3a299 eac196 f3d0ce e2c8d2',
    'ffbcd3 ffc9b2 ffe395 d8c9ff',
  ),
  Graphite: scheme(
    '#282829',
    '#f3f3f2',
    '#232324',
    '#121213',
    '99999b cccccc acacac e0dfdd 929292 c2c2c1 a5a5a7 d2d2d4 dbdbdc cccccc',
    'd1d1d3 e5e5e5 c0c0c0 dbdbdc',
  ),
};
const layouts = ['Tile Kit', 'Home Base', 'Timeline', 'Daybook', 'Focus', 'Planner', 'Ledger'];
const defaults = {
  color: 'Pine',
  mode: 'System',
  blockStyle: 'Pastel',
  vivid: false,
  reduceMotion: false,
  compact: false,
  rooms: true,
  earlier: true,
  modern: true,
  lightRail: false,
  layout: 'Tile Kit',
  weekLayout: 'Columns',
  workLayout: 'By date',
  classLayout: 'Cards',
  mealLayout: 'Day first',
  next: true,
  due: true,
  meal: true,
  tomorrow: true,
};
const appleApp = navigator.userAgent.includes('NextBlock/Apple');
const storageName = appleApp ? 'this app' : 'this browser';
// Keep the original storage keys so upgrades retain saved themes and preferences.
const prefKey = 'nextblock.beta.preferences';
const libraryKey = 'nextblock.beta.themes.v1';
const themeKeys = ['color', 'mode', 'compact', 'lightRail', 'modern', 'blockStyle', 'vivid'];
const inPlacePrefs = new Set([
  'layout',
  'weekLayout',
  'workLayout',
  'classLayout',
  'mealLayout',
  'earlier',
  'rooms',
  'next',
  'due',
  'meal',
  'tomorrow',
  'reduceMotion',
]);
const colorKeys = [
  'accent',
  'paperLight',
  'paperDark',
  ...blockKeys.map((k) => 'block' + k),
  ...tileKeys.map((k) => 'tile' + k),
];
const vividGraphite = scheme(
  '#282829',
  '#f3f3f2',
  '#232324',
  '#121213',
  'ff9e52 43d7ac 6fa5ff b695ff ff758a f8ce4d 55d8ed b1df61 ffae6b c1c6d1',
  '77a6ff b8ed58 ffab68 c0a0ff',
);
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const workKey = (t) => JSON.stringify([t.source, t.course, t.id]);
let selectedPeriod = null,
  assignmentView = 'upcoming';
let prefs = { ...defaults },
  client = null,
  data = null,
  page = 'day',
  date = schoolDate(),
  filter = 'Open',
  loading = false,
  query = '',
  lastError = '',
  timer,
  writePending = false;
try {
  const saved = JSON.parse(localStorage.getItem(prefKey));
  if (saved) Object.assign(prefs, saved);
  if (!Object.hasOwn(palette, prefs.color)) prefs.color = defaults.color;
} catch {}
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
const D = (c, body, style = '') => `<div class="${c}" style="${style}">${body}</div>`;
const meta = (...args) => args.filter(Boolean).join(' · ');
const sub = (s) => D('sub', s),
  small = (s) => `<small>${s}</small>`,
  tag = (s) => `<span class="tag">${s}</span>`;
const h = (s, n = 2) => `<h${n}>${s}</h${n}>`,
  stack = (s, g) => D('stack', s, g ? 'gap:' + g + 'px' : ''),
  row = (a, b = '', cl = '') => D('bar ' + cl, a + b),
  line = (s) => D('flex', s);
const panel = (s, cl = '') => D('panel ' + cl, s),
  head = (s, b = '') => row(h(s), b, 'panehead'),
  title = (s, b = '') => row(h(s, 1), b, 'pagehead');
const button = (s, a, c = '', label = '', style = '', state = '') =>
  `<button type="button" class="${c}" data-action="${esc(a)}" ${label ? 'aria-label="' + esc(label) + '"' : ''} style="${style}" ${state}>${s}</button>`;
const btn = (s, a, c = '') => button(s, a, 'btn ' + c),
  sq = (i, a, label, c = '') => button(icon(i), a, 'square ' + c, label);
const segment = (labels, value, action) =>
  D(
    'switch',
    Object.entries(labels)
      .map(([k, t]) =>
        button(t, action + ':' + k, k === value ? 'on' : '', '', '', 'aria-pressed="' + (k === value) + '"'),
      )
      .join(''),
  );
const item = (s, info, action, lead = '', end = icon('chevron', 'tiny'), active = false) =>
  button(
    lead + D('grow', '<b>' + s + '</b>' + (info ? sub(info) : '')) + end,
    action,
    active ? 'item selectedRow' : 'item',
  );
const validColor = (value) => typeof value === 'string' && /^#[a-f0-9]{6}$/i.test(value);
const currentTheme = (p = prefs) => (p.vivid && p.color === 'Graphite' ? vividGraphite : palette[p.color]);
const blockColor = (k, p = prefs) =>
  validColor(p['block' + k]) ? p['block' + k] : currentTheme(p).blocks[k] || currentTheme(p).blocks.H;
const tileColor = (key, p = prefs) =>
  validColor(p['tile' + key]) ? p['tile' + key] : currentTheme(p).tiles[key];
const accentColor = (p = prefs) => (validColor(p.accent) ? p.accent : currentTheme(p).accent);
const channels = (hex) => hex.match(/[a-f0-9]{2}/gi).map((v) => parseInt(v, 16));
const luminance = (rgb) =>
  rgb.reduce(
    (l, v, i) =>
      l + [0.2126, 0.7152, 0.0722][i] * (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4),
    0,
  );
const onColor = (hex) => (luminance(channels(hex)) > 0.179 ? '#000' : '#fff');
const shadeCache = new Map();
function readableShade(hex, surface = false, limit = surface ? 0.46 : 0.15) {
  const key = hex.toLowerCase() + ':' + (surface ? 1 : 0) + ':' + limit;
  const cached = shadeCache.get(key);
  if (cached !== undefined) return cached;
  const rgb = channels(hex);
  while (surface ? luminance(rgb) < limit : luminance(rgb) > limit) {
    for (let i = 0; i < 3; i++)
      rgb[i] = surface ? Math.ceil(rgb[i] * 0.94 + 255 * 0.06) : Math.floor(rgb[i] * 0.96);
  }
  const result = 'rgb(' + rgb.join(' ') + ')';
  if (shadeCache.size >= 256) shadeCache.clear();
  shadeCache.set(key, result);
  return result;
}
const backgroundColor = (p, dark) => {
  const custom = p[dark ? 'paperDark' : 'paperLight'];
  if (validColor(custom)) return readableShade(custom, !dark, dark ? 0.038 : 0.78);
  return dark ? currentTheme(p).night : currentTheme(p).paper;
};
const paint = (k) => {
    const value = blockColor(k);
    const fill = validColor(prefs['block' + k]) && !isDark() ? readableShade(value, true) : value;
    return '--paint:' + value + ';--fill:' + fill + ';--on-paint:' + onColor(value);
  },
  badge = (k) => D('badge', esc(k), paint(k)),
  empty = (s) => panel(small(s), 'soft tip');
const word = '<img class="word" src="/icons/next-block-wordmark.svg" alt="Next Block">',
  mark = '<img src="/icons/brand-mark.svg" alt="" width="32" height="32">';
const illustration = '<div class="art"><img src="/icons/campus.svg" alt=""></div>';
const feature = (over, name, info, progress = '') =>
  D('feature', illustration + D('eyebrow', over) + D('display', name) + sub(info) + progress);
const dueDateFormat = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const pretty = (iso, options) => {
  const day = new Date(iso + 'T12:00:00');
  return options ? day.toLocaleDateString('en-US', options) : dueDateFormat.format(day);
};
const dayName = (d) => pretty(d, { weekday: 'long', month: 'short', day: 'numeric' }),
  shortDay = (d) => pretty(d, { weekday: 'short' }) + ' <b>' + Number(d.slice(-2)) + '</b>';
const weekDates = (d, schoolDaysOnly = false) => {
  const sunday = startOfWeek(d);
  return Array.from({ length: schoolDaysOnly ? 5 : 7 }, (_, i) =>
    addDays(sunday, i + (schoolDaysOnly ? 1 : 0)),
  );
};
const time = (t) => timeLabel(t).split(' ')[0];
const accessLink = '<a href="/#settings/access">App access</a>';
const help =
  'In ' +
  accessLink +
  ', create a personal token. Paste it here to load your schedule and work.';
const isDark = (p = prefs) => (p.mode === 'System' ? systemDark.matches : p.mode === 'Dark');
function theme() {
  const dark = isDark(),
    theme = currentTheme();
  const control = readableShade(accentColor());
  app.classList.toggle('still', !!prefs.reduceMotion);
  app.classList.toggle('dense', !!prefs.compact);
  app.classList.toggle('dark', dark);
  app.dataset.blocks = prefs.blockStyle;
  app.classList.toggle('vivid', !!prefs.vivid);
  const set = (name, value) => app.style.setProperty('--' + name, value);
  set('green', control);
  set('chosen', accentColor());
  set('on-chosen', onColor(accentColor()));
  set('logo-invert', onColor(accentColor()) === '#fff' ? 1 : 0);
  app.classList.toggle('serifHeadings', !prefs.modern);
  set('paper', backgroundColor(prefs, dark));
  set(
    'card',
    dark ? 'color-mix(in srgb,var(--paper) 94%,white)' : 'color-mix(in srgb,var(--paper) 22%,white)',
  );
  set('ink', dark ? 'color-mix(in srgb,' + theme.paper + ' 70%,white)' : theme.ink);
  for (const key of tileKeys) {
    set('tile-' + key, dark || prefs.vivid ? tileColor(key) : readableShade(tileColor(key), true));
    set('on-' + key, onColor(tileColor(key)));
  }
  document.querySelector('meta[name="theme-color"]').content = prefs.vivid ? accentColor() : control;
}
const accountChannel = 'BroadcastChannel' in window ? new BroadcastChannel('nextblock-account') : null;
accountChannel?.addEventListener('message', ({ data: event }) => {
  if (event?.type === 'dismissPosts' && data && event.user === data.person.id) {
    markDismissed(event.ids);
    return;
  }
  if (event === 'updated' && client && data) {
    if ($('dialog[open]') || document.activeElement?.matches('input,select,textarea')) {
      notify('Account updated. Refresh when you finish editing.');
    } else refresh();
  }
});
function adminLink() {
  return `<a class="manageLink btn flat" href="/manage#admin" target="_blank" rel="noopener noreferrer">${icon('shield')}<span>Administration</span>${icon('external', 'tiny')}</a>`;
}
function manualRow(entry) {
  const blocks = BLOCKS.map(b => `<option value="${b}" ${entry.block === b ? 'selected' : ''}>Block ${b}</option>`).join('');
  return `<div class="manualRow" data-manual-id="${esc(entry.id)}">
    <label>Class name<input class="field" name="manualName" maxlength="100" required placeholder="Class name" value="${esc(entry.name)}"></label>
    <label>Block<select class="field" name="manualBlock"><option value="">No block</option>${blocks}</select></label>
    <label>Room<input class="field" name="manualRoom" maxlength="100" placeholder="Optional" value="${esc(entry.room)}"></label>
    ${sq('trash','removeManual','Remove manual class')}
  </div>`;
}
function blockSettings() {
  const slots = BLOCKS.map(b => {
    const course = data.presentation.courseForBlock(b);
    return `<div class="blockEdit">${badge(b)}
      <input class="field" aria-label="Block ${b} name" name="name-${b}" maxlength="100" placeholder="${esc(course?.name || 'Block '+b)}" value="${esc(data.settings.blockNames?.[b])}">
      <input class="field" aria-label="Block ${b} room" name="room-${b}" maxlength="100" placeholder="${esc(course?.room || 'Room')}" value="${esc(data.settings.rooms?.[b])}">
    </div>`;
  }).join('');
  const linked = data.courses.filter(c=>!c.scheduleOnly && c.source!=='manual')
    .sort((a,b)=>(a.block||'Z').localeCompare(b.block||'Z'));
  const names = linked.map(c => {
    const original = c.originalName || c.name;
    return `<label class="courseNameEdit">${c.block ? badge(c.block) : icon('book')}
      <input class="field" aria-label="Class name for ${esc(original)}" data-rename-course="${esc(c.id)}"
        maxlength="100" value="${esc(c.name)}" placeholder="${esc(original)}" title="${esc(original)}">
    </label>`;
  }).join('');
  return `<form id="blockSettings" class="stack">
    <div class="classEditors">
    <section class="panel stack blockSettings">
      ${head('Block names & rooms')}
      ${small('These labels appear on your schedule. Clear a field to use the class details.')}
      <div class="blockEdit blockLabels" aria-hidden="true"><span></span><span>Schedule name</span><span>Room</span></div>
      ${slots}
    </section>
    ${names ? `<section class="panel stack linkedNames">
      ${head('Class names')}
      ${small('These names appear in Classes and Work. Clear a field to restore the school name.')}
      <div class="blockLabels" aria-hidden="true">Display name</div>
      ${names}
    </section>` : ''}
    </div>
    <section class="panel stack manualSettings">
      ${head('Manual classes',btn(icon('plus','tiny')+' Add class','addManual'))}
      ${small('Add a class without Google Classroom or Canvas. Choose a block to include it on your schedule.')}
      <div id="manualRows">${(data.settings.manualClasses||[]).map(manualRow).join('')}</div>
    </section>
    <div class="error" role="alert"></div>
    <button class="btn primary" type="submit">Save changes</button>
  </form>`;
}
function addManual() {
  const rows = $('#manualRows');
  if (rows.childElementCount >= 100) return notify('You can save up to 100 manual classes.');
  rows.insertAdjacentHTML('beforeend',manualRow({id:'manual:'+crypto.randomUUID()}));
  rows.lastElementChild.querySelector('input').focus();
  rows.lastElementChild.scrollIntoView({block:'center'});
}
function accountFields() {
  const s = data.settings || {};
  const options = (key, choices) => choices.map(([value, label]) =>
    `<option value="${value}" ${(s[key] || '') === value ? 'selected' : ''}>${label}</option>`).join('');
  return `<form id="accountSettings" class="stack">
    <label>Display name<input class="field" name="displayName" maxlength="80" required autocomplete="name" value="${esc(data.person.name)}"></label>
    <label>Grade<select class="field" name="grade">${options('grade', [['','Unspecified'], ...['9','10','11','12'].map(g=>[g,'Grade '+g])])}</select></label>
    <label>Lunch period<select class="field" name="lunchVariant">${options('lunchVariant', [['','Use school schedule'],['variant1','Later lunch · Grades 9–10'],['variant2','Earlier lunch · Grades 11–12']])}</select></label>
    <div class="error" role="alert"></div>
    <button class="btn primary" type="submit">Save account settings</button>
    ${small('Changes sync across your devices. Appearance stays on this device.')}

  </form>`;
}
function classHash(c) {
  return c.scheduleOnly ? '#classes/block/' + encodeURIComponent(c.block)
    : '#classes/course/' + encodeURIComponent(c.id);
}
function currentCourse() {
  return data.courses.find(c => classHash(c) === location.hash);
}
function notificationPage(hash = location.hash) {
  if (hash === '#classes') return 'classes';
  if (/^#classes\/(course|block)\/[^/]+$/.test(hash)) return 'course';
  if (hash === '#planner' || hash === '#reminders') return 'work';
  if (hash === '#lunch') return 'lunch';
  if (hash === '#today') return 'day';
}
function returnPath(value) {
  if (!value || !value.startsWith('/')) return '';
  const url = new URL(value, location.origin);
  return url.origin === location.origin &&
    (['/manage', '/automation.html', '/oauth/native/connect', '/oauth/authorize'].includes(url.pathname) ||
     (url.pathname === '/' && (/^#settings(?:\/[a-z]+)?$/.test(url.hash) || notificationPage(url.hash)) && !url.search))
    ? url.pathname + url.search + url.hash : '';
}
const params = new URLSearchParams(location.search);
const requestedPath = returnPath(params.get('oauth_return') || params.get('return_to'));
async function schoolLogin() {
  const box = $('#oauth');
  box.innerHTML = small('Checking school sign-in…');
  const config = await fetch('/api/public/config', { cache: 'no-store' }).then(r => {
    if (!r.ok) throw Error();
    return r.json();
  }).catch(() => null);
  if (!config) {
    box.innerHTML = btn('Retry sign-in', 'retrySchool');
    box.querySelector('button').onclick = schoolLogin;
    return;
  }
  const choices = [
    [config.providers?.google, '/auth/google/start', 'Continue with Google'],
    [config.providers?.canvas, '/auth/canvas/start', 'Continue with Canvas'],
    [config.appsScriptReady, '/auth/apps-script', 'Connect Google Classroom'],
  ];
  const beta = location.hostname === 'beta.nextblock.fyi';
  if ((beta || navigator.userAgent.includes('WickCentralTauri')) && !config.demo) {
    box.replaceChildren();
    for (const [enabled,path,label] of choices) {
      if (!enabled) continue;
      const action=document.createElement('button');
      action.className='btn primary';
      action.textContent=label;
      action.onclick=async()=>{
        const modal=document.createElement('dialog');
        modal.setAttribute('aria-label','Approve sign-in');
        modal.className='nativeApproval';
        app.append(modal);
        action.disabled=true;
        try {
          const {nativeSignIn}=await import('./core/native-login.js');
          await nativeSignIn(path.split('/')[2].replace('apps-script',''),{
            modal,h:esc,accountSite:beta ? 'https://nextblock.fyi' : undefined,openModal(title,body){
              modal.innerHTML='<h2>'+esc(title)+'</h2>'+body+'<button type="button" class="btn flat">Cancel</button>';
              modal.querySelector('button').onclick=()=>modal.close();
              modal.showModal();
            },
          });
        } catch(error) { $('.signin .error').textContent=error.message; }
        finally { modal.remove(); action.disabled=false; }
      };
      box.append(action);
    }
    if(!box.children.length)box.textContent='Use a personal token to sign in.';
    return;
  }
  box.innerHTML = choices.filter(([enabled]) => enabled).map(([, path, label]) =>
    `<a class="btn primary" href="${path}">${label} ${icon('arrow')}</a>`).join('') ||
    small('School sign-in is unavailable. You can still use a personal token.');
  box.querySelectorAll('a').forEach(a => a.onclick = () => {
    const path = requestedPath || (location.hash === '#admin' ? '/manage#admin' : settingsHash() || notificationPage() ? '/' + location.hash : '');
    if (path) sessionStorage.setItem('nextblock.return', JSON.stringify({path, expires: Date.now()+600000}));
  });
  if (config.demo) {
    box.innerHTML = '<button class="btn primary" id="demoLogin">Open demo</button>';
    $('#demoLogin').onclick = async () => {
      await fetch('/api/demo',{method:'POST'});
      location.reload();
    };
  }
}
async function restoreSchool() {
  const session = await siteSession();
  // An offline sign-out can originate in the cached account shell.
  let deferred;
  try { deferred = localStorage.getItem('wickcentral-pending-logout'); } catch {}
  if (deferred) {
    let endpoint;
    try { endpoint = JSON.parse(deferred)?.endpoint; } catch {}
    if (session) await siteLogout(session.csrf, endpoint);
    await forgetToken().catch(() => {});
    localStorage.removeItem('wickcentral-pending-logout');
    loginChanged();
    return login();
  }
  if (settingsHash()) page = 'settings';
  else if (notificationPage()) page = notificationPage();
  if (session) {
    let pending;
    try { pending = JSON.parse(sessionStorage.getItem('nextblock.return')); } catch {}
    sessionStorage.removeItem('nextblock.return');
    const path = requestedPath || (pending?.expires > Date.now() ? returnPath(pending.path) : '');
    if (path.startsWith('/#')) {
      history.replaceState({}, '', path);
      page = notificationPage() || 'settings';
    } else if (path) return location.replace(path);
    if (location.hash === '#admin') return location.replace('/manage#admin');
    if (params.has('auth_error')) {
      history.replaceState({}, '', '/' + location.hash);
      await connect(session);
      if (data) notify(params.get('auth_error'));
      return;
    }
    return connect(session);
  }
  if (requestedPath || params.has('auth_error') || location.hash === '#admin') return login(params.get('auth_error') || '');
  const saved = await savedToken().catch(() => null);
  if (saved) return connect(saved,'restored');
  login();
}
const guideLinks = '<nav class="guideLinks" aria-label="Policies"><a href="/privacy">Privacy policy</a><a href="/terms">Terms of use</a></nav>';
function login(message = '', tokenMode = false) {
  theme();
  app.innerHTML = `<main class="login"><section class="welcome">
 <div class="brand">${mark}${word}</div>
 <div class="intro"><h1>Your school day,<br>in one place.</h1><p>Classes, assignments, and both lunch menus.</p></div>
 <img class="campus" src="/icons/campus.svg" alt=""></section>
 <section class="signin"><div class="stack">
 <div>${tag('Next Block ' + APP_VERSION)}<h1>Sign in to Next Block</h1><p>${'Connect your school account to load your classes and assignments.'}</p></div>
 <div id="oauth" class="stack">
 <button type="button" id="oauthStart" class="btn primary">Continue with school account ${icon('arrow')}</button>
 </div>
 <div role="alert" class="error">${esc(message)}</div>
 <details id="tokenMode" ${tokenMode ? 'open' : ''}><summary>Use a personal token instead</summary>
 <form id="login" class="stack" autocomplete="off">
 <label>Personal token<input required type="password" class="field" id="token" placeholder="wc_pat_…" maxlength="96" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
 <label class="flex"><input type="checkbox" id="remember" checked> Stay signed in for 30 days</label>
 <button class="btn">Connect with token ${icon('arrow')}</button></form>
 <p>${help}</p></details>
 <div class="privacy">${icon('shield')}${small('Sign out in Settings when using a shared device.')}</div>
 ${guideLinks}
 </div></section></main>`;
  return schoolLogin();
}

function restoreLogin() {
  return restoreSchool().catch(() => login('Could not check your sign-in. Try again.'));
}

async function signOut(message = '') {
  const { csrf } = client || {};
  try {
    snapshotRequest?.abort();
    if (csrf) await siteLogout(csrf);
    await forgetToken().catch(() => {});
  } catch {
    return notify('Sign-out failed. Check your connection and retry.');
  }
  disconnect(message, !!message && !csrf);
  accountChannel?.postMessage('locked');
  try {
    setTaskConsent(null);
    localStorage.removeItem('wickcentral-offline-consent');
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_OFFLINE_SNAPSHOT' });
  } catch {}
  loginChanged();
}
function disconnect(message = '', tokenMode = false) {
  panelLifetime?.abort();
  accountChanged = false;
  savingSettings = false;
  if (settingsHash() || notificationPage()) history.replaceState({}, '', '/');
  selectedPeriod = null;
  assignmentView = 'upcoming';
  client?.close();
  client = null;
  data = null;
  query = '';
  lastError = '';
  filter = 'Open';
  page = 'day';
  date = schoolDate();
  loading = false;
  writePending = false;
  login(message, tokenMode);
}
function problem(e) {
  if (e.status === 401 && client?.csrf) {
    // An expired tab must never sign out the session that replaced it.
    snapshotRequest?.abort();
    return disconnect('Your school session changed. Reload to reconnect.');
  }
  if (e.status === 401) return signOut(e.message);
  lastError =
    e instanceof TypeError
      ? 'Unable to reach Next Block. Check your connection and retry.'
      : e.name === 'TimeoutError'
        ? 'Next Block took too long. Retry in a moment.'
        : e.message;
  if (!data) disconnect(lastError, true);
  else if (!deferTaskRefresh()) render(true);
}
async function connect(token, mode) {
  if (loading) return;
  try {
    const account = new Account(token);
    client = account;
    account.remembered = mode === 'restored';
    loadingScreen.querySelector('span').textContent = 'Loading your schedule…';
    app.replaceChildren(loadingScreen);
    await refresh(true, mode === 'save');
  } catch (e) {
    problem(e);
  }
}
function nextDay(d) {
  return [...data.days.values(), ...(data.lookAhead || [])].find(
    (day) => day.date > d && day.open && (day.slots.length || day.exception?.midterms),
  )?.date;
}
// Search past long breaks without making the initial page or its lunch data wait.
async function extendPreview() {
  const snapshot = data;
  if (snapshot.checkingDays || snapshot.lookAhead || snapshot.lookAheadError) return;
  snapshot.checkingDays = true;
  const start = addDays([...snapshot.days.keys()].at(-1), 1);
  try {
    const result = await client.request('schedule?start=' + start + '&days=90');
    snapshot.lookAhead = result.data;
  } catch (e) {
    if (data === snapshot && e.status === 401) return problem(e);
    snapshot.lookAheadError = true;
  } finally {
    snapshot.checkingDays = false;
  }
  if (data === snapshot && $('.pendingDay')) $('.pendingDay').outerHTML = nextDayPreview(nextDay(date));
}
// The account shell reads the same limited snapshot when the dashboard is offline.
let snapshotRequest;
async function refreshOffline(account,view) {
  if (!account.csrf || !('serviceWorker' in navigator)) return;
  const enabled=()=>account===client && localStorage.getItem('wickcentral-offline-consent')==='1';
  try {
    if (!enabled()) return;
    snapshotRequest?.abort();
    const request=snapshotRequest=new AbortController();
    const [registration,{createOfflineSnapshot},response]=await Promise.all([
      navigator.serviceWorker.ready,import('./core/offline-data.js'),
      fetch('/api/bootstrap',{cache:'no-store',signal:AbortSignal.any([request.signal,AbortSignal.timeout(12000)])}),
    ]);
    if(!response.ok)return;
    const source=await response.json();
    if(request.signal.aborted || !enabled() || source.csrf!==account.csrf || source.user.id!==view.person.id)return;
    const {blockNames,rooms}=view.presentation.calendarSettings();
    const snapshot=createOfflineSnapshot({data:source,includeTasks:taskConsent(source.user.id),blockNames,rooms});
    registration.active?.postMessage({type:'SAVE_OFFLINE_SNAPSHOT',snapshot});
  } catch { /* Leave the previous valid snapshot intact on a failed refresh. */ }
}
function deferTaskRefresh() {
  const dialog = $('dialog[open] :is(.taskEditor, #estimate)')?.closest('dialog');
  if (!dialog) return false;
  // The editor's list index belongs to the current snapshot. Keep both until
  // the draft closes, then fetch again unless saving already refreshed it.
  const snapshot = data;
  dialog.addEventListener('close', () => {
    if (data === snapshot && !dialog.open) void refresh();
  }, {once: true});
  return true;
}
async function refresh(initial = false, remember = false) {
  if (loading || !client || writePending) return;
  const active = client;
  loading = true;
  lastError = '';
  app.classList.add('refreshing');
  try {
    const next = await active.load(date);
    if (active !== client) return;
    let warning = next.pendingTimes ? 'Some due times are saved only here. Refresh to retry syncing.' : '';
    if (remember) {
      try {
        await active.remember();
      } catch {
        warning = 'Next Block could not save your login. Reloading will sign you out.';
      }
      if (active !== client) return;
    }
    if (deferTaskRefresh()) return;
    const previousPosts = data?.stream?.data;
    const previousIds = previousPosts && !data.stream.error && new Set(previousPosts.map(post => post.id));
    const newAlerts = previousIds && next.stream?.data.filter(post =>
      !post.dismissed && !previousIds.has(post.id));
    data = next;
    void refreshOffline(active,next);
    render(!initial);
    if (initial) showPage(null, date);
    if (warning) notify(warning);
    else if (newAlerts?.length) notify(newAlerts.length === 1 ? 'New Classroom post. Open the bell to read it.' :
      newAlerts.length + ' new Classroom posts. Open the bell to read them.');
    return true;
  } catch (e) {
    if (active === client) problem(e);
  } finally {
    if (active === client) {
      loading = false;
      app.classList.remove('refreshing');
    }
  }
}
function notify(s, success = false) {
  clearTimeout(timer);
  $('#app > .toast')?.remove();
  const box = document.createElement('div');
  box.className = 'toast';
  box.setAttribute('role', 'status');
  box.innerHTML = (success ? icon('check') : '') + esc(s);
  app.append(box);
  timer = setTimeout(() => box.remove(), 3800);
}
const indexOfCourse = (id) => data.courses.findIndex((c) => !c.scheduleOnly && c.id === id);
const courseName = (id) => esc(data.courses[indexOfCourse(id)]?.name || 'Personal task');
function rail() {
  const current = page === 'week' ? 'day' : page === 'course' ? 'classes' : page;
  const name = data.person.name || data.person.email || 'Account';
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();
  const nav = (keys) =>
    keys
      .map((k) =>
        button(
          icon(pages[k][1]),
          'go:' + k,
          current === k ? 'square on' : 'square',
          pages[k][0],
          '',
          current === k ? 'aria-current="page"' : '',
        ),
      )
      .join('');
  return `<nav aria-label="Main" class="iconrail ${prefs.lightRail ? 'skin' : ''}">${button(mark, 'go:day', 'mark', 'Next Block') + nav(['day', 'work', 'classes', 'lunch']) + D('spacer', '') + sq('sync', 'refresh', 'Refresh', 'sync') + nav(['search', 'settings']) + button(esc(initials), 'profile', 'avatar', 'Account', '', 'popovertarget="profileMenu"')}</nav>
  <section id="profileMenu" popover aria-label="Account options">
    <div class="profileName"><b>${esc(name)}</b>${data.person.email && name !== data.person.email ? sub(esc(data.person.email)) : ''}</div>
    ${btn(icon('users') + 'Profile settings', 'section:profile', 'flat')}
    ${data.person.admin ? adminLink() : ''}
    ${btn(icon('link') + 'Connections', 'connections', 'flat')}
    ${btn(icon('settings') + 'Appearance', 'appearance', 'flat')}
    ${btn(icon('sync') + 'Refresh data', 'refresh', 'flat')}
    ${btn(icon('logout') + 'Sign out', 'logout', 'flat')}
  </section>`;
}
function periods(d, days = data.days) {
  const now = schoolMinutes();
  const today = d === schoolDate();
  return ((days.get(d) || data.lookAhead?.find((day) => day.date === d))?.slots || []).map((s, i) => {
    const k = s.block,
      c =
        k &&
        (data.presentation.courseForBlock(k) ||
          data.courses.find((entry) => entry.scheduleOnly && entry.block === k)),
      lunch = s.type === 'lunch' || s.containsLunch;
    return {
      i,
      k: k || (lunch ? 'L' : s.type === 'flex' || s.label === 'Flex' ? 'X' : 'H'),
      type: s.type,
      name: esc(k ? data.presentation.nameForBlock(k) : s.label),
      room: prefs.rooms && k ? esc(data.presentation.roomForBlock(k)) : '',
      start: s.start,
      end: s.end,
      lunch,
      live: today && minutes(s.start) <= now && now < minutes(s.end),
      past: today && minutes(s.end) <= now,
      action: lunch ? 'menus:' + d : c ? 'class:' + data.courses.indexOf(c) : 'period:' + d + ':' + i,
    };
  });
}
const periodMark = (b) => (/^[A-G]$/.test(b.k) ? b.k : icon(b.lunch ? 'food' : 'clock', 'tiny'));
const periodBadge = (b) => D('badge', periodMark(b), paint(b.k));
const periodProgress = (b) => {
  if (!b.live) return '';
  const duration = minutes(b.end) - minutes(b.start);
  const left = Math.max(0, minutes(b.end) - schoolMinutes());
  const elapsed = Math.max(0, 1 - left / duration);
  return `<div class="ruler" role="progressbar" aria-label="${b.name} progress"
    aria-valuenow="${Math.floor(elapsed * 100)}" aria-valuetext="${Math.ceil(left)} min left">
    <i style="transform:scaleX(${elapsed});--remaining:${left * 60}s"></i></div>`;
};
const dayButton = (d, action) =>
  button(
    shortDay(d),
    action + ':' + d,
    'daybutton' + (date === d ? ' active' : '') + (d === schoolDate() ? ' today' : ''),
    dayName(d),
    '',
    'aria-pressed="' + (date === d) + '"',
  );
const strip = () =>
  D(
    'gridweek',
    weekDates(date)
      .map((d) => dayButton(d, 'date'))
      .join(''),
  );
const arrows = () =>
  line(
    sq('left', 'shift:-7', 'Previous week') + btn('Today', 'today') + sq('chevron', 'shift:7', 'Next week'),
  );
const add = () => btn(icon('plus', 'tiny') + ' Add task', 'add', 'primary');
const meal = (day, i) => data.meals.get(day + ':' + schools[i][0]);
const dish = (day, i) =>
  esc(meal(day, i)?.title || ([0, 6].includes(weekday(day)) ? 'Weekend' : 'Not published'));
const mealBox = (d) =>
  panel(
    head('Lunch', btn('Both menus ' + icon('arrow', 'tiny'), 'lunch:' + d, 'flat')) +
      schools
        .map(([, name], i) =>
          button('<b>' + name + '</b>' + small(dish(d, i)), 'menu:' + d + ':' + i, 'schoolLunch'),
        )
        .join(''),
  );
const due = (t) => meta(t.date ? pretty(t.date) : 'No date', esc(t.time).replace(' ', '&nbsp;'));
const activeWork = () => data.work.filter((w) => !w.done);
function upcoming() {
  const today = schoolDate(), now = schoolMinutes();
  const rows = [];
  for (const [index, task] of data.work.entries()) {
    if (task.done || isOverdue(task, today, now)) continue;
    rows.push([index, task]);
    if (rows.length === 4) break;
  }
  return panel(
    head('Upcoming', btn('All work', 'go:work', 'flat')) +
      (rows
        .map(([index, t]) =>
          button(
            D('workDot', '', paint(data.courses[indexOfCourse(t.course)]?.block)) +
              D('grow', D('worktitle', esc(t.title)) + small(due(t))) +
              icon('chevron', 'tiny'),
            'task:' + index,
            'quickrow',
          ),
        )
        .join('') || small('Nothing due.')),
    'quickwork',
  );
}
function daySide(d) {
  const blocks = periods(d),
    next = blocks.find((b) => !b.past && !b.live);
  const parts = [];
  if (prefs.next && next)
    parts.push(
      button(
        feature(
          d === schoolDate() ? 'Up next' : 'First period',
          next.name,
          meta(time(next.start) + ' – ' + time(next.end), next.room),
        ),
        next.action,
        'featurebtn',
      ),
    );
  if (prefs.due) parts.push(upcoming());
  if (prefs.meal) parts.push(mealBox(d));
  return parts.length ? D('stack dailySide', parts.join('')) : '';
}
function timetable(days, rows = false) {
  return D(
    rows ? 'weekRows' : 'timetable',
    days
      .map((d) => {
        const exams = data.days.get(d)?.exception?.midterms;
        if (exams) {
          const cards = exams.map(({ label, time }) =>
            button(small(esc(time)) + '<b>' + esc(label) + '</b>', 'day:' + d,
              'tile examTile' + (label === 'Conflicts' ? ' conflict' : '')),
          ).join('');
          return D('weekDay', dayButton(d, 'day') + cards);
        }
        const slots = periods(d);
        const tiles = slots
          .map((b) =>
            button(
              row('<b>' + b.name + '</b>', b.live ? tag('Now') : D('tileCode', periodMark(b))) +
                small(meta(time(b.start) + ' – ' + time(b.end), b.room)) +
                periodProgress(b),
              b.action,
              'tile paint' + (b.live ? ' live' : ''),
              '',
              paint(b.k),
            ),
          )
          .join('');
        const closed = D(
          'closedDay',
          icon('calendar') + small(esc(data.days.get(d)?.reason || 'No classes')),
        );
        return D('weekDay', dayButton(d, 'day') + (tiles || closed));
      })
      .join(''),
    '--days:' +
      days.length +
      ';--periods:' +
      Math.max(0, ...days.map((d) => data.days.get(d)?.exception?.midterms?.length || data.days.get(d)?.slots.length || 0)),
  );
}
const orbit =
  '<svg class="orbit" viewBox="0 0 280 280" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2">' +
  Array.from(
    { length: 9 },
    (_, i) => `<ellipse cx="140" cy="140" rx="136" ry="40" transform="rotate(${i * 20} 140 140)"/>`,
  ).join('') +
  '</svg>';

function assignmentPanel() {
  const tomorrow = addDays(date, 1);
  const chosen = assignmentView === 'day' ? date : assignmentView === 'tomorrow' ? tomorrow : null;
  const today = schoolDate();
  const label = (d) =>
    d === today
      ? 'Today'
      : d === addDays(today, 1)
        ? 'Tomorrow'
        : pretty(d, { month: 'short', day: 'numeric' });
  const pool = data.work.filter((t) => (chosen ? t.date === chosen : !t.date || t.date >= date));
  const open = pool.filter((t) => !t.done);
  const completed = pool.length - open.length;
  const shown = [...open, ...pool.filter((t) => t.done)].slice(0, prefs.layout === 'Tile Kit' ? 10 : 5);
  const timed = open.filter((t) => t.estimate != null);
  const total = timed.reduce((sum, t) => sum + t.estimate, 0);
  const status = timed.length
    ? total + ' min estimated for ' + timed.length + ' of ' + open.length
    : completed + ' of ' + pool.length + ' done';
  const progress = `<progress value="${completed}" max="${pool.length || 1}" aria-label="Assignment progress"></progress>`;
  return panel(
    row(h('Assignments'), tag(open.length + ' left')) +
      progress +
      segment(
        {
          upcoming: 'Upcoming',
          day: label(date),
          tomorrow: label(tomorrow),
        },
        assignmentView,
        'assignmentView',
      ) +
      D(
        'assignmentList',
        shown.length
          ? workRows(shown, true)
          : sub(
              chosen
                ? 'Nothing due ' +
                    (chosen === today || chosen === addDays(today, 1)
                      ? label(chosen).toLowerCase()
                      : 'on ' + pretty(chosen)) +
                    '.'
                : 'No upcoming assignments.',
            ),
      ) +
      row(
        small(pool.length ? status : ''),
        btn('All work ' + icon('arrow', 'tiny'), 'go:work', 'flat'),
        'assignmentFooter',
      ),
    'assignments',
  );
}
const timeRemaining = (b) => Math.ceil(minutes(b.end) - schoolMinutes()) + ' min left';
const periodInfo = (b) => meta(b.room, b.live ? timeRemaining(b) : time(b.start) + ' – ' + time(b.end));

function kitBlocks(blocks) {
  const cards = blocks.map((b) => {
    const symbol = periodMark(b);
    const range = '<time>' + time(b.start) + '</time> – <time>' + time(b.end) + '</time>';
    return button(
      D('kitTimes', D('kitSymbol', symbol) + D('', range)) +
        D(
          'kitSubject',
          '<b>' +
            b.name +
            '</b>' +
            (b.room || b.live ? D('kitLocation', small(b.room) + (b.live ? tag('Now') : '')) : ''),
        ) +
        periodProgress(b),
      b.action,
      'kitPeriod paint' + (b.live ? ' live' : b.past ? ' past' : ''),
      '',
      paint(b.k),
    );
  });
  return '<div class="kitBlocks" role="group" aria-label="Schedule">' + cards.join('') + '</div>';
}

function tileKit(slots, blocks) {
  const first = slots.find((b) => b.live) || slots.find((b) => !b.past) || slots.at(-1);
  const next = slots[first.i + 1];
  const last = slots.at(-1);
  const mealSlot = slots.find((b) => b.lunch);
  const tiles = [
    [
      'current',
      first.live ? 'Now' : first.past ? 'Day complete' : first.i ? 'Up next' : 'First period',
      first.name,
      periodInfo(first),
      'clock',
      first.action,
    ],
  ];
  if (prefs.next && next)
    tiles.push([
      'next',
      first.live ? 'Next' : 'Then',
      next.name,
      meta(next.room, timeLabel(next.start)),
      'book',
      next.action,
    ]);
  tiles.push(...dailyTiles(mealSlot));
  tiles.push(['bell', 'Last bell', time(last.end), last.name, 'bell', 'agenda']);
  const cards = tiles.map(([key, label, name, info, symbol, action], i) =>
    button(
      row(D('kitLabel', label), icon(symbol)) +
        (i ? '' : orbit) +
        D('kitText', D('kitTitle', name) + D('kitInfo', info)) +
        (i ? '' : D('kitOpen', periodProgress(first) + 'Open ' + icon('arrow', 'tiny'))),
      action,
      'kitTile kit-' + key + (i ? '' : ' featured'),
    ),
  );
  return D('kitGrid', cards[0] + kitBlocks(blocks) + D('kitOther', cards.slice(1).join('')));
}

function dailyTiles(mealSlot) {
  const tiles = [];
  const today = date === schoolDate();
  const dueNow = activeWork().filter((t) => t.date === date);
  const task = dueNow[0];
  if (prefs.meal)
    tiles.push([
      'lunch',
      'Lunch',
      mealSlot ? time(mealSlot.start) : 'Menus',
      schools.map((s, i) => D('kitDish', '<b>' + s[1] + '</b> · ' + dish(date, i))).join(''),
      'food',
      'menus:' + date,
    ]);
  if (prefs.due)
    tiles.push([
      'due',
      today ? 'Due today' : 'Due ' + pretty(date, { month: 'short', day: 'numeric' }),
      task ? esc(task.title) : 'All clear',
      task
        ? meta(
            esc(task.time),
            courseName(task.course),
            dueNow.length > 1 ? '+' + (dueNow.length - 1) + ' more' : '',
          )
        : 'Nothing left for this date',
      'check',
      task ? 'task:' + data.work.indexOf(task) : 'due:' + date,
    ]);
  return tiles;
}

function examKit(exams) {
  const sessions = exams.map(({ label, time }, i) =>
    button(
      row(D('kitLabel', i ? 'Midterms · Afternoon' : 'Midterms · Morning'), icon(i ? 'book' : 'clock')) +
        (i ? '' : orbit) +
        D('kitText', D('kitTitle', esc(label)) + D('kitInfo', esc(time))) +
        D('kitOpen', 'View week ' + icon('arrow', 'tiny')),
      'go:week',
      'kitTile featured ' + (i ? 'kit-next' : 'kit-current'),
    ),
  );
  const extras = dailyTiles().map(([key, label, name, info, symbol, action]) =>
    button(
      row(D('kitLabel', label), icon(symbol)) + D('kitText', D('kitTitle', name) + D('kitInfo', info)),
      action,
      'kitTile kit-' + key,
    ),
  );
  return D('kitGrid examGrid', sessions.join('') + extras.join(''));
}

function homeBase(blocks) {
  const picked =
    blocks.find((b) => b.i === selectedPeriod) ||
    blocks.find((b) => b.live) ||
    blocks.find((b) => !b.past) ||
    blocks.at(-1);
  const hero = button(
    D(
      'kitText',
      D(
        'kitLabel',
        meta(
          picked.live ? 'Now' : blocks.at(-1).past ? 'Day complete' : '',
          picked.room,
          time(picked.start) + ' – ' + time(picked.end),
        ),
      ) +
        D('kitTitle', picked.name) +
        D(
          'kitInfo',
          meta(picked.live ? timeRemaining(picked) : '', picked.lunch ? 'Both menus' : 'View details') +
            ' ' +
            icon('arrow', 'tiny'),
        ) +
        periodProgress(picked),
    ) + orbit,
    picked.action,
    'kitTile kit-current homeHero',
  );
  return D(
    'homeSchedule',
    hero +
      panel(
        blocks
          .map((b) =>
            button(
              '<time>' +
                time(b.start) +
                '</time>' +
                D('homeMarker', '', paint(b.k)) +
                D('grow', b.name + (b === picked ? '' : periodProgress(b))) +
                small(b.room) +
                (b.live ? tag('Now') : ''),
              'selectPeriod:' + b.i,
              'homePeriod' + (b === picked ? ' selected' : '') + (b.past ? ' past' : ''),
              '',
              '',
              'aria-pressed="' + (b === picked) + '"',
            ),
          )
          .join(''),
        'homePeriods',
      ),
  );
}

function previewMarker(b) {
  if (/^[A-G]$/.test(b.k)) return b.k;
  const event = b.type + ' ' + b.name;
  if (b.lunch) return 'food';
  if (/advisory|homeroom|club/i.test(event)) return 'users';
  if (/assembly|meeting|announcement/i.test(event)) return 'assembly';
  if (/flex/i.test(event)) return 'grid';
  if (/break|free|recess/i.test(event)) return 'break';
  if (/study|library/i.test(event)) return 'book';
  return 'clock';
}
function previewPeriod(b, count) {
  const marker = previewMarker(b);
  const letter = marker.length === 1;
  const name = b.lunch && b.type === 'free' ? b.name + ' · Lunch' : b.name;
  const hours = timeLabel(b.start) + ' – ' + timeLabel(b.end);
  const details = D('previewInfo', D('previewCopy', '<b>' + name + '</b>' + small(hours)));
  const label = (letter ? 'Block ' + marker + ', ' : '') + name + ', ' + hours;
  return button(
    D('badge', D('previewMark', letter ? marker : icon(marker, 'tiny')) + details, paint(b.k)),
    'previewPeriod',
    'previewClass',
    '',
    '--center:' + ((b.i + 0.5) * 100) / count + '%',
    'aria-expanded="false" aria-label="' + label + '"',
  );
}
function nextDayPreview(day) {
  if (!prefs.tomorrow) return '';
  if (!day) {
    const message = data.lookAheadError
      ? 'Could not load the next school day'
      : data.lookAhead
        ? 'No upcoming classes published'
        : 'Checking the calendar…';
    return D('nextPreview pendingDay', small('Next school day') + message);
  }
  const exams = (data.days.get(day) || data.lookAhead?.find((entry) => entry.date === day))?.exception?.midterms;
  if (exams) {
    return D('nextPreview', button(
      small('Midterms · ' + pretty(day)) + '<b>' + esc(exams[0].label) + ' · ' + esc(exams[0].time) + '</b>',
      'day:' + day, 'previewDate',
    ));
  }
  const slots = periods(day);
  const hours = time(slots[0].start) + ' – ' + time(slots.at(-1).end);
  return D(
    'nextPreview',
    button(
      small('Next school day') + '<b>' + pretty(day) + '</b>',
      'day:' + day,
      'previewDate',
      'Next school day, ' + dayName(day),
    ) +
      D('previewClasses', slots.map((b) => previewPeriod(b, slots.length)).join('')) +
      button(
        small(hours) + icon('arrow', 'tiny'),
        'day:' + day,
        'previewOpen',
        'Open ' + dayName(day) + ', ' + hours,
      ),
  );
}
let previewHoverTimer;
function expandPeriod(item) {
  clearTimeout(previewHoverTimer);
  const current = $('.previewClass[aria-expanded="true"]');
  if (current === item) return;
  current?.setAttribute('aria-expanded', 'false');
  item?.setAttribute('aria-expanded', 'true');
}
app.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const item = e.target.closest('.previewClass');
  if (!item || item.contains(e.relatedTarget)) return;
  clearTimeout(previewHoverTimer);
  if (!canAnimate()) return expandPeriod(item);
  // Pass over intermediate periods without opening each one.
  previewHoverTimer = setTimeout(() => {
    if (item.isConnected && item.matches(':hover')) expandPeriod(item);
  }, 65);
});
app.addEventListener('pointerout', (e) => {
  if (
    e.pointerType === 'mouse' &&
    e.target.closest('.previewClasses') &&
    !e.relatedTarget?.closest?.('.previewClasses')
  )
    expandPeriod(null);
});
app.addEventListener('focusin', (e) => {
  if (e.target.matches('.previewClass:focus-visible')) expandPeriod(e.target);
});
app.addEventListener('focusout', (e) => {
  if (e.target.matches('.previewClass')) expandPeriod(null);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') expandPeriod(null);
});
app.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('.previewClass')) expandPeriod(null);
});
function dashboard(slots, blocks, note, after, exams) {
  const kit = prefs.layout === 'Tile Kit';
  const main = exams ? examKit(exams) : !slots.length
    ? D(
        'noSchool',
        feature(
          [0, 6].includes(weekday(date)) ? 'Weekend' : 'School calendar',
          'No classes',
          esc(data.days.get(date)?.reason || dayName(date)),
        ),
      )
    : kit
      ? tileKit(slots, blocks)
      : homeBase(blocks);
  const side = (prefs.due ? assignmentPanel() : '') + (prefs.meal && !kit ? mealBox(date) : '');
  return D(
    'dashboard ' + (kit ? 'kit' : 'home'),
    strip() +
      note +
      D(
        'dashGrid' + (side ? '' : ' solo'),
        D('dashMain', main) + (side ? D('dashAside', side) : '') + nextDayPreview(after),
      ),
  );
}
// Fit the date to the space left after the navigation controls and current theme font.
function fitDateHeader() {
  const label = $('.dateHeading');
  if (!label) return;
  const available = label.parentElement.clientWidth;
  label.textContent = label.dataset.full;
  if (label.getBoundingClientRect().width > available) label.textContent = label.dataset.short;
  if (label.getBoundingClientRect().width > available) label.textContent = label.dataset.compact;
}
const dateResize = new ResizeObserver(fitDateHeader);
document.fonts.addEventListener('loadingdone', fitDateHeader);
const campusNotices = () => (data.notices || []).filter(n => n.start_date <= date && date <= n.end_date);
const classroomPosts = () => data.stream?.data || [];
const classroomAlerts = () => classroomPosts().filter(post => !post.dismissed);
const streamTypes = {announcement:'Announcement',material:'Material',assignment:'Assignment'};
function alertsButton() {
  if (!data.notices && !data.stream) return '';
  const notices = campusNotices(), count = notices.length + classroomAlerts().length;
  return button(icon('bell') + (count ? '<b>' + (count>99?'99+':count) + '</b>' : ''), 'notices',
    'square noticeBell' + (notices.some(n => n.severity === 'urgent') ? ' urgent' : ''), 'Alerts, '+count);
}
const postTime = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',
});
function clickableText(value) {
  return String(value||'').split(/(https?:\/\/[^\s<>"']+)/ig).map((part,i)=>{
    if (!(i%2)) return esc(part);
    let raw=part.replace(/[.,;:!?]+$/,'');
    while (raw.endsWith(')') && raw.split(')').length>raw.split('(').length) raw=raw.slice(0,-1);
    try {
      const url=new URL(raw);
      if (!url.username && !url.password && ['https:','http:'].includes(url.protocol))
        return '<a rel="noopener noreferrer" target="_blank" href="'+esc(url.href)+'">'+esc(raw)+'</a>'+esc(part.slice(raw.length));
    } catch {}
    return esc(part);
  }).join('');
}
function resourceLinks(files=[]) {
  return files.map(file=>{
    let url;
    try { url=new URL(file.url); } catch { return ''; }
    if (url.username||url.password||!['https:','http:'].includes(url.protocol)) return '';
    return `<a class="resourceLink" target="_blank" rel="noopener noreferrer" href="${esc(url.href)}">${icon('link','tiny')}<span class="grow">${esc(file.title||url.hostname)}</span>${icon('external','tiny')}</a>`;
  }).join('');
}
function postCard(post) {
  const course = data.courses.find(c => c.id===post.courseId);
  const timestamp = Date.parse(post.postedAt);
  const when = Number.isFinite(timestamp) ? postTime.format(timestamp) : 'Invalid Date';
  const dismiss = !post.dismissed && data.stream.canDismiss
    ? button(icon('x','tiny')+' Dismiss','dismissPost:'+post.id,'btn flat dismissPost','Dismiss '+(post.title||course?.name||'alert'))
    : '';
  const original = post.url && post.url!=='https://classroom.google.com/' ? post.url : course?.url;
  return `<article class="streamPost">
    <header>${tag(streamTypes[post.kind])}<b>${esc(course?.name||'Classroom')}</b><small>${esc(when)}</small></header>
    ${post.title?h(esc(post.title),3):''}
    ${post.body?D('description',clickableText(post.body)):''}${resourceLinks(post.attachments)}
    ${row(external(original,course?.source==='canvas'?'Open in Canvas':'Open in Classroom'),dismiss)}
  </article>`;
}
function streamPanel(tab, classIndex, inline = false) {
  const course = data.courses[classIndex];
  const history = tab==='stream';
  const posts = (history ? classroomPosts() : classroomAlerts()).filter(p=>!course||p.courseId===course.id);
  const school = history ? '' : campusNotices().map(notice=>panel(stack(
    tag(esc(notice.severity)) + h(esc(notice.title),3) + D('description',clickableText(notice.body)) +
    small(pretty(notice.start_date)+' – '+pretty(notice.end_date)),10
  ))).join('');
  const controls = course ? btn(icon('left','tiny')+' Class details','class:'+classIndex,'flat') :
    data.stream ? segment({alerts:'Alerts',stream:'Classroom stream'},history?'stream':'alerts','notices') : '';
  const clear = !history && posts.length>1 && posts.length<=500 && data.stream.canDismiss
    ? btn('Dismiss all','dismissPost:all','flat') : '';
  const missing = history && data.courses.some(c=>c.source==='classroom' && (!course||c===course) &&
    ['announcement','material'].some(kind=>!data.stream.feeds.some(f=>f.courseId===c.id&&f.kind===kind)));
  const status = data.stream?.error ? small('Could not load Classroom. Refresh to try again.') :
    missing ? small('Some announcements or materials are unavailable. Check Google Classroom for the full stream.') : '';
  const content = school + posts.map(postCard).join('');
  return D('streamView',(inline ? '' : row(controls,clear,'streamControls')) +
    D('streamList',status+(content||empty(history?'No posts synced yet.':'No new alerts.'))));
}
function markDismissed(ids) {
  const selected=new Set(ids);
  for(const post of classroomPosts())if(selected.has(post.id))post.dismissed=true;
  const bell=$('.noticeBell');
  if(bell)bell.outerHTML=alertsButton();
  const dialog=$('#app > dialog[open]:has(.streamView)');
  const inline = $('.coursePage .streamView');
  if (inline) inline.outerHTML = streamPanel('stream', data.courses.indexOf(currentCourse()), true);
  if(!dialog)return;
  const list=dialog.querySelector('.streamList'), top=list.scrollTop;
  const tab=dialog.dataset.streamTab, course=dialog.dataset.streamCourse;
  dialog.querySelector('.streamView').outerHTML=streamPanel(tab,course);
  dialog.querySelector('.streamList').scrollTop=top;
  dialog.querySelector('.streamControls button[aria-pressed=true], .streamControls button')?.focus({preventScroll:true});
}
async function dismissPosts(id, target) {
  const snapshot=data, dialog=target.closest('dialog, .coursePage');
  const selected=classroomAlerts().filter(post=>id==='all'||post.id===id);
  if(!selected.length || dialog.hasAttribute('aria-busy'))return;
  dialog.setAttribute('aria-busy','true');
  const error=dialog.querySelector('.error');
  error.textContent='';
  try {
    const ids=selected.map(p=>p.id);
    await client.request('stream','PATCH',{ids});
    if(data!==snapshot)return;
    markDismissed(ids);
    accountChannel?.postMessage({type:'dismissPosts',ids,user:data.person.id});
  } catch(e) {
    if(data!==snapshot)return;
    if(e.status===401)return problem(e);
    error.textContent='Could not dismiss. Refresh and try again.';
  } finally {dialog.removeAttribute('aria-busy');}
}
function schedule() {
  const week = page === 'week',
    days = weekDates(date, true),
    info = data.days.get(date);
  const dateLabel = (month, weekday = 'long') => {
    if (!week) return pretty(date, { weekday, month, day: 'numeric' });
    const end =
      days[0].slice(0, 7) === days[4].slice(0, 7)
        ? Number(days[4].slice(-2))
        : pretty(days[4], { month, day: 'numeric' });
    return pretty(days[0], { month, day: 'numeric' }) + ' – ' + end;
  };
  const full = dateLabel('long');
  const heading = `<span class="dateHeading" data-full="${full}" data-short="${dateLabel('short')}" data-compact="${dateLabel('short', 'short')}">${full}</span>`;
  const bell = alertsButton();
  const header = title(heading, line(bell + arrows() + segment({ day: 'Day', week: 'Week' }, page, 'go') + add()));
  if (week) {
    const grid = timetable(days, prefs.weekLayout === 'Rows');
    const side = (prefs.meal ? mealBox(date) : '') + (prefs.due ? upcoming() : '');
    const notice = days.some((d) => data.days.get(d)?.exception?.midterms)
      ? panel('Midterms · The rotation pauses for exam week.', 'soft tip')
      : '';
    return header + stack(notice + grid + (side ? D('twocol', side) : ''));
  }
  const slots = periods(date),
    live = slots.find((b) => b.live),
    after = nextDay(date);
  const blocks = prefs.earlier || slots.every((b) => b.past) ? slots : slots.filter((b) => !b.past);
  const note = info?.reason && slots.length ? panel(esc(info.reason), 'soft tip') : '';
  const exams = info?.exception?.midterms;
  if (prefs.layout === 'Tile Kit' || (!exams && prefs.layout === 'Home Base'))
    return header + dashboard(slots, blocks, note, after, exams);
  const side = daySide(date);
  let content = '';
  if (exams) {
    const rows = exams.map(({ label, time }) =>
      D('item', small(esc(time)) + '<b>' + esc(label) + '</b>'),
    ).join('');
    content = stack(
      feature('Midterms · Morning', esc(exams[0].label), esc(exams[0].time)) +
      panel('<h3>Schedule</h3>' + rows),
    );
  } else if (!slots.length) {
    content = feature('School calendar', esc(info?.reason || 'No classes'), dayName(date));
  } else if (prefs.layout === 'Planner') {
    content = timetable(Array.from({ length: 3 }, (_, i) => addDays(date, i)));
  } else if (prefs.layout === 'Daybook') {
    content = panel(
      blocks
        .map((b) =>
          item(
            b.name,
            meta(timeLabel(b.start) + ' – ' + timeLabel(b.end), b.room) + periodProgress(b),
            b.action,
            periodBadge(b),
            b.live ? tag('Now') : icon('chevron', 'tiny'),
            b.live,
          ),
        )
        .join(''),
    );
  } else if (prefs.layout === 'Ledger') {
    content = panel(
      blocks
        .map((b) =>
          button(
            small('<span>' + time(b.start) + '</span> <span>' + time(b.end) + '</span>') +
              periodBadge(b) +
              D('grow', '<b>' + b.name + '</b>' + (b.room ? sub(b.room) : '') + periodProgress(b)) +
              (b.live ? tag('Now') : icon('chevron', 'tiny')),
            b.action,
            'ledger hover' + (b.live ? ' selectedRow' : ''),
          ),
        )
        .join(''),
    );
  } else {
    const focus = live || blocks.find((b) => !b.past) || blocks[0];
    if (prefs.layout === 'Focus')
      content += button(
        feature(
          live ? meta('Now', timeRemaining(focus)) : focus.past ? 'Day complete' : timeLabel(focus.start),
          focus.name,
          meta(timeLabel(focus.start) + ' – ' + timeLabel(focus.end), focus.room),
          periodProgress(focus),
        ),
        focus.action,
        'featurebtn focusHero',
      );
    content += D(
      'timeline',
      blocks
        .map((b) => {
          const status = b.live
            ? tag(Math.ceil(minutes(b.end) - schoolMinutes()) + ' min left')
            : small(time(b.end));
          const caption = meta(
            'ABCDEFG'.includes(b.k) ? 'Block ' + b.k : '',
            b.room,
            b.k === 'L' ? 'Both lunch menus' : '',
          );
          return button(
            '<time>' +
              time(b.start) +
              '</time>' +
              D('node', '', '--node:' + blockColor(b.k)) +
              D('event', row(h(b.name), status) + (caption ? sub(caption) : '') + periodProgress(b)),
            b.action,
            'timeitem' + (b.past ? ' past' : b.live ? ' live' : ''),
          );
        })
        .join(''),
    );
  }
  return (
    header +
    D('dayGrid' + (side ? ' split' : ''), stack(strip() + note + content, 18) + side + nextDayPreview(after))
  );
}
function lunchOrder(d) {
  const day = data.days.get(d) || data.lookAhead?.find(day => day.date === d);
  if (day?.fixedLunchOrder || !periods(d).some(slot => slot.lunch)) return '';
  const order = data.settings.lunchOrderDays?.[d] || 'regular';
  return D('lunchOrder', h('Lunch order for ' + pretty(d), 3) +
    segment({ regular: 'Regular order', eat_then_meet: 'Eat then meet', meet_then_eat: 'Meet then eat' },
      order, 'lunchOrder:' + d));
}
function lunchTime(d) {
  return periods(d)
    .filter((b) => b.lunch)
    .map((b) => time(b.start) + ' – ' + time(b.end))
    .join(' · ');
}
function diningCard(d, i, popup = false) {
  const [, name, hall, color] = schools[i];
  const menu = meal(d, i);
  const items = menu?.items || [];
  const main = items.length ? esc(items[menu.featured]) : dish(d, i);
  const rest = items.map((text, index) => (index === menu.featured ? '' : D('foodline', esc(text)))).join('');
  return D(
    'panel diningcard',
    row(
      line(D('schooldot', '') + h(name, 3)),
      !popup && items.length ? sq('arrow', 'menu:' + d + ':' + i, 'Open ' + name + ' menu') : '',
    ) +
      sub(hall) +
      D('maincourse', h(main)) +
      (rest ? D('foodlines', rest) : ''),
    '--campus:' + color,
  );
}
function lunchSchedule(slots) {
  const rows = slots
    .map((b) =>
      button(
        periodBadge(b) +
          D(
            'grow',
            '<b>' + b.name + '</b>' + (b.lunch && b.name !== 'Lunch' ? small('Includes lunch') : ''),
          ) +
          small(time(b.start) + ' – ' + time(b.end)),
        b.action,
        'lunchPeriod' + (b.lunch ? ' soft' : '') + (b.live ? ' live' : ''),
      ),
    )
    .join('');
  return panel(
    row(h('Your day', 3), sq('arrow', 'day:' + date, 'Open day schedule')) + D('lunchPeriods', rows),
    'lunchSchedule',
  );
}
let menuView = 'highlights';
function lunch() {
  const slots = periods(date);
  const menus = D(
    'lunchDay',
    lunchOrder(date) + schools.map((_, i) => diningCard(date, i)).join('') + (slots.length ? lunchSchedule(slots) : ''),
  );
  const cell = (d, i) => {
    const items = meal(d, i)?.items;
    if (menuView === 'full' && items?.length)
      return D('weekDishes', items.map((t) => small(esc(t))).join(''));
    return small(dish(d, i));
  };
  const table = panel(
    D('menuline', h('Day', 4) + schools.map((s) => h(s[1], 4)).join('')) +
      weekDates(date, true)
        .map((d) =>
          button(
            D('menuDate', shortDay(d) + small(lunchTime(d))) + cell(d, 0) + cell(d, 1),
            'lunchDate:' + d,
            'menuline hover' + (d === date ? ' soft' : ''),
          ),
        )
        .join(''),
    'menutable',
  );
  const week = D(
    'lunchWeek',
    head('This week', segment({ highlights: 'Highlights', full: 'All items' }, menuView, 'menuView')) + table,
  );
  const hours = lunchTime(date);
  return (
    title('Lunch', line(tag(meta(dayName(date), hours)) + arrows())) +
    stack(strip() + (prefs.mealLayout === 'Week first' ? week + menus : menus + week), 17)
  );
}
function isOverdue(t, today, now) {
  return !t.done && (t.late || (t.date &&
    (t.date < today || (t.date === today && t.dueMinute != null && t.dueMinute < now))));
}
function workRows(list, dashboard = false) {
  const today = schoolDate();
  const now = schoolMinutes();
  return (
    list
      .map((t) => {
        const i = data.work.indexOf(t);
        const overdue = isOverdue(t, today, now);
        const mark = t.editable
          ? button(
              t.done ? icon('check', 'tiny') : '',
              'toggle:' + i,
              'check' + (t.done ? ' done' : ''),
              t.done ? 'Reopen ' + t.title : 'Complete ' + t.title,
            )
          : icon(t.done ? 'check' : 'book');
        return D(
          'item workItem' + (t.done ? ' done' : '') + (overdue ? ' overdue' : ''),
          mark +
            button(
              '<b class="label">' +
                esc(t.title) +
                '</b>' +
                sub(meta(courseName(t.course), overdue ? 'Overdue' : '', due(t))),
              'task:' + i,
              'clicktext',
            ) +
            (dashboard && t.estimate != null
              ? small(t.estimate + 'm')
              : sq('chevron', 'task:' + i, 'View details')),
        );
      })
      .join('') || small('No work in this view.')
  );
}
function classRows(list = data.courses) {
  return (
    list
      .map((c) =>
        item(
          esc(c.name),
          meta(esc(c.section), prefs.rooms ? esc(c.room) : ''),
          'class:' + data.courses.indexOf(c),
          c.block ? badge(c.block) : icon('book'),
        ),
      )
      .join('') || small('No classes found.')
  );
}
let workDay, workMinute;
const studyViews = new WeakMap();
const studyBtn = (a,html,cls='',extra='') =>
  `<button type="button" data-study="${a}" class="${cls}" ${extra}>${html}</button>`;
function studyDay(date, inline=false) {
  if (date===schoolDate()) return inline?'today':'Today';
  if (date===addDays(schoolDate(),1)) return inline?'tomorrow':'Tomorrow';
  return pretty(date,{month:'short',day:'numeric'});
}
const studyDate = d => `<input class="field" type="date" name="date" aria-label="Assessment date" min="${schoolDate()}" value="${d}" required>`;
const examColor = exam => paint(data.courses[indexOfCourse(exam.courseId)]?.block);
function examList(exams, selected) {
  return head('Tests & quizzes',exams.length?tag(String(exams.length)):'') +
    (exams.map(e=>{
      const next=e.steps.find(s=>!s.done && s.date);
      const left=e.steps.filter(s=>!s.done).length;
      const day=e.date?`<span>${pretty(e.date,{month:'short'})}</span>${Number(e.date.slice(-2))}`:icon('calendar');
      const note=next?'Study '+studyDay(next.date,true)+' · '+next.minutes+' min':!e.date?'Choose date':left?left+' left':'Complete';
      return studyBtn('select',`<span class="examDate paint" style="${examColor(e)}">${day}</span>
        <span class="grow"><strong>${esc(e.title)}</strong><small>${esc(e.course)} · ${e.kind}</small>
        <span class="examNext">${icon(left?'clock':'check','tiny')} ${note}</span></span>${icon('chevron','tiny')}`,
        'examChoice',`data-id="${esc(e.id)}" aria-pressed="${selected===e.id}"`);
    }).join('')||`<div class="studyEmpty">${icon('book')}<strong>No upcoming tests</strong>
      <small>Tests and quizzes from assignments appear here.</small>${studyBtn('new','Add a test or quiz','btn')}</div>`);
}
function examEditor(courses,draft) {
  const options=courses.map(c=>`<option value="${esc(c.id)}" ${draft.course===c.id?'selected':''}>${esc(c.name)}</option>`).join('');
  return `<section class="panel examEditor">
    ${head('New assessment',studyBtn('cancel',icon('x'),'square','aria-label="Close"'))}
    ${courses.length?`<form data-command="add">
      <fieldset><legend>Type</legend>${['Test','Quiz'].map(k=>`<label><input type="radio" name="kind" value="${k}" ${(draft.kind||'Test')===k?'checked':''}>${k}</label>`).join('')}</fieldset>
      <label>Topic<input class="field" name="title" maxlength="200" required placeholder="e.g. Cell structure" value="${esc(draft.title)}"></label>
      <label>Class<select class="field" name="course">${options}</select></label>
      <label>Date${studyDate(draft.date||addDays(schoolDate(),7))}</label>
      <footer>${small('Your plan takes other assignments and tests into account.')}
        <button class="btn primary">Create study plan ${icon('arrow','tiny')}</button></footer></form>`:
        small('Add a class in Settings to start planning.')}
  </section>`;
}
function examPlan(exam,draft) {
  const done=exam.steps.filter(s=>s.done).length;
  const remaining=exam.steps.reduce((sum,s)=>sum+(s.done?0:s.minutes||0),0);
  const index=indexOfCourse(exam.courseId);
  const course=index<0?esc(exam.course):button(esc(exam.course)+icon('chevron','tiny'),'class:'+index,'examLink');
  const sources=new Map(exam.materials.map(m=>[m.id,m]));
  const sessions=exam.steps.map(s=>`<label class="studyStep">
    <input type="checkbox" data-step="${esc(s.id)}" ${s.done?'checked':''}>
    <span>${esc(s.title)}</span>${s.date?`<small>${studyDay(s.date)}<span>${s.minutes} min</span></small>`:''}</label>
    ${resourceLinks((s.sources||[]).map(id=>sources.get(id)).filter(Boolean).flatMap(m=>[m,...(m.attachments||[])]))}`).join('');
  return `<article data-exam="${esc(exam.id)}">
    <header tabindex="-1" class="paint examHero" style="${examColor(exam)}">
      <div class="examMeta"><b>${exam.kind}</b>${course}</div>
      <h2>${esc(exam.title)}</h2>
      <div class="examWhen">${icon('calendar','tiny')} ${exam.date?dayName(exam.date):'Date needed'}</div>${orbit}
    </header>
    <section class="panel studySteps">
      ${head('Study plan',small(remaining?remaining+' min left':exam.steps.length && done===exam.steps.length?'Complete':''))}
      ${exam.date?'':`<form data-command="date">${studyDate(draft.date||schoolDate())}<button class="btn primary">Set date</button></form>`}
      ${exam.steps.length?`<div class="studyMeter"><progress max="${exam.steps.length}" value="${done}" aria-label="Study progress"></progress><small>${done} of ${exam.steps.length} done</small></div>`:''}
      ${sessions}
      <form data-command="step">${icon('plus','tiny')}<input name="title" required maxlength="200" aria-label="New subtask" placeholder="Add a subtask" value="${esc(draft.step)}"><button class="btn">Add</button></form>
    </section>
  </article>`;
}
function examSources(exam) {
  const links=exam.materials.map(m=>(m.url?resourceLinks([m]):'<p>'+clickableText(m.title)+'</p>')+
    resourceLinks(m.attachments)).join('');
  return `<section class="panel studySources">
      ${head('Materials',studyBtn('match',icon(exam.matched?'sync':'search','tiny')+(exam.matched?'Refresh':'Find with AI'),'btn'))}
      ${small('Use local AI to build study sessions from class materials.')}
      ${links || (exam.matched?'<p>No matches found.</p>':'')}
    </section>
    ${studyBtn('remove',icon('trash','tiny')+' Remove study plan','removePlan')}`;
}
function bindStudy(root,account) {
  if (!root || !account) return;
  const state=studyViews.get(account)||{mode:'work',draft:{},steps:{}};
  studyViews.set(account,state);
  const list=root.querySelector('.examList'), detail=root.querySelector('.examDetail');
  const message=root.querySelector('[role=status]');
  const resources=root.querySelector('.examResources');
  function draw() {
    const exams=state.board?.exams||[];
    const active=exams.find(e=>e.id===state.id)||exams[0];
    state.id=active?.id;
    const planning=state.mode!=='work';
    root.dataset.mode=state.mode;
    root.querySelector('[data-study=work]').setAttribute('aria-pressed',!planning);
    const tab=root.querySelector('[data-study=plans]');
    tab.setAttribute('aria-pressed',planning);
    tab.querySelector('span').textContent=exams.length||'';
    if (!state.board) {
      detail.textContent=message.textContent?'Study plans unavailable.':'Loading study plan…';
      return;
    }
    list.innerHTML=examList(exams,state.mode==='plans'?state.id:null);
    resources.innerHTML=state.mode==='plans' && active?examSources(active):'';
    if (!planning) {
      detail.replaceChildren();
      return;
    }
    if (state.mode==='new'||!active) {
      detail.innerHTML=examEditor(state.board.courses,state.draft);
    } else {
      const picker=exams.length>1?`<select class="field examPicker" aria-label="Choose assessment">
        ${exams.map(e=>`<option value="${esc(e.id)}" ${e===active?'selected':''}>${esc(e.title)} · ${e.date?studyDay(e.date):'Set date'}</option>`).join('')}</select>`:'';
      detail.innerHTML=picker+examPlan(active,state.steps[active.id]||{});
    }
  }
  function show(mode,id) {
    state.mode=mode;
    if (id) state.id=id;
    draw();
    root.closest('.workarea').scrollTop=0;
    if (mode==='new') detail.querySelector('[name=title]')?.focus();
    else if (id) detail.querySelector('.examHero')?.focus({preventScroll:true});
  }
  async function update(command) {
    if (state.pending) return;
    const focusKey=document.activeElement?.dataset.step;
    state.pending=true;
    if (command) {
      detail.inert=true;
      resources.inert=true;
      if (command.action==='match') resources.querySelector('button').textContent='Searching…';
    }
    root.setAttribute('aria-busy','true');
    message.textContent=command?.action==='match'?'Searching class materials…':'';
    try {
      const result=await account.request('study',command?'POST':'GET',command,95000);
      const previous=state.board;
      state.board=result.data;
      if (command?.action==='add') {
        state.id=state.board.exams.find(e=>!previous.exams.some(old=>old.id===e.id) && e.title===command.title.trim() && e.courseId===command.course)?.id;
        state.mode='plans';
        state.draft={};
      }
      if (command?.action==='remove') {
        delete state.steps[command.id];
        if (!state.board.exams.length) state.mode='work';
      }
      if (command?.action==='step' && state.steps[command.id]?.step===command.title)
        delete state.steps[command.id].step;
      if (!root.isConnected) return;
      message.textContent='';
      draw();
      detail.inert=false;
      if (focusKey) detail.querySelector('[data-step="'+CSS.escape(focusKey)+'"]')?.focus({preventScroll:true});
      if (command?.action==='step') detail.querySelector('[data-command=step] input')?.focus({preventScroll:true});
      if (['add','remove'].includes(command?.action)) root.closest('.workarea').scrollTop=0;
    } catch {
      if (!root.isConnected) return;
      if (state.board) draw();
      else {
        list.textContent='Study plans unavailable.';
        detail.textContent='Study plans unavailable.';
      }
      message.innerHTML=(command?'Could not save your changes. ':'Could not refresh study plans. ')+studyBtn('retry','Reload');
    } finally {
      state.pending=false;
      detail.inert=resources.inert=false;
      root.removeAttribute('aria-busy');
      if (!root.isConnected && page==='work' && client===account) render(true);
    }
  }
  root.oninput=({target})=>{
    const action=target.form?.dataset.command;
    if (!action) return;
    if (action==='add') state.draft[target.name]=target.value;
    else (state.steps[state.id]??={})[action]=target.value;
  };
  root.onsubmit=e=>{
    e.preventDefault();
    e.stopPropagation();
    const action=e.target.dataset.command;
    if (!action || state.pending) return;
    const fields=Object.fromEntries(new FormData(e.target));
    if (fields.title!==undefined && !fields.title.trim()) {
      e.target.elements.title.focus();
      return;
    }
    update({action,id:state.id,...fields});
  };
  root.onchange=({target})=>{
    if (target.matches('.examPicker')) return show('plans',target.value);
    if (!target.dataset.step) return;
    if (state.pending) { target.checked=!target.checked; return; }
    update({action:'check',id:state.id,step:target.dataset.step,done:String(target.checked)});
  };
  root.onclick=e=>{
    const target=e.target.closest('[data-study]');
    if (!target) return;
    const action=target.dataset.study;
    if (action==='retry') return update();
    if (state.pending && detail.inert && !['plans','work'].includes(action)) return;
    if (action==='select') return show('plans',target.dataset.id);
    if (action==='cancel') {
      state.draft={};
      return show(state.board?.exams.length ? (state.previous||'work') : 'work');
    }
    if (action==='new' && state.mode!=='new') state.previous=state.mode;
    if (['plans','work','new'].includes(action)) return show(action);
    if (action==='remove' && !confirm('Remove this plan and its subtasks? The assignment stays in Work.')) return;
    update({action,id:state.id});
  };
  draw();
  update();
}

function matchesWorkFilter(t) {
  return filter === 'All' || (filter === 'Done') === t.done;
}
function work() {
  workDay=schoolDate();
  workMinute=schoolMinutes();
  const body=groupedWork(data.work.filter(matchesWorkFilter));
  const filters=segment({Open:'Open',All:'All',Done:'Done'},filter,'filter');
  return `<section id="study" data-mode="work">
    ${title('Work',line(studyBtn('new',icon('plus','tiny')+' Test or quiz','btn')+add()))}
    <div class="workTools">
      <div class="workTabs" role="group" aria-label="Work view">${studyBtn('work','Assignments')}${studyBtn('plans','Study plan <span></span>')}</div>
      ${filters}
    </div>
    <div role="status"></div>
    <div class="workColumns">
      <div class="workList stack">${body||empty('Nothing here.')}</div>
      <div class="examDetail">Loading study plan…</div>
      <aside class="stack"><section class="panel examList">Loading tests…</section><div class="examResources"></div>
        ${panel(head('Classes')+classRows(),'workClasses')}</aside>
    </div>
  </section>`;
}

function groupedWork(list, inClass = false) {
  let body = '';
  if (!inClass && prefs.workLayout === 'List') body = panel(workRows(list));
  else {
    const byClass = !inClass && prefs.workLayout === 'By class';
    const groups = new Map();
    for (const t of list) {
      const key = byClass ? t.course : isOverdue(t, workDay, workMinute) ? 'overdue' : t.date;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(t);
    }
    for (const [key, tasks] of groups) {
      const heading = byClass
        ? courseName(key)
        : key === 'overdue'
          ? 'Overdue'
          : !key
          ? 'No due date'
          : key === workDay
            ? 'Today'
            : dayName(key);
      body += panel(head(heading, tag(String(tasks.length))) + workRows(tasks));
    }
  }
  return body;
}
function classMeetings(c) {
  if (!c.block) return [];
  return [...data.meetingDays.keys()]
    .filter((d) => d >= schoolDate())
    .flatMap((d) =>
      periods(d, data.meetingDays)
        .filter((b) => b.k === c.block && !b.past)
        .map((b) =>
          item(pretty(d), meta(time(b.start) + ' – ' + time(b.end), b.room), 'day:' + d, icon('calendar')),
        ),
    )
    .slice(0, 4);
}
let classQuery = '', classTab = 'work';
function saveClassView() {
  history.replaceState({...history.state, classView: {classQuery, classTab, filter}}, '');
}
function classResults(c) {
  workDay = schoolDate();
  workMinute = schoolMinutes();
  const term = classQuery.trim().toLowerCase();
  const list = data.work.filter(t => t.course === c.id &&
    matchesWorkFilter(t) && t.title.toLowerCase().includes(term));
  return groupedWork(list, true) || empty(term ? 'No matching work.' : 'No work in this view.');
}
function course() {
  const c = currentCourse();
  const back = btn(icon('left','tiny') + ' Classes', 'go:classes', 'flat');
  if (!c) return stack(back + empty('This class is no longer available.'));
  const index = data.courses.indexOf(c);
  const manual = c.source === 'manual';
  const edit = manual ? btn(icon('edit','tiny') + ' Edit class','editManual:' + index) : '';
  const hero = D('paint classHero', stack(
    D('eyebrow', c.block ? esc(c.block) + ' BLOCK' : 'CLASS') + h(esc(c.name),1) +
    D('', meta(c.section === 'Block ' + c.block ? '' : esc(c.section), prefs.rooms ? esc(c.room) : '')), 6) + orbit, paint(c.block));
  const meetings = panel(head('Next meetings') + (classMeetings(c).join('') || small('No meetings in this schedule.')));
  const link = external(c.url, c.source === 'classroom' ? 'Google Classroom' : 'Open class');
  const top = row(back,edit) + hero;
  if (manual || c.scheduleOnly) return stack(top + meetings + link);
  const canStream = c.source === 'classroom' && data.stream;
  const tabs = canStream ? segment({work:'Work',stream:'Stream'}, classTab, 'classTab') : h('Work');
  const tools = row(tabs, btn(icon('plus','tiny') + ' Add personal task','add','primary'));
  const search = '<input type="search" class="field" id="classQuery" aria-label="Search classwork" placeholder="Search classwork" value="' + esc(classQuery) + '">';
  const activity = canStream && classTab === 'stream'
    ? streamPanel('stream',index,true) + '<div class="error" role="alert"></div>'
    : row(search,segment({Open:'Open',All:'All',Done:'Done'},filter,'filter'),'classFilters') +
      D('classResults stack', classResults(c));
  return D('coursePage stack', top + D('split', stack(tools + activity) + stack(meetings + link)));
}
function classes() {
  const meetings = new Map();
  const today = schoolDate();
  const now = schoolMinutes();
  for (const [day, info] of data.meetingDays) {
    if (day < today) continue;
    for (const slot of info.slots) {
      if (!slot.block || meetings.has(slot.block) || (day === today && minutes(slot.end) <= now)) continue;
      const when = day === today ? (minutes(slot.start) <= now ? 'Now' : 'Today') : pretty(day);
      meetings.set(slot.block, meta(when, time(slot.start) + ' – ' + time(slot.end)));
    }
  }
  const cards = data.courses
    .map((c, i) =>
      button(
        row(h(esc(c.name)), tag(esc(c.block || 'Class'))) +
          small(meta(esc(c.section), prefs.rooms ? esc(c.room) : '')) +
          (meetings.has(c.block) ? line(icon('clock', 'tiny') + meetings.get(c.block)) : '') +
          row(
            small(
              c.source === 'manual' ? 'View details' : c.scheduleOnly
                ? 'View schedule'
                : data.work.filter((t) => t.course === c.id && !t.done).length + ' open',
            ),
            icon('arrow'),
          ),
        'class:' + i,
        'paint boardcard',
        '',
        paint(c.block),
      ),
    )
    .join('');
  const body =
    prefs.classLayout === 'List' ? panel(classRows()) : D('twocol', cards || empty('No connected classes.'));
  return (
    title('Classes', line(btn(icon('settings','tiny') + ' Manage classes','section:classes') + btn(icon('plus','tiny')+' Add class','newClass','primary'))) +
    D('split', body + upcoming())
  );
}
function matches() {
  const needle = query.trim().toLowerCase();
  const test = (s) => s.toLowerCase().includes(needle);
  return (
    panel(
      head('Classes') +
        classRows(
          data.courses.filter((c) =>
            test([c.name, c.room, c.section, c.block && 'Block ' + c.block].join(' ')),
          ),
        ),
    ) + panel(head('Work') + workRows(data.work.filter((w) => test(w.title + ' ' + courseName(w.course)))))
  );
}
function search() {
  return (
    title('Search') +
    D(
      'searchArea',
      stack(
        D(
          'searchField',
          icon('search') +
            '<input type="search" id="query" class="field" aria-label="Search" placeholder="Search classes, rooms, and work" value="' +
            esc(query) +
            '">',
        ) + D('results twocol', matches()),
      ),
    )
  );
}
// Only copy appearance settings. Calendar layouts and account data stay out of themes.
function snapshot(source) {
  const result = {};
  for (const key of themeKeys) {
    const value = source[key];
    result[key] = typeof value === typeof defaults[key] ? value : defaults[key];
  }
  if (!Object.hasOwn(palette, result.color)) result.color = defaults.color;
  if (!['System', 'Light', 'Dark'].includes(result.mode)) result.mode = defaults.mode;
  if (!['Pastel', 'Subtle', 'Stripe'].includes(result.blockStyle)) result.blockStyle = defaults.blockStyle;
  for (const key of colorKeys) if (validColor(source[key])) result[key] = source[key];
  return result;
}
function library() {
  const list = JSON.parse(localStorage.getItem(libraryKey) || '[]');
  return list
    .filter((t) => t && typeof t.name === 'string' && /^[0-9a-f-]{36}$/.test(t.id) && t.look)
    .map((t) => ({ id: t.id, name: t.name, look: snapshot(t.look) }));
}
function readThemes() {
  try {
    return library();
  } catch {
    return [];
  }
}
function applyTheme(look, id) {
  for (const key of colorKeys) delete prefs[key];
  Object.assign(prefs, snapshot(look));
  if (id) prefs.themeId = id;
  else delete prefs.themeId;
}
function themeThumb(look) {
  const dark = isDark(look);
  const tint = look.vivid ? accentColor(look) : readableShade(accentColor(look));
  const tiles = tileKeys
    .map((k) => {
      const color = tileColor(k, look);
      return '<i style="--sample:' + (dark || look.vivid ? color : readableShade(color, true)) + '"></i>';
    })
    .join('');
  return D(
    'themeThumb' + (dark && !look.vivid ? ' muted' : ''),
    tiles,
    '--surface:' + backgroundColor(look, dark) + ';--rail:' + tint,
  );
}
function myThemes(list, active) {
  const changed = active && JSON.stringify(active.look) !== JSON.stringify(snapshot(prefs));
  const cards = list
    .map((t) => {
      const selected = t === active;
      return button(
        themeThumb(t.look) + row('<b>' + esc(t.name) + '</b>', selected ? icon('check', 'tiny') : ''),
        'applyTheme:' + t.id,
        'themeChoice savedChoice',
        t.name,
        '',
        'aria-pressed="' + selected + '"',
      );
    })
    .join('');
  const controls = active
    ? row(
        D(
          'grow',
          '<b>' + esc(active.name) + '</b>' + sub(changed ? 'Unsaved changes' : 'Saved in ' + storageName),
        ),
        line(
          btn(changed ? 'Update' : 'Rename', 'saveTheme:' + active.id) +
            sq('trash', 'removeTheme:' + active.id, 'Delete theme'),
        ),
        'themeActions',
      )
    : '';
  return D(
    'myThemes',
    row(h('My themes', 3), btn(icon('plus', 'tiny') + ' Save theme', 'saveTheme', 'flat')) +
      (cards
        ? D('themeGrid', cards) + controls
        : small('Adjust your colors and style, then save a named theme in ' + storageName + '.')),
  );
}
function themeDialog(kind, id) {
  const entry = id ? readThemes().find((t) => t.id === id) : null;
  if (id && !entry) {
    notify('This theme is no longer available.');
    return render(true);
  }
  const removing = kind === 'removeTheme';
  const title = removing ? 'Delete theme?' : entry ? 'Update theme' : 'Save theme';
  const look = removing ? entry.look : prefs;
  const summary = D(
    'themeSummary',
    themeThumb(look) +
      D(
        'grow',
        '<b>' +
          esc(look.color) +
          ' · ' +
          esc(look.mode) +
          '</b>' +
          sub(esc(look.blockStyle) + (look.vivid ? ' · Vivid colors' : '')) +
          D(
            'themeDots',
            blockKeys
              .slice(0, 7)
              .map((k) => '<i style="background:' + blockColor(k, look) + '"></i>')
              .join(''),
          ),
      ),
  );
  const content = removing
    ? D(
        '',
        'Delete <b>' + esc(entry.name) + '</b> from ' + storageName + '? Your current colors will stay in place.',
      )
    : '<label>Theme name<input id="themeName" class="field" name="name" maxlength="40" required autocomplete="off" placeholder="My theme" value="' +
      esc(entry?.name || '') +
      '"></label>' +
      small('Saves colors, mode, block style, headings, spacing and sidebar in ' + storageName + '.');
  const dialog = $('#app > dialog');
  dialog.innerHTML =
    row(h(title), sq('x', 'close', 'Close')) +
    '<form id="themeForm" class="stack">' +
    summary +
    content +
    '<div class="error" role="alert"></div>' +
    row(
      btn('Cancel', 'close', 'flat'),
      '<button class="btn ' +
        (removing ? 'danger' : 'primary') +
        '">' +
        (removing ? 'Delete theme' : entry ? 'Save changes' : 'Save theme') +
        '</button>',
    ) +
    '</form>';
  dialog.classList.remove('fullAssignment');
  dialog.setAttribute('aria-label', title);
  dialog.setAttribute('closedby', 'closerequest');
  dialog.showModal();
  $('#themeName')?.select();
  $('#themeForm').onsubmit = (e) => {
    e.preventDefault();
    const fail = (text) => {
      dialog.querySelector('.error').textContent = text;
    };
    try {
      const list = library();
      const index = list.findIndex((t) => t.id === id);
      if (entry && (index < 0 || JSON.stringify(list[index]) !== JSON.stringify(entry)))
        return fail('This theme has changed. Close and reopen it.');
      if (removing) {
        list.splice(index, 1);
        localStorage.setItem(libraryKey, JSON.stringify(list));
        if (prefs.themeId === id) delete prefs.themeId;
      } else {
        const name = $('#themeName').value.trim();
        if (!name) return fail('Enter a theme name.');
        if (list.some((t) => t.id !== id && t.name.toLowerCase() === name.toLowerCase()))
          return fail('You already have a theme with this name.');
        const saved = { id: entry?.id || crypto.randomUUID(), name, look: snapshot(prefs) };
        if (entry) list[index] = saved;
        else list.unshift(saved);
        localStorage.setItem(libraryKey, JSON.stringify(list));
        prefs.themeId = saved.id;
      }
    } catch {
      return fail('Next Block could not save the change. Check available storage.');
    }
    dialog.close();
    savePrefs();
    notify(removing ? 'Theme deleted' : entry ? 'Theme updated' : 'Theme saved', true);
  };
}
window.addEventListener('storage', (e) => {
  if (e.key === libraryKey && data && page === 'settings' && !$('dialog[open]')) {
    if (currentSection() === 'appearance') refreshSettingsSection();
  }
});
function settingsSection(id) {
  const check = (k, s) =>
    `<label class="bar">${s}<input type="checkbox" data-pref="${k}" ${prefs[k] ? 'checked' : ''}></label>`;
  const picker = (k, s, items) =>
    `<label class="bar">${s}<select data-pref="${k}" aria-label="${s || 'Theme mode'}" class="field">${items.map((v) => '<option ' + (v === prefs[k] ? 'selected' : '') + '>' + v + '</option>').join('')}</select></label>`;
  const colorField = (key, name, value, lead = '') =>
    '<label class="bar colorField">' +
    line(lead + D('grow', esc(name))) +
    '<input type="color" class="color" data-pref="' +
    key +
    '" value="' +
    value +
    '"></label>';
  const appearance = () => {
    const saved = readThemes();
    const activeTheme = saved.find((t) => t.id === prefs.themeId);
    const swatches = D(
      'themeGrid',
      Object.entries(palette)
        .map(([name]) => {
          const active = !activeTheme && prefs.color === name;
          const sample = themeThumb(
            active ? prefs : { ...defaults, color: name, mode: prefs.mode, vivid: prefs.vivid },
          );
          return button(
            sample + row('<b>' + name + '</b>', active ? icon('check', 'tiny') : ''),
            'color:' + name,
            'themeChoice',
            name,
            '',
            'aria-pressed="' + active + '"',
          );
        })
        .join(''),
    );
    const styles = ['Pastel', 'Subtle', 'Stripe'];
    const samples = D(
      'styleGrid',
      styles
        .map((style, i) =>
          button(
            style + (prefs.blockStyle === style ? icon('check', 'tiny') : ''),
            'style:' + style,
            'styleChoice style' + style,
            style,
            paint('ABC'[i]),
            'aria-pressed="' + (prefs.blockStyle === style) + '"',
          ),
        )
        .join(''),
    );
    const dark = isDark();
    const paperKey = dark ? 'paperDark' : 'paperLight';
    const paperValue = validColor(prefs[paperKey])
      ? prefs[paperKey]
      : dark
        ? currentTheme().night
        : currentTheme().paper;
    return panel(
      stack(
        head('Appearance', picker('mode', '', ['System', 'Light', 'Dark'])) +
          myThemes(saved, activeTheme) +
          check(
            'vivid',
            D('grow', 'Vivid colors' + sub('Keep full color in dark mode and add color to Graphite.')),
          ) +
          swatches +
          row(
            colorField('accent', 'Accent color', accentColor()),
            validColor(prefs.accent) ? btn('Use preset', 'clearAccent', 'flat') : '',
            'accentRow',
          ) +
          row(
            colorField(paperKey, dark ? 'Dark background' : 'Light background', paperValue),
            validColor(prefs[paperKey])
              ? button(
                  'Use preset',
                  'clearPaper',
                  'btn flat',
                  dark ? 'Use preset dark background' : 'Use preset light background',
                )
              : '',
            'accentRow',
          ) +
          D('stylePicker', 'Block style' + samples) +
          check('compact', 'Compact spacing') +
          check('lightRail', 'Light sidebar') +
          check('modern', 'Sans serif headings') +
          check('reduceMotion', 'Reduce motion'),
        13,
      ),
      'appearance',
    );
  };
  const views = () =>
    panel(
      stack(
        head('Layouts', btn('Preview layouts', 'layouts', 'flat')) +
          picker('layout', 'Day', layouts) +
          picker('weekLayout', 'Week', ['Columns', 'Rows']) +
          picker('workLayout', 'Work', ['By date', 'By class', 'List']) +
          picker('classLayout', 'Classes', ['Cards', 'List']) +
          picker('mealLayout', 'Lunch', ['Day first', 'Week first']),
        12,
      ),
    );
  const otherNames = { L: 'Lunch', X: 'Flex', H: 'Other periods' };
  const colorList = () =>
    panel(
      stack(
        head('Block colors', button('Reset', 'resetBlocks', 'btn flat', 'Reset block colors')) +
          blockKeys
            .map((k) =>
              colorField(
                'block' + k,
                otherNames[k] || data.presentation.nameForBlock(k),
                blockColor(k),
                otherNames[k] ? periodBadge({ k, lunch: k === 'L' }) : badge(k),
              ),
            )
            .join(''),
        8,
      ),
    );
  const tileLabels = ['Current period', 'Next period', 'Lunch', 'Due today'];
  const tileColors = () =>
    panel(
      stack(
        head('Dashboard tiles', button('Reset', 'resetTiles', 'btn flat', 'Reset dashboard tile colors')) +
          tileKeys.map((k, i) => colorField('tile' + k, tileLabels[i], tileColor(k))).join(''),
        10,
      ),
    );
  const widgets = () =>
    panel(
      stack(
        head('Schedule') +
          check('earlier', 'Show earlier periods') +
          check('rooms', 'Show rooms') +
          check('next', 'Next period') +
          check('due', 'Upcoming work') +
          check('meal', 'Both lunch menus') +
          check('tomorrow', 'Next school day'),
        15,
      ),
    );
  const account = () =>
    panel(
      stack(
        (line('<span class="settingsAvatar">' + esc((data.person.name || '?').slice(0,1)) + '</span>' +
            D('grow','<b>' + esc(data.person.name) + '</b>' + sub(esc(data.person.email))))) +
          accountFields() +
          (client.csrf ? D('profileActions',
            btn(icon('sync') + ' Refresh data', 'refresh') + btn(icon('logout') + ' Sign out', 'logout')) :
          small('Updated ' + data.updated.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })) +
          btn(icon('sync') + ' Refresh data', 'refresh') +
          small(
            client.csrf ? 'Sign out of Next Block in all tabs on this browser.'
              : client.remembered
                ? 'Sign out to remove the saved token from ' + storageName + '. Revoke it in Developer settings.'
                : 'Reloading or signing out clears your token.',
          ) +
          (!client.csrf && !client.remembered ? btn('Stay signed in for 30 days', 'rememberLogin') : '') +
          btn(icon('logout') + ' Sign out', 'logout')),
        15,
      ),
    );
  const local = {
    profile: () => account() + guideLinks,
    appearance: () => appearance() + btn('Reset appearance', 'reset', 'flat'),
    colors: () => D('settingsPair', colorList() + tileColors()),
    schedule: () => D('settingsPair', views() + widgets()),
    classes: () => blockSettings() + (client.csrf ? head('Class links & visibility') : ''),
  };
  return local[id]?.() || '';
}
function settings() {
  const id = currentSection();
  const restricted = !['profile','appearance','colors'].includes(id);
  const remote = client.csrf
    ? `<div class="schoolPanel" data-section="${id}"><div data-account-content><p role="status">Loading settings…</p></div>
        <div class="toast" role="status" hidden></div><dialog id="modal" class="panel" aria-labelledby="modal-title"></dialog></div>`
    : panel(stack(head('School sign-in required') + small('Sign in with your school account to manage these settings. Your personal token only grants limited access.') +
      btn('Switch to school sign-in', 'logout')));
  return title('Settings') + D('settings settingsHome', settingsMenu(id) +
    D('stack settingsContent section-' + id, settingsSection(id) + (restricted ? remote : '')));
}
function external(url, label='Open original') {
  try {
    const dest = new URL(url);
    if (dest.protocol === 'https:')
      return (
        '<a class="btn" rel="noopener noreferrer" target="_blank" href="' +
        esc(dest.href) +
        '">' + esc(label) + ' ' +
        icon('external', 'tiny') +
        '</a>'
      );
  } catch {}
  return '';
}
function deadlineFields(day, clock = '') {
  return `<div class="deadline">
    <div>
      <div class="bar"><label for="dueDate">Due date</label>${button('Clear', 'clearDue:due', 'clearDue', 'Clear due date', '', day ? '' : 'hidden')}</div>
      <input type="date" id="dueDate" name="due" class="field" value="${esc(day)}">
    </div>
    <div>
      <div class="bar"><label for="dueTime">Due time <small>ET</small></label>${button('Clear', 'clearDue:dueTime', 'clearDue', 'Clear due time', '', clock ? '' : 'hidden')}</div>
      <input type="time" id="dueTime" name="dueTime" class="field" value="${esc(clock)}" ${day ? '' : 'disabled'}>
    </div>
  </div>${data.localTaskTimes ? small('Dates sync with Next Block. Due times stay in ' + storageName + '.') : ''}`;
}
function updateDeadline(form) {
  const { due, dueTime } = form.elements;
  dueTime.disabled = !due.value;
  const reminder=form.elements.namedItem('notify');
  if(reminder){
    reminder.disabled=!due.value;
    if(!due.value)reminder.checked=false;
  }
  if (!due.value && !due.validity.badInput) dueTime.value = '';
  for (const field of [due, dueTime]) {
    form.querySelector('[data-action="clearDue:' + field.name + '"]').hidden = !field.value;
  }
}
function taskEditor(task, index) {
  const completion = task
    ? `<label class="completion"><input type="checkbox" name="done" ${task.done ? 'checked' : ''}>Completed</label>`
    : '';
  const estimate = `<div class="bar taskEstimate">
    <label for="taskMinutes">Time estimate</label>
    <div class="flex"><input class="field" id="taskMinutes" type="number" inputmode="numeric" name="minutes" min="1" max="1440" placeholder="None" value="${task?.estimate || ''}"><span>min</span></div>
  </div>`;
  return `<form class="taskEditor stack" id="${task ? 'estimate' : 'newtask'}" data-index="${index ?? ''}">
    <div>
      ${row('<label for="taskname">Task name</label>', completion)}
      <textarea id="taskname" name="title" class="field" maxlength="300" rows="1" placeholder="What do you need to do?" required>${esc(task?.title)}</textarea>
    </div>
    <label class="taskNotes">Notes<textarea class="field" name="notes" maxlength="2000" rows="2" placeholder="Add notes">${esc(task?.description || '')}</textarea></label>
    ${deadlineFields(task ? task.date : date, task?.dueTime)}
    <label class="flex taskReminder"><input type="checkbox" name="notify" ${task?.notify?'checked':''} ${task&&!task.date?'disabled':''}>Remind me on the due date</label>
    ${estimate}
    <div class="taskActions">
      ${task ? button(icon('trash') + '<span>Delete</span>', 'deleteTask', 'btn flat removeTask', 'Delete task') : ''}
      ${btn('Cancel', 'close', 'flat')}
      <button class="btn primary" type="submit">${task ? 'Save changes' : 'Save task'}</button>
    </div>
  </form>`;
}
function confirmTaskDelete(form, task) {
  const dialog = form.closest('dialog');
  const heading = dialog.querySelector('h2');
  const original = heading.innerHTML;
  const prompt = document.createElement('div');
  prompt.className = 'deletePrompt stack';
  prompt.innerHTML =
    D('deleteTitle', esc(task.title)) +
    D('', 'This will permanently delete the task from your account on all devices.') +
    row(btn('Keep task', 'keepTask'), btn('Delete task', 'confirmDelete', 'danger'));
  const reset = () => {
    dialog.oncancel = null;
    dialog.querySelector('.error').textContent = '';
  };
  const cancel = () => {
    if (writePending) return;
    reset();
    prompt.remove();
    form.hidden = false;
    heading.innerHTML = original;
    dialog.setAttribute('aria-label', heading.textContent);
    form.querySelector('.removeTask').focus();
  };
  reset();
  form.hidden = true;
  form.after(prompt);
  heading.innerHTML = icon('trash') + 'Delete task?';
  dialog.setAttribute('aria-label', heading.textContent);
  dialog.oncancel = (event) => {
    event.preventDefault();
    cancel();
  };
  prompt.querySelector('[data-action="keepTask"]').onclick = cancel;
  prompt.querySelector('[data-action="confirmDelete"]').onclick = (e) =>
    mutate(
      async () => {
        const result = await client.deleteTask(task.id);
        reset();
        return result;
      },
      e.currentTarget,
      null,
      'Task deleted',
    );
  prompt.querySelector('[data-action="keepTask"]').focus();
  animateIn('.deletePrompt', { opacity: 0, translate: '0 4px' });
}
function detail(kind, k, n) {
  let heading = '',
    body = '';
  if (kind === 'notices') {
    heading = n!==undefined ? esc(data.courses[n].name) : 'Updates';
    body = streamPanel(k,n);
  } else if (kind === 'layouts') {
    heading = 'Day layout';
    body = D(
      'layoutChoices',
      layouts
        .map((name, i) =>
          item(
            name,
            [
              '12 · Tiles, blocks and assignments',
              '50 · Class details and assignments',
              'Follow the day in time order',
              'Browse a simple list of periods',
              'Put the current class first',
              'Compare three consecutive days',
              'Scan times, blocks and rooms',
            ][i],
            'layout:' + i,
            D('layoutSample layout' + i, Array.from({ length: 6 }, () => '<i></i>').join('')),
            prefs.layout === name ? icon('check') : '',
            prefs.layout === name,
          ),
        )
        .join(''),
    );
  } else if (kind === 'agenda') {
    heading = dayName(k || date);
    body = kitBlocks(periods(k || date));
  } else if (kind === 'due') {
    heading = 'Due ' + pretty(k);
    const tasks = data.work.filter((t) => t.date === k);
    body = tasks.length ? workRows(tasks) : empty('Nothing due on this date.');
  } else if (kind === 'menus') {
    heading = 'Lunch';
    body =
      tag(meta(dayName(k), lunchTime(k))) + lunchOrder(k) +
      D('menuPair', schools.map((_, i) => diningCard(k, i, true)).join(''));
  } else if (kind === 'menu') {
    heading = schools[n][1];
    const record = meal(k, n);
    body =
      tag(meta(dayName(k), lunchTime(k))) + lunchOrder(k) +
      D(
        '',
        record?.items.map((t) => D('mealentry', esc(t))).join('') ||
          small('No menu published for this date.'),
      );
  } else if (kind === 'class') {
    const c = data.courses[k];
    heading = esc(c.name);
    const meetings = classMeetings(c);
    body =
      sub(meta(c.block ? 'Block ' + esc(c.block) : '', esc(c.section), prefs.rooms ? esc(c.room) : '')) +
      external(c.url) +
      (c.source==='classroom' && data.stream ? btn(icon('bell','tiny')+' Classroom stream','notices:stream:'+k) : '') +
      (c.source === 'manual' ? btn(icon('edit','tiny') + ' Edit class','editManual:' + k) : '') +
      D('', head('Next meetings') + (meetings.join('') || small('No meetings in this schedule.'))) +
      (c.scheduleOnly || c.source === 'manual' ? '' : D('', head('Work') + workRows(data.work.filter((t) => t.course === c.id))));
  } else if (kind === 'task') {
    const t = data.work[k];
    if (t.source === 'task') {
      heading = icon('edit') + 'Edit task';
      body = taskEditor(t, k);
    } else {
      heading = esc(t.title);
      body =
        tag(t.done ? 'Done' : 'Open') +
        D('', '<b>' + courseName(t.course) + '</b>' + sub(due(t))) +
        D('description', clickableText(t.description)) + resourceLinks(t.attachments) +
        external(t.url) +
        '<form id="estimate" data-index="' +
        k +
        '" class="stack">' +
        '<label>Time estimate in minutes' +
        '<input class="field" type="number" name="minutes" min="1" max="1440" placeholder="No estimate" value="' +
        (t.estimate || '') +
        '"></label>' +
        '<button class="btn">Save estimate</button></form>' +
        (t.editable ? btn(t.done ? 'Reopen' : 'Mark done', 'toggle:' + k, 'primary') : '');
    }
  } else if (kind === 'period') {
    const b = periods(k)[n];
    heading = b.name;
    body = tag(dayName(k)) + sub(meta(timeLabel(b.start) + ' – ' + timeLabel(b.end), b.room));
  } else if (kind === 'add') {
    heading = icon('plus') + 'Add task';
    body = taskEditor();
  }
  const dialog = $('#app > dialog');
  if(kind==='notices'){
    dialog.dataset.streamTab=k||'alerts';
    dialog.dataset.streamCourse=n??'';
  }
  dialog.innerHTML =
    row(h(heading), sq('x', 'close', 'Close')) + stack(body, 16) + '<div class="error" role="alert"></div>';
  dialog.classList.toggle('fullAssignment', kind === 'task' && data.work[k]?.source !== 'task' && !!data.settings.fullAssignmentPage);
  dialog.setAttribute('aria-label', dialog.querySelector('h2').textContent);
  dialog.setAttribute('closedby', kind === 'add' || kind === 'task' ? 'closerequest' : 'any');
  if (!dialog.open) dialog.showModal();
  else animateIn('dialog > .stack', { opacity: 0.5, translate: '0 5px' });
  dialog.scrollTop = 0;
  if (kind === 'add') $('#taskname').focus();
}
// Only play entrances for intentional changes. Clock ticks and background sync also call render().
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
reducedMotion.addEventListener('change', () => {
  if (reducedMotion.matches)
    document
      .getAnimations()
      .filter((animation) => animation.id === 'next-block')
      .forEach((animation) => animation.cancel());
});
function canAnimate() {
  return !prefs.reduceMotion && !reducedMotion.matches && !document.hidden && !!app.animate;
}
function animateIn(selector, from, duration = 190, stagger = 0) {
  if (!canAnimate()) return;
  const elements = document.querySelectorAll(selector);
  for (let i = 0; i < Math.min(elements.length, 12); i++) {
    elements[i].animate([from, {}], {
      id: 'next-block',
      duration,
      delay: Math.min(i * stagger, 75),
      fill: 'backwards',
      easing: 'cubic-bezier(.2,.76,.25,1)',
    });
  }
}
function showPage(previous, previousDate) {
  if (!canAnimate()) return;
  const navigation = previous !== page;
  if (!navigation && previousDate === date) return;
  const forward = previousDate < date;
  const heading = navigation ? '0 5px' : (forward ? '10px' : '-10px') + ' 0';
  if (navigation || page !== 'lunch') animateIn('.pagehead h1', { opacity: 0.45, translate: heading });
  if (navigation) {
    animateIn('.iconrail .on .icon', { scale: '.74' }, 220);
    animateIn('.pagehead .switch .on', { scale: '.94' }, 180);
  } else {
    animateIn('.gridweek .active b', { scale: '.82' }, 190);
  }
  // Fade the sections in place so the pinned footer, scroll regions and click targets stay put.
  const sections = {
    day: '.kitGrid > .featured, .kitBlocks, .kitOther, .homeHero, .homePeriods, .noSchool, .dayGrid > .stack > :not(.gridweek), .dailySide > *, .dashAside > *',
    week: '.weekDay, .workarea > .stack > .twocol',
    work: '.workList > .panel, .examList, .examDetail',
    course: '.classHero, .coursePage .split',
    classes: '.boardcard, .workarea .split > .panel',
    lunch: '.lunchDay > *, .lunchWeek',
    search: '.searchField, .results > *',
    settings: '.settings > .stack > .panel, .settingsPair > .panel',
  };
  animateIn(sections[page], { opacity: navigation ? 0.62 : 0.72 }, 165, 14);
  animateIn(
    '.kitText, .maincourse h2, .boardcard h2, .feature .display, .timeline .event h2',
    { translate: heading },
    225,
    12,
  );
  animateIn('.dashboard .orbit', { rotate: '-16deg', scale: '.93' }, 440);
  animateIn('.ruler i, .assignments progress', { scale: '0 1' }, 310);
}
function revealSelection(selector, content) {
  const selected = $(selector);
  selected?.focus({ preventScroll: true });
  animateIn(selector, { scale: '.95' }, 180);
  animateIn(content, { opacity: 0.5, translate: '0 4px' }, 170, 12);
}

function bindSettings() {
  bindMenu($('.settingsMenu'));
  const host = $('.schoolPanel');
  if (!host) return;
  const initial = host.cloneNode(true);
  panelLifetime = new AbortController();
  const signal = panelLifetime.signal;
  mountSection(host, {
    section: currentSection(), signal, csrf: client.csrf,
    retry() {
      if (signal.aborted) return;
      panelLifetime.abort();
      host.replaceWith(initial);
      bindSettings();
    },
    notify: message => { if (!signal.aborted) notify(message); },
    updated() {
      accountChanged = true;
      accountChannel?.postMessage('updated');
    },
    async signedOut() {
      await forgetToken().catch(() => {});
      accountChannel?.postMessage('locked');
      loginChanged();
      location.replace('/');
    },
  });
}
function render(keep = false) {
  // Keep the submitted form mounted until the write succeeds, even on theme changes.
  if (savingSettings && writePending) return;
  panelLifetime?.abort();
  if (!data) return;
  const scroll = keep ? $('.workarea')?.scrollTop : 0;
  const menuScroll = $('.settingsMenu')?.scrollTop;
  const sectionScroll = keep ? $('.settingsContent')?.scrollTop : 0;
  const weekScroll = keep ? $('.timetable, .weekRows')?.scrollLeft : undefined;
  const workScroll = keep ? $('.assignmentList')?.scrollTop : 0;
  theme();
  const content = { day: schedule, week: schedule, lunch, work, classes, course, search, settings }[page]();
  const error = lastError ? panel(row(esc(lastError), btn('Retry', 'refresh')), 'warning') : '';
  app.innerHTML =
    rail() +
    '<main class="workarea">' +
    error +
    (data.pending ? panel(row(data.pending + (data.pending === 1 ? ' task change' : ' task changes') + ' saved on this device, waiting to sync. ' +
      esc(data.failure || ''), btn('Retry', 'refresh')), 'warning') : '') +
    content +
    '</main><dialog class="panel" aria-label="Details"></dialog>';
  if (page === 'work') bindStudy($('#study'), client);
  if (page === 'settings') bindSettings();
  if (savingSettings) lockSettings(true);
  dateResize.disconnect();
  const dateTitle = $('.dateHeading')?.parentElement;
  if (dateTitle) {
    fitDateHeader();
    dateResize.observe(dateTitle);
  }
  if ($('.pendingDay')) extendPreview();
  if (scroll) $('.workarea').scrollTop = scroll;
  if (page === 'settings') {
    if (menuScroll) $('.settingsMenu').scrollTop = menuScroll;
    if (sectionScroll) $('.settingsContent').scrollTop = sectionScroll;
  }
  if (workScroll && $('.assignmentList')) $('.assignmentList').scrollTop = workScroll;
  const table = $('.timetable, .weekRows');
  if (table && table.scrollWidth > table.clientWidth) {
    const selected = table.querySelector('.daybutton.active');
    if (weekScroll != null) table.scrollLeft = weekScroll;
    else if (selected && !table.classList.contains('weekRows'))
      table.scrollLeft = selected.getBoundingClientRect().left - table.getBoundingClientRect().left;
  }
  if (page === 'search' && !keep) $('#query').focus();
}
function persistPrefs() {
  try {
    localStorage.setItem(prefKey, JSON.stringify(prefs));
  } catch {}
}
function refreshSettingsSection() {
  if (savingSettings && writePending) return true;
  const id = page === 'settings' ? currentSection() : '';
  const host = id && ['appearance', 'colors'].includes(id) ? $('.settingsContent') : null;
  if (!host) return false;
  const scroll = host.scrollTop;
  theme();
  $('.iconrail')?.classList.toggle('skin', !!prefs.lightRail);
  host.innerHTML = settingsSection(id);
  host.scrollTop = scroll;
  return true;
}
function savePrefs(changed) {
  persistPrefs();
  if (changed && inPlacePrefs.has(changed) && page === 'settings') {
    if (changed === 'reduceMotion') app.classList.toggle('still', !!prefs.reduceMotion);
    const input = $('[data-pref="' + changed + '"]');
    if (input) {
      if (input.type === 'checkbox') input.classList.toggle('switched', canAnimate());
      else if (input.value !== prefs[changed]) input.value = prefs[changed];
    }
    return;
  }
  const key = document.activeElement?.dataset.pref;
  if (!refreshSettingsSection()) {
    render(true);
  }
  if (key) {
    const input = $('[data-pref="' + key + '"]');
    input?.focus({ preventScroll: true });
    if (input?.type === 'checkbox' && canAnimate()) input.classList.add('switched');
  }
}
window.addEventListener('hashchange', (event) => {
  if (event.newURL !== location.href || savingSettings) return;
  followHash();
});
function followHash() {

  if (!data) {
    if (notificationPage()) page = notificationPage();
    if (settingsHash() && $('#tokenMode')) login();
    return;
  }
  if (!location.hash && history.state?.classReturn) {
    const {target, day} = history.state.classReturn;
    return navigate(target, day);
  }
  if (notificationPage()) navigate(notificationPage(), schoolDate());
  else if (settingsHash()) navigate('settings');
  else if (location.hash === '#admin') location.assign('/manage#admin');
  else if (page === 'settings' || page === 'course' || page === 'classes') navigate('day');
}
function openSection(id) {
  const hash = '#settings/' + id;
  if (location.hash === hash) return navigate('settings');
  location.hash = hash;
}
async function navigate(target, day = date) {
  if (savingSettings) return notify('Saving your changes…');
  const needsDays = target !== 'settings' && (weekDates(day).some((d) => !data.days.has(d)) || !data.days.has(addDays(day, 2)));
  if (needsDays && writePending) return notify('Saving your changes…');
  if (needsDays) {
    if (loading) return;
    const active = client;
    loading = true;
    app.classList.add('refreshing');
    try {
      const next = await active.load(day);
      if (active !== client || deferTaskRefresh()) return;
      data = next;
    } catch (e) {
      if (active === client) problem(e);
      return;
    } finally {
      if (active === client) {
        loading = false;
        app.classList.remove('refreshing');
      }
    }
  }
  const previous = page,
    previousDate = date;
  if (day !== date) selectedPeriod = null;
  date = day;
  if (page === 'course' && target !== 'course' && notificationPage() === 'course' && target !== 'settings') {
    history.pushState({classReturn:{target,day}}, '', target === 'classes' ? '#classes' : location.pathname);
  }
  if (target === 'settings' && !settingsHash()) history.pushState({}, '', '#settings');
  if (target !== 'settings' && (settingsHash() || (notificationPage() && (notificationPage() !== target || (day !== schoolDate() && !['course','classes'].includes(target)))))) {
    history.replaceState({}, '', location.pathname);
  }
  const view = target === 'course' ? history.state?.classView : null;
  classQuery = view?.classQuery ?? '';
  classTab = view?.classTab ?? 'work';
  filter = view?.filter ?? 'Open';
  page = target;
  lastError = '';
  if (accountChanged) {
    accountChanged = false;
    if (await refresh(true)) return;
  }
  render();
  showPage(previous, previousDate);
}
async function mutate(action, button, task, message = 'Task added') {
  if (loading || writePending) return notify('Please wait for the current update to finish.');
  const active = client;
  const owner = button.closest('dialog');
  const form = button.closest('#blockSettings, #accountSettings');
  const originalHash = location.hash;
  const formError = form?.querySelector('.error');
  if (formError) formError.textContent = '';
  if (form) lockSettings(true);
  const editor = button.closest('.taskEditor, #estimate, .deletePrompt');
  if (editor) {
    $('dialog .error').textContent = '';
    editor.inert = true;
  }
  writePending = true;
  const busy = setTimeout(() => button.setAttribute('aria-busy', 'true'), 180);
  try {
    const result = await action();
    if (active !== client) return;
    if (owner?.contains(button)) owner.close();
    writePending = false;
    if (deferTaskRefresh()) return;
    if (result?.pending && Array.isArray(result.tasks)) {
      data.work = [...data.work.filter(t => t.source !== 'task'), ...result.tasks];
      data.pending = result.pending;
      data.failure = result.failure;
      render(true);
      return;
    }
    if ((await refresh()) && active === client) {
      if (task) {
        const index = data.work.findIndex((entry) => workKey(entry) === workKey(task));
        const check = $('.check[data-action="toggle:' + index + '"]');
        check?.classList.add('justChanged');
        animateIn('.assignments .tag', { scale: '.88' });
      }
      if (typeof result === 'string') return notify(result);
      notify(!task ? message : task.done ? 'Task reopened' : 'Task completed', true);
    }
  } catch (e) {
    if (active !== client) return;
    if (formError?.isConnected && e.status !== 401) {
      if (location.hash !== originalHash) history.replaceState(history.state, '', originalHash);
      $('.settingsSelect select').value = currentSection();
      formError.textContent = e.status === 409 ? 'This class changed on another device. Copy your edits before refreshing.' :
        e.status === 403 ? e.message : 'Could not save your changes. Check your connection and try saving again.';
      return;
    }
    if (owner?.open && owner.contains(button) && e.status !== 401)
      owner.querySelector('.error').textContent = owner.querySelector('.deletePrompt')
        ? 'Could not delete this task. Please try again.'
        : 'Could not save. Check your connection and retry.';
    else problem(e);
  } finally {
    clearTimeout(busy);
    if (form && active === client) {
      lockSettings(false);
      // The successful refresh already renders the latest settings section.
      if (!settingsHash() && location.hash !== originalHash) followHash();
    }
    if (editor) editor.inert = false;
    button.removeAttribute('aria-busy');
    if (active === client) writePending = false;
  }
}
app.addEventListener('click', (e) => {
  if (e.target.closest('.schoolPanel')) return;
  const target = e.target.closest('[data-action]');
  if (!target || !data) return;
  const [a, k, n] = target.dataset.action.split(':');
  if (a === 'lunchOrder') {
    if (target.getAttribute('aria-pressed') === 'true') return;
    const lunchOrderEdit = { date: k, order: n === 'regular' ? null : n };
    return mutate(() => client.request('settings', 'PATCH', { lunchOrderEdit }), target, null,
      'Lunch order saved for ' + pretty(k));
  }
  if (a === 'dismissPost') return dismissPosts(k,target);
  if (a === 'deleteTask') {
    const task = data.work[target.form.dataset.index];
    if (task?.source === 'task' && !writePending) confirmTaskDelete(target.form, task);
    return;
  }
  if (a === 'clearDue') {
    const field = target.form.elements[k];
    field.value = '';
    updateDeadline(target.form);
    field.focus();
    return;
  }
  if (a === 'previewPeriod') {
    const collapse = e.pointerType !== 'mouse' && target.getAttribute('aria-expanded') === 'true';
    return expandPeriod(collapse ? null : target);
  }
  $('#profileMenu:popover-open')?.hidePopover();
  if (a === 'newClass') {
    history.pushState({}, '', '#settings/classes');
    return navigate('settings').then(() => { if ($('#manualRows')) addManual(); });
  }
  if (a === 'editManual') {
    const id = data.courses[k]?.id;
    history.pushState({}, '', '#settings/classes');
    return navigate('settings').then(() => {
      const row = document.querySelector('[data-manual-id="'+CSS.escape(id)+'"]');
      row?.querySelector('input')?.focus();
      row?.scrollIntoView({block:'center'});
    });
  }
  if (a === 'addManual') return addManual();
  if (a === 'removeManual') {
    target.closest('.manualRow').remove();
    return;
  }
  if (a === 'section') return openSection(k);
  if (['appearance', 'connections'].includes(a)) return openSection(a);
  if (a === 'logout') {
    if (pendingTasks(data?.person.id).length && !confirm('Sign out and discard unsynced task edits?')) return;
    return signOut();
  }
  if (a === 'rememberLogin') {
    const account = client;
    target.disabled = true;
    return account
      .remember()
      .then(() => {
        if (client === account) render(true);
      })
      .catch(() => {
        target.disabled = false;
        if (client === account) notify('Next Block could not save your login.');
      });
  }
  if (a === 'close') {
    if ($('.deletePrompt')) return $('dialog').dispatchEvent(new Event('cancel', { cancelable: true }));
    if (!$('dialog [inert]')) $('dialog').close();
    return;
  }
  if (a === 'refresh')
    return refresh().then((ok) => {
      if (ok) notify('Up to date', true);
    });
  if (a === 'layout') {
    prefs.layout = layouts[k];
    $('#app > dialog[open]')?.close();
    return savePrefs('layout');
  }
  if (a === 'selectPeriod') {
    if (target.classList.contains('selected')) return $('.homeHero').click();
    selectedPeriod = +k;
    render(true);
    revealSelection('.homePeriod.selected', '.homeHero .kitText');
    animateIn('.homeHero .orbit', { rotate: '-16deg' }, 360);
    return;
  }
  if (a === 'lunchDate') {
    return navigate('lunch', k).then(() => {
      if (page === 'lunch' && date === k && prefs.mealLayout === 'Week first')
        $('.lunchDay')?.scrollIntoView({ block: 'start' });
    });
  }
  if (a === 'menuView') {
    if (menuView === k) return;
    menuView = k;
    render(true);
    revealSelection('.lunchWeek .switch .on', '.menutable .menuline');
    return;
  }
  if (a === 'assignmentView') {
    if (assignmentView === k) return;
    assignmentView = k;
    $('.assignmentList').scrollTop = 0;
    render(true);
    revealSelection('.assignments .switch .on', '.assignmentList > *');
    return;
  }
  if (a === 'go') return navigate(k);
  if (a === 'shift') return navigate(page, addDays(date, +k));
  if (a === 'today') return navigate(page, schoolDate());
  if (a === 'date') return navigate(page, k);
  if (['day', 'lunch'].includes(a)) return navigate(a, k);
  if (a === 'applyTheme') {
    const selected = readThemes().find((t) => t.id === k);
    if (selected) applyTheme(selected.look, selected.id);
    savePrefs();
    revealSelection('.savedChoice[aria-pressed=true]', '.themeActions, .styleGrid');
    return;
  }
  if (a === 'saveTheme' || a === 'removeTheme') return themeDialog(a, k);
  if (a === 'style') {
    prefs.blockStyle = k;
    savePrefs();
    revealSelection('.styleChoice[aria-pressed=true]', '.styleChoice[aria-pressed=true] .icon');
    return;
  }
  if (a === 'color' && Object.hasOwn(palette, k)) {
    if (prefs.themeId) {
      for (const key of colorKeys) delete prefs[key];
      delete prefs.themeId;
    }
    if (prefs.color !== k) {
      delete prefs.accent;
      delete prefs.paperLight;
      delete prefs.paperDark;
    }
    prefs.color = k;
    savePrefs();
    revealSelection('.themeChoice[aria-pressed=true]', '.themeChoice[aria-pressed=true] .themeThumb i');
    return;
  }
  if (['reset', 'resetTiles', 'resetBlocks', 'clearAccent', 'clearPaper'].includes(a)) {
    if (a === 'reset' || a === 'resetBlocks') for (const key of blockKeys) delete prefs['block' + key];
    if (a === 'reset' || a === 'resetTiles') for (const key of tileKeys) delete prefs['tile' + key];
    if (a === 'reset' || a === 'clearAccent') delete prefs.accent;
    if (a === 'clearPaper') delete prefs[isDark() ? 'paperDark' : 'paperLight'];
    if (a === 'reset') applyTheme(defaults);
    return savePrefs();
  }
  if (a === 'class' && matchMedia('(min-width: 821px)').matches) {
    history.replaceState({classReturn:{target:page,day:date}}, '', location.href);
    history.pushState({}, '', classHash(data.courses[k]));
    return navigate('course');
  }
  if (a === 'classTab') {
    classTab = k;
    saveClassView();
    return render(true);
  }
  if (a === 'filter') {
    if (filter === k) return;
    filter = k;
    if (page === 'course') {
      saveClassView();
      return render(true);
    }
    render();
    return revealSelection('#study .switch .on', '.workList > .panel');
  }
  if (a === 'toggle') {
    const task = data.work[k];
    return mutate(() => client.toggle(task), target, task);
  }
  if (['notices', 'task', 'class', 'period', 'menu', 'menus', 'due', 'add', 'layouts', 'agenda'].includes(a))
    detail(a, k, n);
});
app.addEventListener('change', ({ target }) => {
  // When a color input falls back to text, blur fires during focus transfer.
  // Rebuilding the settings page here would discard the next focused field.
  if (target.matches('input[type=color][data-pref]') && target.type === 'text') return;
  if (target.dataset.pref) {
    const key = target.dataset.pref;
    prefs[key] = target.type === 'checkbox' ? target.checked : target.value;
    savePrefs(key);
  }
});
app.addEventListener('input', ({ target }) => {
  // Keep the picker mounted during live edits, including the text fallback.
  if (target.matches('input[type=color][data-pref]') && validColor(target.value)) {
    prefs[target.dataset.pref] = target.value;
    persistPrefs();
    theme();
    return;
  }
  if (target.id === 'taskname') target.setCustomValidity('');
  if (target.closest('.deadline')) return updateDeadline(target.form);
  if (target.id === 'classQuery') {
    classQuery = target.value;
    saveClassView();
    const c = currentCourse();
    if (c) $('.classResults').innerHTML = classResults(c);
    return;
  }
  if (target.id === 'query') {
    query = target.value;
    $('.results').innerHTML = matches();
    animateIn('.results .item', { opacity: 0.72 }, 120);
  }
});
app.addEventListener('keydown', (e) => {
  if (e.target.id === 'taskname' && e.key === 'Enter' && !e.isComposing) {
    e.preventDefault();
    e.target.form.requestSubmit();
  }
});
app.addEventListener('submit', (e) => {
  if (e.target.closest('.schoolPanel')) return;
  e.preventDefault();
  if (e.target.id === 'themeForm') return;
  if (e.target.id === 'blockSettings') {
    const patch = {};
    for (const [field, key] of [['name','blockNames'],['room','rooms']]) {
      for (const block of BLOCKS) {
        const input = e.target.elements.namedItem(field + '-' + block);
        if (input.value !== input.defaultValue) (patch[key] ??= {})[block] = input.value.trim();
      }
    }
    const manualClasses = [...e.target.querySelectorAll('.manualRow')].map(row => ({
      id: row.dataset.manualId,
      name: row.querySelector('[name=manualName]').value.trim(),
      block: row.querySelector('select').value,
      room: row.querySelector('[name=manualRoom]').value.trim(),
    }));
    if (manualClasses.some(c => !c.name)) return notify('Enter a class name or remove the empty row.');
    const saved = data.settings.manualClasses || [];
    const edits = saved.filter(old => !manualClasses.some(row => row.id === old.id))
      .map(({id}) => ({id, remove:true}));
    for (const row of manualClasses) {
      const old = saved.find(c => c.id === row.id);
      if (!old) edits.push({...row, create:true});
      else {
        const changes = Object.entries(row).filter(([key,value]) => value !== (old[key] ?? ''));
        if (changes.length) edits.push({id:row.id, ...Object.fromEntries(changes)});
      }
    }
    if (edits.length) patch.manualClassEdits = edits;
    const changed = [...e.target.querySelectorAll('[data-rename-course]')].filter(input=>input.value!==input.defaultValue);
    if (changed.length) patch.courseNames = Object.fromEntries(changed.map(input=>[input.dataset.renameCourse,input.value.trim()]));
    if (!Object.keys(patch).length) return notify('No changes to save.');
    return mutate(() => client.request('settings', 'PATCH', patch), e.target.querySelector('[type=submit]'), null, 'Classes and blocks saved');
  }
  if (e.target.id === 'accountSettings') {
    const form = e.target;
    const fields = new FormData(form);
    const patch = {};
    const name = fields.get('displayName').trim();
    if (!name) return notify('Enter a display name.');
    if (name !== form.elements.displayName.defaultValue) patch.displayName = name;
    for (const key of ['grade','lunchVariant']) {
      const initial = [...form.elements[key].options].find(option => option.defaultSelected)?.value ?? '';
      if (fields.get(key) !== initial) patch[key] = fields.get(key);
    }
    if (!Object.keys(patch).length) return notify('No changes to save.');
    return mutate(() => client.request('settings', 'PATCH', patch), form.querySelector('button'), null, 'Account settings saved');
  }
  if (e.target.matches('.taskEditor')) {
    const title = e.target.elements.namedItem('title');
    title.value = title.value.replace(/[\r\n]+/g, ' ').trim();
    if (!title.value) {
      title.setCustomValidity('Enter a task name.');
      return title.reportValidity();
    }
  }
  if (e.target.id === 'estimate') {
    const task = data.work[e.target.dataset.index];
    const f = new FormData(e.target);
    const estimate = Number(f.get('minutes')) || null;
    const changes = {};
    if (estimate !== task.estimate) changes.estimate_minutes = estimate;
    if (task.source === 'task') {
      const day = f.get('due') || null;
      const clock = f.get('dueTime') || '';
      if (f.get('title') !== task.title) changes.title = f.get('title');
      if (f.get('notes').trim() !== (task.description || '')) changes.notes = f.get('notes').trim();
      if (f.has('notify') !== task.notify) changes.notify = f.has('notify');
      if (f.has('done') !== task.done) changes.done = f.has('done');
      if (day !== task.date) changes.due_date = day;
      if (clock !== task.dueTime) changes.due_time = clock || null;
    }
    if (!Object.keys(changes).length) return $('dialog').close();
    const onlyEstimate = Object.keys(changes).length === 1 && 'estimate_minutes' in changes;
    return mutate(
      () =>
        task.source === 'task'
          ? client.saveTask(changes, task)
          : client.saveAssignmentEstimate(task, estimate),
      e.submitter || e.target.querySelector('.btn:not([type="button"])'),
      null,
      onlyEstimate ? (estimate ? 'Estimate saved' : 'Estimate removed') : 'Task updated',
    );
  }
  if (e.target.id === 'login') {
    const token = $('#token').value.trim();
    $('#token').value = '';
    connect(token, $('#remember').checked ? 'save' : 'private');
  }
  if (e.target.id === 'newtask') {
    const f = new FormData(e.target);
    const name = f.get('title').trim();
    if (!name) return;
    mutate(
      () =>
        client.saveTask({
          title: name,
          notes: f.get('notes').trim(),
          notify: f.has('notify'),
          due_date: f.get('due') || null,
          due_time: f.get('dueTime') || null,
          estimate_minutes: Number(f.get('minutes')) || null,
        }),
      e.target.querySelector('button.primary'),
    );
  }
});
systemDark.addEventListener('change', () => {
  if (prefs.mode === 'System') {
    if (data && page === 'settings' && !$('dialog[open]')) {
      if (!refreshSettingsSection()) theme();
    } else {
      theme();
    }
  }
});
function tick() {
  if (
    !data ||
    loading ||
    writePending ||
    document.hidden ||
    $('dialog[open]') ||
    $('#profileMenu:popover-open') ||
    $('.previewClass[aria-expanded="true"]') ||
    document.activeElement?.id === 'classQuery' ||
    page === 'search' ||
    page === 'settings'
  )
    return;
  if (Date.now() - data.updated.getTime() >= 300000) refresh();
  else if (page === 'day' || page === 'week' || page === 'classes' || page === 'course') render(true);
  else if (page === 'work') {
    const today = schoolDate(), now = schoolMinutes();
    if (today !== workDay || data.work.some(task =>
      isOverdue(task, today, now) !== isOverdue(task, workDay, workMinute))) render(true);
  }
}
// Periods start on minute boundaries, regardless of when the tab was opened.
function scheduleTick() {
  setTimeout(() => {
    scheduleTick();
    tick();
  }, 60000 - (Date.now() % 60000));
}
scheduleTick();
document.addEventListener('visibilitychange', tick);
theme();
if('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js?v=72').catch(()=>{});
restoreLogin();

window.addEventListener('online', () => {
  if (client && !deferTaskRefresh()) void refresh();
});
