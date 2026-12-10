import {fail} from './security.mjs';
import {requireStaff} from './staff-policy.mjs';

export function ownerLegalStatus(core) {
  const {environment, deployment_id} = core.deploymentIdentity;
  const commit = core.env.RAILWAY_GIT_COMMIT_SHA;
  if (environment !== 'production' || !/^[a-f0-9]{40}$/.test(commit || '')) {
    return {available: false, approved: false};
  }
  const target = deployment_id + '/' + commit;
  const row = core.get(
    'SELECT id, actor, detail_json, created_at FROM audit WHERE scope=? AND event=? ORDER BY rowid DESC LIMIT 1',
    target, 'release.owner_legal_decision'
  );
  if (!row) return {available: true, approved: false, target, decision_id: null};
  const decision = JSON.parse(row.detail_json);
  const staff = core.get('SELECT role, status, auth_version FROM staff_users WHERE id=?', row.actor.slice(6));
  const current = staff?.status === 'active' && staff.role === 'owner' && staff.auth_version === decision.auth_version;
  return {available: true, target, decision_id: row.id, approved: current && decision.action === 'approve',
    reference: decision.reference, recorded_at: row.created_at, recorded_by: decision.username};
}

export function recordOwnerLegal(core, session, data) {
  const owner = requireStaff(core, session, 'release:legal');
  const reference = String(data.reference || '').trim();
  if (!['approve', 'withdraw'].includes(data.decision) || !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{2,127}$/.test(reference)) {
    fail(422, 'LEGAL_REFERENCE_REQUIRED');
  }
  return core.transaction(() => {
    const current = ownerLegalStatus(core);
    if (!current.available || data.target !== current.target) fail(409, 'LEGAL_RELEASE_TARGET_CHANGED');
    if (data.previous_decision !== current.decision_id) fail(409, 'LEGAL_DECISION_CHANGED');
    if (current.approved === (data.decision === 'approve')) fail(409, 'LEGAL_DECISION_UNCHANGED');
    core.audit('staff:' + owner.staff_id, 'release.owner_legal_decision', current.target, {
      action: data.decision, reference, username: owner.username, auth_version: owner.auth_version, mfa_at: owner.mfa_at
    });
    return ownerLegalStatus(core);
  });
}
