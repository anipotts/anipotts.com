# releases

Four workflows: `ci.yml` checks a pull request, `update.yml` keeps ready ones
current with `main`, `preview.yml` gives each a public link, and `deploy.yml`
ships `main`.

## checks

`main` requires a pull request that is up to date, has no open review threads,
and passes two checks:

- `Build, lint, typecheck, test` passes only when all three parallel jobs pass:
  the static checks, the unit tests and the browser journeys.
- `Security Review` scans every changed file for secrets, destructive SQL and
  paid review APIs. It makes no network calls.

Draft pull requests run the same checks. Nothing is skipped by path, so there is
no list of paths to keep current.

## merging

Turn on squash auto-merge when a pull request is ready. GitHub merges it once its
checks pass, in whatever order pull requests finish. Every merge leaves the
others behind `main`, so `update.yml` brings `main` into each one that has
auto-merge on and starts its checks again. It cannot do that when the merge
conflicts or `main` changed a workflow; the run then warns, and the owner of the
branch merges `main` in.

Dependabot's patch and minor updates turn on auto-merge themselves once both
checks pass. Major updates come in their own pull requests and wait for Ani, as
do updates to the actions. Adding the `no-auto-merge` label turns auto-merge off
and keeps it off for Dependabot.
The job reads the live rules on `main` first and stops if they are weaker than
the ones above. A merge GitHub makes for Dependabot does not start a release; the
next one ships it.

Each merge is one squashed commit tested on the exact `main` it lands on, and a
release lists every merge it ships. To find the one that broke a release, revert
them newest first.

## one release

A merge starts one release, unless it only touches docs, repository tests, agent
setup or the pull request workflows. Ani can also start one for the current
`main` commit by hand.

1. `release` holds no secrets. It lists every merge since the last release,
   builds the site and admin, and packs both with a digest.
2. `production` waits for approval as described below. It checks the digests, records the live
   Worker versions, applies pending migrations, deploys the site, checks it, then
   deploys admin and checks its sign-in boundary.

Both apps ship every time. Rebuilding an unchanged app costs seconds, and it
keeps the two on one commit and one schema version.

GitHub asks for approval once per job that names the `Production` environment.
Keep exactly one job that ships, and keep every production secret inside it.
`workflow-policy.test.mjs` enforces both.

Releases queue, and none is cancelled midway. A newer merge replaces a waiting
release and covers its changes. To combine a release that waits for approval with
a newer one, cancel the waiting run. A run that lacks the last shipped release
stops, so an old rerun cannot move production backwards.

Each release also carries the hashed `/_astro` files of the releases before it
for seven days after they are replaced. Cloudflare takes a few seconds or more to move every location to
a new version, and tabs stay open longer, so a page from the last release can ask
the new one for its styles. `keep-previous-assets.mjs` copies them from the last
release's artifact. A Worker only serves its own files, so without this that
page loses its styles and scripts. The opposite case, a new page whose request
reaches a location still on the old version, stays possible for those seconds.

## who approves

Ani approves a release, unless both of these hold:

- the repository variable `AUTO_RELEASE` is `on`. Deleting it puts every release
  back on approval at once.
- every file in every merge since the last release passes
  `scripts/ci/release-approval.mjs`: pages, components, looks, docs and tests.

One held file holds the whole release. The rule holds anything it does not
recognize, so workflows, scripts, dependencies, migrations and the rule itself
always wait. Among pages and components it holds files whose name or text touches
sign-in, security, storage or private records: any line in a logic file, a
changed line in a view. That part is a pattern match, not a proof. When a
sensitive change slips past it, add its word to the rule. The copy from the last shipped
release decides, so a change to the rule cannot approve itself. The run's summary
names the files that made it wait.

An automatic release uses the `Production auto` environment, which has no
reviewer and accepts only `main`. The checks required to merge are then what
stands between a change and production, so do not weaken them.

Its Cloudflare token can edit the two Workers and read D1, nothing else. It cannot
attach a domain, so neither `wrangler.toml` lists one: anipotts.com,
news.anipotts.com and admin.anipotts.com are attached in the Cloudflare dashboard
and stay attached across deploys.

## rollback

If any step fails, or the run is cancelled, after the live versions are recorded,
the job restores every Worker it changed, newest first, and checks each again.
The run stays red and its summary lists each result. A Worker that could not be
restored is named there and needs a restore by hand. Cloudflare refuses a
rollback across a Durable Object class change.

To rehearse it, start `deploy.yml` by hand with the live `main` commit and
`rehearse_rollback` on. After Ani approves, the job ships that same commit again,
fails on purpose and restores both Workers. Visitors get the same code
throughout. The run ends red, and its summary has to say `restored` for each
Worker.

Migrations stay applied after a rollback. Only additive ones apply on their own,
so the previous Workers run on the new schema. The workflow never restores the
database; the run log holds a Time Travel bookmark from before each migration.

## database

`apps/admin` is the only migration owner. A release migrates `anipotts-content`
from `apps/admin/migrations/content-publication`. The private drafts database,
`anipotts-drafts`, is migrated by hand from `apps/admin/migrations/drafts` before
the release that needs it.

Every release reads production's own ledger and schema. It stops if they differ
from the manifest, and applies whatever the ledger is missing.

The manifest records each file's hash, risk, consumers, preconditions,
postconditions, rollback plan and the schema before and after it.
`pnpm test:migration-local` replays the files into an empty local database and
compares the result. Editing a recorded migration fails CI.

To hold migrations, set `automatic_remote_apply` to `false` in the manifest. A
release with one pending then stops before it changes anything.

A destructive migration is an `approval` record, and no release applies it. It is
applied by hand with its ledger row after Ani approves it, and the manifest then
dates it as `applied`. The security review blocks any migration that drops a
table, unless Ani approved that exact file and its hash is listed in
`scripts/ci/security-review.mjs`. `apps/admin/migrations/held` keeps SQL that must
not be applied; Wrangler never reads it.
