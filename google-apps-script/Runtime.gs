/* WICKCENTRAL_RUNTIME:2.0.7 */
/** Hosted Next Block runtime. Loaded only after the bootstrap verifies its HMAC signature. */
// The bootstrap verifies this file with the project's shared HMAC key before running it.
// Existing installations cache both URLs in Script Properties. Move them together
// before the first sync, leaving other deployments and their signing keys alone.
function migrateNextBlockOrigin_() {
  var props = PropertiesService.getScriptProperties();
  var old = String(props.getProperty('WICKCENTRAL_URL') || '').replace(/\/$/, '');
  if (old !== 'https://wc.smke.gg' && old !== 'https://beta.nextblock.fyi') return;
  var runtime = props.getProperty('WICKCENTRAL_SCRIPT_URL');
  if (runtime && runtime !== old + '/bridge/v1/runtime') return;
  props.setProperties({
    WICKCENTRAL_URL: 'https://nextblock.fyi',
    WICKCENTRAL_SCRIPT_URL: 'https://nextblock.fyi/bridge/v1/runtime'
  }, false);
}

function runSyncCycle_() {
  migrateNextBlockOrigin_();
  var account = effectiveAccount_();
  var properties = PropertiesService.getUserProperties();
  var previousCalendar = properties.getProperty('CALENDAR_RESULT');
  var payload = {
    email: account.email,
    name: account.name,
    photoUrl: account.photoUrl,
    classroom: classroomSnapshot_(),
    calendarPlanVersion: 2,
    calendarResult: previousCalendar ? JSON.parse(previousCalendar) : null
  };
  var response = post_('cycle', payload);
  var result = syncCalendar_(response.next.calendar);
  properties.setProperty('CALENDAR_RESULT', JSON.stringify(result));
  properties.deleteProperty('LAST_ERROR');
  return response;
}

function effectiveAccount_() {
  var email = String(Session.getActiveUser().getEmail() || '').toLowerCase();
  if (!email) throw new Error('Google did not expose your school email. The web app must execute as the user accessing it and be limited to the school domain.');
  var name = email.split('@')[0].replace(/[._-]+/g, ' '), photoUrl = '';
  try {
    var profile = Classroom.UserProfiles.get('me');
    name = String(profile.name && profile.name.fullName || name);
    photoUrl = String(profile.photoUrl || '');
  } catch (_) {}
  return {email: email, name: name, photoUrl: photoUrl};
}

function classroomSnapshot_() {
  var courses = paged_(function(token) {
    return Classroom.Courses.list({studentId: 'me', courseStates: ['ACTIVE'], pageSize: 100, pageToken: token || undefined});
  }, 'courses');
  var cleanCourses = [], assignments = [], warnings = [], streams = [], failedCourseIds = [];
  var unavailable = {};
  courses.forEach(function(course) {
    cleanCourses.push({id: String(course.id), name: course.name || 'Untitled course', section: course.section || '', room: course.room || '', url: safeClassroomUrl_(course.alternateLink)});
    var stream = {courseId: String(course.id)};
    streams.push(stream);
    try {
      var work = paged_(function(token) {
        return Classroom.Courses.CourseWork.list(course.id, {courseWorkStates: ['PUBLISHED'], pageSize: 100, pageToken: token || undefined});
      }, 'courseWork');
      stream.assignment = streamPosts_(work, 'assignment');
      var submissions = paged_(function(token) {
        return Classroom.Courses.CourseWork.StudentSubmissions.list(course.id, '-', {userId: 'me', pageSize: 100, pageToken: token || undefined});
      }, 'studentSubmissions');
      var own = {};
      submissions.forEach(function(item) { own[String(item.courseWorkId)] = item; });
      work.forEach(function(item) {
        var submission = own[String(item.id)] || {};
        assignments.push({courseId: String(course.id), id: String(item.id), title: item.title || 'Untitled assignment', description: item.description || '', attachments: attachments_(item), dueAt: classroomDueAt_(item), url: safeClassroomUrl_(item.alternateLink), state: submission.state || 'NEW', late: submission.late === true});
      });
    } catch (error) {
      failedCourseIds.push(String(course.id));
      warnings.push(String(course.name || 'Course').slice(0, 100) + ': assignments could not be read during this cycle.');
    }
    // Older deployments have only the coursework scope. Never fail the existing
    // assignment or calendar sync when optional Classroom feeds are unavailable.
    ['announcement', 'material'].forEach(function(kind) {
      if (unavailable[kind]) return;
      try {
        var options = {pageSize: 15, orderBy: 'updateTime desc'};
        var result = kind === 'announcement'
          ? Classroom.Courses.Announcements.list(course.id, options).announcements
          : Classroom.Courses.CourseWorkMaterials.list(course.id, options).courseWorkMaterial;
        stream[kind] = streamPosts_(result || [], kind);
      } catch (error) {
        if (/scope|authorization required|insufficient authentication|not have permission to call/i.test(String(error))) unavailable[kind] = true;
      }
    });
  });
  var snapshot = {complete: !failedCourseIds.length, courses: cleanCourses, assignments: assignments, warnings: warnings, failedCourseIds: failedCourseIds};
  // Leave room for the signed envelope and calendar result within the bridge's 4 MiB cap.
  snapshot.streams = [];
  // Reserve room for announcements across all courses before adding files or
  // repeating assignment descriptions in the stream. Null keeps saved files.
  var withFiles = [];
  assignments.forEach(function(item) {
    if (!item.attachments.length) return;
    withFiles.push({item: item, files: item.attachments});
    item.attachments = null;
  });
  var remaining = 3800000 - jsonBytes_(snapshot);
  var selected = streams.map(function(stream) { return {courseId: stream.courseId}; });
  function addFeeds(kind) {
    streams.forEach(function(stream, index) {
      if (!stream[kind]) return;
      var target = selected[index];
      // Count the comma, quoted key, colon and array. Charge the course
      // wrapper only once. Missing feeds keep saved posts, empty arrays clear them.
      var first = Object.keys(target).length === 1;
      var bytes = kind.length + 4 + jsonBytes_(stream[kind]);
      if (first) bytes += jsonBytes_(target) + (snapshot.streams.length ? 1 : 0);
      if (bytes >= remaining) return;
      if (first) snapshot.streams.push(target);
      target[kind] = stream[kind];
      remaining -= bytes;
    });
  }
  addFeeds('announcement');
  withFiles.forEach(function(entry) {
    var bytes = jsonBytes_(entry.files) - 4; // Replace JSON null.
    if (bytes >= remaining) return;
    entry.item.attachments = entry.files;
    remaining -= bytes;
  });
  addFeeds('material');
  addFeeds('assignment');
  return snapshot;
}

function jsonBytes_(value) {
  return encodeURIComponent(JSON.stringify(value)).replace(/%../g, 'x').length;
}

function attachments_(item) {
  var files = [];
  (item.materials || []).forEach(function(material) {
    var drive = material.driveFile && material.driveFile.driveFile;
    var file = drive || material.link || material.youtubeVideo || material.form;
    if (!file) return;
    var url = file.alternateLink || file.formUrl || file.url;
    if (!url && material.youtubeVideo && file.id) url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(file.id);
    if (url && url.length <= 2048) files.push({title: String(file.title || '').slice(0,500), url: url});
  });
  return files;
}

function streamPosts_(items, kind) {
  return items.filter(function(item) {
    return item.id && item.creationTime && (!item.state || item.state === 'PUBLISHED');
  }).sort(function(a,b) {
    return Date.parse(b.creationTime) - Date.parse(a.creationTime);
  }).slice(0,15).map(function(item) {
    return {
      id: String(item.id), title: String(item.title || '').slice(0,500),
      body: String(item.text || item.description || '').slice(0,10000),
      attachments: attachments_(item), postedAt: item.creationTime, url: safeClassroomUrl_(item.alternateLink)
    };
  });
}

function paged_(request, key) {
  var rows = [], token = '', seen = {};
  for (var page = 0; page < 200; page++) {
    var result = googleRead_(function() { return request(token); }) || {};
    (result[key] || []).forEach(function(row) { rows.push(row); });
    token = String(result.nextPageToken || '');
    if (!token) return rows;
    if (seen[token]) throw new Error('Google repeated a pagination token.');
    seen[token] = true;
  }
  throw new Error('A Google result exceeded the safe pagination limit.');
}

function googleRead_(request) {
  var delays = [500, 1500], lastError;
  for (var attempt = 0; attempt <= delays.length; attempt++) {
    try { return request(); }
    catch (error) {
      lastError = error;
      if (!transientGoogleError_(error) || attempt === delays.length) throw error;
      Utilities.sleep(delays[attempt]);
    }
  }
  throw lastError;
}

function transientGoogleError_(error) {
  return /rate limit|service unavailable|backend error|internal error|timed out|timeout|try again|temporar|HTTP (408|425|429|5\d\d)/i.test(String(error && error.message || error || ''));
}

function classroomDueAt_(work) {
  if (!work.dueDate) return null;
  var date = work.dueDate, time = work.dueTime || {};
  return new Date(Date.UTC(date.year, date.month - 1, date.day, time.hours || 0, time.minutes || 0, time.seconds || 0)).toISOString();
}

function safeClassroomUrl_(value) {
  return /^https:\/\/classroom\.google\.com\//.test(String(value || '')) ? String(value) : 'https://classroom.google.com/';
}

function syncCalendar_(plan) {
  if (!plan || !plan.enabled) return {ok: true};
  try {
    var window=plan.window, start=window && Date.parse(window.start), end=window && Date.parse(window.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || !Array.isArray(plan.events)) throw new Error('The calendar mirror requires a complete, dated plan.');
    var properties = PropertiesService.getUserProperties();
    var calendarId = properties.getProperty('CALENDAR_ID');
    if (!calendarId) {
      var created = Calendar.Calendars.insert({summary: 'Next Block Automatic Schedule', timeZone: 'America/New_York', description: 'Managed by Next Block Apps Script. Owner: ' + plan.ownerTag});
      calendarId = created.id;
      if (!calendarId || calendarId === 'primary') throw new Error('Google did not create a secondary calendar.');
      properties.setProperty('CALENDAR_ID', calendarId);
    }
    if (calendarId === 'primary') throw new Error('Next Block refuses to modify the primary calendar.');
    var calendar = Calendar.Calendars.get(calendarId);
    if (String(calendar.description || '').indexOf('Owner: ' + plan.ownerTag) < 0) throw new Error('The saved calendar has a different Next Block owner marker.');
    var existing = paged_(function(token) {
      return Calendar.Events.list(calendarId, {privateExtendedProperty: 'wick_owner=' + plan.ownerTag, maxResults: 2500, showDeleted: false, timeMin: window.start, timeMax: window.end, pageToken: token || undefined});
    }, 'items');
    var remote = {}, desired = {};
    existing.forEach(function(event) { remote[event.id] = event; });
    plan.events.forEach(function(event) {
      desired[event.id] = true;
      var body = event.body;
      body.id = event.id;
      body.status = 'confirmed';
      body.reminders = {useDefault: false};
      body.extendedProperties = {private: {wick_owner: plan.ownerTag, wick_hash: event.fingerprint}};
      var old = remote[event.id];
      if (!old) Calendar.Events.insert(body, calendarId, {sendUpdates: 'none'});
      else if (!old.extendedProperties || !old.extendedProperties.private || old.extendedProperties.private.wick_hash !== event.fingerprint) Calendar.Events.update(body, calendarId, event.id, {sendUpdates: 'none'});
    });
    existing.forEach(function(event) {
      if (desired[event.id] || !event.start) return;
      // The server sends New York midnight in UTC, which keeps the same calendar date.
      var date=event.start.date, begins=Date.parse(event.start.dateTime);
      var inWindow=date ? date >= window.start.slice(0,10) && date < window.end.slice(0,10)
                        : begins >= start && begins < end;
      if (inWindow) Calendar.Events.remove(calendarId, event.id, {sendUpdates: 'none'});
    });
    return {ok: true, calendarId: calendarId};
  } catch (error) {
    return {ok: false, error: String(error.message || error).slice(0, 800)};
  }
}
