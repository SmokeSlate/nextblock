const response=await fetch('http://127.0.0.1:3010/healthz').catch(()=>null);
if(!response?.ok)process.exitCode=1;
