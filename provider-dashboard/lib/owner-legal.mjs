import {fail} from './security.mjs';
import {requireStaff} from './staff-policy.mjs';

// Decision scopes in the existing audit log are <production service>/<Core commit>.
const serviceDecisions = `event='release.owner_legal_decision' AND
 substr(scope,1,length(?)+1)=?||'/' AND length(scope)=length(?)+41`;

function archivedOriginal(core, service) {
  // Use the original audit pair, including records written before document persistence.
  const row = core.get(`
    SELECT d.rowid AS decision_sequence,d.id AS decision_id,d.scope AS original_target,
           d.detail_json AS decision,i.id AS verification_id,i.created_at,i.detail_json AS inspection
    FROM audit AS i JOIN audit AS d ON d.id=i.scope
    WHERE i.event='release.owner_verified_signed_original' AND d.event='release.owner_legal_decision'
      AND substr(d.scope,1,length(?)+1)=?||'/' AND length(d.scope)=length(?)+41
    ORDER BY i.rowid DESC LIMIT 1`, service, service, service);
  if (!row || row.created_at > core.clock()) return null;
  const decision=JSON.parse(row.decision), inspection=JSON.parse(row.inspection);
  if (decision.action!=='approve' || !inspection.reference || inspection.reference!==decision.reference ||
      inspection.target!==row.original_target) return null;
  // A withdrawal or a switch of archive reference ends this verification, even on rollback.
  const superseded=core.get(`SELECT 1 FROM audit WHERE ${serviceDecisions} AND rowid>?
    AND (json_extract(detail_json,'$.action') IS NOT 'approve' OR json_extract(detail_json,'$.reference') IS NOT ?)
    LIMIT 1`, service, service, service, row.decision_sequence, inspection.reference);
  if (superseded) return null;
  return {verification_id:row.verification_id,decision_id:row.decision_id,reference:inspection.reference,
    target:row.original_target,service_id:service,scope:'archive_document',verified_by:inspection.username,
    verified_at:row.created_at,method:'signed_hard_copy'};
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
  const row=core.get(`SELECT id,actor,scope,detail_json,created_at FROM audit WHERE ${serviceDecisions}
    ORDER BY rowid DESC LIMIT 1`,deployment_id,deployment_id,deployment_id);
  if (!row) return {available:true, approved:false, target, decision_id:null, signed_original:null};
  const decision=JSON.parse(row.detail_json);
  return {available:true,target,decision_id:row.id,
    approved:row.scope===target && decision.action==='approve' && activeOwner(core,row),
    reference:decision.reference,recorded_at:row.created_at,recorded_by:decision.username,
    signed_original:archivedOriginal(core,deployment_id)};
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
    if (verify && current.signed_original) {
      if (current.signed_original.reference!==reference) fail(409,'LEGAL_REFERENCE_MISMATCH');
      return current;
    }
    if (data.decision==='withdraw' && current.signed_original && reference!==current.signed_original.reference)
      fail(409,'LEGAL_REFERENCE_MISMATCH');
    if (!verify || !current.approved) {
      if (verify && data.approve_release !== true) fail(422,'OWNER_APPROVAL_REQUIRED');
      const action = verify ? 'approve' : data.decision;
      if (action==='approve' ? current.approved : !current.approved && !current.signed_original) fail(409,'LEGAL_DECISION_UNCHANGED');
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
