export const APP_VERSION='2.0.0';

export const RELEASES=[
 {
  version:APP_VERSION,date:'December 2026',title:'Next Block 2.0',
  changes:[
   'Choose Tile Kit or Home Base, customize your theme and see assignments beside the day’s schedule.',
   'Manage connections, calendars, privacy, notifications and developer access in Settings.',
   'Read Classroom posts under the schedule bell. Dismiss an alert without removing the post from the stream.',
   'Add classes without a linked course. Rename imported courses and edit block names and rooms in Settings.',
   'Administrators can manage the school calendar, students and service health from Next Block.',
  ]
 },
 {
  version:'1.8.0-preview.1',date:'December 2026',title:'Next Block preview',
  changes:[
   'Next Block introduces a new sign-in screen, a custom display font, and the rounded Block tree app icon.',
   'Google and Canvas support OAuth sign-in when configured. Existing users can link Canvas in Settings.',
   'North lunch menus have clearer sections and day navigation.',
   'The preview includes updated planner dates and notification handling.',
   'Clubs and Class chat are deprecated. Open them from Deprecated features in Help & updates.',
   'Schedule keeps the date picker and Day, Week, and Month controls visible as you scroll. Select a date in Week to open its day.'
  ]
 },
 {
  version:'1.7.0',date:'October 10, 2026',title:'The useful parts, even offline',
  changes:[
   'An optional 24-hour device snapshot now keeps the schedule, visible assignments, and lunch menus available without a connection.',
   'Offline storage is written and cleared explicitly through the service worker without caching authenticated API responses.',
   'The beta assignment view now opens into a focused classwork page with instructions, due information, status, and learning-system actions.'
  ]
 },
 {
  version:'1.6.0',date:'October 5, 2026',title:'A useful admin home',
  changes:[
   'Admin now opens to a configuration overview with required setup, service readiness, pending reviews, and recent changes.',
   'Server-managed integration status is visible without exposing tokens, keys, shared secrets, or private feed URLs.',
   'Student, club, and class-chat administration now includes search and clearer record counts.',
   'Canvas access tokens can be connected separately by every user while the Canvas site remains administrator-controlled.',
   'Classroom connections now track verified setup, missing first cycles, stopped heartbeats, and recovery as separate states.'
  ]
 },
 {
  version:'1.5.0',date:'October 1, 2026',title:'Diagnostics that explain themselves',
  changes:[
   'Every server request now has a trace ID, status, and duration in structured logs.',
   'Unexpected browser and Apps Script failures create scrubbed, deduplicated bug reports automatically.',
   'Users can disable automatic reports in Settings, and administrators can review and resolve reports without seeing student content.'
  ]
 },
 {
  version:'1.4.2',date:'October 1, 2026',title:'Classroom sync repair',
  changes:[
   'Next Block now detects a stopped Classroom trigger and offers a direct repair action.',
   'Reconnecting Apps Script replaces recurring triggers created by an older deployment.'
  ]
 },
 {
  version:'1.4.1',date:'September 23, 2026',title:'A quieter schedule',
  changes:[
   'Lunch-order choices now open from the lunch period and stay out of the way until needed.'
  ]
 },
 {
  version:'1.4.0',date:'September 23, 2026',title:'A real chat space and personal lunch-order days',
  changes:[
   'Class chat now has its own responsive workspace with class switching, message grouping, automatic refresh, and a compact composer.',
   'Students can set Eat then meet or Meet then eat for any date directly from the schedule.',
   'Personal lunch-order days update schedule views and calendar output for that student only.'
  ]
 },
 {
  version:'1.3.0',date:'September 23, 2026',title:'Smarter classes and cleaner schedules',
  changes:[
   'Administrators can publish Eat then meet and Meet then eat days.',
   'A Study Hall or Free immediately before lunch appears as one full Free period.',
   'Classroom and Canvas can map strong, unambiguous block labels automatically.',
   'Display names default to a first name and custom names now survive later Google syncs.',
   'Administrators can approve a private group chat for individual classes.',
   'Canvas work with no online turn-in can be marked done inside Next Block.',
   'Email and bus automation have been removed. Calendar sync now has its own smaller setup page.',
   'Assignment status chips now share one baseline and height.'
  ]
 },
 {
  version:'1.2.0',date:'September 22, 2026',title:'Faster setup and clearer work',
  changes:[
   'Google authorization now returns immediately and schedules the first sync in the background.',
   'The Apps Script bootstrap caches its signed runtime in Script Properties and checks Next Block for updates.',
   'A guided setup tour maps current classes, removes old ones, offers optional Canvas setup, and explains phone calendars.',
   'Assignments are grouped into missing, due today, due tomorrow, this week, later, and completed work.',
   'Help now includes setup instructions, troubleshooting, and release notes.'
  ]
 },
 {
  version:'1.1.0',date:'September 15, 2026',title:'Background learning-system sync',
  changes:[
   'Added the school-owned Apps Script bridge for Classroom, Gmail, and a dedicated Google calendar.',
   'Added encrypted single-owner Canvas sync and private calendar feeds.',
   'Added push notifications, personal API tokens, and installable app support.'
  ]
 },
 {
  version:'1.0.0',date:'September 6, 2026',title:'First Next Block release',
  changes:[
   'Combined the rotating school schedule, assignments, class mapping, lunch menus, and calendar exports.'
  ]
 }
];
