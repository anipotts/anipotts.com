---
name: verify
description: Prove a change to anipotts.com works before calling it done. Use after editing the public site, admin, workers, content or docs, before marking a PR ready, and after a merge deploys.
---

# Verify a change

Run the checks for what changed, look at the result, and report the proof.
Repository rules in `CLAUDE.md` win over this file.

## 1. Run the affected checks

Use the Node version in `.nvmrc`. Checks fail in misleading ways on others, so
run `node -v` first and switch if it differs.

```bash
pnpm install --frozen-lockfile   # fresh checkout or cloud session only
pnpm check:changed
```

`check:changed` picks the checks from the diff and runs `pnpm validate` itself
when the change is broad. Do not pick a smaller set by hand to get a pass. If it
reports an unclassified path, follow its message; CI fails on the same path.

## 2. Look at what changed

| change                                | proof beyond the checks                          |
| ------------------------------------- | ------------------------------------------------ |
| public site layout, style or copy     | screenshots at 390 and 1280 wide                 |
| public site route, menu or navigation | the above, plus `pnpm test:e2e:www`              |
| admin screen                          | screenshots at 390 and 1280 wide, light and dark |
| admin editing, saving or recovery     | the above, plus `pnpm test:e2e:admin:local`      |
| motion                                | normal motion, and reduced motion holding still  |
| worker, API or data shape             | the test that would fail without the change      |
| docs only                             | links and commands you wrote actually work       |

Start the surface and take its URL from the `www=` or `admin=` line:

```bash
pnpm dev:www      # or pnpm dev:admin
pnpm dev:status
```

Capture with any available browser tool, or:

```bash
pnpm exec playwright install chromium   # once per machine
pnpm exec playwright screenshot --viewport-size=390,844 --wait-for-timeout=4000 --full-page <url> .local/verify-390.png
```

The wait matters: pages fade in, and an early capture looks blank or washed out.
Open each image and look at it. A saved screenshot nobody looked at is not
proof. Compare against the page before the change when it already existed.
Card art waits to scroll into view, so scroll to it before judging it.

Run `pnpm dev:stop` when finished. Leave the managed preview on port 4311 and
any browser Ani is using alone.

## 3. After a merge

Skip this for docs-only changes, which do not deploy. Otherwise confirm the
deploy run finished and the live release matches the merge:

```bash
gh run list --workflow deploy.yml --limit 3
curl -s https://anipotts.com/api/health
```

That endpoint covers the public site only. Its `release_sha` should be the merge
commit when the change deployed the public site. Only affected targets deploy, so
after an admin-only merge an older SHA there is correct; use the deploy run to
see which targets ran. Then open the changed route. Admin sits behind sign-in,
so say its live check is still open unless you have an owner session.

## 4. Report

- what ran and its result, including anything that failed first
- the screenshots, for anything visible
- what you could not check, and why
- the state: local, in a PR, merged, or live

If a suite fails, run the same test on `origin/main`. If it fails there too, say
so and keep it out of this change; CI does not run the local admin suite, so it
can break unnoticed.

Do not say a change works on the strength of a green build alone. If a check
cannot run where you are, say so instead of substituting a weaker one.
