import {HttpError} from './validation.mjs';

export const permissions = {
 'profile:read':'View your account and linked services',
 'settings:read':'View account and school preferences',
 'settings:write':'View and change account and school preferences',
 'schedule:read':'Read your schedule and calendar',
 'courses:read':'View courses and block mappings',
 'courses:write':'View and change course visibility and blocks',
 'classmates:read':'See opted-in classmates',
 'chat:read':'Read class conversations',
 'chat:write':'Read and post in class conversations',
 'assignments:read':'View assignments',
 'assignments:write':'View assignments and update completion and estimates',
 'tasks:read':'Read personal tasks',
 'tasks:write':'Read, create, edit and delete personal tasks',
 'lunch:read':'Read lunch menus',
 'announcements:read':'Read announcements',
 'stream:read':'Read Google Classroom stream posts',
 'stream:write':'Read Google Classroom posts and dismiss alerts',
 'notifications:read':'View notification preferences',
 'notifications:write':'View and change notification preferences',
 'clubs:read':'View clubs',
 'clubs:write':'View, join and leave clubs',
 'rosters:read':'View club rosters',
 'rosters:write':'View and manage club members',
 api:'Full access to the personal API, including messages, tasks, clubs and settings'
};

export function normalizeScopes(values){
 if(!Array.isArray(values)||!values.length||values.length>Object.keys(permissions).length||
    values.some(key=>typeof key!=='string'||!Object.hasOwn(permissions,key))||
    values.includes('api')&&values.length!==1)throw new HttpError(400,'Choose valid permissions');
 return [...new Set(values)].sort().join(' ');
}

export function permits(scope,key){
 if(!key||!scope)return false;
 const allowed=scope.split(' ');
 return scope==='api'||allowed.includes(key)||allowed.includes(key.replace(/:read$/,':write'));
}

// Keep nested endpoints separate from their parent, especially chat and rosters.
const resources=[
 [/^me$/,'profile'],[/^(schedule|calendar\.ics)$/,'schedule'],[/^stream$/,'stream'],
 [/^courses\/[^/]+\/chat$/,'chat'],[/^courses\/[^/]+\/classmates$/,'classmates'],
 [/^courses(?:\/[^/]+)?$/,'courses'],[/^clubs\/[^/]+\/members(?:\/[^/]+)?$/,'rosters'],
 [/^clubs(?:\/[^/]+(?:\/membership)?)?$/,'clubs'],
 [/^assignments(?:\/[^/]+\/[^/]+\/(completion|estimate))?$/,'assignments'],
 [/^tasks(?:\/[^/]+)?$/,'tasks'],...['settings','notifications','announcements','lunch'].map(key=>[new RegExp('^'+key+'$'),key])
];
export function requiredScope(path,method){
 const resource=resources.find(([pattern])=>pattern.test(path.slice('/api/v1/'.length)))?.[1];
 const key=resource+':'+(method.toUpperCase()==='GET'?'read':'write');
 return Object.hasOwn(permissions,key)?key:null;
}
export function enforceScope(scope,path,method){
 if(path==='/api/v1'&&method==='GET')return;
 const key=requiredScope(path,method);
 if(!key)throw new HttpError(404,'API v1 route not found');
 if(!permits(scope,key))throw new HttpError(403,'Missing permission: '+key);
}
