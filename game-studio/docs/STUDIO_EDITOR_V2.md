# Universal Studio editor v2

All five native game bundles use the same editor and the same validated presentation schema. The native baseline is an empty override: deploying the editor or adapter does not publish a design.

## File workflow

Open Project lists native bundles, this browser's saved files, and server files after connecting the existing XDPLAY staff session. Choose file imports a `.xdstudio` or JSON project bundle. Imported labels never establish published status; the engine's active revision and digest do.

Save validates the file and writes an immutable local checkpoint. With the existing XDPLAY session connected, it also writes a server checkpoint. Export Bundle includes the project and its local checkpoints for portability. IndexedDB is browser-local; export or server-save important work before clearing browser data.

Publish is available after Save. The confirmation publishes only the visual/animation document through the existing `operations:write` permission, fresh-session requirement and CSRF protection. Project and active-revision checks prevent conflicting writes. Roles are unchanged. A timeout requires refreshing the active state before retrying.

Checkpoints shows only this file's history. Restore loads a draft; it never silently changes the active engine. Save and Publish activate a chosen rollback.

## Editing

The default layers/properties widths are 309/333 px, 30% wider than 238/256 px; dividers support pointer dragging and arrow keys. Smaller screens stack panels. Tabs and preview/device/grid/zoom controls share one horizontal toolbar.

Right-click a layer or selection to copy, duplicate, paste or remove. Native-layer removal hides its presentation while retaining its game binding. Added layers are decorative and never gain game handlers. Corner handles resize; Shift preserves the aspect ratio. Text supports an allowlisted system-font selector, font size, weight and color. Image uploads are bounded PNG/JPEG/WebP rasters. Undo/redo is per open editor session.

Preview is an isolated native presentation snapshot with game scripts, media, forms and network APIs disabled. It cannot play rounds or touch a wallet. Live game pages load an immutable visual snapshot on their next opening, never halfway through a round.

## Workspace scope

- Visual Editor: registered native selectors plus text/image/shape layers; published through visual-v2.
- Animation Studio: bounded declarative keyframes, duration/delay/easing/iterations and timeline preview; included in visual publication and respects reduced motion.
- Audio Studio: uploaded tracks, playback, trim, volume, mute, solo, loop and speed; saved inside the project bundle. Not included in Publish Design; no remote music is fetched.
- Economy Lab: editable planning parameters, bounds validation, arithmetic summary and JSON export. Does not change certified math, game outcomes or wallet configuration.
- Brand & Share: editable branding, preview and metadata export. Workspace only; does not overwrite the live catalog.

Future game creation registers a native adapter, baseline and supported visual elements first. ChatGPT visual edits use this editor/file/Publish workflow rather than patching live game CSS or assets.

## Validation

`node --test tests/project-model.test.mjs`; `npm run build`.
Browser scenarios: `STUDIO_TEST_URL=<studio origin> npx playwright test tests/editor.spec.mjs`. Supply `CHROME_PATH` only for a valid installed Chromium executable. Production checks must not publish a test design or run a SPIN.
