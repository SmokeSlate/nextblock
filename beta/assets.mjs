// Keys are request paths. Only these browser assets are copied to the beta image.
const files = (directory, names) => Object.fromEntries(names.map((name) => ['/' + name, directory + '/' + name]));
export const assets = {
  ...files('beta', ['index.html', 'app.js', 'remember.js', 'api.js', 'site.css', 'settings.js', 'manage.css', 'manage.js', 'sw.js']),
  ...files('public', [
    'icons.js', 'icons/brand-mark.svg', 'icons/next-block-wordmark.svg', 'icons/campus.svg',
    'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
    'fonts/NextBlockDisplay-Regular.woff2', 'fonts/NextBlockDisplay-OFL.txt', 'fonts/Inter-Variable.woff2',
    'core/schedule.js', 'core/schedule-presentation.js', 'core/lunch-menu.js', 'core/assignments.js',
    'core/admin-overview.js', 'core/student-tools.js', 'core/release-notes.js', 'core/onboarding.js',
    'core/device.js', 'core/native-login.js', 'core/offline-data.js', 'automation.html', 'automation.css', 'automation.js', 'style.css',
  ]),
  '/manage': 'beta/manage.html',
  '/account-app.js': 'public/app.js',
  '/worker-shared.js': 'public/sw.js',
};
