import test from 'node:test';
import assert from 'node:assert/strict';
import {onboardingPhase,ONBOARDING_PHASES} from '../public/core/onboarding.js';
import {settings as validateSettings} from '../server/validation.mjs';

test('completed setup stays complete for existing users',()=>{
 assert.equal(onboardingPhase({settings:{setupVersion:1},courses:[]}),ONBOARDING_PHASES.complete);
});

test('new setup always collects name and grade first',()=>{
 assert.equal(onboardingPhase({settings:{setupVersion:0,setupStage:'profile'},courses:[{visibility:'visible'}]}),ONBOARDING_PHASES.profile);
});

test('class setup waits for the first synced course',()=>{
 const settings={setupVersion:0,setupStage:'classes',grade:'10'};
 assert.equal(onboardingPhase({settings,courses:[]}),ONBOARDING_PHASES.syncing);
 assert.equal(onboardingPhase({settings,courses:[{visibility:'hidden'}]}),ONBOARDING_PHASES.classes);
 assert.equal(onboardingPhase({settings,courses:[{visibility:'visible'}]}),ONBOARDING_PHASES.classes);
});

test('confirmed classes advance to schedule review',()=>{
 assert.equal(onboardingPhase({settings:{setupVersion:0,setupStage:'schedule'},courses:[]}),ONBOARDING_PHASES.schedule);
});

test('only valid resumable setup stages can be saved',()=>{
 assert.deepEqual(validateSettings({setupStage:'classes'}),{setupStage:'classes'});
 assert.throws(()=>validateSettings({setupStage:'calendar'}),/Invalid setup stage/);
});
