const UPSTREAM='https://wcbapi.smke.gg/__wickcentral_beta';

export default {
 async fetch(request){
  const incoming=new URL(request.url),upstream=new URL(UPSTREAM+incoming.pathname);upstream.search=incoming.search;
  const headers=new Headers(request.headers);headers.set('X-WickCentral-Beta','1');
  return fetch(new Request(upstream,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:request.body,redirect:'manual'}));
 }
};
