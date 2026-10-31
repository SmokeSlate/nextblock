const page=document.querySelector('.pairing-page');
const ok=page?.dataset.pairingResult==='success';
const message=page?.dataset.message||(ok?'Google Classroom sync finished.':'Google Classroom sync could not finish.');
const result={id:crypto.randomUUID(),ok,message,at:Date.now()};

try{localStorage.setItem('wickcentral-apps-script-result',JSON.stringify(result));}catch{}
try{const channel=new BroadcastChannel('wickcentral-apps-script');channel.postMessage(result);setTimeout(()=>channel.close(),500);}catch{}

const closeButton=document.querySelector('[data-close-window]');
closeButton?.addEventListener('click',()=>window.close());
if(ok){
 setTimeout(()=>window.close(),250);
 setTimeout(()=>{if(closeButton)closeButton.hidden=false;},1000);
}
