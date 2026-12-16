import {readFileSync} from 'node:fs';
import {getConfig} from './db.mjs';
import {importFeed} from './feeds.mjs';
import {plannerConfig,plannerExceptions,plannerAnnouncements,midterms} from './planner-2026-27.mjs';
import {exception as validateException} from './validation.mjs';
const SOURCE='https://north.example/calendar';
/** A review queue, never an automatic claim that the bell schedule is verified. */
export function seedReferenceCalendar(db){
 const marker='reference-calendar-2026-27';const c=getConfig(db);
 if(!c.startDate.startsWith('2026-')||db.prepare('SELECT key FROM settings WHERE key=?').get(marker))return;
 if(!c.verified&&c.startDate==='2026-09-01'&&c.endDate==='2027-06-15'){
  c.startDate='2026-09-08';c.endDate='2027-06-08';
  c.sourceNote='Opening date and MS/US closing ceremony from the published 2026–27 calendar. Holidays are queued for review. Bell times, exam days, early dismissals and the A–G rotation anchor still require verification.';
  db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(c));
 }
 importFeed(db,'school',readFileSync(new URL('../config/north-2026-27-review.ics',import.meta.url),'utf8'),SOURCE);
 for(const date of ['2026-11-24','2026-12-18'])db.prepare('INSERT OR IGNORE INTO announcements VALUES(?,?,?,?,?,?)').run('reference-early-'+date,'Early dismissal — confirm exact times','The published year calendar lists early dismissal today but does not give bell times. Check current school communications; an administrator must publish the exact schedule.',date,date,'warning');
 db.prepare('INSERT INTO settings VALUES(?,?)').run(marker,'loaded-for-review');
}

/** One-time import of the printed 2026–27 Upper School planner supplied by the operator. */
export function seedPlannerCalendar(db){
 const marker='planner-calendar-2026-27-v4';
 const midtermMarker='planner-calendar-2026-27-v6';
 const imported=key=>db.prepare('SELECT key FROM settings WHERE key=?').get(key);
 if(imported(marker)&&imported(midtermMarker))return false;
 const current=getConfig(db);if(!current.startDate.startsWith('2026-'))return false;
 const now=Date.now();db.exec('BEGIN IMMEDIATE');try{
  const applyMidtermsAndCommit=()=>{
   if(!imported(midtermMarker)){
    for(const {date} of midterms){
     const original=validateException({date,label:'Upper School exams · no regular classes',kind:'special',countsForRotation:false,slots:[]});
     const updated=validateException(plannerExceptions.find(item=>item.date===date));
     // The first midterm import had the corrected label but no session cards.
     const labelOnly={...original,label:updated.label};
     db.prepare('UPDATE exceptions SET value=?,updated_at=? WHERE date=? AND value IN (?,?)').run(JSON.stringify(updated),now,date,JSON.stringify(original),JSON.stringify(labelOnly));
    }
    const exams=plannerAnnouncements.find(item=>item.id==='planner-2027-01-exams');
    const originalBody='Jan 12: History at 9:00 am, Computer Science at 1:00 pm. Jan 13: Modern Language & Classics at 9:00 am, conflicts at 1:00 pm. Jan 14: Math at 9:00 am, English at 1:00 pm. Jan 15: Science at 9:00 am, conflicts from 1:00–3:00 pm.';
    db.prepare('UPDATE announcements SET body=? WHERE id=? AND body=?').run(exams.body,exams.id,originalBody);
    db.prepare('INSERT INTO settings VALUES(?,?)').run(midtermMarker,'imported');
   }
   db.prepare('INSERT OR IGNORE INTO settings VALUES(?,?)').run(marker,'imported');
   db.exec('COMMIT');return true;
  };
  if(imported(marker))return applyMidtermsAndCommit();
  const film=validateException(plannerExceptions.find(item=>item.date==='2026-11-12'));
  const patchFilm=()=>{
   const oldFilm=structuredClone(film);
   oldFilm.label='North Film Trust · adjusted schedule';
   for(const key of ['variant1','variant2'])oldFilm.variants[key].splice(0,3,
    {label:'Advisory',start:'07:45',end:'08:00',type:'advisory'},
    {label:'North Film Trust',start:'08:00',end:'11:00',type:'assembly'});
   const stored=db.prepare('SELECT value FROM exceptions WHERE date=?').get(film.date);
   if(stored&&JSON.stringify(JSON.parse(stored.value))===JSON.stringify(oldFilm))
    db.prepare('UPDATE exceptions SET value=?,updated_at=? WHERE date=?').run(JSON.stringify(film),now,film.date);
  };
  if(db.prepare("SELECT key FROM settings WHERE key='planner-calendar-2026-27-v3'").get()){
   patchFilm();
   return applyMidtermsAndCommit();
  }
  if(db.prepare("SELECT key FROM settings WHERE key='planner-calendar-2026-27-v2'").get()){
   const correction=validateException(plannerExceptions.find(item=>item.date==='2026-10-16'));
   db.prepare('INSERT OR REPLACE INTO exceptions VALUES(?,?,?)').run(correction.date,JSON.stringify(correction),now);
   patchFilm();
   db.prepare('INSERT INTO settings VALUES(?,?)').run('planner-calendar-2026-27-v3','imported');
   return applyMidtermsAndCommit();
  }
  db.prepare("UPDATE settings SET value=? WHERE key='school'").run(JSON.stringify(plannerConfig));
  for(const raw of plannerExceptions){const item=validateException(raw);db.prepare('INSERT OR REPLACE INTO exceptions VALUES(?,?,?)').run(item.date,JSON.stringify(item),now);}
  for(const item of plannerAnnouncements)db.prepare('INSERT OR REPLACE INTO announcements VALUES(?,?,?,?,?,?)').run(item.id,item.title,item.body,item.start_date,item.end_date,item.severity);
  db.prepare('DELETE FROM announcements WHERE id IN (?,?)').run('reference-early-2026-11-24','reference-early-2026-12-18');
  db.prepare('UPDATE feed_candidates SET status=? WHERE source=?').run('approved',SOURCE);
  return applyMidtermsAndCommit();
 }catch(error){db.exec('ROLLBACK');throw error;}
}
