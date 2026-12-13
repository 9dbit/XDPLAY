import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Metrics,qualificationThresholds,roundLatencyGates} from '../native-load.mjs';

test('player-visible round and duplicate replay timings are measured separately',()=>{
  const m=new Metrics();
  m.recordRound(9000);
  m.recordDuplicate(7000);
  m.recordQualificationRound(16000);
  assert.equal(m.roundSummary().p95_ms,9000);
  assert.equal(m.duplicateSummary().p95_ms,7000);
  assert.equal(m.qualificationSummary().p95_ms,16000);
});

test('qualification defaults use zero HTTP errors and 15-second P95 and 20-second maximum ceilings',()=>{
  assert.deepEqual(qualificationThresholds({}),{
    request_error_rate:0,
    round_p95_ms:15000,
    round_max_ms:20000,
    round_p95_optimization_ms:10000
  });
});

test('the example configuration preserves the active default qualification thresholds',()=>{
  const config=JSON.parse(readFileSync(new URL('../config.example.json',import.meta.url),'utf8'));
  assert.deepEqual(qualificationThresholds(config),qualificationThresholds({}));
});

test('15-second P95 and 20-second maximum are inclusive',()=>{
  const t=qualificationThresholds({});
  assert.deepEqual(roundLatencyGates({p95_ms:15000,max_ms:20000},t),{
    round_latency:true,
    round_max_latency:true
  });
});

test('P95 above 15 seconds fails qualification',()=>{
  assert.deepEqual(roundLatencyGates({p95_ms:15000.01,max_ms:15000},qualificationThresholds({})),{
    round_latency:false,
    round_max_latency:true
  });
});

test('a single round above 20 seconds fails the maximum gate',()=>{
  assert.deepEqual(roundLatencyGates({p95_ms:14999,max_ms:20000.01},qualificationThresholds({})),{
    round_latency:true,
    round_max_latency:false
  });
});

test('missing latency evidence fails closed',()=>{
  assert.deepEqual(roundLatencyGates({p95_ms:null,max_ms:null},qualificationThresholds({})),{
    round_latency:false,
    round_max_latency:false
  });
});

test('an explicit stricter threshold is preserved',()=>{
  const t=qualificationThresholds({thresholds:{round_p95_ms:10000,round_max_ms:12000,request_error_rate:0}});
  assert.equal(t.round_p95_ms,10000);
  assert.equal(t.round_max_ms,12000);
  assert.deepEqual(roundLatencyGates({p95_ms:10000,max_ms:12000},t),{
    round_latency:true,
    round_max_latency:true
  });
});
