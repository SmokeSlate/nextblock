# Background sync and calendars

Next Block's Apps Script has three jobs: pair the student's school account, import Google Classroom courses, work, announcements and materials, and update a dedicated secondary Google Calendar. It does not read Gmail and does not manage buses.

Authorization validates the account, pairs it with Next Block, rotates one recurring one-minute trigger, and completes a full Classroom cycle before reporting success. The cached runtime checks `nextblock.fyi` for a signed update every five minutes. Next Block records the bridge as `silent` when no first verified cycle arrives within five minutes and `stale` when a previously healthy connection stops sending signed cycles for fifteen minutes.

The calendar worker publishes classes, combined lunch/free periods, and optionally incomplete assignments. It can also create private read-only subscription feeds for Apple Calendar and other clients. It never writes to the user's primary Google Calendar.

Run the supported local checks with:

```sh
npm run check
npm test
```
