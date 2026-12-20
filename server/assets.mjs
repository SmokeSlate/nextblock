// Keys are request paths. Only these files are served by the dashboard.
const files = names => Object.fromEntries(names.map(name => ['/' + name, 'public/' + name]));
export const assets = {
  ...files([
    'index.html', 'app.js', 'remember.js', 'api.js', 'site.css', 'settings.js', 'manage.css', 'manage.js', 'sw.js', 'account-app.js', 'worker-shared.js',
    'pairing-complete.js', 'icons.js', 'icons/brand-mark.svg', 'icons/next-block-wordmark.svg', 'icons/campus.svg',
    'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
    'fonts/NextBlockDisplay-Regular.woff2', 'fonts/NextBlockDisplay-OFL.txt', 'fonts/Inter-Variable.woff2',
    'core/schedule.js', 'core/schedule-presentation.js', 'core/lunch-menu.js', 'core/assignments.js',
    'core/admin-overview.js', 'core/student-tools.js', 'core/release-notes.js',
    'core/device.js', 'core/native-login.js', 'core/offline-data.js', 'automation.html', 'automation.css', 'automation.js', 'style.css',
  ]),
  '/manage': 'public/manage.html',
};
