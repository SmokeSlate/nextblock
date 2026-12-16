import {createHash} from 'node:crypto';
import {HttpError,object,settings as validateSettings} from './validation.mjs';
import {transaction} from './db.mjs';

export const DEFAULT_PWA_NAME='Next Block';
const PNG_PREFIX='data:image/png;base64,';

function pngFromDataUrl(value,size){
 if(typeof value!=='string'||!value.startsWith(PNG_PREFIX))throw new HttpError(400,`Provide a ${size}x${size} PNG icon`);
 const encoded=value.slice(PNG_PREFIX.length);if(!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))throw new HttpError(400,'Invalid PNG icon');
 const png=Buffer.from(encoded,'base64');
 if(png.length<33||png.length>1_500_000||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||png.readUInt32BE(8)!==13||png.subarray(12,16).toString('ascii')!=='IHDR')throw new HttpError(400,'Invalid PNG icon');
 if(png.readUInt32BE(16)!==size||png.readUInt32BE(20)!==size)throw new HttpError(400,`The generated icon must be ${size}x${size}`);
 return png;
}

export function pwaState(db,user){
 const row=user?db.prepare('SELECT digest,updated_at FROM user_pwa_icons WHERE user_id=?').get(user.id):null;
 // Older accounts stored the original default name as a preference.
 const savedName=user && JSON.parse(user.settings).appName;
 const appName=!savedName || /^wick\s?central$/i.test(savedName.trim()) ? DEFAULT_PWA_NAME : savedName;
 return {appName,hasCustomIcon:!!row,revision:row?.digest||'default',updatedAt:row?.updated_at||null};
}

export function pwaManifest(db,user){
 const state=pwaState(db,user),icons=state.hasCustomIcon?
  [{src:`/pwa/icon-192.png?v=${state.revision}`,sizes:'192x192',type:'image/png',purpose:'any'},{src:`/pwa/icon-512.png?v=${state.revision}`,sizes:'512x512',type:'image/png',purpose:'any'}]:
  [{src:'/icons/icon-192.png',sizes:'192x192',type:'image/png',purpose:'any'},{src:'/icons/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/icons/maskable-512.png',sizes:'512x512',type:'image/png',purpose:'maskable'}];
 return {id:'/',name:state.appName,short_name:state.appName,description:'Your school day, in one place.',lang:'en',start_url:'/',scope:'/',display:'standalone',display_override:['standalone','minimal-ui'],orientation:'any',background_color:'#f6f5f1',theme_color:'#254b42',icons,shortcuts:[{name:'My schedule',url:'/#today'},{name:'Assignments',url:'/#planner'},{name:'My classes',url:'/#classes'}]};
}

export function pwaIcon(db,userId,size){
 if(![192,512].includes(size))throw new HttpError(404,'Icon not found');
 const column=size===192?'png_192':'png_512';return db.prepare(`SELECT ${column} png FROM user_pwa_icons WHERE user_id=?`).get(userId)?.png||null;
}

export function savePwaCustomization(db,user,input){
 object(input);const appName=validateSettings({appName:input.appName}).appName;
 const hasAnyIcon=input.icon192!==undefined||input.icon512!==undefined;
 let icon192,icon512,digest;
 if(hasAnyIcon){if(input.icon192===undefined||input.icon512===undefined)throw new HttpError(400,'Provide both generated icon sizes');icon192=pngFromDataUrl(input.icon192,192);icon512=pngFromDataUrl(input.icon512,512);digest=createHash('sha256').update(icon192).update(icon512).digest('hex').slice(0,16);}
 transaction(db,()=>{
  const next={...JSON.parse(user.settings),appName};db.prepare('UPDATE users SET settings=? WHERE id=?').run(JSON.stringify(next),user.id);
  if(hasAnyIcon)db.prepare('INSERT INTO user_pwa_icons(user_id,png_192,png_512,digest,updated_at) VALUES(?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET png_192=excluded.png_192,png_512=excluded.png_512,digest=excluded.digest,updated_at=excluded.updated_at').run(user.id,icon192,icon512,digest,Date.now());
 });
 return pwaState(db,{...user,settings:JSON.stringify({...JSON.parse(user.settings),appName})});
}

export function removePwaIcon(db,user){db.prepare('DELETE FROM user_pwa_icons WHERE user_id=?').run(user.id);return pwaState(db,user);}
