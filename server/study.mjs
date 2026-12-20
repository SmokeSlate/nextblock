import {attachments,webUrl} from './materials.mjs';
import {comprehensive,generateSessions,topicSessions} from './study-topics.mjs';
import { randomUUID, createHash } from 'node:crypto';
import { assignmentDeadline, COMPLETE_ASSIGNMENT_STATES } from '../public/core/assignments.js';
import { addDays, schoolDate } from '../public/core/schedule.js';
import { date, fail, text, object } from './validation.mjs';

function detect(title) {
  if (/\b(practice|review|prep|study guide|corrections?|sample|mock)\b/i.test(title)) return;
  if (/\bquiz(?:zes)?\b/i.test(title)) return 'Quiz';
  if (/\b(tests?|exams?|midterms?|final exam|unit assessment)\b/i.test(title)) return 'Test';
}

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('base64url');

export function plan({ courses, assignments, tasks, posts=[] }, state, today = schoolDate()) {
  const names = new Map(courses.filter(c => !['removed','hidden'].includes(c.visibility)).map(c => [c.id,c.name]));
  const load = new Map();
  const book = (day, minutes) => load.set(day, (load.get(day) || 0) + minutes);
  for (const t of tasks) if (!t.done && t.due_date) book(t.due_date, t.estimate_minutes || 25);
  const all = [...state.manual];
  for (const a of assignments) {
    if (!names.has(a.course_id) || COMPLETE_ASSIGNMENT_STATES.has(a.state)) continue;
    const deadline = assignmentDeadline(a);
    const day = deadline?.date;
    if (deadline?.due && deadline.due.getTime() <= Date.now()) continue;
    const kind = detect(a.title);
    if (day) book(day, kind ? Math.max(60,a.estimate_minutes || 0) : a.estimate_minutes || 30);
    if (kind) all.push({id:hash([a.course_id,a.id]), course:a.course_id, title:a.title, kind, date:day, source:a.id});
  }
  const exams = [];
  for (const item of all) {
    const saved = state.entries[item.id] || {};
    const day = item.date || saved.date || null;
    if (saved.removed || !names.has(item.course) || (day && day < today)) continue;
    exams.push({...item, courseId:item.course, course:names.get(item.course), date:day,
      matched:!!saved.materials, materials:saved.materials || [], steps:[]});
    if (day && (!item.source || !item.date)) book(day,60);
  }
  exams.sort((a,b) => (a.date || 'z').localeCompare(b.date || 'z') || a.id.localeCompare(b.id));
  for (const exam of exams) {
    const saved = state.entries[exam.id] || {};
    const quiz = exam.kind === 'Quiz';
    const catalog = materialCatalog(exam,{assignments,posts});
    const byId = new Map(catalog.map(m=>[m.id,m]));
    if (saved.materials?.length) {
      exam.materials = saved.materials.map(m=>({...m,attachments:byId.get(m.id)?.attachments || m.attachments || []}));
    } else {
      exam.materials = selectMaterials(exam,catalog);
    }
    const description=exam.source && assignments.find(a=>a.course_id===exam.courseId && a.id===exam.source)?.description;
    const sessions = saved.sessions?.length ? saved.sessions : topicSessions(exam,description);
    for (const old of saved.completed || []) {
      if (saved.checked?.[old.id] && !sessions.some(s=>s.id===old.id))
        exam.steps.push({...old,done:true,date:saved.checked[old.id]});
    }
    if (exam.date) {
      const days = [];
      const horizon=Math.max(quiz?4:7,Math.min(21,sessions.length*2));
      for (let i=horizon;i>0;i--) {
        const day=addDays(exam.date,-i);
        if (day>=today) days.push(day);
      }
      if (!days.length) days.push(today);
      const remaining=sessions.filter(step=>!saved.checked?.[step.id]);
      let first=0, index=0;
      for (const step of sessions) {
        if (saved.checked?.[step.id]) {
          exam.steps.push({...step,date:saved.checked[step.id],done:true});
          continue;
        }
        const target=(days.length-1)*index/Math.max(1,remaining.length-1);
        const last=remaining.length>days.length ? Math.ceil(target) : days.length-(remaining.length-index);
        let best=first;
        const score=j=>(load.get(days[j])||0)+8*Math.abs(j-target);
        for (let j=first+1;j<=last;j++) if (score(j)<score(best)) best=j;
        const day=days[best];
        book(day,step.minutes);
        exam.steps.push({...step,date:day,done:false});
        index++;
        first=best+Number(days.length-best>remaining.length-index && remaining.length>index);
      }
    }
    exam.steps.push(...(saved.extra || []).map(step => ({...step,done:!!saved.checked?.[step.id]})));
  }
  return {courses:Array.from(names, ([id,name]) => ({id,name})),exams};
}

export function materialCatalog(exam, {assignments,posts}) {
  const rows = [
    ...posts.filter(p => p.courseId === exam.courseId),
    ...assignments.filter(a => a.course_id === exam.courseId && (a.id !== exam.source || attachments(a.attachments,a.description).length))
      .map(a => ({...a,body:a.description}))
  ];
  const unique = new Map();
  for (const row of rows) {
    const title = (row.title || row.body || row.attachments?.[0]?.title || '').slice(0,200);
    const url = webUrl(row.url);
    const files = attachments(row.attachments,row.body).filter(f=>f.url!==url);
    if (title) unique.set(JSON.stringify([url,title]), {id:hash([url,title]),title,url,attachments:files,body:row.body?.slice(0,400)});
  }
  return [...unique.values()];
}

// A cumulative exam needs the whole course. Use the model for ranking only.
export function cumulativeMaterials(items, matches) {
  const selected = new Set(matches.map(m=>m.id));
  const rank = item => /\b(midterm|final exam|exam prep)\b/i.test(item.title) ? 0 :
    /\b(review|study guide)\b/i.test(item.title) ? 1 :
    /\b(slides?|worksheet|scans?|slideshow)\b/i.test(item.title) ? 2 :
    selected.has(item.id) ? 3 : 4;
  return items.map(({id,title,url,attachments})=>({id,title,url,attachments})).sort((a,b)=>rank(a)-rank(b));
}

function selectMaterials(exam,catalog,sessions=[]) {
  const terms = exam.title.toLowerCase().match(/[a-z]{3,}|\d+/g)?.filter(w=>!['test','quiz','exam','unit','final','midterm','the','and'].includes(w)) || [];
  const cited = new Set(sessions.flatMap(s=>s.sources));
  const relevant = catalog.filter(m=>cited.has(m.id) || m.title===exam.title && m.attachments.length ||
    (!detect(m.title) && !/corrections?/i.test(m.title) && terms.some(t=>[m.title,...m.attachments.map(a=>a.title)].join(' ').toLowerCase().split(/\W+/).includes(t))));
  if (comprehensive(exam.title)) return cumulativeMaterials(catalog,relevant);
  if (relevant.length) return cumulativeMaterials(relevant,[]);
  return cumulativeMaterials(catalog.filter(m=>!detect(m.title) && !/corrections?|syllabus|survey/i.test(m.title)),[]).slice(0,8);
}

export async function matchMaterials(exam, input, env) {
  const assessment = input.assignments.find(a=>a.course_id===exam.courseId && a.id===exam.source);
  const catalog = materialCatalog(exam,input);
  const preferred = new Set(selectMaterials(exam,catalog).map(m=>m.id));
  const priority = m=>Number(preferred.has(m.id))*4 + Number(/guide|prep|slides|worksheet|test|quiz/i.test(m.title))*2 + Number(!!m.attachments.length);
  catalog.sort((a,b)=>priority(b)-priority(a));
  const sessions = await generateSessions({...exam,description:assessment?.description},catalog,env).catch(()=>[]);
  return {materials:selectMaterials(exam,catalog,sessions),sessions};
}

export async function study(db, user, input, command, env) {
  const read = () => JSON.parse(db.prepare('SELECT state FROM study_plans WHERE user_id=?').get(user)?.state || '{"manual":[],"entries":{}}');
  let state = read();
  const board = plan(input,state);
  if (!command) return board;
  const {action,id} = object(command);
  const deadline = () => {
    const day = date(command.date);
    if (day < schoolDate()) fail('Choose today or later');
    return day;
  };
  if (action === 'add') {
    if (!board.courses.some(c => c.id === command.course) || !['Test','Quiz'].includes(command.kind)) fail('Invalid class or type');
    if (board.exams.length >= 200) fail('Too many assessments');
    state.manual.push({id:randomUUID(),title:text(command.title),kind:command.kind,course:command.course,date:deadline()});
  } else {
    const exam = board.exams.find(e => e.id === id);
    if (!exam) fail('Assessment unavailable',404);
    if (action === 'match') {
      if (input.canvasPosts) input.posts.push(...await input.canvasPosts(exam.courseId));
      const {materials,sessions}=await matchMaterials(exam,input,env);
      state = read();
      if (!plan(input,state).exams.some(e => e.id === id)) fail('Assessment removed',409);
      const entry=state.entries[id] ??= {};
      if (!sessions.length && entry.sessions?.length) return plan(input,state);
      entry.materials=materials;
      entry.sessions=sessions;
    } else {
      const entry = state.entries[id] ??= {};
      if (action === 'remove') {
        state.manual = state.manual.filter(e => e.id !== id);
        if (exam.source) state.entries[id] = {removed:true};
        else delete state.entries[id];
      } else if (action === 'date' && !exam.date) entry.date = deadline();
      else if (action === 'step' && exam.steps.length < 100)
        (entry.extra ??= []).push({id:randomUUID(),title:text(command.title)});
      else if (action === 'check' && exam.steps.some(s => s.id === command.step) && ['true','false'].includes(command.done))
      {
        (entry.checked ??= {})[command.step] = command.done === 'true' ? schoolDate() : null;
        const step=exam.steps.find(s=>s.id===command.step);
        if (step.minutes) {
          entry.completed=(entry.completed||[]).filter(s=>s.id!==step.id);
          if (command.done==='true') entry.completed.push(step);
        }
      }
      else fail('Invalid study action');
    }
  }
  db.prepare('INSERT OR REPLACE INTO study_plans(user_id,state) VALUES(?,?)').run(user,JSON.stringify(state));
  return plan(input,state);
}
