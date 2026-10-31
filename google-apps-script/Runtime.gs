/* WICKCENTRAL_RUNTIME:1.4.0 */
/** Hosted WickCentral runtime. Loaded only after the bootstrap verifies its HMAC signature. */
function runSyncCycle_() {
  var account = effectiveAccount_();
  var properties = PropertiesService.getUserProperties();
  var previousCalendar = properties.getProperty('CALENDAR_RESULT');
  var payload = {
    email: account.email,
    name: account.name,
    photoUrl: account.photoUrl,
    classroom: classroomSnapshot_(),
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
  var cleanCourses = [], assignments = [], warnings = [];
  courses.forEach(function(course) {
    cleanCourses.push({id: String(course.id), name: course.name || 'Untitled course', section: course.section || '', room: course.room || '', url: safeClassroomUrl_(course.alternateLink)});
    try {
      var work = paged_(function(token) {
        return Classroom.Courses.CourseWork.list(course.id, {courseWorkStates: ['PUBLISHED'], pageSize: 100, pageToken: token || undefined});
      }, 'courseWork');
      var submissions = paged_(function(token) {
        return Classroom.Courses.CourseWork.StudentSubmissions.list(course.id, '-', {userId: 'me', pageSize: 100, pageToken: token || undefined});
      }, 'studentSubmissions');
      var own = {};
      submissions.forEach(function(item) { own[String(item.courseWorkId)] = item; });
      work.forEach(function(item) {
        var submission = own[String(item.id)] || {};
        assignments.push({courseId: String(course.id), id: String(item.id), title: item.title || 'Untitled assignment', description: item.description || '', dueAt: classroomDueAt_(item), url: safeClassroomUrl_(item.alternateLink), state: submission.state || 'NEW', late: submission.late === true});
      });
    } catch (error) {
      warnings.push(String(course.name || 'Course').slice(0, 100) + ': assignments could not be read during this cycle.');
    }
  });
  return {courses: cleanCourses, assignments: assignments, warnings: warnings};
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
    var properties = PropertiesService.getUserProperties();
    var calendarId = properties.getProperty('CALENDAR_ID');
    if (!calendarId) {
      var created = Calendar.Calendars.insert({summary: 'WickCentral Automatic Schedule', timeZone: 'America/New_York', description: 'Managed by WickCentral Apps Script. Owner: ' + plan.ownerTag});
      calendarId = created.id;
      if (!calendarId || calendarId === 'primary') throw new Error('Google did not create a secondary calendar.');
      properties.setProperty('CALENDAR_ID', calendarId);
    }
    if (calendarId === 'primary') throw new Error('WickCentral refuses to modify the primary calendar.');
    var calendar = Calendar.Calendars.get(calendarId);
    if (String(calendar.description || '').indexOf('Owner: ' + plan.ownerTag) < 0) throw new Error('The saved calendar has a different WickCentral owner marker.');
    var existing = paged_(function(token) {
      return Calendar.Events.list(calendarId, {privateExtendedProperty: 'wick_owner=' + plan.ownerTag, maxResults: 2500, showDeleted: false, pageToken: token || undefined});
    }, 'items');
    var remote = {}, desired = {};
    existing.forEach(function(event) { remote[event.id] = event; });
    (plan.events || []).forEach(function(event) {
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
    existing.forEach(function(event) { if (!desired[event.id]) Calendar.Events.remove(calendarId, event.id, {sendUpdates: 'none'}); });
    return {ok: true, calendarId: calendarId};
  } catch (error) {
    return {ok: false, error: String(error.message || error).slice(0, 800)};
  }
}
