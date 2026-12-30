# Existing Universal Studio

The canonical editor remains https://studio.xd-play.com/?game=empire-of-atlantis.

## Project workflow

Use Open Project or the Game project selector for UNO LUCK, MAHJONG WILD, SKYGATE 5000, EMPIRE OF ATLANTIS, or LEGEND BALL X1000. Each game uses the existing Studio header and section tabs. Game-specific adapters are internal implementation details, not a separate application.

Choose file accepts existing v1 and current v2 project bundles. Local Save creates a checkpoint. Opening a different project preserves the current draft. Restore checkpoint loads the selected version into the draft.

Save server uses the existing XDPLAY staff connection. Publish activates a saved checkpoint only after the server verifies the current permissions and revision. Restoring a server checkpoint does not automatically publish it. Audio and Brand have independent Save and Publish controls.

The original Atlantis scene, animation workbench, native asset mappings, audio slots, brand export and economy planning fields are retained. Uploaded audio is separate from native game sounds. Importing a file or opening a project does not publish it.

## Controls

- Arrow keys move a selected asset by one pixel; Shift moves by ten pixels and holding accelerates movement.
- Corner handles resize selections.
- Context actions support copy, duplicate and remove.
- Font, font size, transforms and resizable sidebars remain available.
- Audio supports volume, trim, speed, loop, mute, solo, play, pause and stop.

## Validation boundaries

Focused format, adapter, movement and audio-decoding tests and the production build passed. Deployed browser checks passed bundled effect import/playback, local Save and Restore for Mahjong, Skygate and Legend Ball. UNO and Atlantis browser checks were inconclusive.

Bundled effect import does not prove operating-system file chooser import. A fresh authenticated check of server Save, Publish and server rollback remains outstanding after consolidation. Do not treat disabled authenticated controls as successful publication.

No game presentation is automatically published by an editor deployment.
