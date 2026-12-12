export function adminConfigurationView(env){
 const host=value=>{try{return value?new URL(value).host:'';}catch{return '';}};
 return {
  classroom:{configured:!!(env.appsScriptUrl&&env.appsScriptSecret),setting:'APPS_SCRIPT_WEB_APP_URL + APPS_SCRIPT_SHARED_SECRET'},
  googleLogin:{configured:!!env.googleOAuth,setting:'GOOGLE_OAUTH_CLIENT_ID + GOOGLE_OAUTH_CLIENT_SECRET'},
  canvas:{configured:!!env.canvasReady,oauth:!!env.canvasOAuth,setting:'CANVAS_ORIGIN + CANVAS_OAUTH_CLIENT_ID + CANVAS_OAUTH_CLIENT_SECRET',host:host(env.canvasOrigin)},
  notifications:{configured:!!(env.pushPublicKey&&env.pushPrivateKey),setting:'VAPID_PUBLIC_KEY + VAPID_PRIVATE_KEY'},
  schoolFeed:{configured:!!env.schoolFeed,setting:'SCHOOL_ICS_URL'},
  lunchFeed:{configured:!!env.lunchFeed,setting:'LUNCH_ICS_URL'},
  ai:{configured:!!(env.llamaUrl&&env.llamaModel),setting:'LLAMA_CPP_URL + LLAMA_CPP_MODEL',model:env.llamaModel||''},
  automation:{configured:!!env.automation,setting:'AUTOMATION_ENABLED'}
 };
}
