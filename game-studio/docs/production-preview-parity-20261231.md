# Existing Studio production presentation alignment

The prior NativeCanvas stripped scripts from old HTML before the games created their presentation DOM. Skygate therefore lost its restored gold skin, while UNO, Mahjong and Legend could lose generated board/card layers. Atlantis used a separate React canvas that did not build the native split wallet shells and three speed controls.

The default preview now uses the current native HTML and the presentation-only portions of each production renderer. Native game bootstrap, API clients, account state, outcomes, audio playback and wallet calls are excluded. The iframe retains `script-src 'none'`, `connect-src 'none'` and its script-free sandbox. Preview credits and symbols are examples, never a user balance or a game outcome.

| Game | Native presentation |
| --- | --- |
| UNO LUCK | Nine LED card positions and three card slots |
| Mahjong Wild | Fullframe viewport layout, five populated reels |
| Skygate 5000 | Restored Olympus gold project and original asset overrides |
| Empire of Atlantis | Bundled Atlantis v5, refined frame, split credit/bet shells, three speed controls |
| Legend Ball X1000 | Native unified v12 project, PNG/WebP layers and six reels |

Atlantis remains in its existing editor with the existing layers, inspector, file toolbar, audio, animation, economy and brand workspaces. Production preview is the default. Animation / legacy canvas preserves the earlier cinematic and demonstration workspace. Local and server drafts are not reset or migrated. Existing server Save, Publish and rollback APIs are unchanged; this deployment does not invoke any of them.

`src/production-preview/manifest.json` records source hashes, capture date and observed public visual revision. A copy is served at `/production-preview-manifest.json` for deployment checks. This is a versioned presentation import, not automatic publication of live art. When a game renderer changes, refresh the reviewed source files with `python scripts/refresh-production-preview.py <source_directory>`, inspect the diff, update the source/revision evidence, run `npm run test:unit` and build/deploy Studio. Never refresh by executing a game's wallet/bootstrap script in the editor.

Validation before deployment: 26 unit/DOM tests pass, including all five native presentation structures, no-op legacy compilation, isolated presentation deltas, imports, checkpoints and keyboard nudge. Browser/deployment verification is recorded separately; DOM tests alone do not prove visual parity.

No production game repository, service, design revision, staff role, wallet data or game economy was modified.
