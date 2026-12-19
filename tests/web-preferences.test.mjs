import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../beta/app.js', import.meta.url), 'utf8');

function section(start, end) {
  const offset = source.indexOf(start);
  const limit = source.indexOf(end, offset);
  assert.ok(offset >= 0 && limit > offset, `Could not extract ${start} .. ${end}`);
  return source.slice(offset, limit);
}

function loadColorHelpers() {
  const code =
    section('const blockKeys =', 'const layouts =') +
    section('const defaults =', 'const appleApp =') +
    section('const themeKeys =', 'const systemDark =') +
    section('const validColor =', 'const paint =') +
    '; ({ palette, defaults, blockKeys, tileKeys, colorKeys, inPlacePrefs, validColor, currentTheme, accentColor, backgroundColor, readableShade, shadeCache, channels, luminance })';
  return runInNewContext(code);
}

test('switching color presets clears custom light and dark backgrounds while keeping block and tile colors', () => {
  const mod = loadColorHelpers();
  const prefs = {
    ...mod.defaults,
    color: 'Pine',
    accent: '#123456',
    paperLight: '#d8e8ff',
    paperDark: '#101828',
    blockA: '#335599',
    tilelime: '#d5aaed',
  };
  let saved = 0;
  const clickColor = '(() => {' + section("if (a === 'color'", "if (['reset'") + '})()';
  runInNewContext(clickColor, {
    a: 'color',
    k: 'Plum',
    palette: mod.palette,
    prefs,
    colorKeys: mod.colorKeys,
    savePrefs() {
      saved++;
    },
    revealSelection() {},
  });
  assert.equal(saved, 1);
  assert.equal(prefs.color, 'Plum');
  assert.equal(prefs.accent, undefined);
  assert.equal(prefs.paperLight, undefined);
  assert.equal(prefs.paperDark, undefined);
  assert.equal(prefs.blockA, '#335599');
  assert.equal(prefs.tilelime, '#d5aaed');
  assert.equal(mod.backgroundColor(prefs, false), mod.palette.Plum.paper);
  assert.equal(mod.backgroundColor(prefs, true), mod.palette.Plum.night);
});

test('clearPaper resets only the active light or dark custom background', () => {
  const mod = loadColorHelpers();
  const prefs = {
    ...mod.defaults,
    color: 'Pine',
    paperLight: '#d8e8ff',
    paperDark: '#101828',
    accent: '#123456',
    blockA: '#335599',
  };
  let dark = false;
  let saved = 0;
  const resetHandler = '(() => {' + section("if (['reset'", "if (a === 'filter'") + '})()';

  runInNewContext(resetHandler, {
    a: 'clearPaper',
    prefs,
    blockKeys: mod.blockKeys,
    tileKeys: mod.tileKeys,
    defaults: mod.defaults,
    isDark: () => dark,
    applyTheme() {},
    savePrefs() {
      saved++;
    },
  });
  assert.equal(saved, 1);
  assert.equal(prefs.paperLight, undefined);
  assert.equal(prefs.paperDark, '#101828');
  assert.equal(prefs.accent, '#123456');
  assert.equal(prefs.blockA, '#335599');

  dark = true;
  runInNewContext(resetHandler, {
    a: 'clearPaper',
    prefs,
    blockKeys: mod.blockKeys,
    tileKeys: mod.tileKeys,
    defaults: mod.defaults,
    isDark: () => dark,
    applyTheme() {},
    savePrefs() {
      saved++;
    },
  });
  assert.equal(saved, 2);
  assert.equal(prefs.paperDark, undefined);
  assert.equal(prefs.accent, '#123456');
  assert.equal(prefs.blockA, '#335599');
});

test('in-place schedule, layout, and motion preferences persist without tearing down Settings', () => {
  const mod = loadColorHelpers();
  const prefs = { ...mod.defaults };
  const stored = [];
  const stillToggles = [];
  let renderCount = 0;
  let sectionRefreshCount = 0;
  let dialogClosed = false;

  const classList = () => {
    const classes = new Set();
    return {
      toggle(name, force) {
        if (force) classes.add(name);
        else classes.delete(name);
      },
      add(name) {
        classes.add(name);
      },
      has(name) {
        return classes.has(name);
      },
    };
  };

  const roomsInput = { type: 'checkbox', classList: classList(), focused: false, focus() { this.focused = true; } };
  const layoutSelect = { type: 'select-one', value: 'Tile Kit', classList: classList() };
  const motionInput = { type: 'checkbox', classList: classList() };
  const dialog = { close() { dialogClosed = true; } };

  const code =
    section('function persistPrefs()', "window.addEventListener('hashchange'") +
    '; ({ savePrefs, refreshSettingsSection })';
  const ctx = {
    localStorage: {
      setItem(k, v) {
        stored.push([k, JSON.parse(v)]);
      },
    },
    prefKey: 'nextblock.beta.preferences',
    prefs,
    inPlacePrefs: mod.inPlacePrefs,
    page: 'settings',
    firstParty: true,
    savingSettings: false,
    writePending: false,
    currentSection: () => 'schedule',
    document: { activeElement: { dataset: { pref: 'rooms' } } },
    app: {
      classList: {
        toggle(name, force) {
          stillToggles.push([name, force]);
        },
      },
    },
    $: (selector) => {
      if (selector === '[data-pref="rooms"]') return roomsInput;
      if (selector === '[data-pref="layout"]') return layoutSelect;
      if (selector === '[data-pref="reduceMotion"]') return motionInput;
      if (selector === '#app > dialog[open]') return dialog;
      return null;
    },
    canAnimate: () => !prefs.reduceMotion,
    theme() {},
    settingsSection() {
      sectionRefreshCount++;
      return '';
    },
    render() {
      renderCount++;
    },
  };
  const { savePrefs } = runInNewContext(code, ctx);

  prefs.rooms = false;
  savePrefs('rooms');
  assert.equal(renderCount, 0);
  assert.equal(sectionRefreshCount, 0);
  assert.equal(roomsInput.classList.has('switched'), true);
  assert.equal(stored.at(-1)[1].rooms, false);

  prefs.reduceMotion = true;
  savePrefs('reduceMotion');
  assert.equal(renderCount, 0);
  assert.deepEqual(stillToggles, [['still', true]]);
  assert.equal(motionInput.classList.has('switched'), false);

  // Preview layouts modal selection updates the select in place and closes the dialog.
  const layoutClick = '(() => {' + section("if (a === 'layout')", "if (a === 'selectPeriod'") + '})()';
  runInNewContext(layoutClick, {
    a: 'layout',
    k: 1,
    layouts: ['Tile Kit', 'Home Base'],
    prefs,
    $: ctx.$,
    savePrefs,
  });
  assert.equal(prefs.layout, 'Home Base');
  assert.equal(dialogClosed, true);
  assert.equal(layoutSelect.value, 'Home Base');
  assert.equal(renderCount, 0);
});

test('first-party appearance updates refresh only settingsContent without rebuilding the settings menu', () => {
  const mod = loadColorHelpers();
  const prefs = { ...mod.defaults, lightRail: true };
  let renderCount = 0;
  let themeCalls = 0;
  const railSkin = [];
  const host = { innerHTML: '', scrollTop: 140 };
  const focused = [];
  const compactInput = {
    type: 'checkbox',
    classList: { added: [], add(name) { this.added.push(name); } },
    focus() {
      focused.push('compact');
    },
  };

  const code =
    section('function persistPrefs()', "window.addEventListener('hashchange'") +
    '; savePrefs';
  const savePrefs = runInNewContext(code, {
    localStorage: { setItem() {} },
    prefKey: 'nextblock.beta.preferences',
    prefs,
    inPlacePrefs: mod.inPlacePrefs,
    page: 'settings',
    firstParty: true,
    savingSettings: false,
    writePending: false,
    currentSection: () => 'appearance',
    document: { activeElement: { dataset: { pref: 'compact' } } },
    app: { classList: { toggle() {} } },
    $: (selector) => {
      if (selector === '.settingsContent') return host;
      if (selector === '.iconrail') return { classList: { toggle(name, force) { railSkin.push([name, force]); } } };
      if (selector === '[data-pref="compact"]') return compactInput;
      return null;
    },
    canAnimate: () => true,
    theme() {
      themeCalls++;
    },
    settingsSection(id) {
      return '<section data-rendered="' + id + '"></section>';
    },
    render() {
      renderCount++;
    },
  });

  savePrefs('compact');
  assert.equal(renderCount, 0);
  assert.equal(themeCalls, 1);
  assert.deepEqual(railSkin, [['skin', true]]);
  assert.equal(host.innerHTML, '<section data-rendered="appearance"></section>');
  assert.equal(host.scrollTop, 140);
  assert.deepEqual(focused, ['compact']);
  assert.deepEqual(compactInput.classList.added, ['switched']);
});

test('systemDark and theme storage events do not wipe unrelated settings sections or dirty standalone forms', () => {
  const listeners = new Map();
  let renderCount = 0;
  let sectionRefreshCount = 0;
  let themeCount = 0;
  let sectionId = 'profile';
  let firstParty = true;
  let dirty = false;

  const storageCode = section("window.addEventListener('storage'", 'function settingsSection');
  const darkCode = section("systemDark.addEventListener('change'", 'function tick()');
  runInNewContext(storageCode + '\n' + darkCode, {
    window: {
      addEventListener(type, fn) {
        listeners.set('window:' + type, fn);
      },
    },
    systemDark: {
      addEventListener(type, fn) {
        listeners.set('dark:' + type, fn);
      },
    },
    libraryKey: 'nextblock.beta.themes.v1',
    data: {},
    page: 'settings',
    prefs: { mode: 'System' },
    get firstParty() {
      return firstParty;
    },
    currentSection: () => sectionId,
    $: () => null,
    hasDirtySettingsForm: () => dirty,
    refreshSettingsSection() {
      if (!['appearance', 'colors'].includes(sectionId)) return false;
      sectionRefreshCount++;
      return true;
    },
    render() {
      renderCount++;
    },
    theme() {
      themeCount++;
    },
  });

  // First-party non-appearance section: storage is ignored; systemDark applies theme() without remounting.
  listeners.get('window:storage')({ key: 'nextblock.beta.themes.v1' });
  listeners.get('dark:change')();
  assert.equal(renderCount, 0);
  assert.equal(sectionRefreshCount, 0);
  assert.equal(themeCount, 1);

  // First-party appearance section: updates only .settingsContent.
  sectionId = 'appearance';
  listeners.get('window:storage')({ key: 'nextblock.beta.themes.v1' });
  listeners.get('dark:change')();
  assert.equal(renderCount, 0);
  assert.equal(sectionRefreshCount, 2);

  // Standalone settings with dirty form: avoids wiping unsaved edits while still applying theme().
  firstParty = false;
  dirty = true;
  listeners.get('window:storage')({ key: 'nextblock.beta.themes.v1' });
  listeners.get('dark:change')();
  assert.equal(renderCount, 0);
  assert.equal(themeCount, 2);

  // Standalone settings with clean form: re-renders to refresh light/dark picker and saved themes.
  dirty = false;
  listeners.get('dark:change')();
  assert.equal(renderCount, 1);
});

test('first-party settings only builds the active section and exposes clearPaper only for custom backgrounds', () => {
  const mod = loadColorHelpers();
  let readThemesCalls = 0;
  let blockSettingsCalls = 0;
  let current = 'connections';
  const prefs = { ...mod.defaults, color: 'Pine' };

  const code = section('function settingsSection(', 'function external(') + '; ({ settings, settingsSection })';
  const ctx = {
    palette: mod.palette,
    defaults: mod.defaults,
    blockKeys: mod.blockKeys,
    tileKeys: mod.tileKeys,
    layouts: ['Tile Kit'],
    prefs,
    firstParty: true,
    client: { csrf: 'token' },
    data: { person: { name: 'Alex', email: 'alex@example.invalid' }, updated: new Date(), presentation: { nameForBlock: (b) => 'Block ' + b } },
    currentSection: () => current,
    validColor: mod.validColor,
    currentTheme: () => mod.currentTheme(prefs),
    accentColor: () => mod.accentColor(prefs),
    blockColor: () => '#8899aa',
    tileColor: () => '#aabbcc',
    isDark: () => false,
    readThemes() {
      readThemesCalls++;
      return [];
    },
    blockSettings() {
      blockSettingsCalls++;
      return '<form id="blockSettings"></form>';
    },
    themeThumb: () => '<i></i>',
    myThemes: () => '',
    accountFields: () => '',
    accountTools: () => '',
    settingsMenu: () => '<nav></nav>',
    guideLinks: '',
    storageName: 'this browser',
    appleApp: false,
    paint: () => '',
    badge: () => '',
    periodBadge: () => '',
    icon: () => '',
    esc: String,
    D: (c, b) => `<div class="${c}">${b}</div>`,
    row: (a, b, c = '') => `<div class="${c}">${a}${b}</div>`,
    line: (s) => s,
    panel: (s) => s,
    stack: (s) => s,
    head: (s, b = '') => s + b,
    title: (s) => s,
    sub: (s) => s,
    small: (s) => s,
    tag: (s) => s,
    button: (s, a) => `<button data-action="${a}">${s}</button>`,
    btn: (s, a) => `<button data-action="${a}">${s}</button>`,
  };
  const { settings, settingsSection } = runInNewContext(code, ctx);

  // Rendering Connections does not read saved themes or build blockSettings.
  settings();
  assert.equal(readThemesCalls, 0);
  assert.equal(blockSettingsCalls, 0);

  // Rendering Schedule does not read saved themes or build blockSettings.
  current = 'schedule';
  settings();
  assert.equal(readThemesCalls, 0);
  assert.equal(blockSettingsCalls, 0);

  // Appearance renders clearPaper only when the active mode's background is customized.
  const withoutCustom = settingsSection('appearance');
  assert.equal(readThemesCalls, 1);
  assert.equal(withoutCustom.includes('clearPaper'), false);

  prefs.paperLight = '#d8e8ff';
  const withCustom = settingsSection('appearance');
  assert.equal(withCustom.includes('data-action="clearPaper"'), true);
});

test('hasDirtySettingsForm detects focus, edited fields, and manual class row changes', () => {
  const code = section('function hasDirtySettingsForm()', "window.addEventListener('storage'") + '; hasDirtySettingsForm';
  let active = null;
  let forms = [];
  let savedManual = [{ id: 'manual:1' }];
  const hasDirty = runInNewContext(code, {
    app: { querySelectorAll: () => forms },
    document: { get activeElement() { return active; } },
    data: { settings: { get manualClasses() { return savedManual; } } },
  });

  const makeForm = ({ id, elements = [], rows = [] }) => ({
    id,
    elements,
    contains(el) {
      return el === this || elements.includes(el);
    },
    querySelectorAll: () => rows,
  });

  const nameInput = { tagName: 'INPUT', value: 'Alex', defaultValue: 'Alex' };
  const gradeSelect = {
    tagName: 'SELECT',
    value: '10',
    options: [
      { value: '', defaultSelected: false },
      { value: '10', defaultSelected: true },
      { value: '11', defaultSelected: false },
    ],
  };
  const accountForm = makeForm({ id: 'accountSettings', elements: [nameInput, gradeSelect] });
  const blockForm = makeForm({ id: 'blockSettings', rows: [{ dataset: { manualId: 'manual:1' } }] });
  forms = [accountForm, blockForm];

  assert.equal(hasDirty(), false);

  active = nameInput;
  assert.equal(hasDirty(), true);
  active = null;

  nameInput.value = 'Jordan';
  assert.equal(hasDirty(), true);
  nameInput.value = 'Alex';

  gradeSelect.value = '11';
  assert.equal(hasDirty(), true);
  gradeSelect.value = '10';

  forms = [accountForm, makeForm({ id: 'blockSettings', rows: [{ dataset: { manualId: 'manual:1' } }, { dataset: { manualId: 'manual:2' } }] })];
  assert.equal(hasDirty(), true);
});

test('readableShade memoizes repeated lookups and bounds cache size', () => {
  const mod = loadColorHelpers();
  const first = mod.readableShade('#214c42');
  assert.equal(mod.shadeCache.size, 1);
  assert.equal(mod.readableShade('#214C42'), first);
  assert.equal(mod.shadeCache.size, 1);

  const surface = mod.readableShade('#214c42', true);
  assert.notEqual(surface, first);
  assert.equal(mod.shadeCache.size, 2);

  for (let i = 0; i < 300; i++) {
    const hex = '#' + i.toString(16).padStart(6, '0');
    mod.readableShade(hex);
  }
  assert.ok(mod.shadeCache.size <= 256, `Expected bounded cache <= 256, got ${mod.shadeCache.size}`);
});
