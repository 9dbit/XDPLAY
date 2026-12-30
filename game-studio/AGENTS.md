# Universal Studio visual workflow

Owner instruction, 30 December 2026: all ChatGPT visual revisions and new-game visual authoring must use the Universal Studio editor and Publish Visual workflow.

- Preserve existing published presentation unless the user explicitly requests a design change.
- Save visual drafts, validate the visual-only schema, then publish a version through the authenticated Studio API. Never modify production game CSS/assets directly as an editing shortcut.
- Logic, economy, RNG, bet, payout, balances, authentication, wallet and release approvals are outside visual packages. Never include executable code or arbitrary CSS/selectors in a visual package.
- A new game must register its native visual adapter and establish a no-op baseline before visual publication. Unknown games and unknown properties are rejected.
- Renderer capability upgrades require code tests and deployment. Routine supported visual edits do not deploy engines or change wallet approval identities.
- Keep staff roles and permissions unchanged. Use existing operations:write authority; no public writes or embedded credentials.
- Publishing uses optimistic revision checks. Read the active version after an uncertain write before retrying. Rollback publishes an existing visual version or restores the native baseline.
