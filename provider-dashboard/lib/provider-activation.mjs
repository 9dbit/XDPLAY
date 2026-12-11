import {sha} from './security.mjs';

const requiredChecks = [
 'backup_verified', 'environment_isolation', 'engine_volume_recovery', 'mfa_enabled',
 'legal_approval', 'signed_legal_review', 'wallet_reference_verified'
];

export function providerActivationTarget({environment,deployment,rollout,revision,checks,receipt,legal,signers}) {
 const digest=receipt.owner_review?.provider?.evidence_set_sha256;
 if (environment!=='production' || !deployment || !rollout || !/^[a-f0-9]{40}$/.test(revision||'')) return null;
 if (receipt.provider_ready!==true || !/^[a-f0-9]{64}$/.test(digest||'')) return null;
 if (!requiredChecks.every(name=>checks[name]===true) || !legal.decision_id || !legal.signed_original?.verification_id) return null;
 return sha(JSON.stringify([deployment,rollout,revision,digest,legal.decision_id,legal.signed_original.verification_id,signers]));
}
