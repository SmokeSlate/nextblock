export function defaultDisplayName(name,email=''){
 const first=String(name||'').trim().split(/\s+/)[0];
 return first||String(email).split('@')[0]||'Student';
}

export function syncIdentityName(db,userId,{name,email,photoUrl}){
 const user=db.prepare('SELECT name,display_name_customized FROM users WHERE id=?').get(userId);if(!user)return;
 const display=user.display_name_customized?user.name:defaultDisplayName(name,email);
 db.prepare('UPDATE users SET google_name=?,name=?,photo_url=COALESCE(?,photo_url) WHERE id=?').run(name||'',display,photoUrl,userId);
}
