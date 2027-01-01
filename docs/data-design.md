# data design for site changes

start with the user action you are changing. find the row below, trace the linked code on your branch and run the smallest check that could disprove your assumption. use [platform architecture](platform-architecture.md) for the inventory. these examples use synthetic records and require no agent plugin or textbook.

| change                    | question to answer                                                                               | evidence                                                                                                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| save, restore, discard    | can an old tab replace a newer edit, or can filtering out discarded rows bring one back?         | [draft store](../apps/admin/src/editorial/draft-store.ts), [draft tests](../apps/admin/test/editorial/d1-drafts.test.ts)                                                                 |
| history or library        | how many source bytes cross the database boundary before you apply the response limit?           | [queries](../apps/admin/src/editorial/d1-drafts.ts), [response limits](../apps/admin/src/lib/editorial-response-bounds.ts)                                                               |
| publish or unpublish      | what if the public write succeeds and the response disappears?                                   | [activation](../packages/content/src/editorial/direct-publication.ts), [publisher tests](../apps/admin/test/editorial/direct-publisher.test.ts)                                          |
| route, feed or cache      | can a successful response carry a version different from its body?                               | [middleware](../apps/www/src/middleware.ts), [freshness checks](../scripts/ci/public-freshness.test.mjs)                                                                                 |
| image or schema migration | can the restore reader still locate an image referenced solely by an old snapshot or conflict?   | [private schema](../apps/admin/migrations/drafts/0001_private_drafts.sql), [media tests](../apps/admin/test/editorial/media-store.test.ts), external backup reader on a synthetic export |
| resume                    | what happens when another tab edits the draft or changes the live object between read and write? | [conditional object writes](../apps/admin/src/lib/resume-api.ts), [resume tests](../apps/admin/src/lib/resume-api.test.ts)                                                               |
| private reader            | what happens when the reader and admin deploy in either order?                                   | [contract checks](../scripts/ci/check-system-contracts.test.mjs), [compatibility rules](platform-architecture.md#changing-a-private-reader-contract)                                     |
| release                   | what if the first worker goes live and the second fails?                                         | [rollback tests](../scripts/ci/production-rollback.test.mjs), [binding checks](../scripts/ci/private-stores.test.mjs)                                                                    |
| recovery                  | after an uncertain write, what proves it is safe to resume?                                      | [recovery tests](../apps/admin/test/editorial/recovery-fence.test.ts)                                                                                                                    |

## work through one race

an editor reviews revision 7. publication freezes its text. another tab saves 8. activation of 7 commits, the response is lost and the publisher retries.

- the public transaction checks the expected active publication and inventory version. it writes the publication receipt, active pointer and inventory increment together. retry with the same operation id and payload. a matching receipt establishes the earlier outcome.
- the private store can advance the publication reference without rewriting 8. history keeps what the editor saved. delayed acknowledgments must never move the reference backward. verify the actual public representation before reporting it live.
- a query for the largest revision finds the latest saved text. it cannot infer which publication finished. a wall clock cannot resolve this either. if redesigning, compare a narrow current row referencing immutable text with the existing full current row. include list and restore costs, retry outcomes and external readers in that comparison.

## follow a retry past the cache

the [save path](../apps/admin/src/editorial/d1-drafts.ts) keeps recent results and longer lived request identities. search the draft tests for `replays an evicted save`. a successful retry must reproduce the original response even after discard. loading the current row would return a different answer. reapplying the old write would undo newer work. changing the payload under the same id must fail. before shortening history retention, decide how an old request can still recover its outcome or explicitly ask for reconciliation.

## apply this outside editorial

- for a new view, identify the authoritative input, its version and the failure behavior. try unavailable, empty, stale and partially available inputs separately. a missing upstream response cannot establish a zero count. if a view combines sources, decide which can fail independently and bound the slowest wait.
- for a new writer, name the unit that must change together. prefer one conditional write or one transaction where it fits. across stores, record the operation identity before retrying, check what already committed and define how to finish or compensate. rolling back worker code leaves stored data in place.
- for a new read path, measure the busiest key as well as the total. split storage only for a demonstrated capacity or isolation need. keep a document's ordered history together. a global list spanning stores has to handle missing results, additional latency and stable pagination.
- for private data, request only fields the view needs. verify compatible versions with synthetic fixtures in both directions. check the running code separately from the chosen release and the interpreter. keep diagnostics to field names and aggregate counts.

## measure before adding another copy

for one document, the private history key starts with store and key and ends in revision. check the plan for a descending revision range before adding an index. a whole library sorted by edit time is a different query. measure reads per save, rows and encoded bytes fetched, queue delay and end-to-end times. include large bodies, escaped text, a long history and a second tab. report sample size and typical and slow cases.

for a cached result, name its inputs, when it becomes stale, how to rebuild it and what happens if the owner is unavailable. a draft summary can derive its title from saved text, but its pending status can change on publication alone. for a public page, verify both a hit and a miss when the inventory advances between lookup and render.

## make changes reversible

list every reader, including old browser tabs, command-line clients, queued operations and backup jobs. test an old record with new code and a new record edited by old code. check unknown fields survive. add compatible reads first, compare old and new results on fixtures, then change writers. rehearse rollback after a new write. restore a database and its referenced media together in isolation. keep private data out of public fixtures.

## check a rebuild against the live path

take a synthetic snapshot at version 7. apply 8 twice, then deliver a delayed 7. compare the result with a fresh rebuild at 8, including removed items and references. if updates are deltas, also omit 8 before delivering 9. detect the gap and reload or replay before claiming completeness. a later full replacement can skip an intermediate state only if no required effect depends on it. keep sends and publication disabled during replay.

check freshness and correctness separately. a feed built from 7 can be behind while correctly labeled 7. a feed labeled 8 that contains the body from 7 needs repair. compare inputs at the same version before diagnosing the difference. for a personal record, trace corrections through derived views, logs and exports. confirm who needs each copy and how a restore respects later withdrawals.

## leave evidence another contributor can use

when a decision changes, put a short note beside its owning test or in the existing design doc. use this pattern only where it adds information.

> we keep the current draft because publication can change its base without a save. the draft tests exercise that race. revisit a smaller current row if measured duplicate storage outweighs join cost and the backup reader can restore both formats.

for claims about completed work, match the action, target and revision to the evidence. if one release updates two workers, a passing build and one successful deployment leave the second deployment unverified. an open parent issue says little about either worker.

## run the examples

from a clean, dependency-installed checkout with the repository node version and the content package built, select the relevant files from these commands.

```sh
secrets check --offline
secrets run --offline -- pnpm --filter @anipotts/admin exec vitest run --config vitest.editorial.config.ts test/editorial/d1-drafts.test.ts test/editorial/direct-publisher.test.ts test/editorial/media-store.test.ts test/editorial/recovery-fence.test.ts
secrets run --offline -- node scripts/ci/public-freshness.test.mjs
secrets run --offline -- pnpm --filter @anipotts/admin exec vitest run src/lib/resume-api.test.ts
secrets run --offline -- node --test scripts/ci/private-stores.test.mjs scripts/ci/production-rollback.test.mjs scripts/ci/check-system-contracts.test.mjs
```

the media tests cover application behavior. separately exercise the external reader on a synthetic export if its input changes. local tests cannot establish deployment or a successful live restore.

when a new failure changes a design decision, add its smallest reproducer to the owning suite. link it here if it changes what future contributors should check. record the rejected alternative and the observation that would make it worth revisiting.
