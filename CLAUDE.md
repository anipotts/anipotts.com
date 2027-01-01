# anipotts-com agent guide

`AGENTS.md` is a symlink to this file. Codex and Claude use the same project
contract.

## ownership

This repo owns:

- `anipotts.com`: public Astro site in `apps/www`
- `admin.anipotts.com`: target Astro admin app in `apps/admin`
- archived labs reference material in `docs/archive/labs`
- shared code in `packages/*`

Agents should move this repo forward. Do the work, verify it, commit it, push
it, open or update the PR, and merge when its checks pass.

## automation

Four workflows run everything:

- `ci.yml`: every pull request, draft or ready, gets every check. It also merges
  Dependabot's patch and minor updates. Majors and action updates wait for Ani.
- `update.yml`: brings `main` into every pull request that has auto-merge on, so
  each one merges as soon as it passes against current `main`.
- `preview.yml`: a public link to each pull request's site, with test content,
  its own Worker, database and token.
- `deploy.yml`: ships the site and admin together. Ani approves it, except for
  page and component changes while `AUTO_RELEASE` is on. See
  [releases](docs/release-architecture.md).

Do not add a fifth without a reason these four cannot cover. Do not call
Anthropic, Claude Code or any paid model API from a workflow; Ani turned those
off on 2026-06-27 to stop the spend. Keep production secrets in the one
Production job, workflow tokens read-only and actions pinned to a full commit.
`workflow-policy.test.mjs` enforces these.

## current standing authority

Follow the current global Working with Ani agreement and native session controls.
Current explicit task authority supersedes older dated project guidance. Routine
in-scope edits, checks, commits and agent-branch pushes are authorized. Keep
incomplete work in draft PRs, which run the same checks as ready ones.

Before merging or enabling auto-merge, re-read live default-branch protection.
Pull requests are required. Required checks must pass on the exact current head,
with strict checking where supported, no bypass, and force-push and deletion
blocked. Missing protection stops integration; chat approval does not replace it.
Changing branch protection requires its own approval. Follow native approval
controls and the target's current release gates.

### shared runtime budget

Follow [the shared runtime policy](docs/shared-runtime-policy.md) for isolated
parallel editing, persistent previews and ownership of expensive verification.
The default host budget is two owner previews, one temporary worker preview and
one heavy verification job at a time. Record exceptions and cleanup ownership.
Only the active integration owner runs `pnpm review` in the canonical checkout.

### integration ownership

Codex and Claude Code are co-equal agents. Assign one active integration owner for
each shared lane and record the owner and current head in the task or handoff.
The owner reviews the exact head, resolves required review threads and turns on
auto-merge when the PR is ready. PRs do not wait for each other. Confirm that the
owner is active; if ownership changes, make the handoff explicit and preserve other agents' work.

Ordinary production releases are authorized after the required checks pass on the
exact release tree. Record the merge SHA, deploy run and route proof. Authentication, secrets, account/access changes, destructive
data or schema changes, and outbound sends retain their native approval boundary.
Cloudflare Access and the exact-owner assertion remain the admin sign-in boundary.
Additive migrations require inspection, the correct target and rollback, and the
existing release controls.

The admin house style has no divider lines: no `hasDividers`, `<hr>`, or
decorative block borders.

### releases

Every deployable change goes through a same-repository pull request, and the same
gates apply to the site, admin and docs. A merge starts one release that ships
both apps. Ani approves it unless the release rule lets it through. Docs, tests and agent setup do not start one.

The legacy Solid admin is retired from this repository. Rollback uses the
previous verified Astro admin deployment. Production legacy resources and data
are not deleted as part of source cleanup.

## retired passkey sequence

Admin once planned app-native passkeys behind Cloudflare Access. That code was
removed on 2026-09-22 and is recoverable from the
`archive/admin-retired-auth-2026-09-22` tag. Access plus the exact-owner check
is the only sign-in; do not remove Access.

## hard stops

These still need exact current authority for the exact action:

- force-push, history rewrite, hook bypass, or destructive cleanup
- printing secrets or private payloads
- editing `.env*`, secret values, account credentials, payment, filing, or
  legal/contract surfaces
- source or personal deletes
- health-data mutation or `/Users/ojas` mutation
- legacy admin, worker, newsletter-send, ingest, approval-bridge, outbound
  message, publish-write, live-control, root, launchd, endpoint, or production
  collector changes outside an approved lane

If work mixes a safe lane and a hard stop, split it. Ship the safe lane and
leave the hard stop explicit.

## verification

Follow the [verify skill](.claude/skills/verify/SKILL.md) before calling a change
done. It says which checks and visual proof each kind of change needs. Codex and
Claude use the same file.

Use the narrowest command that could expose a wrong result in the changed behavior.
Keep verification proportional to the change. Stop when the requested outcome is
demonstrated; expand or repeat checks only for new changes, failures or unresolved
concerns. Instruction and tooling changes need representative non-mutating tasks
and focused tests, not a browser matrix.

```bash
pnpm turbo test --filter=@anipotts/admin   # one package, or build, lint, typecheck
pnpm check:repo                            # workflows, scripts, content, migrations
pnpm validate                              # everything CI runs except the browser
```

Run the narrow ones while you work and let CI run the rest.

### website visual review

Review the changed behavior and its nearby effects: rendered layout, typography,
motion, accessibility and responsive states that the diff can affect. Use an
isolated task-owned preview for automation. When Ani is using or reviewing a
visible browser, keep his tab and viewport under his control; run automated
resizing and navigation in a separate test surface.

For urgent polish, fix the requested defect first and use a focused visual check.
Broaden the audit only when the task asks for it or evidence exposes a related
problem. An unrelated design preference does not expand the task. Report any
unexercised acceptance cases and keep saved, accepted, checked and deployed states
distinct.

## local development

Use Node `24.19.0` and start only the surface under review:

```bash
pnpm dev:www
pnpm dev:admin
pnpm dev:all
pnpm dev:status
pnpm dev:stop
```

Dev servers bind `127.0.0.1` on a stable per-worktree port pair from 4400 to
4999; `pnpm dev:status` prints the URLs. `dev:www` does not start Admin or its
fallback.
See `docs/local-development.md`.

The runtime budget is enforced: a second worker preview is refused, idle worker
previews stop after 30 minutes, and `pnpm validate` and e2e suites take turns.
See "enforced runtime budget" in that doc for the overrides.

The canonical local review URL is `http://localhost:4311/`.

Start or reuse the durable preview with:

```bash
pnpm admin:preview:ensure
```

Check it with `pnpm admin:preview:status`. Stop it only when Ani explicitly
ends the feedback loop, using `pnpm admin:preview:stop`. Do not start an ad hoc
Astro process on a different port for admin review, and do not stop the managed
preview merely because an individual Codex task is ending.

The manager records only local process metadata and logs under ignored
`.local/admin-preview/`. It refuses to stop an unrecognized process or replace
an unrelated listener on port 4311.

After a release, record the PR, merge SHA, deploy run and route proof.

## product direction

Start with [product](docs/PRODUCT.md), [design](docs/DESIGN.md) and
[security](docs/SECURITY.md) for the principles behind a decision.

Follow the approved [Quiet Precision delivery contract](docs/design/admin-workspace/quiet-precision-delivery.md).
Content is the only editorial workspace, and production admin is the normal
authoring environment. Support articles and projects, existing page copy, shared
navigation/footer text, SEO and media. Layouts and executable behavior stay in code.
For coding-agent draft editing and reviewed publication, follow
[the owner editorial workflow](docs/agent-editorial-workflow.md). `pnpm editorial --help`
describes the native client. Use the existing human Access session; software release
authority does not authorize publishing prose. Preserve unrelated metadata and
source, retain retry identities, and distinguish private save from live publication.

Use shared `voice` for writing and `studio` for video work. Record content ideas
and engagement opportunities in `~/Brand/content/ideas.md`; discovery stays
read-only. Website drafts use `pnpm editorial` and the owner editorial workflow
above. Sending and publication keep their existing approval requirements.

Public content defaults, normalizers, validators, settings, and homepage summary
helpers live in `@anipotts/content/public`. Canonical frontmatter schemas are
shared by Admin, www and generation. www serves only published records from
`anipotts-content` (`CONTENT_RUNTIME="cms"`), and Admin publishes and unpublishes
directly. Private drafts and their images are in `anipotts-drafts` and
`anipotts-drafts-media`, which only Admin binds. `content/public` holds sample records for tests, previews and new local
databases. No app reads it, so editing it never changes the live site. The Git renderer and the legacy GitHub publisher were removed
on 2026-09-22. Recovery is D1 Time Travel plus the nightly
`anipotts-content` export on ap-mini, which System owns.

Observability provides read-only service, job and host status, activity and
alerts from System's ops reader on ap-mini (scope `ops:read`). Data provides
authorized read-only records and sources from the Personal Context reader, with
provenance and session-bound presentation. Neither workspace publishes content
or persists a new cloud replica of personal records.

See `docs/platform-architecture.md` for the current inventory and cleanup map.

For storage, publishing, cache, media or recovery changes, use the [data design examples and tests](docs/data-design.md).

## style

Public copy should sound like Ani: direct, specific, terse, and grounded in real
work. Avoid generic startup copy, guru tone, unsupported hype, rhetorical
questions, fake vulnerability, and exactly-three-item cadence.

Public copy states the claim directly. Avoid litotes, negative definitions,
reversal frames, and staccato negation. Exact quotations, safety instructions,
and literal technical constraints keep their necessary wording and context.
`pnpm test:public-copy` enforces the evergreen public surfaces.

No em dashes in human-facing copy. Never use `git add .` or `git add -A`.

## admin interface

- Use `@phosphor-icons/react` as the only generic icon source in `apps/admin`.
  Default to regular weight and use icons only when they improve recognition.
- Provider identity uses localized approved source marks or explicit text
  labels. Generic icons do not stand in for provider brands or encode state.
- Every icon-only control needs a tooltip, an accessible label, visible focus,
  and a target of at least 36px on desktop or 44px on mobile.
- Do not use emoji, hand-drawn provider marks, or scattered inline SVGs in the
  admin interface.
