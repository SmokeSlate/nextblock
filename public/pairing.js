const page=document.querySelector('.pairing-page'),status=document.querySelector('.pairing-status span:last-child'),button=document.querySelector('[data-check-pairing]');
let stopped=false,timer=null;
async function check(){
 if(stopped)return;
 clearTimeout(timer);
 try{
  const response=await fetch('/auth/apps-script/status?state='+encodeURIComponent(page.dataset.state),{credentials:'same-origin',cache:'no-store'});
  if(response.status===202){status.textContent='Waiting for Google…';timer=setTimeout(check,1200);return;}
  if(!response.ok){let message='This sign-in expired. Return to WickCentral and try again.';try{message=(await response.json()).error||message;}catch{}throw new Error(message);}
  stopped=true;status.textContent='Connected. Opening WickCentral…';location.replace('/');
 }catch(error){stopped=true;status.textContent=error.message;page.classList.add('pairing-error');}
}
button.addEventListener('click',()=>{if(stopped){location.href='/';return;}status.textContent='Checking…';void check();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!stopped)void check();});
timer=setTimeout(check,800);
