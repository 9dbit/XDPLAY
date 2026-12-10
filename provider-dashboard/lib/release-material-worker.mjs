import {parentPort, workerData} from 'node:worker_threads';
import {readFileSync, statSync, realpathSync} from 'node:fs';
import {join, sep} from 'node:path';
import {verifyEvidenceBundle} from './release-evidence.mjs';

function readJSON(path) {
  const stat = statSync(path);
  if (!stat.isFile() || stat.size > 4 * 1024 * 1024) throw Error('INVALID_FILE');
  return JSON.parse(readFileSync(path, 'utf8'));
}
try {
  const {root, registryFile, targetFile, operatorId, deployment, commit} = workerData;
  const evidenceRoot = realpathSync(root);
  for (const path of [registryFile, targetFile]) {
    if (realpathSync(path).startsWith(evidenceRoot + sep)) throw Error('TRUST_SOURCE_INSIDE_BUNDLE');
  }
  const target = readJSON(targetFile);
  if (target.environment !== 'production' || target.deployment_id !== deployment || target.source_commits?.core !== commit) {
    throw Error('RELEASE_TARGET_MISMATCH');
  }
  const report = verifyEvidenceBundle(readJSON(join(evidenceRoot, 'bundle.json')), {
    registry: readJSON(registryFile), evidenceRoot, expectedTarget: target
  });
  const passed = key => report.gates[key]?.status === 'PASS';
  parentPort.postMessage({
    status: report.ready ? 'verified' : 'incomplete',
    wallet: passed('wallet_external_operator') && Boolean(operatorId) && report.external_operator_id === operatorId,
    recovery: report.native_volume_restore === true && ['backup_uno', 'backup_mahjong', 'backup_skygate', 'restore_drill'].every(passed),
    legal: passed('legal_signoff'), verified_at: report.verified_at, complete: report.ready
  });
} catch {
  parentPort.postMessage({status:'unverified', wallet:false, recovery:false, legal:false, complete:false});
}
