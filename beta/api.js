import { taskConsent, queueTask, syncTasks } from './core/offline-data.js';
import { rememberToken, loginChanged } from './remember.js';
import { BLOCKS, schoolDate, addDays, weekday, schoolMinutes, minutes, timeLabel } from './core/schedule.js?v=72';
import { schedulePresentation } from './core/schedule-presentation.js';
import { assignmentDeadline, COMPLETE_ASSIGNMENT_STATES } from './core/assignments.js';
import { northHighlightItems } from './core/lunch-menu.js';

// The highlight can shorten a station's description. Keep the original line for the full menu.
function lunchMenu({ school, items }) {
  const title = (school === 'north' && northHighlightItems(items)[0]) || items[0];
  let featured = items.indexOf(title);
  if (featured < 0 && title)
    featured = items.findIndex((item) => northHighlightItems([item])[0] === title);
  return { title, items, featured: Math.max(0, featured) };
}

const deadlineClock = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
});

function assignmentTiming(assignment) {
  const { date = null, due } = assignmentDeadline(assignment) ?? {};
  return {
    date,
    dueMinute: due ? schoolMinutes(due) : null,
    time: due ? deadlineClock.format(due) : '',
  };
}

const api = document.documentElement.dataset.apiOrigin + '/api/v1/';
export const firstParty = document.documentElement.hasAttribute('data-first-party');
export async function siteSession() {
  const response = await fetch('/api/site/session', { cache: 'no-store', redirect: 'error' });
  if (response.status === 401) return null;
  if (!response.ok) throw Error('Could not check your school sign-in.');
  return response.json();
}
export { siteLogout } from './core/device.js';
export async function auth(route, binding, signal) {
  const res = await fetch('/auth/' + route, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
    headers: { 'X-Next-Block': 'beta', ...(binding ? { 'X-Binding': binding } : {}) },
  });
  if (!res.ok) {
    const message =
      {
        401: 'Sign-in expired. Please sign in again.',
        403: 'Sign-in was cancelled or blocked. Please try again.',
        429: 'Too many sign-in attempts. Wait a minute and try again.',
      }[res.status] || 'Could not reach Next Block. Try again in a moment.';
    throw Object.assign(new Error(message), { status: res.status });
  }
  return res.status === 200 ? res.json() : null;
}
export const monday = (date) => addDays(date, -((weekday(date) + 6) % 7));
function taskRow(t, dueTime = t.due_time) {
  return {
    title: t.title,
    estimate: t.estimate_minutes ?? null,
    description: t.notes,
    notify: !!t.notify,
    id: t.id,
    date: t.due_date,
    dueTime,
    dueMinute: dueTime ? minutes(dueTime) : null,
    time: timeLabel(dueTime),
    source: 'task',
    editable: true,
    done: !!t.done,
  };
}

export class Account {
  #owner;
  #tasks;
  #deadlineTimes = new Map();
  async #sync(tasks) {
    const send = async (method, id, fields) => {
      const path = method === 'POST' ? 'tasks' : 'tasks/' + encodeURIComponent(id);
      return (await this.request(path, method, fields, 12000))?.data;
    };
    const state = await syncTasks(this.#owner, tasks, navigator.onLine ? send : null);
    this.#tasks = state.tasks;
    return state;
  }
  async #write(method, id, fields) {
    await queueTask(this.#owner, method, id, fields);
    const state = await this.#sync(this.#tasks);
    if (state.pending) return {...state, tasks:state.tasks.map(t => taskRow(t))};
  }

  #token;
  #timePrefix;
  #renewing;
  #until;
  #lifetime = new AbortController();
  constructor(token) {
    if (firstParty && token?.csrf) {
      this.csrf = token.csrf;
      return;
    }
    if (token?.binding) {
      this.binding = token.binding;
      this.#accept(token);
      return;
    }
    if (!/^wc_pat_[A-Za-z0-9_-]{43}$/.test(token))
      throw Error('Enter the full personal token starting with wc_pat_.');
    this.#token = token;
  }
  #accept(session) {
    if (!session || session.binding !== this.binding || !/^wc_oat_[A-Za-z0-9_-]{43}$/.test(session.access))
      throw Object.assign(new Error('Sign-in expired. Please sign in again.'), { status: 401 });
    this.#token = session.access;
    this.#until = Date.now() + session.expiresIn;
  }
  async remember() {
    if (this.binding || !this.#token || this.remembered) return;
    await rememberToken(this.#token, this.#lifetime.signal);
    this.remembered = true;
    loginChanged();
  }
  close() {
    this.#lifetime.abort();
    this.#token = '';
  }
  async request(route, method = 'GET', data, timeout = 20000) {
    if (this.binding && Date.now() >= this.#until - 45000) {
      this.#renewing ??= auth('session', this.binding, this.#lifetime.signal)
        .then((session) => this.#accept(session))
        .finally(() => {
          this.#renewing = null;
        });
      await this.#renewing;
    }
    const headers = this.csrf ? { 'X-CSRF-Token': this.csrf } : { Authorization: 'Bearer ' + this.#token };
    if (data) headers['Content-Type'] = 'application/json';
    const res = await fetch((this.csrf ? '/api/site/v1/' : api) + route, {
      method,
      headers,
      body: data ? JSON.stringify(data) : undefined,
      credentials: this.csrf ? 'same-origin' : 'omit',
      referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.any([this.#lifetime.signal, AbortSignal.timeout(timeout)]),
    });
    if (!res.ok) {
      const messages = {
        401: this.binding || this.csrf
          ? 'Your connection expired. Sign in again.'
          : 'The token is invalid, expired, or revoked. Connect again with a valid token.',
        403: 'Your account does not allow this action.',
        429: 'Next Block is busy. Try again in a minute.',
      };
      throw Object.assign(
        Error(messages[res.status] || 'Next Block could not complete this request. Please retry.'),
        { status: res.status },
      );
    }
    return res.status === 204 ? null : res.json();
  }
  async list(route) {
    const rows = [];
    for (let offset = 0; offset <= 10000; ) {
      const result = await this.request(
        route + (route.includes('?') ? '&' : '?') + 'limit=500&offset=' + offset,
      );
      rows.push(...result.data);
      if (!result.data.length || rows.length >= result.meta.count) break;
      offset += result.data.length;
    }
    return rows;
  }
  async load(date) {
    const start = addDays(monday(date), -14),
      range = 'start=' + start + '&days=49';
    const today = schoolDate();
    const needsMeetings = today < start || addDays(today, 21) >= addDays(start, 49);
    const [me, settings, courses, schedule, lunch, assignments, tasks, notices, stream, meetings] = await Promise.all([
      this.request('me'),
      this.request('settings'),
      this.list('courses'),
      this.request('schedule?' + range),
      this.list('lunch?' + range),
      this.list('assignments?status=all'),
      this.list('tasks'),
      // A scoped schedule token need not have permission to read campus notices.
      this.list('announcements').catch(error => {
        if (error.status === 401) throw error;
        return null;
      }),
      this.request('stream','GET',undefined,4000).catch(error => {
        if (error.status === 401) throw error;
        return [403,404].includes(error.status) ? null : {error:true,data:[],feeds:[]};
      }),
      needsMeetings ? this.request('schedule?start=' + today + '&days=35') : null,
    ]);
    const visible = courses.filter((c) => !['hidden', 'removed'].includes(c.visibility));
    const presentation = schedulePresentation(settings.data, visible);
    // Keep schedule-only entries out of imported assignment matching and writes.
    const mapped = new Set(visible.map((c) => c.block));
    const unlinked = BLOCKS.filter((block) => !mapped.has(block)).map((block) => ({
      block,
      scheduleOnly: true,
      name: presentation.nameForBlock(block),
      room: presentation.roomForBlock(block),
      section: 'No linked course',
    }));
    const days = new Map(schedule.data.map((d) => [d.date, d]));
    const meals = new Map(lunch.map((m) => [m.date + ':' + m.school, lunchMenu(m)]));
    const visibleIds = new Set(visible.map(c => c.id));
    // Reuse school-time conversions, retaining only this account's visible deadlines.
    const times = new Map();
    const timing = assignment => {
      const key = assignment.due_at;
      const value = times.get(key) ?? this.#deadlineTimes.get(key) ?? assignmentTiming(assignment);
      times.set(key, value);
      return value;
    };
    const work = assignments
      .filter((a) => visibleIds.has(a.course_id))
      .map((a) => ({
        title: a.title,
        estimate: a.estimate_minutes ?? null,
        description: a.description,
        course: a.course_id,
        source: a.source,
        id: a.id,
        url: a.url,
        late: a.late,
        ...timing(a),
        done: COMPLETE_ASSIGNMENT_STATES.has(a.state),
        editable: !!a.manual_completion_allowed,
      }));
    this.#deadlineTimes = times;
    this.#timePrefix = 'nextblock.beta.due.' + me.data.id + '.';
    this.#owner = this.csrf && me.data.id;
    const state = taskConsent(this.#owner) ? await this.#sync(tasks) : {tasks};
    this.#tasks = state.tasks;
    let pendingTimes = false;
    let pauseImports = false;
    for (const t of state.tasks) {
      const localTime = this.#localTime(t);
      let dueTime = t.due_time || localTime;
      if (localTime && Object.hasOwn(t, 'due_time')) {
        try {
          if (!t.due_time && !pauseImports) {
            const result = await this.request('tasks/' + encodeURIComponent(t.id), 'PATCH', {
              due_time: localTime,
              if_time_unset_on: t.due_date,
            });
            Object.assign(t, result.data);
          }
          if (t.due_time) {
            dueTime = t.due_time;
            this.#forgetTime(t.id);
          }
        } catch (error) {
          if (error.status === 401 || this.#lifetime.signal.aborted) throw error;
          if (error.status === 409) {
            const current = await this.request('tasks/' + encodeURIComponent(t.id));
            Object.assign(t, current.data);
            dueTime = t.due_time || '';
            this.#forgetTime(t.id);
          } else {
            pendingTimes = true;
            // Avoid a serial timeout per legacy task during an outage. The local
            // clocks remain visible and the next refresh can retry the import.
            if (!error.status || [429, 502, 503, 504].includes(error.status)) pauseImports = true;
          }
        }
      }
      work.push(taskRow(t, dueTime));
    }
    work.sort(
      (a, b) =>
        (a.date || '9999').localeCompare(b.date || '9999') || (a.dueMinute ?? 1440) - (b.dueMinute ?? 1440),
    );
    return {
      person: me.data,
      pending: state.pending, failure: state.failure,
      notices,
      stream,
      settings: settings.data,
      pendingTimes,
      localTaskTimes: tasks.some((t) => !Object.hasOwn(t, 'due_time')),
      days,
      meetingDays: meetings ? new Map(meetings.data.map(day => [day.date, day])) : days,
      meals,
      courses: [...visible, ...unlinked],
      presentation,
      work,
      updated: new Date(),
    };
  }
  // Older Next Block releases accept the date but omit due_time from their response.
  #forgetTime(id) {
    try {
      localStorage.removeItem(this.#timePrefix + id);
    } catch {}
  }
  #localTime(task) {
    try {
      const saved = localStorage.getItem(this.#timePrefix + task.id);
      if (!saved) return '';
      if (task.due_date && saved.startsWith(task.due_date + 'T')) {
        const clock = saved.slice(11);
        minutes(clock);
        return clock;
      }
      this.#forgetTime(task.id);
    } catch {}
    return '';
  }
  async saveTask(fields, original) {
    const id = original?.id;
    if (taskConsent(this.#owner)) return this.#write(id ? 'PATCH' : 'POST', id, fields);
    const { data: task } = await this.request(
      id ? 'tasks/' + encodeURIComponent(id) : 'tasks',
      id ? 'PATCH' : 'POST',
      fields,
    );
    // A null clock on an unrelated PATCH does not confirm a pending local import.
    const editedTime = Object.hasOwn(fields, 'due_time');
    if (task.due_time || !task.due_date || (editedTime && !fields.due_time)) return this.#forgetTime(task.id);
    if (!editedTime && !Object.hasOwn(fields, 'due_date')) return;
    // Re-key only a clock still stored for the previous date. A different device
    // may already have cleared a previously synced time.
    const clock = editedTime ? fields.due_time : this.#localTime({id, due_date: original?.date});
    try {
      const key = this.#timePrefix + task.id;
      if (clock && task.due_date) localStorage.setItem(key, task.due_date + 'T' + clock);
      else localStorage.removeItem(key);
    } catch {
      return 'Task saved, but this browser could not update its due time.';
    }
  }
  async saveAssignmentEstimate(task, minutes) {
    const path = 'assignments/' + encodeURIComponent(task.course) + '/' + encodeURIComponent(task.id);
    return this.request(path + '/estimate', 'PATCH', { estimate_minutes: minutes });
  }
  async deleteTask(id) {
    if (taskConsent(this.#owner)) return this.#write('DELETE', id);
    await this.request('tasks/' + encodeURIComponent(id), 'DELETE');
    this.#forgetTime(id);
  }
  async toggle(t) {
    if (t.source === 'task' && taskConsent(this.#owner)) return this.#write('PATCH', t.id, {done: !t.done});
    const path =
      t.source === 'task'
        ? 'tasks/' + encodeURIComponent(t.id)
        : 'assignments/' + encodeURIComponent(t.course) + '/' + encodeURIComponent(t.id) + '/completion';
    return this.request(path, 'PATCH', { done: !t.done });
  }
}
