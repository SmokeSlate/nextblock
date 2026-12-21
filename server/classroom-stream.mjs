import {createHash} from 'node:crypto';
import {transaction} from './db.mjs';
import {HttpError} from './validation.mjs';

const kinds=['announcement','material','assignment'];
const week=7*86400000;

export function classroomAttachments(rows){
 const files=[],seen=new Set();
 if(!Array.isArray(rows))return files;
 for(const row of rows.slice(0,50)){
  if(typeof row?.url!=='string'||row.url.length>2048||!/^https?:\/\//i.test(row.url))continue;
  let url;
  try{url=new URL(row.url);}catch{continue;}
  if(url.username||url.password||seen.has(url.href))continue;
  seen.add(url.href);
  const title=typeof row.title==='string'?row.title.trim().slice(0,500):'';
  files.push({title:title||url.hostname,url:url.href});
 }
 return files;
}

function sanitizePosts(rows,courseId,kind,previous,now){
 if(!Array.isArray(rows)||rows.length>15)return null;
 const seen=new Set(),posts=[];
 for(const row of rows){
  if(!row||typeof row.id!=='string'||!row.id||row.id.length>200||seen.has(row.id))return null;
  const created=Date.parse(row.postedAt);
  if(!Number.isFinite(created)||created>now+300000)return null;
  seen.add(row.id);
  const id=createHash('sha256').update(JSON.stringify([courseId,kind,row.id])).digest('base64url');
  const title=String(row.title||'').trim().slice(0,500);
  const body=String(row.body||'').trim().slice(0,10000);
  const url=typeof row.url==='string'&&row.url.length<=2048&&row.url.startsWith('https://classroom.google.com/')?row.url:null;
  // An edit updates the text without making the same alert new again.
  const dismissed=previous.find(p=>p.id===id)?.dismissed ?? (created < now-week);
  posts.push({id,courseId,kind,title,body,attachments:classroomAttachments(row.attachments),url,postedAt:new Date(created).toISOString(),dismissed});
 }
 return posts;
}

// Course replacement cascades into this table. Restore only retained courses in
// the same transaction. An empty feed clears old posts; an omitted feed is a failed read.
export function preserveStreams(db,userId,streams,now){
 const before=db.prepare('SELECT * FROM classroom_streams WHERE user_id=?').all(userId);
 const incoming=new Map();
 if(Array.isArray(streams)&&streams.length<=250){
  for(const stream of streams)if(typeof stream?.courseId==='string')incoming.set(stream.courseId,stream);
 }
 return accepted=>{
  const write=db.prepare('INSERT INTO classroom_streams(user_id,course_id,kind,posts,available) VALUES(?,?,?,?,?)');
  for(const courseId of accepted){
   const stream=incoming.get(courseId);
   for(const kind of kinds){
    const previous=before.find(row=>row.course_id===courseId&&row.kind===kind);
    const posts=sanitizePosts(stream?.[kind],courseId,kind,JSON.parse(previous?.posts||'[]'),now);
    if(posts||previous)write.run(userId,courseId,kind,posts?JSON.stringify(posts):previous.posts,Number(!!posts));
   }
  }
 };
}

function visibleFeeds(db,userId){
 return db.prepare(`SELECT s.* FROM classroom_streams s JOIN courses c
  ON c.user_id=s.user_id AND c.id=s.course_id AND c.source='classroom'
  LEFT JOIN course_preferences p ON p.user_id=s.user_id AND p.canonical_id=s.course_id
  WHERE s.user_id=? AND p.disposition IS NULL`).all(userId);
}

export function readStream(db,userId){
 const feeds=visibleFeeds(db,userId);
 const data=feeds.flatMap(feed=>JSON.parse(feed.posts)).sort((a,b)=>b.postedAt.localeCompare(a.postedAt));
 return {data,feeds:feeds.filter(f=>f.available).map(f=>({courseId:f.course_id,kind:f.kind}))};
}

export function dismissStream(db,userId,ids){
 if(!Array.isArray(ids)||!ids.length||ids.length>500||ids.some(id=>typeof id!=='string'||!/^[-\w]{43}$/.test(id))){
  throw new HttpError(400,'Select up to 500 Classroom alerts');
 }
 const selected=new Set(ids),requested=selected.size;
 return transaction(db,()=>{
  const save=db.prepare('UPDATE classroom_streams SET posts=? WHERE user_id=? AND course_id=? AND kind=?');
  for(const feed of visibleFeeds(db,userId)){
   const posts=JSON.parse(feed.posts);
   let changed=false;
   for(const post of posts)if(selected.delete(post.id)){post.dismissed=true;changed=true;}
   if(changed)save.run(JSON.stringify(posts),userId,feed.course_id,feed.kind);
  }
  if(selected.size===requested)throw new HttpError(404,'Classroom post no longer available');
  return {ok:true};
 });
}
