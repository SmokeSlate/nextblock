export const ONBOARDING_PHASES=Object.freeze({
 complete:'complete',
 profile:'profile',
 syncing:'syncing',
 classes:'classes',
 schedule:'schedule'
});

export function onboardingPhase({settings={},courses=[]}={}){
 if(Number(settings.setupVersion||0)>=1)return ONBOARDING_PHASES.complete;
 if((settings.setupStage||'profile')==='profile')return ONBOARDING_PHASES.profile;
 if(settings.setupStage==='schedule')return ONBOARDING_PHASES.schedule;
 return courses.length?ONBOARDING_PHASES.classes:ONBOARDING_PHASES.syncing;
}
