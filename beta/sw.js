// Cache only the public account shell. The shared worker owns opt-in snapshots and push.
self.accountShell = [
  '/core/device.js', '/api.js', '/remember.js', '/core/schedule.js', '/core/schedule-presentation.js', '/core/assignments.js', '/core/lunch-menu.js',
  '/manage', '/manage.css', '/manage.js', '/account-app.js', '/style.css',
  '/icons.js', '/icons.js?v=68', '/icons/brand-mark.svg', '/core/release-notes.js',
  '/fonts/NextBlockDisplay-Regular.woff2', '/core/schedule.js?v=38',
  ...['device','native-login','schedule','schedule-presentation','student-tools','assignments','offline-data',
      'release-notes','onboarding','admin-overview','lunch-menu'].map(name => '/core/' + name + '.js?v=68'),
];
importScripts('/worker-shared.js');
