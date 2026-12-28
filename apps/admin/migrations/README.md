# admin migrations

- `content-publication/`: `anipotts-content`, the published store both Workers
  bind. Releases apply these from `manifest.json`. Applied files are hash-pinned,
  so their comments never change.
  - `0004` and `0005` created draft tables there. `0006` drops them, now that
    drafts live in `anipotts-drafts`.
  - Releases never apply a record whose risk is `approval`. Apply it by hand with
    its ledger row once Ani approves it, then add the date as `applied` in the
    manifest. A release stops if production's ledger does not have it.
- `drafts/`: `anipotts-drafts`, the private store only admin binds. Releases do
  not apply these. A new file is applied by hand, with its ledger row, before the
  release that needs it.
- `held/`: SQL that must not be applied.
