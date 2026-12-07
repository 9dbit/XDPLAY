import test from "node:test";
import assert from "node:assert/strict";
import {PROJECTS,isEditable,studioRoute,projectStorageKey,groupName} from "../src/projectRegistry.js";
import {snapshotVisual,restoreVisual,saveRevision,listRevisions,deleteRevision} from "../src/visualRevisions.js";
const project=()=>({canvas:{device:"desktop",grid:"clean",background:"#23252a",gridSize:24,gridOpacity:28,zoom:75,snap:false},layers:[{id:"test",name:"Test",type:"text",x:1,y:2,width:100,height:40,opacity:100,visible:true,locked:false,fill:"#ffffff",text:"Original"}],economy:{sentinel:"preserve"},brand:{sentinel:"preserve"},audio:[]});
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v)}};
test("project catalog only opens verified adapters and preserves existing draft keys",()=>{
 assert.equal(PROJECTS.length,5);assert.equal(PROJECTS.filter(isEditable).length,2);assert.equal(studioRoute("uno-luck"),"/?view=projects");assert.equal(studioRoute("unknown"),"/?view=projects");assert.equal(studioRoute("cyber-punk"),"/?game=cyber-punk");assert.equal(projectStorageKey("empire-of-atlantis"),"xdplay-atlantis-studio-alpha03b");assert.equal(groupName("guardian",true),"Environment & identity");
});
test("visual snapshots exclude nonvisual state and restore only visual changes",()=>{
 const original=project(),snapshot=snapshotVisual(original,false);
 assert(!("economy" in snapshot)&&!("brand" in snapshot)&&!("audio" in snapshot));
 const altered={...original,layers:original.layers.map(l=>({...l,x:20}))};const restored=restoreVisual(altered,snapshot,false);assert.equal(restored.layers[0].x,1);assert.equal(restored.economy,original.economy);
 const bad=structuredClone(snapshot);bad.layers[0].width=-1;assert.throws(()=>restoreVisual(altered,bad,false),/Invalid component/);
});
test("local history is project scoped and refuses unknown adapters",()=>{
 const mem=storage(),visual=snapshotVisual(project(),false),clock=()=>new Date("2026-12-08T00:00:00Z");
 saveRevision("cyber-punk",visual,mem,clock,()=>"one");
 assert.equal(listRevisions("cyber-punk",mem).length,1);assert.equal(listRevisions("empire-of-atlantis",mem).length,0);
 assert.throws(()=>saveRevision("uno-luck",visual,mem,clock,()=>"two"),/No available/);
 assert.equal(deleteRevision("cyber-punk","one",mem).length,0);
});
