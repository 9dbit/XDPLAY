import test from 'node:test';
import assert from 'node:assert/strict';
import {decodeProjectBundle,canonicalStudioURL} from '../src/project-bundle.mjs';
import {newProject} from '../src/project-model.mjs';
import {LEGACY_FORMAT,existingWorkspace,restoreExisting} from '../src/legacy-project.mjs';
import {existingMediaProject,restoreExistingAudio} from '../src/existing-media.mjs';
const legacy=()=>({gameId:'empire-of-atlantis',name:'Atlantis existing',studioMediaId:'media_existing',canvas:{device:'mobile'},layers:[{id:'logo',name:'Logo',type:'image',x:0,y:1,width:30,height:20}],audio:[{id:'spin',name:'Spin',volume:74,src:'data:audio/mpeg;base64,SUQzAA=='},{id:'native',name:'Native sound',volume:30}],economy:{minBet:1},brand:{name:'Atlantis',description:'Ocean',color:'#ffffff',publicUrl:''},animation:{tracks:[{asset:'guardian-calm-idle',speed:2} ]}});
test('old and current project files retain scene, audio, timeline and identity through unified import',()=>{
 const old=legacy(),before=structuredClone(old);const result=decodeProjectBundle({format:LEGACY_FORMAT,project:old});
 assert.equal(result.kind,'existing');assert.deepEqual(result.project,before);assert.deepEqual(restoreExisting(existingWorkspace(result.project)),before);assert.deepEqual(old,before);
 for(const game of ['uno-luck','mahjong-wild','skygate-5000','empire-of-atlantis','legend-ball-x1000']){const p=newProject(game);assert.deepEqual(decodeProjectBundle({project:p}).project,p);assert.equal(decodeProjectBundle(p).game,game);}
});
test('unknown and executable files cannot enter the unified editor',()=>{
 assert.throws(()=>decodeProjectBundle({format:'other',project:{}}));const p=newProject('uno-luck');p.design.wallet={balance:999};assert.throws(()=>decodeProjectBundle(p));
});
test('old editor link normalizes to canonical game URL without removing other parameters',()=>{
 const u=canonicalStudioURL('https://studio.xd-play.com/?workspace=native-layout&game=uno-luck&preview=1','empire-of-atlantis');assert.equal(u.searchParams.has('workspace'),false);assert.equal(u.searchParams.get('game'),'empire-of-atlantis');assert.equal(u.searchParams.get('preview'),'1');
});
test('media adapter keeps native slots and legacy metadata outside the published channel',()=>{
 const p=legacy(),before=structuredClone(p),media=existingMediaProject(p);assert.equal(media.workspace.audio.length,1);assert.equal(media.workspace.audio[0].id,'track_spin');assert.equal(media.workspace.brand.accent,'#ffffff');assert.equal(media.workspace.economy,undefined);assert.deepEqual(p,before);
 const restored=restoreExistingAudio(p.audio,media.workspace.audio);assert.equal(restored.find(t=>t.id==='native').volume,30);assert.equal(restored.find(t=>t.id==='spin').src,p.audio[0].src);
});
