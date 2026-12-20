// Cache only the public account shell. The shared worker owns opt-in snapshots and push.
self.accountShell = [
  '/remember.js',
  '/manage', '/manage.css', '/manage.js', '/account-app.js', '/style.css',
  '/icons.js', '/icons.js?v=72', '/icons/brand-mark.svg', '/core/release-notes.js',
  '/fonts/NextBlockDisplay-Regular.woff2',
  ...['device','schedule','schedule-presentation','student-tools','assignments','offline-data',
      'release-notes','admin-overview','lunch-menu'].map(name => '/core/' + name + '.js?v=72'),
];
importScripts('/worker-shared.js');
