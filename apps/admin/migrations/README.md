# admin migrations

- `content-publication/`: `anipotts-content`, the published store both Workers
  bind. Releases apply these from `manifest.json`. Applied files are hash-pinned,
  so their comments never change.
  - `0004` and `0005` created draft tables there. They hold the copy left by the
    move to `anipotts-drafts`. No code reads or writes them. Ani approved
    deleting them on 2026-12-28.
- `drafts/`: `anipotts-drafts`, the private store only admin binds. Releases do
  not apply these. A new file is applied by hand, with its ledger row, before the
  release that needs it.
- `held/`: SQL that must not be applied.
