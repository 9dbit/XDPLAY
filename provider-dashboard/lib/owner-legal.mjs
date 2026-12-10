import {fail} from './security.mjs';
import {requireStaff} from './staff-policy.mjs';

const legalReviewLifetime = 720 * 3600000;
function latestRecord(core, target, event) {
  return core.get(
    'SELECT id, actor, detail_json, created_at FROM audit WHERE scope=? AND event=? ORDER BY rowid DESC LIMIT 1',
    target, event
  );
}
function activeOwner(core, row) {
  if (!row || !row.actor.startsWith('staff:')) return false;
  const staff = core.get('SELECT role, status, auth_version FROM staff_users WHERE id=?', row.actor.slice(6));
  return staff?.status === 'active' && staff.role === 'owner' && staff.auth_version === JSON.parse(row.detail_json).auth_version;
}
export function ownerLegalStatus(core) {
  const {environment, deployment_id} = core.deploymentIdentity;
  const commit = core.env.RAILWAY_GIT_COMMIT_SHA;
  if (environment !== 'production' || !/^[a-f0-9]{40}$/.test(commit || '')) return {available:false, approved:false};
  const target = deployment_id + '/' + commit;
  const row = latestRecord(core, target, 'release.owner_legal_decision');
  if (!row) return {available:true, approved:false, target, decision_id:null, signed_original:null};
  const decision = JSON.parse(row.detail_json);
  const approved = decision.action === 'approve' && activeOwner(core,row);
  const state = {available:true, target, decision_id:row.id, approved, reference:decision.reference,
    recorded_at:row.created_at, recorded_by:decision.username, signed_original:null};
  if (!approved) return state;
  const inspection = latestRecord(core, row.id, 'release.owner_verified_signed_original');
  if (!activeOwner(core,inspection)) return state;
  const detail = JSON.parse(inspection.detail_json);
  const age = core.clock() - inspection.created_at;
  if (detail.reference === state.reference && detail.target === target && age >= 0 && age < legalReviewLifetime) {
    state.signed_original = {verification_id:inspection.id, decision_id:row.id, reference:state.reference,
      target, verified_by:detail.username, verified_at:inspection.created_at, method:'signed_hard_copy'};
  }
  return state;
}

export function recordOwnerLegal(core, session, data) {
  const owner = requireStaff(core, session, 'release:legal');
  const reference = String(data.reference || '').trim();
  const verify = data.decision === 'verify_original';
  if (!['approve','withdraw','verify_original'].includes(data.decision) || !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{2,127}$/.test(reference)) {
    fail(422,'LEGAL_REFERENCE_REQUIRED');
  }
  if (verify && data.original_inspected !== true) fail(422,'SIGNED_ORIGINAL_CONFIRMATION_REQUIRED');
  return core.transaction(() => {
    let current = ownerLegalStatus(core);
    if (!current.available || data.target !== current.target) fail(409,'LEGAL_RELEASE_TARGET_CHANGED');
    if (data.previous_decision !== current.decision_id) fail(409,'LEGAL_DECISION_CHANGED');
    const actor = 'staff:' + owner.staff_id;
    const detail = {reference, username:owner.username, auth_version:owner.auth_version, mfa_at:owner.mfa_at};
    if (verify && current.approved && current.reference !== reference) fail(409,'LEGAL_REFERENCE_MISMATCH');
    if (verify && current.signed_original) return current;
    if (!verify || !current.approved) {
      if (verify && data.approve_release !== true) fail(422,'OWNER_APPROVAL_REQUIRED');
      const action = verify ? 'approve' : data.decision;
      if (current.approved === (action === 'approve')) fail(409,'LEGAL_DECISION_UNCHANGED');
      core.audit(actor, 'release.owner_legal_decision', current.target, {...detail, action});
      current = ownerLegalStatus(core);
    }
    if (verify) {
      core.audit(actor,'release.owner_verified_signed_original',current.decision_id,{...detail,target:current.target});
      return ownerLegalStatus(core);
    }
    return current;
  });
}
