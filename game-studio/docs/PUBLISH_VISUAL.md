# Publish Visual

Open Universal Studio with `?workspace=publish-visual`. Select one of the five native games, connect the existing XDPLAY staff session, and load the published version before editing. Choose a registered native element and all/mobile/desktop properties. Empty values inherit the original renderer. Raster PNG/JPEG/WebP backgrounds are persisted inside versioned documents, not ephemeral browser blob URLs.

Validate & save draft does not activate it. Publish Visual atomically changes only the visual active pointer, with a revision conflict check and audit record. Existing game pages retain the version they loaded; subsequent openings read the new version. Restore native baseline publishes no CSS overrides. Stored history supports rollback.

Current v1 controls: color, background color/image, border color/radius, font size, opacity, translate, scale, width and height for registered elements. Arbitrary scripts, HTML, CSS, selectors, audio and economy fields are rejected. Structural redesign and additional renderer capabilities require a separately tested adapter extension before use in the editor. The legacy editor remains a local draft workspace and cannot publish its economy tab through this route.

The Core stores visual revisions under `visual.*` metadata keys. The renderer only reads `/visual/<game>`; no wallet mutation endpoint is involved. Publish requires existing named staff `operations:write`, MFA and CSRF validation via the XDPLAY console session bridge. Public reads expose only the active compiled CSS; draft/history reads require staff authorization.

Native migration adds one deferred presentation script to each game document. It is a no-op with the initial empty baseline. It does not change existing assets, native scripts, backend logic or economy. Compatibility mappings are restricted to these exact reviewed source commits and preserve the original financial release scope; later unknown engine revisions are not implicitly admitted.
