# XDPLAY Independent Provider Core v1

A real, operator-neutral sandbox control plane for UNO LUCK, MAHJONG WILD and SKYGATE 5000. The approved six-page dashboard design is retained. Runtime statistics come from the provider database, not hard-coded sample records.

## Boundaries
- Isolated provider engine services preserve original public services and immutable game math.
- Server-authoritative native engines persist outcomes before reserve/settlement requests.
- Virtual, non-purchasable and non-redeemable sandbox credits only. No real-money enablement, deposits or withdrawals.
- Master controls include game registry, actual engine health, Test Play, maintenance, scoped operator onboarding/key rotation, sessions, rounds, immutable journal, reconciliation and API downloads.
- The existing game Studios remain separate. Master-panel visual/math release editing and promotion are not implemented in this release. Do not imply otherwise.
- SQLite WAL/FULL is a deliberate first-release single-replica design. Migrate the transactional store and distributed locking before horizontal scaling. A PostgreSQL cluster is not provisioned by this release.

## Required runtime configuration
- Node.js 24+
- PANEL_ADMIN_PASSWORD, PANEL_AUDITOR_PASSWORD: existing server-side access passwords, 16+ characters.
- PANEL_SESSION_SECRET: persistent encryption root (32+ characters). Keep a recoverable copy in a secret manager. Changing it without key migration makes stored operator secrets unreadable.
- CORE_DB_PATH=/data/provider.sqlite, with an attached Railway /data volume. Production refuses unmounted storage.
- CORE_ENVIRONMENT=sandbox and CORE_DEPLOYMENT_ID: a stable, nonsecret deployment identifier. The live provider uses its Railway service ID. The database permanently retains this identity; an explicit mismatch or a request to relabel it as preproduction/production fails before business writes. Resolved database paths must remain inside the mounted volume, including symlinks. This does not certify physical environment isolation or change the sandbox v1 signing protocol.
- CORE_PUBLIC_ORIGIN: panel's HTTPS origin.
- UNO_PROVIDER_ORIGIN, MAHJONG_PROVIDER_ORIGIN, SKYGATE_PROVIDER_ORIGIN: dedicated native engine HTTPS origins.
- CORE_ENGINE_KEYS_JSON: array of three objects with id, canonical game ID and independently generated secret. Never expose in browser or repository.
- CORE_ACCEPTANCE_RUN (optional): a new non-secret identifier runs six actual native rounds across two isolated internal operators, records the result, and never repeats the same identifier.

## Operator API
Download the exact OpenAPI v3.1 schema, HTML developer guide and Node signing example from API Developer. Request credentials are displayed once when creating/rotating an operator key. Operator accounts are distinguished from administrator panel sessions.

HMAC headers: X-SoftTech-Key, X-SoftTech-Timestamp, X-SoftTech-Nonce, X-SoftTech-Signature. Sign exact bytes of the body, method, path and query using the documented softtech.v1 format. Five-minute timestamp window and persistent replay-nonce rejection. Use a fresh nonce for every HTTP retry and preserve the Idempotency-Key and business body.

Implemented endpoints: /v1/games, /v1/game-launches, /v1/sessions, /v1/sessions/{id}, /v1/sessions/{id}/revoke, /v1/rounds/{id}, /v1/transactions, /v1/reconciliation, /v1/openapi.json.

## Wallets
Sandbox wallet grants configured free virtual opening credits once per operator/player/currency. Seamless sandbox mode calls a conforming external operator wallet base plus /balance, /debit, /credit, /status and /reversal. Callback requests are signed with a separate per-operator secret. Responses must match transaction ID, amount, currency and scale.

All transaction amounts use canonical integer strings. No cross-currency totals. Callback HTTPS hosts are DNS-resolved, validated against private/internal ranges, then pinned to prevent DNS rebinding. Redirects are forbidden. A timeout means an unknown result, never an automatic refund. Recovery queries transaction status before retrying the same transaction. Reversal and payout intents are mutually exclusive.

## Internal engine contract
Existing native adapters use the server-only /api/v4/agency-game/{redeem,status,reserve,settle,void} compatibility surface. The path naming is retained for adapter stability, not an operator dependency. Keys are independently scoped to one game and are not interchangeable with operator API credentials. All requests go to XDPLAY Core; no other operator platform is required or changed.

## Durability and operations
- One core instance and one instance per native engine; each has its own persistent volume.
- Keep services awake while pending rounds/recovery work exist. This deployment disables app sleep for provider runtimes.
- Ledger and audit rows are immutable; no reset/erase endpoint.
- Maintenance and operator disable block new admission while allowing already accepted rounds to settle.
- Health endpoints alone do not prove integration. The panel distinguishes health timestamps from verified signed engine calls. Acceptance additionally proves real settled rounds and journal matches.
- Encrypted offsite snapshots include upload, remote readback, authenticated decryption and isolated SQLite integrity verification. Configure OFFSITE_BACKUP_ENABLED, BACKUP_PASSPHRASE, BACKUP_S3_ENDPOINT/BUCKET/REGION/ACCESS_KEY_ID/SECRET_ACCESS_KEY/URL_STYLE and BACKUP_VERIFY_REMOTE=true. Keep encryption roots independently recoverable.
- The default backup cadence is 24 hours, with the initial attempt 30 seconds after startup. Failed attempts retry after five minutes without overlapping runs; OFFSITE_BACKUP_RETRY_SECONDS accepts 60–3600 seconds.
- GET /health verifies the running database. GET /health/backup separately returns 200 only for fresh remote-restore proof from the current source commit, otherwise 503. Its response contains no bucket credentials, object keys or raw error details. Release Control uses the same check. A cached proof is not a fresh S3 probe, and a verified database snapshot is not a full service or lost-volume recovery rehearsal.
- Restore into a new path, retain the original deployment identity and master secret, and verify journal reconciliation before a recovery cutover. Never delete or edit identity to repurpose a sandbox database.
- Browser test viewport emulation is not a physical iPhone Safari test.

## Tests
`npm test` runs isolated signing, replay, tenant isolation, launch retry, timeout recovery, currency precision, idempotency, immutable journal, maintenance, API auth and CSRF tests.
`python test/browser.py` runs Chromium control-panel checks against the real local core.
`test/acceptance.mjs` runs opt-in real-engine acceptance after deployment, using only internal sandbox operators and virtual credits; no RNG overrides or fabricated rounds.


## Production release evidence in the staff console

Release Control displays signed wallet and native recovery results for the production candidate.
Mount the review material read-only and configure the following Core values through the deployment system.

| Configuration | Contents |
| --- | --- |
| `XDPLAY_RELEASE_EVIDENCE_DIR` | Directory containing `bundle.json` and the evidence files referenced by its attestations |
| `XDPLAY_REVIEWER_REGISTRY_FILE` | Independently maintained trusted reviewer registry outside the evidence directory |
| `XDPLAY_RELEASE_TARGET_FILE` | Deployment-controlled production identity and five pinned source commits outside the evidence directory |
| `XDPLAY_CERTIFICATION_OPERATOR_ID` | Optional operator ID for the legacy single-wallet status field |

The target must match the running Core identity and build. The verifier checks the existing signed-bundle contract in `qualification/README.md`. For the native-volume indicator, the signed `restore_drill` payload must identify its classification as `native_volume_restore` and supply `recovered_engine_commits` for UNO, Mahjong and Skygate under the keys `uno`, `mahjong` and `skygate`. These commits must match the candidate. Attach the actual isolated restore and journal verification reports. The three corresponding engine backup attestations must also pass.

An Owner reviews the legal record in Release Control, enters its record ID, and confirms the decision with a current TOTP-authenticated session. The receipt binds the Owner, production Core deployment and source revision. An Owner can withdraw the decision. A new Core revision or a changed signing Owner authorization invalidates the prior approval. The signed hard-copy verification and technical evidence are bound to the independent final release signoffs. These controls record readiness only. Financial activation remains locked in this version.

### Owner verification of a signed paper record

In production, the Owner selects **Verify signed hard copy** in Release Control, enters the archive record ID and personally confirms inspection of the signature. The original stays in the company archive. For a new revision the Owner also confirms the legal release decision. Existing approved references can be verified directly. Fresh staff MFA is required. The audit receipt binds the approval, reference, Owner, inspection time and exact Core revision. Withdrawal, staff revocation or a changed release invalidates the applicable receipt.

The running Core obtains the legal receipt from its own audit database. Uploading legal materials or an Owner public key is unnecessary for this gate. Technical attestations still use the trusted reviewer registry. Final release signatures bind the canonical object containing `attestations` and the server-sourced `owner_legal_receipt`. **Check technical evidence** shows its SHA-256 digest. Each signing party can cross-check the receipt through the authenticated release status.

### Provider and operator review

The provider review covers the reference wallet protocol, native recovery for the three pinned engine revisions, the remaining provider checks and the Owner receipt. Each external wallet conformance receipt names its own operator. Staff can review multiple operator wallets on the same deployment. The operator panel matches the signed `wallet_profile_sha256` to the SHA-256 of canonical JSON with `operator_id`, `environment`, `callback_url`, `currency`, `scale` and `protocol_version` from the registered wallet. A receipt containing only an operator ID remains readable by the legacy status field. A change to an operator callback or wallet configuration requires a new conformance review before onboarding.

For the provider review, the requester and approver sign `provider_go_live_request` and `provider_go_live_approve` respectively in `bundle.provider_release_approvals`. Each payload uses the existing release ID, evidence digest and requester-binding rules. The provider digest is the SHA-256 of the canonical JSON object with `scope` set to `xdplay.provider.release.v1`, the full `target`, the ordered `attestations` excluding `wallet_external_operator`, and the exact server-sourced `owner_legal_receipt`. Check technical evidence displays the digest. The combined release contract still uses `bundle.release_approvals`. Both reports inform release review. Runtime activation is a separate control.
