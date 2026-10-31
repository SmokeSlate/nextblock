import {randomBytes,createHash,createCipheriv,createDecipheriv,timingSafeEqual} from 'node:crypto';
import {HttpError} from './validation.mjs';
export const randomToken=()=>randomBytes(32).toString('base64url');
export const hash=s=>createHash('sha256').update(String(s)).digest('hex');
export function equal(a,b){return typeof a==='string'&&typeof b==='string'&&timingSafeEqual(Buffer.from(hash(a),'hex'),Buffer.from(hash(b),'hex'));}
export function seal(value,key,aad='') {
 const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv); c.setAAD(Buffer.from(aad));
 const bytes=Buffer.concat([c.update(JSON.stringify(value),'utf8'),c.final()]);
 return [iv,c.getAuthTag(),bytes].map(b=>b.toString('base64url')).join('.');
}
export function unseal(value,key,aad='') {
 const parts=value.split('.');if(parts.length!==3)throw new Error('Invalid encrypted record');
 const [iv,tag,bytes]=parts.map(s=>Buffer.from(s,'base64url'));
 const c=createDecipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(aad));c.setAuthTag(tag);
 return JSON.parse(Buffer.concat([c.update(bytes),c.final()]).toString('utf8'));
}
export function cookies(req){
 const out={};for(const part of (req.headers.cookie||'').split(';')) {const i=part.indexOf('=');if(i<0)continue;try{out[part.slice(0,i).trim()]=decodeURIComponent(part.slice(i+1).trim());}catch{}}
 return out;
}
export function cookie(name,value,{secure=false,maxAge=604800}={}) {
 return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure?'; Secure':''}`;
}
export function securityHeaders(res,secure=false){
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');
 res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()');
 res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Resource-Policy','same-origin');
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.googleusercontent.com; font-src 'self'; connect-src 'self'; worker-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
 if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
}
export function rateLimiter({max=180,window=600000}={}) {
 const buckets=new Map();let sweep=Date.now();
 return key=>{const now=Date.now();if(now-sweep>window){for(const [k,v] of buckets)if(v.until<now)buckets.delete(k);sweep=now;}
 const v=buckets.get(key);if(!v||v.until<now){buckets.set(key,{count:1,until:now+window});return;}if(++v.count>max)throw new HttpError(429,'Too many requests. Please try again later.');};
}
export async function readJson(req,max=65536){
 let size=0;const pieces=[];
 for await(const chunk of req){size+=chunk.length;if(size>max)throw new HttpError(413,'Request is too large');pieces.push(chunk);}
 if(!(req.headers['content-type']||'').startsWith('application/json'))throw new HttpError(415,'Expected application/json');
 try{return JSON.parse(Buffer.concat(pieces).toString('utf8')||'{}');}catch{throw new HttpError(400,'Invalid JSON');}
}
