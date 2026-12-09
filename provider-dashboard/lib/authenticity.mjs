import {fail, mac} from './security.mjs';

const validForMs = 30 * 24 * 60 * 60 * 1000;
const codePattern = /^XD1-[0-9A-F]{32}$/;

export function verificationCode(core, round) {
  const age = core.clock() - round.finished_at;
  if (round.status !== 'settled' || round.finished_at == null || age < 0 || age >= validForMs) return null;
  return core.get('SELECT code FROM verification_receipts WHERE round_id=?', round.id)?.code ?? null;
}

export async function operatorReceipt(core, operator, id) {
  core.ensureOperatorEnabled(operator);
  return core.durable(() => {
    const round = core.round(id, operator.id);
    if (round.status !== 'settled' || round.finished_at == null) fail(409, 'ROUND_NOT_SETTLED');
    if (round.finished_at > core.clock() || core.clock() - round.finished_at >= validForMs) fail(410, 'RECEIPT_EXPIRED');
    // Older installations have settled rounds that predate the issuance trigger.
    core.run('INSERT INTO verification_receipts(round_id) VALUES (?) ON CONFLICT(round_id) DO NOTHING', id);
    return {verification_code: verificationCode(core, round)};
  });
}

export function publicReceipt(core, code) {
  if (typeof code !== 'string' || !codePattern.test(code)) fail(404, 'RECEIPT_NOT_FOUND');
  const row = core.get(`SELECT g.id AS game_id, g.name AS game_name, r.finished_at
    FROM verification_receipts v JOIN rounds r ON r.id=v.round_id JOIN games g ON g.id=r.game_id
    WHERE v.code=? AND r.status='settled' AND r.finished_at>? AND r.finished_at<=?`,
    code, core.clock() - validForMs, core.clock());
  if (!row) fail(404, 'RECEIPT_NOT_FOUND');
  return {game_id: row.game_id, game_name: row.game_name, settled_at: new Date(row.finished_at).toISOString(),
    environment: core.deploymentIdentity.environment};
}

export function apiIdentity(core, principal, challenge) {
  if (typeof challenge !== 'string' || !/^[a-f0-9]{48}$/.test(challenge)) fail(422, 'INVALID_CHALLENGE');
  core.ensureOperatorEnabled(principal.operator);
  const key = core.get('SELECT secret_box FROM api_keys WHERE id=? AND operator_id=? AND revoked_at IS NULL',
    principal.key_id, principal.operator.id);
  if (!key) fail(401, 'INVALID_SIGNATURE');
  const {environment, deployment_id} = core.deploymentIdentity;
  const message = ['xdplay.api-identity.v1', environment, deployment_id, principal.key_id, challenge].join('\n');
  return {environment, deployment_id, signature: mac(core.vault.open(key.secret_box), message)};
}

export function publicCheckLimit(clock = Date.now) {
  let window = -1, total = 0;
  const peers = new Map();
  return peer => {
    const current = Math.floor(clock() / 60000);
    if (current !== window) { peers.clear(); total = 0; window = current; }
    const count = peers.get(peer) ?? 0;
    if (count >= 300 || total >= 2400) fail(429, 'VERIFICATION_RATE_LIMIT');
    peers.set(peer, count + 1);
    total++;
  };
}

export function recentReceipts(core, operator, player) {
  core.ensureOperatorEnabled(operator);
  if (typeof player !== 'string' || player.length < 1 || player.length > 150) fail(422,'INVALID_PLAYER_REF');
  return core.durable(() => {
    const now = core.clock();
    const rows = core.all(`SELECT r.id, r.finished_at, g.id AS game_id, g.name AS game_name, v.code
      FROM players p JOIN rounds r ON r.player_id=p.id AND r.operator_id=p.operator_id
      JOIN games g ON g.id=r.game_id LEFT JOIN verification_receipts v ON v.round_id=r.id
      WHERE p.operator_id=? AND p.player_ref=? AND r.status='settled'
      AND r.finished_at>? AND r.finished_at<=? ORDER BY r.finished_at DESC,r.id DESC LIMIT 20`,
      operator.id, player, now-validForMs, now);
    const receipts = rows.map(row => {
      if (!row.code) {
        core.run('INSERT INTO verification_receipts(round_id) VALUES (?) ON CONFLICT(round_id) DO NOTHING',row.id);
        row.code = core.get('SELECT code FROM verification_receipts WHERE round_id=?',row.id).code;
      }
      return {verification_code:row.code,game_id:row.game_id,game_name:row.game_name,settled_at:new Date(row.finished_at).toISOString()};
    });
    return {receipts,operator_id:operator.id,environment:core.deploymentIdentity.environment,
      core_deployment_id:core.deploymentIdentity.deployment_id};
  });
}
