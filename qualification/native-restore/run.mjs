// Runs offline from all game and wallet services. Only the pinned backup is fetched.
import { createDecipheriv, createHash } from 'node:crypto';
import { open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { isDeepStrictEqual } from 'node:util';
import { readEncryptedObject } from './backup-s3.mjs';

const schemas = {
  uno:     { gameId: 'uno-luck', tables: ['agency_launches', 'agency_rounds', 'agency_requests'] },
  mahjong: { gameId: 'mahjong-wild', tables: ['launches', 'tickets'] },
  skygate: { gameId: 'skygate-5000', tables: ['launches', 'rounds'] },
};
const hash = data => createHash('sha256').update(data).digest('hex');
const env = process.env;
function check(condition, code) { if (!condition) throw Error(code); }

function verifyDatabase(file, identity, tables) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF');
    const checks = db.prepare('PRAGMA integrity_check').all();
    check(checks.length === 1 && checks[0].integrity_check === 'ok', 'SQLITE_INTEGRITY');
    check(db.prepare('PRAGMA foreign_key_check').get() === undefined, 'FOREIGN_KEY_CHECK');
    const recorded = db.prepare('SELECT identity_json FROM native_deployment_identity WHERE singleton = 1').get();
    check(recorded && isDeepStrictEqual(JSON.parse(recorded.identity_json), identity), 'DATABASE_IDENTITY');
    const counts = {};
    for (const table of tables) {
      check(db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table), 'TABLE_MISSING');
      counts[table] = db.prepare('SELECT count(*) AS rows FROM ' + table).get().rows;
    }
    return counts;
  } finally { db.close(); }
}
async function run() {
  const start = Date.now();
  const target = JSON.parse(env.DRILL_TARGET);
  const schema = Object.hasOwn(schemas, target.engine) && schemas[target.engine];
  check(schema && /^[a-f0-9]{40}$/.test(target.engine_commit), 'ENGINE_TARGET');
  check(env.RAILWAY_SERVICE_ID === target.test_service_id && env.RAILWAY_PROJECT_ID === target.project_id &&
    env.RAILWAY_ENVIRONMENT_ID === target.environment_id && (!env.RAILWAY_VOLUME_ID || env.RAILWAY_VOLUME_ID === target.test_volume_id) &&
    (!env.RAILWAY_VOLUME_NAME || env.RAILWAY_VOLUME_NAME === target.test_volume_name) &&
    env.RAILWAY_VOLUME_MOUNT_PATH === '/recovery' && await realpath('/recovery') === '/recovery' &&
    (await stat('/recovery')).dev !== (await stat('/')).dev, 'ISOLATED_MOUNT_REQUIRED');
  check(target.test_service_id !== target.source_service_id && target.test_volume_id !== target.source_volume_id, 'SOURCE_REUSE');
  const id = { environment:'production', deployment_id:target.source_service_id,
    core_deployment_id:target.core_id, identity_version:1, game_id:schema.gameId };
  check(/^[a-f0-9]{64}$/.test(target.sha256) && /^[a-f0-9]{64}$/.test(target.ciphertext_sha256), 'MISSING_PIN');
  check(target.object.startsWith('native/' + target.engine + '/') && /^native\/[a-z]+\/[a-zA-Z0-9._-]+$/.test(target.object), 'OBJECT_SCOPE');
  const file = '/recovery/native.sqlite';
  const files = (await readdir('/recovery')).filter(x => x !== 'lost+found');
  const verifyOnly = env.DRILL_PHASE === 'reopen';
  const report = { engine:target.engine, engine_commit:target.engine_commit,
    source_service_id:target.source_service_id, source_volume_id:target.source_volume_id,
    test_service_id:env.RAILWAY_SERVICE_ID, test_volume_id:target.test_volume_id,
    test_deployment_id:env.RAILWAY_DEPLOYMENT_ID, sha256:target.sha256, ciphertext_sha256:target.ciphertext_sha256 };
  if (verifyOnly) {
    check(files.includes('native.sqlite'), 'RESTORED_FILE_MISSING');
  } else {
    check(env.DRILL_PHASE === 'restore' && files.length === 0, 'EMPTY_VOLUME_REQUIRED');
    const payload = await readEncryptedObject({ endpoint:env.ENGINE_BACKUP_S3_ENDPOINT, bucket:env.ENGINE_BACKUP_S3_BUCKET,
      key:target.object, region:env.ENGINE_BACKUP_S3_REGION || 'auto', urlStyle:env.ENGINE_BACKUP_S3_URL_STYLE || 'virtual-host',
      accessKeyId:env.ENGINE_BACKUP_S3_ACCESS_KEY_ID, secretAccessKey:env.ENGINE_BACKUP_S3_SECRET_ACCESS_KEY });
    check(hash(payload) === target.ciphertext_sha256 && payload.length >= 32, 'CIPHERTEXT_INTEGRITY');
    const size = payload.readUInt32BE(0);
    check(size > 0 && size <= 8192 && size + 32 <= payload.length, 'HEADER');
    const header = payload.subarray(4,4+size);
    const manifest = JSON.parse(header);
    check(manifest.key_id === target.key_id && manifest.game === target.engine &&
      manifest.format === 'sqlite-online-backup-v1' && isDeepStrictEqual(manifest.deployment_identity,id), 'ARCHIVE_IDENTITY');
    const key = JSON.parse(env.ENGINE_BACKUP_KEYS_JSON)[target.key_id];
    check(typeof key === 'string' && /^[0-9a-fA-F]{64}$/.test(key), 'KEY_UNAVAILABLE');
    const decrypt = createDecipheriv('aes-256-gcm', Buffer.from(key,'hex'), payload.subarray(4+size,16+size));
    decrypt.setAAD(header);
    decrypt.setAuthTag(payload.subarray(-16));
    const plain = Buffer.concat([decrypt.update(payload.subarray(16+size,-16)),decrypt.final()]);
    check(hash(plain) === target.sha256 && target.sha256 === manifest.sha256 && plain.length === manifest.size, 'PLAINTEXT_INTEGRITY');
    check(Number.isSafeInteger(manifest.created_at) && manifest.created_at > 0 && manifest.created_at <= Math.ceil(start / 1000), 'SNAPSHOT_TIME');
    report.snapshot_at = new Date(manifest.created_at*1000).toISOString();
    report.archive_age_seconds = Math.max(0, Math.floor(start/1000) - manifest.created_at);
    const out = await open(file, 'wx', 0o600);
    try { await out.writeFile(plain); await out.sync(); } finally { await out.close(); }
    const dir = await open('/recovery','r');
    try { await dir.sync(); } finally { await dir.close(); }
  }
  check(hash(await readFile(file)) === target.sha256, 'ON_DISK_DIGEST');
  report.rows = verifyDatabase(file, id, schema.tables);
  report.elapsed_ms = Date.now() - start;
  report.completed_at = new Date().toISOString();
  console.log(JSON.stringify({ event:'xdplay.native_drill.' + env.DRILL_PHASE, ...report }));
}
run().catch(error => {
  // Infrastructure errors may include object paths or connection details. Return a bounded code.
  const safe = /^[A-Z_]{3,60}$/.test(error.message) ? error.message : error.httpStatus ? 'S3_HTTP_' + Number(error.httpStatus) : error.code === 'ERR_OSSL_BAD_DECRYPT' ? 'DECRYPT_FAILED' : 'DRILL_ERROR';
  console.log(JSON.stringify({event:'xdplay.native_drill.failed',code:safe}));
  process.exitCode = 1;
});
