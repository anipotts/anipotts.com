# Platform architecture

Updated: 2026-09-28. Release completion evidence lives in [the site release review](https://github.com/anipotts/anipotts.com/blob/e26528c496064c2ff926d5ad2cdcc2ce4b145e17/docs/site-release-review-2026-09-07.md).

## Active surfaces

| Surface            | Source       | Role                                                                     |
| ------------------ | ------------ | ------------------------------------------------------------------------ |
| anipotts.com       | `apps/www`   | Public Astro pages served from the `anipotts-content` D1 store           |
| admin.anipotts.com | `apps/admin` | Astro admin behind Cloudflare Access, editor, previews, operations state |

The state worker behind `api.anipotts.com`, the brand email ingest worker, the weekly email worker and the newsletter worker left this repo on 2026-12-25 because nothing used them. All four were deleted from Cloudflare on 2026-12-26; see [worker inventory](worker-inventory.md). The newsletter never sent an issue. The source of the first three is at `e26528c4`, and the newsletter's is at `bd483d1d`.

The legacy Solid app's source and deploy target are removed from this repo. Historical source is recoverable through Git at the parent of `26a6b98c`. Its production worker is gone too: the `legacy-admin-solid.anipotts.com` domain was removed on 2026-09-23 and the `anipotts-admin-solid` worker was deleted on 2026-09-24 (ledger A-36.7). Active Astro route and authentication tests remain independent of retirement.

## Public content ownership

- `anipotts-content` (D1) and `anipotts-content-media` (R2): every published page, project, article and image
- `anipotts-drafts` (D1) and `anipotts-drafts-media` (R2): private drafts, their history and draft images. Only admin binds them, and CI checks that
- the unlisted resume: `resume/draft.json` in the drafts bucket and, only while it is live, `resume/live.json` in the content bucket. Its words are never in this repository or a pull request preview, no menu, feed, sitemap or search lists it, and taking it down erases the live copy. Admin's `/content/resume`, found by search, is where it is written
- `content/public`: sample records for tests, pull request previews and new local databases
- `packages/content/src/public/site.ts`: site identity, origin, contact, navigation and social links
- `packages/content/src/public/schema.ts`: canonical project/writing frontmatter validation shared by Admin, www and generation
- `packages/content/src/public/providers.ts`: approved workflow artwork
- `packages/content/src/public/visibility.ts`: public inclusion rules

One generated projection remains: typed defaults for shared normalizers and checks. Generation is one-way from canonical sources and drift-checked. The admin review JSON, unused validation JSON, future database seed, and reverse-bootstrap mode are removed.

Public pages serve published records from the `anipotts-content` D1 store. `CONTENT_RUNTIME` must be exactly `cms`; any other value is a no-store 503 on every content route, and neither app bundles or reads Git content. The Admin editor starts from the published record, or from an empty one for something new; see [direct CMS publication](design/admin-workspace/direct-cms-publication.md). Stored identifiers such as `making` and `project:<slug>` survive only at compatibility boundaries. They do not create another published dataset. Historical migrations and production data are unchanged.

`/work` owns the public work index and details. Permanent old-URL redirects remain in the public middleware. Hidden projects and unpublished writing return 404 at detail URLs. Feeds, sitemap and release smoke consume the same public content inclusion decisions.

## Shared code

| Package                     | Responsibility                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------ |
| `packages/content`          | Public contracts/settings, editorial source and publication contracts                            |
| `packages/site`             | Public page components, styles and published-content readers that www renders and admin previews |
| `packages/types`            | Shared app and operational contracts                                                             |
| `packages/brand`            | Marks, fonts, shared tokens and typography                                                       |
| `packages/runtime-contract` | Shared runtime binding contract evaluator for www, admin and Workers                             |

The old database-first public readers, fallback datasets, Solid-only services and unused package exports are removed. Astro admin reads its own contracts. Migrations are hand-written SQL in `apps/admin/migrations/content-publication`.

No app here binds `anipotts-db` any more. Its migrations left this repo with the newsletter worker; their last source is at `bd483d1d`. The database was deleted on 2026-12-26, after a final export that System keeps.

Records, Sources and Wiki use the private reader. Wiki at `/wiki` uses the existing `data:read` session when `PRIVATE_READER_KNOWLEDGE_ENABLED` is on. It reads encyclopedia articles that System compiles on mini, and `ent-` pages from Personal Context records. The browser holds the articles in memory only. A private session has no lock and no idle limit: one that ran out while the page was away opens again on return, through the Access gate each time (`src/lib/private-session-store.ts`). Signing in is what protects private content, so private articles, sections and events simply show. They arrive with a tier label, and "Hide private" leaves them out while the screen is shared. It covers private records in Records and the overview the same way. That switch (`src/lib/hide-private.ts`) sits in the sidebar footer and in search, is off by default, belongs to the whole admin, and keeps only its own on or off state in the browser. While the reader serves no articles, `/wiki` shows the record page directory. Sources, Observability and the overview also use the ops snapshot behind `PRIVATE_READER_OPS_ENABLED`. Health at `/data/health` is a service panel. `PanelView` draws the `panel_v1` document that a service publishes and System relays, under a `panel:read` credential behind `PRIVATE_READER_PANELS_ENABLED`. The service names its metrics, units and labels, and this site lists none of them. To show another service, register it with System's reader, then give it a route and one `PanelView` entry in `components/shell/data-views.tsx`. Source configuration is not proof of current provider settings or real-source acceptance.

### Changing a private reader contract

Admin and the private reader deploy separately, so each must work with the other's previous version. Admin's panel, Knowledge and Wiki parsers drop a field they do not know and log its name, never its value. They still refuse a reply with a missing required field, a wrong type, a value out of range or too much data.

- **Add a field:** add it as optional, deploy both sides, then make it required.
- **Remove a field:** make it optional in admin and stop using it, deploy admin, then remove it from the reader.
- **Anything incompatible needs a new contract version** (the reply's `schema`). That covers a new type or meaning, a new value for a field with a fixed list, and a field older clients must obey, such as one that marks content private. An older admin would ignore that last one.

## Authentication and production boundaries

Cloudflare Access and the signed application assertion for exactly
`hello@anipotts.com` are the human authority. The required login contract is
Google through the existing human Access app/audience, with one selected Google
IdP and instant authentication after staged owner and denial proof. Instant
authentication skips the Access chooser; Google may require account selection,
reauthentication or MFA. It does not prove MFA on every login.

Provider cutover is independently gated. Record the actual app/IdP UUIDs,
policy/group bindings, path applications, bypasses, WARP authentication,
MFA/device restrictions, session durations and alternate hosts before effects.
Verify the actual Google email, not forwarding or alias delivery. Preserve the
effective restrictions and durations. A shared policy must be copied to an
app-owned policy before changing only the human app's binding. Shared IdPs,
groups, other applications and account security settings keep their controls.
The dated rollout receipt must distinguish this requirement from verified live
configuration and owner/device acceptance.

Stage an app-owned exact-email Include plus required Google login method, close
competing human authorization paths, and perform the separately approved
human-app token cutoff. This revokes all tokens for that app. After fresh Google
owner success and wrong-user, service-identity, old-token and OTP-only global
session denial, remove OTP from this app's IdP options and enable instant
authentication. An unsuitable identity, missing policy/host evidence or
incompatible MFA/device control holds cutover rather than relaxing controls.

The custom Worker admits only `https://admin.anipotts.com` in production before
Vite, assets, auth/health exceptions or adapter routing. Existing build-controlled
DEV loopback and compiled local-owner predicates remain bounded to local review;
forwarded headers cannot activate them. Other origins receive an inert uncached
rejection. The earlier A-36.6 report of a dashboard-only
`legacy-admin.anipotts.com` domain remains historical provider evidence, not proof
that the domain was removed or covered by Access. Host inventory and canonical
origin admission are independent controls. DNS/domain changes remain separately
governed.

Editorial reads and writes require the verified owner and retain CSRF, fixed
production mutation origin, input bounds and concurrency controls. Other pages
receive read authority only. Reader delegations retain fixed read scopes and a
60-second expiry capped by the parent assertion. The canary endpoint retains its
separate service identity/audience; human identity cannot authorize it. Health
and Knowledge keep their existing flags. No new role or machine-auth mode is
introduced. Reserved operation controls retain their boundaries.

Same-origin Admin JSON requests send `X-Requested-With: XMLHttpRequest`, reject
redirected HTML and handle bounded JSON. Confirmed expiry locks the document and
provides safe top-level reentry without replaying writes. Locked views and the
auth shell also offer explicit sign out to change account through `/auth/logout`;
this uses the existing required plaintext cleanup and fixed Access logout flow.
Expiry never triggers logout or recovery deletion automatically. Network/HTML failures,
policy denial and application validation/CSRF refusals remain distinct. The
cross-origin tailnet reader keeps its existing transport and device grant.

Private documents capture the logout generation synchronously in the head, before
stylesheets or client islands can delay hydration. A later generation change
withdraws server-rendered content, serialized island props and late streamed
content, and prevents stale consumers from issuing protected requests.
A separate nonsecret logout-intent latch also fences documents opened during
required local cleanup and the bounded app-cookie attempt. The latch ends just
before the fixed vendor logout navigation, after required cleanup succeeds;
failure or interruption keeps it in place for explicit logout retry. This is
client coordination, not evidence that provider logout has propagated. Fresh
requests after vendor navigation still depend on Access verification and its
documented propagation window.
Standalone draft previews use this same-origin document fence around an opaque
preview frame. Embedded previews require explicit frame mode and browser iframe
fetch metadata; a raw-mode URL opened in a tab gets the fenced wrapper. Draft
rendering keeps its existing sandbox and no-connect/no-form restrictions.

Explicit logout invalidates browser generations, autosave, polling and pending
responses before network cleanup, clears private text across tabs,
and removes draft copies older releases left in the browser. Storage or lock failure is
incomplete cleanup, not success. Authentication expiry keeps unsaved text in the
open tab and offers it as a download; acknowledged server drafts remain.
Open documents from an older release must close or reload before cross-tab
acceptance: deployed JavaScript cannot retrofit the lifecycle guards into those
documents.
BFCache and resume cannot restore stale private state. After completed local
cleanup and bounded best-effort app-cookie cleanup, the fixed
`https://admin.anipotts.com/cdn-cgi/access/logout` destination ends the Access user
session across Access apps. Google stays signed in. Access documents a 20 to 30
second propagation window; each delegation remains valid for at most 60 seconds
from issuance. Late issuance could extend reader access to roughly 90 seconds
plus verified reader clock tolerance. This is an inference, not observed timing;
participating documents stop renewal/rendering immediately and in-flight remote
responses may finish later. See [Access session management](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/).

Native passkey, password, invite, recovery, device and D1 session fallback were
retired on 2026-09-22. The [archive manifest](archive/admin-native-auth-retirement-2026-09-22.md)
identifies recoverable remote Git source and dependency disposition. Historical
auth tables, migrations and audits remain intact; lean Access principal helpers
and browser draft recovery remain active.

The protected inventory in `scripts/ci/admin-route-inventory.mjs` drives route
parity and smoke. Content, Data, Observability and existing safe redirects remain
supported. Admin no longer binds the command relay or serves MCP, projection,
knowledge, control-plane or compatibility write APIs. Public code must not import admin-only contracts or operational
write tables; `pnpm test:public-boundary` enforces this separation.

## Verification and releases

The workflows are `ci.yml`, `dependabot-automerge.yml`, `security-review.yml`, `deploy.yml`, `preview.yml` and `smoke.yml`. No external paid model review workflow is allowed.

- `check:changed` includes committed, staged, unstaged and untracked changes by default; ignored files stay excluded.
- `check:changed --commits-only` checks the committed branch diff and omits uncommitted work. The shared CI file collector retains its committed-tree default.
- `--working-tree` remains a compatible alias for the default local scope.
- `validate` checks the whole workspace.
- `content:check` checks generated content drift.
- `test:admin-solid-retirement` prevents the retired app or deploy target returning.

Deployable changes use same-repository PRs and exact-current-head provider checks. The release classifier selects affected targets; deleting the old deployment job must not select unrelated workers. Existing production migration and authenticated-smoke gates remain enforced.

See [release architecture](release-architecture.md), [local development](local-development.md), and [worker inventory](worker-inventory.md). Older dated architecture proposals are historical context, not alternate executable contracts.
