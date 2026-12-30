# Studio audio import and effects

The following non-musical effects are bundled for game-project authoring and audition in Universal Studio. The library does not replace any existing track, publish a live audio channel, or alter game artwork. Users select an effect, save the project/audio checkpoint, and publish separately.

| File | Effect / creator | Source |
| --- | --- | --- |
| ui-button-click-147358.mp3 | UI Button Click / Universfield | https://pixabay.com/id/sound-effects/film-efek-khusus-ui-button-click-147358/ |
| whoosh-379079.mp3 | Whoosh Short Realistic / Virtual_Vibes | https://pixabay.com/sound-effects/film-special-effects-whoosh-short-realistic-379079/ |
| coin-drop-39914.mp3 | Coin Drop / Rickmk2 (Freesound) | https://pixabay.com/sound-effects/film-special-effects-coin-drop-39914/ |

Retrieved 30 December 2026 from each effect's audio resource. Source pages identify the Pixabay Content License: https://pixabay.com/service/license-summary/ . Keep provenance with these files. The effects are an integrated authoring aid, not a standalone stock-content product. No third-party music was added.

Import verifies the file signature and decodes it before committing. MP3, WAV, OGG and WebM supported subject to browser codec support; 6 MiB/file, 32 tracks, 11 MiB bundle. Replacement resets trims/playback; invalid replacements retain the old audio. Existing Atlantis source is derived from project state so undo/restore also restore its audio.

Validation: `node --test tests/audio-import.test.mjs`, `npm run build`, then `CHROME_PATH=<chromium> npx playwright test tests/audio-import.spec.mjs`. The browser suite covers five native workspaces, the existing Atlantis editor and all three bundled effects. It does not publish test audio or exercise game rounds.
