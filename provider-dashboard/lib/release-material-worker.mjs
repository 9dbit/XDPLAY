import {parentPort, workerData} from 'node:worker_threads';
import {readFileSync, statSync, realpathSync} from 'node:fs';
import {join, sep} from 'node:path';
import {createHash} from 'node:crypto';
import {canonicalJSON, verifyEvidenceBundle} from './release-evidence.mjs';

// Verifier exceptions may contain local paths. Return only stable error codes to the panel.
function safeReason(value) {
  return /^(?:(?:request|approve):)?[A-Z][A-Z0-9_]{1,100}$/.test(value) ? value : 'EVIDENCE_READ_FAILED';
}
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
  const bundle = readJSON(join(evidenceRoot, 'bundle.json'));
  const report = verifyEvidenceBundle(bundle, {
    registry: readJSON(registryFile), evidenceRoot, expectedTarget: target, reviewReceipt:workerData.reviewReceipt, providerInboxReceipt:workerData.providerInboxReceipt, walletReviewReceipt:workerData.walletReviewReceipt, ownerOriginal: workerData.ownerOriginal
  });
  const passed = key => report.gates[key]?.status === 'PASS';
  const provider = report.provider_release;
  parentPort.postMessage({
    provider_ready: provider?.ready === true,
    provider_wallet_reference: provider?.gates.wallet_reference?.status === 'PASS',
    operator_wallet_profiles: report.operator_wallet_profiles || [],
    status: report.ready ? 'verified' : 'incomplete',
    wallet: Boolean(operatorId) && (report.operator_wallet_ids || []).includes(operatorId),
    recovery: report.native_volume_restore === true && ['backup_uno', 'backup_mahjong', 'backup_skygate', 'restore_drill'].every(passed),
    legal: passed('legal_signoff'), verified_at: report.verified_at, complete: report.ready,
    owner_review: {
      target, bundle_sha256: createHash('sha256').update(canonicalJSON(bundle)).digest('hex'),
      verified_at: report.verified_at, required: report.required_gates, evidence_set_sha256: report.evidence_set_sha256,
      gates: Object.entries(report.gates).map(([name, gate]) => ({
        name, status: gate.status, key_id: gate.key_id, method: gate.method, materials: gate.materials,
        reasons: (gate.errors || []).map(safeReason)
      })),
      provider: provider ? {
        ready:provider.ready, evidence_set_sha256:provider.evidence_set_sha256,
        pending:Object.keys(provider.gates).filter(name=>provider.gates[name].status !== 'PASS'),
        errors:provider.approvals.errors.map(safeReason)
      } : null,
      errors: [...report.errors, ...report.approval_errors].map(safeReason)
    }
  });
} catch {
  parentPort.postMessage({status:'unverified', wallet:false, recovery:false, legal:false, complete:false});
}
