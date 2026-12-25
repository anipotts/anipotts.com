# Security

The boundaries a change must keep. Detail lives in the linked documents, which
win if they disagree with this page.

## This repository is public

Code, commits, pull requests, issues, logs and screenshots here can be read by
anyone. Keep out secrets, private records, personal details, and descriptions of
private systems that are not already documented here. Use synthetic fixtures,
never private writing or real records.

## Boundaries

1. **One owner.** Cloudflare Access plus the exact-owner check is the only admin
   sign-in. Do not add another way in or weaken either check.
2. **Read and write stay separate.** Only editorial routes write, and they keep
   their owner, origin and CSRF checks. Other workspaces only read.
3. **Private stays private.** Admin reads personal records through the private
   reader and does not store a cloud copy.
4. **Production credentials stay in GitHub Actions.** Releases use the deploy
   workflow. Never copy a deploy token into a workspace, chat or file.
5. **Local shortcuts stay local.** Preview and local-owner modes work only on
   loopback and must never reach a deployable build.
6. **Input is untrusted.** Validate at the boundary, keep size limits, and fail
   closed.

## Stop and ask Ani

- sign-in, access, secret or credential changes
- destructive data or schema changes
- anything that sends a message or publishes writing
- disabling or skipping a security check, even briefly

## If you find a problem

Do not describe an unfixed weakness in a public issue, commit or pull request.
Tell Ani privately, then follow [security operations](security/operations.md).

## Read next

- [Authentication and production boundaries](platform-architecture.md#authentication-and-production-boundaries)
- [Release architecture](release-architecture.md)
