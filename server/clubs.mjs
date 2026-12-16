import {randomUUID} from 'node:crypto';
import {transaction} from './db.mjs';
import {HttpError,text,object,httpsUrl} from './validation.mjs';

const enums={visibility:new Set(['draft','published','archived']),membership_mode:new Set(['open','approval']),role:new Set(['member','leader']),status:new Set(['pending','active','declined'])};
const parseTags=value=>{const tags=Array.isArray(value)?value:[];if(tags.length>10)throw new HttpError(400,'Use at most 10 club tags');return [...new Set(tags.map(tag=>text(tag,30)).map(tag=>tag.toLowerCase()))];};
const optional=(value,max)=>value===undefined?'':text(String(value),max,true);
const slugify=value=>value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,70)||randomUUID().slice(0,8);
function clubInput(value,{partial=false}={}){
 const v=object(value),out={};
 if(!partial||v.name!==undefined)out.name=text(v.name,100);
 for(const [key,max] of [['description',1800],['category',60],['meeting_schedule',120],['location',120]])if(!partial||v[key]!==undefined)out[key]=optional(v[key],max);
 if(!partial||v.website_url!==undefined)out.website_url=v.website_url?httpsUrl(v.website_url):'';
 if(!partial||v.tags!==undefined)out.tags=JSON.stringify(parseTags(v.tags));
 for(const key of ['visibility','membership_mode'])if(!partial||v[key]!==undefined){if(!enums[key].has(v[key]))throw new HttpError(400,`Invalid ${key.replace('_',' ')}`);out[key]=v[key];}
 return out;
}
const membershipFor=(db,clubId,userId)=>db.prepare('SELECT role,status,joined_at,updated_at FROM club_memberships WHERE club_id=? AND user_id=?').get(clubId,userId)||null;
const leaderNames=(db,clubId)=>db.prepare("SELECT u.id,u.name FROM club_memberships m JOIN users u ON u.id=m.user_id WHERE m.club_id=? AND m.status='active' AND m.role='leader' ORDER BY u.name").all(clubId);
function view(db,row,userId){
 const counts=db.prepare("SELECT SUM(status='active') active_count,SUM(status='pending') pending_count FROM club_memberships WHERE club_id=?").get(row.id);
 return {...row,tags:JSON.parse(row.tags||'[]'),activeCount:Number(counts.active_count||0),pendingCount:Number(counts.pending_count||0),leaders:leaderNames(db,row.id),membership:membershipFor(db,row.id,userId)};
}
export function clubDirectory(db,userId,{admin=false}={}){
 const rows=db.prepare(`SELECT * FROM clubs ${admin?'':"WHERE visibility='published'"} ORDER BY CASE visibility WHEN 'published' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,name`).all();
 if(!rows.length)return[];
 const memberships=db.prepare(`SELECT m.club_id,m.user_id,m.role,m.status,m.joined_at,m.updated_at,u.name FROM club_memberships m JOIN users u ON u.id=m.user_id JOIN clubs c ON c.id=m.club_id ${admin?'':"WHERE c.visibility='published'"} ORDER BY u.name`).all(),byClub=new Map();
 for(const membership of memberships){if(!byClub.has(membership.club_id))byClub.set(membership.club_id,[]);byClub.get(membership.club_id).push(membership);}
 return rows.map(row=>{const members=byClub.get(row.id)||[],current=members.find(member=>member.user_id===userId)||null;return {...row,tags:JSON.parse(row.tags||'[]'),activeCount:members.filter(member=>member.status==='active').length,pendingCount:members.filter(member=>member.status==='pending').length,leaders:members.filter(member=>member.status==='active'&&member.role==='leader').map(member=>({id:member.user_id,name:member.name})),membership:current?{role:current.role,status:current.status,joined_at:current.joined_at,updated_at:current.updated_at}:null};});
}
export function clubDetail(db,userId,id,{admin=false}={}){
 const row=db.prepare(`SELECT * FROM clubs WHERE id=? ${admin?'':"AND visibility='published'"}`).get(id);if(!row)throw new HttpError(404,'Club not found');return view(db,row,userId);
}
export function createClub(db,actor,input){
 const v=clubInput(input),id=randomUUID();let slug=slugify(v.name),suffix=1;while(db.prepare('SELECT 1 FROM clubs WHERE slug=?').get(slug))slug=`${slugify(v.name)}-${++suffix}`;
 db.prepare('INSERT INTO clubs(id,slug,name,description,category,meeting_schedule,location,website_url,tags,visibility,membership_mode,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id,slug,v.name,v.description,v.category,v.meeting_schedule,v.location,v.website_url,v.tags,v.visibility,v.membership_mode,actor,Date.now(),Date.now());
 return clubDetail(db,actor,id,{admin:true});
}
export function updateClub(db,userId,id,input,{admin=false}={}){
 const old=db.prepare('SELECT * FROM clubs WHERE id=?').get(id);if(!old)throw new HttpError(404,'Club not found');if(!admin&&!canManageClub(db,userId,id))throw new HttpError(403,'Club leader access required');
 const v=clubInput(input,{partial:true}),next={...old,...v,updated_at:Date.now()};db.prepare('UPDATE clubs SET name=?,description=?,category=?,meeting_schedule=?,location=?,website_url=?,tags=?,visibility=?,membership_mode=?,updated_at=? WHERE id=?').run(next.name,next.description,next.category,next.meeting_schedule,next.location,next.website_url,next.tags,next.visibility,next.membership_mode,next.updated_at,id);return clubDetail(db,userId,id,{admin:true});
}
export function joinClub(db,userId,id){
 const club=db.prepare("SELECT * FROM clubs WHERE id=? AND visibility='published'").get(id);if(!club)throw new HttpError(404,'Club not found');const current=membershipFor(db,id,userId);if(current?.status==='active'||current?.status==='pending')return {membership:current};
 const status=club.membership_mode==='open'?'active':'pending',now=Date.now();db.prepare("INSERT INTO club_memberships(club_id,user_id,role,status,joined_at,updated_at) VALUES(?,?, 'member',?,?,?) ON CONFLICT(club_id,user_id) DO UPDATE SET role='member',status=excluded.status,updated_at=excluded.updated_at").run(id,userId,status,now,now);return {membership:membershipFor(db,id,userId)};
}
function requireRemainingLeader(db,clubId,userId,current,next){
 if(current.role==='leader'&&current.status==='active'&&!(next?.role==='leader'&&next?.status==='active')&&!db.prepare("SELECT 1 FROM club_memberships WHERE club_id=? AND user_id<>? AND role='leader' AND status='active'").get(clubId,userId))throw new HttpError(400,'Assign another leader before leaving this club');
}
export function leaveClub(db,userId,id){return transaction(db,()=>{const current=membershipFor(db,id,userId);if(!current)throw new HttpError(404,'Membership not found');requireRemainingLeader(db,id,userId,current,null);db.prepare('DELETE FROM club_memberships WHERE club_id=? AND user_id=?').run(id,userId);return {ok:true};});}
export function canManageClub(db,userId,id){return !!db.prepare("SELECT 1 FROM club_memberships WHERE club_id=? AND user_id=? AND role='leader' AND status='active'").get(id,userId);}
export function clubRoster(db,userId,id,{admin=false}={}){if(!admin&&!canManageClub(db,userId,id))throw new HttpError(403,'Club leader access required');if(!db.prepare('SELECT 1 FROM clubs WHERE id=?').get(id))throw new HttpError(404,'Club not found');return db.prepare('SELECT u.id,u.name,m.role,m.status,m.joined_at,m.updated_at FROM club_memberships m JOIN users u ON u.id=m.user_id WHERE m.club_id=? ORDER BY CASE m.status WHEN \'pending\' THEN 0 WHEN \'active\' THEN 1 ELSE 2 END,u.name').all(id);}
export function manageClubMember(db,actor,clubId,userId,input,{admin=false}={}){return transaction(db,()=>{if(!admin&&!canManageClub(db,actor,clubId))throw new HttpError(403,'Club leader access required');const current=db.prepare('SELECT * FROM club_memberships WHERE club_id=? AND user_id=?').get(clubId,userId);if(!current)throw new HttpError(404,'Membership not found');const v=object(input),role=v.role===undefined?current.role:v.role,status=v.status===undefined?current.status:v.status;if(!enums.role.has(role)||!enums.status.has(status))throw new HttpError(400,'Invalid membership update');requireRemainingLeader(db,clubId,userId,current,{role,status});db.prepare('UPDATE club_memberships SET role=?,status=?,updated_at=? WHERE club_id=? AND user_id=?').run(role,status,Date.now(),clubId,userId);return {membership:membershipFor(db,clubId,userId)};});}
