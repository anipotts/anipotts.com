# anipotts.com

Ani's public website and private admin, both built with Astro and deployed to Cloudflare Workers.

## Where to change things

| Change                                                      | Owner                                         |
| ----------------------------------------------------------- | --------------------------------------------- |
| Public routes, feeds, redirects and caching                 | [www](apps/www/src)                           |
| Page rendering shared with admin previews                   | [site](packages/site/src)                     |
| Content schemas, editor normalization and publication rules | [content](packages/content/src)               |
| Editing and private workspaces                              | [admin](apps/admin/src/components)            |
| Marks, fonts and tokens                                     | [brand](packages/brand)                       |
| Checks for required worker bindings                         | [runtime-contract](packages/runtime-contract) |
| Local servers and release checks                            | [dev](scripts/dev) and [ci](scripts/ci)       |

## Projects and portfolio

Admin **Projects** at `/projects` shows private work, agent permissions and
questions checked when a row opens. The original `/?pickup=1` links still work.
**Content > Portfolio** at `/content/projects` edits project entries for public
**work** at `/work`. Opening a private project never creates a portfolio entry
or runs a task. **Pages** edits the work page itself.

## Development

Use Node 24.19.0 and pnpm 10.5.2.

```bash
pnpm install --frozen-lockfile
pnpm dev:www
pnpm dev:admin
pnpm dev:status
```

Use `pnpm dev:status` for this checkout’s URLs. The canonical review checkout and
public URL are recorded in [the integration lane](docs/local-integration-preview.md).
Preserve its managed admin review preview on http://localhost:4311/ while review is active.
See [local development](docs/local-development.md).

## Content

- Published pages and records: the `anipotts-content` D1 store, maintained through production Admin.
- Sample records for tests, previews and new local databases: `content/public`. No app reads them; editing them never changes the live site.
- Shared identity/navigation defaults: `packages/content/src/public/site.ts`; reviewed CMS overrides use the home record.
- Approved workflow artwork registry: `packages/content/src/public/providers.ts`.
- `pnpm content:generate` derives typed defaults from the sample records.
- `pnpm content:check` rejects drift without changing files. Generated files are never independently edited.
- Private drafts and read-only operational data remain separate from published content.

## Production

- [Deploy runs](https://github.com/anipotts/anipotts.com/actions/workflows/deploy.yml)
  list what each release shipped.
- Private drafts, revision history and draft images are in a D1 database and an
  R2 bucket that only admin binds. Existing Cloudflare Access sign-in covers ordinary authoring.
  The [owner editorial workflow](docs/agent-editorial-workflow.md) covers
  authoring, legacy draft recovery and rollback.
- [Open pull requests](https://github.com/anipotts/anipotts.com/pulls) track
  active code changes. The [archive index](docs/archive/README.md) links to
  earlier decisions and release evidence.

Public routes are `/`, `/work`, `/work/[slug]`, `/writing`, `/writing/[slug]`, `/systems` and `/links`.
Permanent compatibility redirects live in `apps/www/src/middleware.ts`.
Hidden work and unpublished writing have no successful public detail route.

## Checks and release

```bash
pnpm check:repo   # workflows, scripts, content and migrations
pnpm validate     # everything CI runs except the browser journeys
```

Every pull request runs the full checks. A deployable merge releases both apps
together. The production gate covers everything since the last successful
release, with a narrow exception for automatic page and component releases.
See [releases](docs/release-architecture.md) and [platform architecture](docs/platform-architecture.md).

Use the [data design guide](docs/data-design.md) to trace a change through storage, publication and recovery.

The active apps are `apps/www` and `apps/admin`. Legacy Solid source is retired; rollback uses a previous verified Astro deployment. Production workers and databases are not deleted by source cleanup.
Historical design notes remain in [docs/archive](docs/archive).
