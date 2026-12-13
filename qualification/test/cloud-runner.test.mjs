import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createCloudRunner,fixedPlan,functionalPass} from '../cloud-runner.mjs';
const config={environment:'preproduction',core_audience:'fixture-core-audience',core_url:'https://core.invalid',wallet_url:'https://wallet.invalid',wallet_admin_token:'wallet-admin-fixture-'.repeat(4),operator:{id:'op_qualification_fixture',protocol_version:2,secret:'operator-fixture-secret-'.repeat(4),wallet_secret:'wallet-fixture-secret-'.repeat(4)},engine_origins:{'uno-luck':'https://uno.invalid','mahjong-wild':'https://mahjong.invalid','skygate-5000':'https://skygate.invalid'}};
const env=dir=>({QUALIFICATION_CONFIG_JSON:JSON.stringify(config),RUNNER_READ_TOKEN:'runner-reader-fixture-'.repeat(4),SOURCE_COMMIT:'a'.repeat(40),QUALIFICATION_RUNNER_ID:'runner-fixture-identity',RUNNER_DATA_DIR:dir});
const snapshot=async()=>Object.fromEntries(['core','wallet','uno','mahjong','skygate'].map(name=>[name,{source_commit:'b'.repeat(40),deployment_id:name+'-fixture',environment:'preproduction'}]));
const report=options=>({schema_version:1,run_id:options.runId,classification:'unit_test_fixture_not_live_evidence',status:'PARTIAL',completed_rounds:options.concurrency,gates:{concurrent_sessions:true,all_sessions_played:true,no_round_failures:true,exactly_once_reconciliation:true,duplicate_native_results:true,request_error_rate:true,round_latency:true,round_max_latency:true,soak_duration:options.durationSeconds?true:null,server_resource_ceilings:null}});
async function startHttp(runner){await new Promise(resolve=>runner.server.listen(0,'127.0.0.1',resolve));return 'http://127.0.0.1:'+runner.server.address().port;}
async function close(runner){runner.server.closeAllConnections();await new Promise(r=>runner.server.close(r));}
test('release gate requires both P95 and maximum round latency evidence',()=>{const r=report({runId:'fixture-round-gates',concurrency:500,durationSeconds:0});assert.equal(functionalPass(r),true);delete r.gates.round_max_latency;assert.equal(functionalPass(r),false);r.gates.round_max_latency=false;assert.equal(functionalPass(r),false);});
test('runner stays idle without run ID, protects reports, and exposes no execution endpoint',async()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'runner-idle-'));let called=0;const e=env(dir),runner=createCloudRunner({env:e,run:async()=>{called++;},snapshot}),url=await startHttp(runner);try{await runner.start();assert.equal(called,0);const health=await(await fetch(url+'/health')).json();assert.equal(health.status,'IDLE');assert.equal(JSON.stringify(health).includes(config.operator.secret),false);assert.equal((await fetch(url+'/reports')).status,401);assert.equal((await fetch(url+'/reports',{headers:{authorization:'Bearer '+e.RUNNER_READ_TOKEN}})).status,200);assert.equal((await fetch(url+'/run',{method:'POST',body:'arbitrary code'})).status,405);}finally{await close(runner);rmSync(dir,{recursive:true,force:true});}});
test('fixed plan executes500 then1000 then one-hour soak and resumes completed reports without replay',async()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'runner-resume-')),e={...env(dir),QUALIFICATION_RUN_ID:'unit-fixture-plan'},calls=[];const run=async(_c,o)=>{calls.push({sessions:o.concurrency,duration:o.durationSeconds});return report(o);};let runner=createCloudRunner({env:e,run,snapshot});try{const result=await runner.start();assert.equal(result.status,'PARTIAL');assert.deepEqual(calls,[{sessions:500,duration:0},{sessions:1000,duration:0},{sessions:500,duration:3600}]);runner=createCloudRunner({env:e,run,snapshot});assert.equal((await runner.start()).status,'PARTIAL');assert.equal(calls.length,3);assert.throws(()=>createCloudRunner({env:{...e,SOURCE_COMMIT:'c'.repeat(40)},run,snapshot}),/MISMATCH_USE_NEW_RUN_ID/);}finally{rmSync(dir,{recursive:true,force:true});}});
test('failed500 stops before1000/soak and is not retried under the same run ID',async()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'runner-fail-')),e={...env(dir),QUALIFICATION_RUN_ID:'unit-fixture-failure'};let calls=0;const run=async(_c,o)=>{calls++;const r=report(o);r.status='FAIL';r.gates.round_latency=false;return r;};try{let runner=createCloudRunner({env:e,run,snapshot});assert.equal((await runner.start()).status,'FAIL');assert.equal(calls,1);runner=createCloudRunner({env:e,run,snapshot});assert.equal((await runner.start()).status,'FAIL');assert.equal(calls,1);}finally{rmSync(dir,{recursive:true,force:true});}});
test('terminal step logs preserve PARTIAL, expose failed1000 gates and omit private report fields',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'runner-terminal-log-'));
 const e={...env(dir),QUALIFICATION_RUN_ID:'unit-terminal-log'},events=[],calls=[];
 const privateValues=['secret-report-token-fixture','private-session-fixture','private-player-fixture'];
 const runner=createCloudRunner({env:e,snapshot,log:(event,data)=>events.push({event,...JSON.parse(data)}),run:async(_c,o)=>{
  calls.push(o.concurrency);
  const r=report(o);
  r.thresholds={request_error_rate:0,round_p95_ms:15000,round_max_ms:20000,token:privateValues[0]};
  r.round_latency={count:o.concurrency,p95_ms:o.concurrency===1000?20566.45:10480.44,max_ms:o.concurrency===1000?21583.64:11232.41,session_id:privateValues[1]};
  r.duplicate_replay_latency={p95_ms:privateValues[0],max_ms:250};
  r.qualification_round_latency={p95_ms:14000,max_ms:17000};
  r.reconciliation={status:'PASS',issues:[],player_ref:privateValues[2]};
  r.sessions=[{session_id:privateValues[1],player_ref:privateValues[2]}];
  r.credentials={token:e.RUNNER_READ_TOKEN,operator_secret:config.operator.secret};
  if(o.concurrency===1000){r.status='FAIL';r.gates.round_latency=false;r.gates.round_max_latency=false;r.gates[privateValues[0]]=false;}
  return r;
 }}),url=await startHttp(runner);
 try{
  const result=await runner.start();
  assert.equal(result.status,'FAIL');
  assert.equal(result.error,'QUALIFICATION_STEP_FAILED_load1000');
  assert.deepEqual(calls,[500,1000]);
  assert.equal(result.steps[2].status,'NOT_STARTED');
  assert.deepEqual(events.map(e=>[e.event,e.step_id,e.status]),[
   ['qualification.step_finished','load500','PARTIAL'],
   ['qualification.step_finished','load1000','FAIL']
  ]);
  assert.deepEqual(events[0].failed_gates,[]);
  assert.equal(events[0].report_status,'PARTIAL');
  assert.deepEqual(events[1].failed_gates,['round_latency','round_max_latency']);
  assert.equal(events[1].failed_gate_count,3);
  assert.equal(events[1].reconciliation_status,'PASS');
  assert.equal(events[1].thresholds.round_p95_ms,15000);
  assert.equal(events[1].round_latency.p95_ms,20566.45);
  assert.deepEqual(events[1].duplicate_replay_latency,{max_ms:250});
  const logged=JSON.stringify(events);
  for(const value of [...privateValues,e.RUNNER_READ_TOKEN,config.operator.secret])assert.equal(logged.includes(value),false);
  const response=await fetch(url+'/health'),health=await response.json();
  assert.equal(response.status,200);
  assert.equal(health.ok,true);
  assert.equal(health.status,'FAIL');
 }finally{await close(runner);rmSync(dir,{recursive:true,force:true});}
});
test('a failed required gate cannot emit a successful step status even if its report claims PASS',async()=>{
 const dir=mkdtempSync(path.join(os.tmpdir(),'runner-rejected-log-')),events=[];
 try{
  const runner=createCloudRunner({env:{...env(dir),QUALIFICATION_RUN_ID:'unit-rejected-log'},snapshot,
   log:(_event,data)=>events.push(JSON.parse(data)),run:async(_c,o)=>{const r=report(o);r.status='PASS';r.gates.exactly_once_reconciliation=false;return r;}});
  assert.equal((await runner.start()).status,'FAIL');
  assert.equal(events.length,1);
  assert.equal(events[0].report_status,'PASS');
  assert.equal(events[0].status,'FAIL');
  assert.deepEqual(events[0].failed_gates,['exactly_once_reconciliation']);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('production config, absent Railway volume and changed target source cannot resume',async()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'runner-binding-')),e={...env(dir),QUALIFICATION_RUN_ID:'unit-fixture-binding'};try{assert.throws(()=>createCloudRunner({env:{...e,QUALIFICATION_CONFIG_JSON:JSON.stringify({...config,environment:'production'})}}),/PREPRODUCTION/);assert.throws(()=>createCloudRunner({env:{...e,RAILWAY_SERVICE_ID:'railway-fixture-id'}}),/VOLUME_REQUIRED/);const first=createCloudRunner({env:e,run:async(_c,o)=>report(o),snapshot});await first.start();const changed=createCloudRunner({env:e,run:async()=>{throw Error('Must not run');},snapshot:async()=>({...await snapshot(),uno:{source_commit:'c'.repeat(40),deployment_id:'uno-fixture'}})});assert.equal((await changed.start()).status,'FAIL');assert.match(changed.getState().error,/SOURCE_CHANGED_BEFORE_RESUME_uno/);assert.deepEqual(fixedPlan({...e,QUALIFICATION_PLAN:'baseline500'}).map(s=>s.sessions),[500]);}finally{rmSync(dir,{recursive:true,force:true});}});
test('fixed wallet plan exposes pending restart and verifies actual process change before PASS',async()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'runner-wallet-plan-')),e={...env(dir),QUALIFICATION_RUN_ID:'unit-wallet-plan',QUALIFICATION_PLAN:'wallet_conformance'};let runner,requests=0,observedWaiting=false;const identity={environment:'preproduction',deployment_id:'fixture-wallet-service',core_audience:config.core_audience};const healthRequest=async()=>{requests++;if(requests>1)observedWaiting=runner.getState().waiting_restart?.target==='wallet';return {ok:true,status:200,data:{ok:true,process_boot_id:requests===1?'old-process':'new-process',source_commit:'b'.repeat(40),identity}};};try{runner=createCloudRunner({env:e,snapshot,healthRequest,run:async()=>{throw Error('Load must not execute');},walletRun:async(_c,o)=>{const proof=await o.restart();assert.equal(proof.process_boot_id_before,'old-process');assert.equal(proof.process_boot_id_after,'new-process');return {schema_version:1,run_id:o.runId,status:'PASS',classification:'unit_test_fixture_not_live_evidence',external_operator_certified:false,cases:Array.from({length:17},(_,i)=>({name:'fixture-'+i,status:'PASS'}))};}});assert.equal((await runner.start()).status,'PASS');assert.equal(observedWaiting,true);assert.equal(runner.getState().waiting_restart,undefined);assert.deepEqual(fixedPlan(e).map(s=>s.kind),['wallet_conformance']);}finally{rmSync(dir,{recursive:true,force:true});}});
test('fixed native chaos plan cannot pass when restart changes deployment identity',async()=>{const dir=mkdtempSync(path.join(os.tmpdir(),'runner-chaos-plan-')),e={...env(dir),QUALIFICATION_RUN_ID:'unit-chaos-plan',QUALIFICATION_PLAN:'network_restart'};let requests=0;const healthRequest=async()=>({ok:true,status:200,data:{ok:true,process_boot_id:++requests===1?'old':'new',source_commit:'b'.repeat(40),identity:{environment:'preproduction',deployment_id:requests===1?'same-wallet':'wrong-wallet',core_audience:config.core_audience}}});try{const runner=createCloudRunner({env:e,snapshot,healthRequest,chaosRun:async(c,o)=>{await o.restart(c,'wallet',c.wallet_url);throw Error('Should reject identity change');}});assert.equal((await runner.start()).status,'FAIL');assert.match(runner.getState().error,/IDENTITY_CHANGED_DURING_RESTART/);assert.deepEqual(fixedPlan(e).map(s=>s.kind),['network_restart']);}finally{rmSync(dir,{recursive:true,force:true});}});
