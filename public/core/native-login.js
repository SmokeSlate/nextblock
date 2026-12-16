// Tauri intercepts only this same-origin route and opens the approval in a system browser.
export async function nativeSignIn(provider,{modal,openModal,h,accountSite}){
 const externalBrowser=path=>'/auth/external?next='+encodeURIComponent(path);
 const encode=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
 const verifier=encode(crypto.getRandomValues(new Uint8Array(32))),state=encode(crypto.getRandomValues(new Uint8Array(32)));
 const challenge=encode(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier)));
 const post=async(path,form)=>{
  const response=await fetch('/oauth/native/'+path,{method:'POST',body:new URLSearchParams(form)});
  if(!response.ok)throw new Error('This sign-in did not finish. Try again.');
  return response.json();
 };
 const attempt=await post('start',{provider,code_challenge:challenge,state,browser_session:'1'});
 const url=new URL(attempt.browser_url);
 if(url.origin!==(accountSite||location.origin)||url.pathname!=='/oauth/native/connect')throw new Error('Next Block returned an invalid sign-in page.');
 openModal('Continue in your browser',`<p>Check that the code in your browser matches <strong>${h(attempt.display_code)}</strong>, then allow access.</p><div class="form-actions"><a class="btn primary" href="${h(accountSite?url.href:externalBrowser(url.pathname+url.search))}" ${accountSite?'target="_blank" rel="noopener noreferrer"':''}>${accountSite?'Approve in a new tab':'Open browser'}</a></div>`);
 const dialogLink=modal.querySelector('a');
 const expires=Date.now()+attempt.expires_in*1000;
 while(modal.open&&dialogLink.isConnected&&Date.now()<expires){
  await new Promise(resolve=>setTimeout(resolve,1500));
  if(!modal.open||!dialogLink.isConnected)return;
  const result=await post('poll',{id:attempt.id,poll_token:attempt.poll_token});
  if(result.status==='pending')continue;
  if(result.status==='denied')throw new Error('Sign-in was cancelled in the browser.');
  if(result.status!=='approved'||result.state!==state||!result.code)throw new Error('Next Block returned an invalid sign-in response.');
  if(!modal.open||!dialogLink.isConnected)return;
  await post('session',{code:result.code,code_verifier:verifier});
  modal.close();location.reload();return;
 }
 if(modal.open&&dialogLink.isConnected)throw new Error('This sign-in expired. Try again.');
}
