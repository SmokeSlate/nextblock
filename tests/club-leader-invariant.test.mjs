import test from 'node:test';
import assert from 'node:assert/strict';
import {openDatabase} from '../server/db.mjs';
import {seedDemo} from '../server/demo.mjs';
import {manageClubMember,leaveClub,canManageClub} from '../server/clubs.mjs';

test('all transitions preserve the last active club leader',t=>{
 const db=openDatabase(':memory:');t.after(()=>db.close());seedDemo(db);const club='demo-club-robotics',leader='demo-user';
 db.prepare('DELETE FROM club_memberships WHERE club_id=?').run(club);
 const insert=db.prepare('INSERT INTO club_memberships VALUES(?,?,?,?,?,?)');insert.run(club,leader,'leader','active',1,1);insert.run(club,'demo-jamie','leader','pending',1,1);
 for(const input of [{role:'member'},{status:'pending'},{status:'declined'}]){
  assert.throws(()=>manageClubMember(db,leader,club,leader,input),/Assign another leader/);
  assert.equal(canManageClub(db,leader,club),true);
 }
 assert.throws(()=>leaveClub(db,leader,club),/Assign another leader/);
 assert.throws(()=>manageClubMember(db,'demo-morgan',club,leader,{role:'member'}),error=>error.status===403);
 manageClubMember(db,leader,club,'demo-jamie',{status:'active'});
 manageClubMember(db,leader,club,leader,{role:'member'});assert.equal(canManageClub(db,leader,club),false);assert.equal(canManageClub(db,'demo-jamie',club),true);
 assert.throws(()=>manageClubMember(db,leader,club,'demo-jamie',{status:'declined'},{admin:true}),/Assign another leader/);
});
