# The workflow, made faster: the figures and the trial

**Status: in use since 2026-12-29 (decision 115).** This file holds what decision 115 is measured by, and the trial of the browser suite on GitHub's runners. When both are settled, the outcome goes to [history.md](../history.md) and this file is deleted.

## What is measured

The rules are applied to the next two initiatives of several parts and to one small change. Their figures go in the table below when each closes.

| | Before (four sessions in December 2026) | Target |
|---|---|---|
| Full browser runs for an integrated change | 2 to 4 | 1, at most 2 |
| One full browser run | 14 to 21 min on one slot; about 8 split | Under 9 min |
| Rehearsals for a release | Up to 3 | 1 |
| CI's database suites | 8.5 min (median of about 80 runs), 10.3 at most | Under 5.5 min |
| From "ready" to live, Einar's own time left out | 16 to 50 min | Under 10 min |
| Faults found after integration, or in production | Not counted before | Counted. One that a left-out full run would have found brings that run back |

| Initiative | Full runs | Length of a run | Rehearsals | CI's database suites | Ready to live | Faults found late |
|---|---|---|---|---|---|---|
| The small change: a page read just before the last words landed (2026-12-29, [286](https://github.com/einar6969/litljomi-cms/pull/286)) | 1 | 6 min 39 s and 10 min 40 s for its halves, at once; 245 tests, none failed | 0, no migration | 4 min 22 s, its slowest part | 1 min 12 s from the start of the procedure, 49 s of it from the push; about 3 min with the checks | None so far |
| Increment 7, release A: the upload and the library (2026-12-30, [287](https://github.com/einar6969/litljomi-cms/pull/287)) | 1 | 8 min 0 s and 12 min 18 s for its halves, not begun together; 246 tests, none failed | 1 | 4 min 36 s, its slowest part | 1 min 4 s from the start of the procedure, 53 s of it from the push; about 5 min with the checks | None in production so far. Two in tests after the full run, by the rehearsal and WebKit: an integration test that assumed its entry came first in a stored list, and a browser test that typed before the page was ready |
| Increment 7, release B: the alt-text session, replacing a file, publishing several (2026-12-30, [288](https://github.com/einar6969/litljomi-cms/pull/288)) | 1 | 7 min 50 s and 11 min 51 s for its halves, begun together; 249 tests, one failed, by a fault in the test | 1 | 4 min 32 s, its slowest part | At most 2 min 7 s from the start of the procedure, 1 min 58 s of it from the push; about 11 min with the checks and the tries on `demo` | One in production, looks only: the frames in the „Skipta um skrá“ dialog sit tight on their text, seen on `demo` after the deploy. No test looks for such a thing, so a left-out full run would not have found it |
| Release 1 of the rest of Phase V: people, the start page and the preview of an unfinished draft (2026-12-30, [290](https://github.com/einar6969/litljomi-cms/pull/290)) | 2 | 8 min 6 s and 10 min 19 s for the first run's halves, 7 min 57 s and 10 min 6 s for the second's, each begun together; 259 tests, one failed in the first run (a count the release itself had changed), none in the second | 1 | 4 min 35 s, its slowest part | About 1 min 15 s from `db push`, 58 s of it from the push to `production`; about 5 min with the checks and the tries on `demo` | None in production so far. In tests after the first full run: an integration test of increment 4's that depended on the test before it, found by CI, and the wait missing from a ⌘K test, found by the GitHub trial |
| Release 2 of the rest of Phase V: timed withdrawal, the notice band and SDK 0.5.0 (2026-12-30, [291](https://github.com/einar6969/litljomi-cms/pull/291)) | 1 | 10 min 48 s and 15 min for its halves, begun together, while another branch was built on the same machine; 266 tests, none failed | 1 | 4 min 23 s, its slowest part | About 3 min from the push to `production`, half of it a deployment that was ready before its address moved; about 10 min with the checks and the tries on `demo` | None in production so far. In tests after the full run, by WebKit: a helper that typed into a new entry before the page was ready, which four specs use |
| Release 3 of the rest of Phase V: timed publication and the link check (2026-12-30, [292](https://github.com/einar6969/litljomi-cms/pull/292)) | 1 | 10 min 28 s and 12 min 57 s for its halves, begun apart, with another branch being built beside them; 272 tests, none failed | 1 | 5 min 51 s, its slowest part | About 1 min from the push to `production`; about 4 min with the checks and the tries on `demo` | None in production so far |
| Release 4 of the rest of Phase V: the shared preview, the share card, the quiet start page and SDK 0.5.1 (2026-12-30, [293](https://github.com/einar6969/litljomi-cms/pull/293)) | 1, and its first half once more, before the reviews' last corrections | 10 min 36 s and 13 min 17 s for its halves, one after the other on one stack; 280 tests, none failed | 2: once more on the final migrations' commit | 4 min 52 s, its slowest part | About 1 min from the push to `production`; about 4 min with the checks and the tries on `demo` | None in production so far |
| An image's header read in one place (2026-12-30, [295](https://github.com/einar6969/litljomi-cms/pull/295)) | 1, before the reviews' last corrections; the 32 tests those could reach once more | 9 min 48 s and 13 min 24 s for its halves, begun together while two reviews ran; 280 tests, none failed | 0, no migration | 4 min 55 s, its slowest part | Went out with [296](https://github.com/einar6969/litljomi-cms/pull/296) the same day; not timed on its own | None so far |

**The first readings, from the change that brought this file:** CI's database suites 4 min 47 s and 4 min 28 s, in three parts. The split browser run took 9 and 10 minutes for its halves, on used databases while reviews ran on the same machine; the target is still to be shown.

**The small change** took one review, which failed on two points, and one re-check of the difference. The slower half of its browser run is over the target of 9 minutes: Playwright splits by the number of tests, not by how long they take, and the halves were four minutes apart.

**Einar confirmed on 2026-12-29** that decision 115 says what he meant.

**Increment 7's release A** kept to one full run and one rehearsal. What came after the full run was copy, a test and documents; the specs of the changed screens were run again on them, not the suite. The slower half was again over the target of 9 minutes.

**Increment 7's release B** kept to one full run and one rehearsal too. The run found what the spec by itself had not: a new test that told images apart by a text they can share, which only shows on a database other specs have used. The code review took four rounds, two of them failed; what it found, answers dropped or reported wrongly when a reply is lost, no browser run would have shown. The slower half was over the target for the third time, so the split by number of tests is what to change.

**Release 1** took a second full run. After the first, Einar's clarification moved the presence limit into a table of its own, which changed the function every entry's page calls; what that could reach was wider than the specs one could name. The rehearsal on one slot and the suite's second half on the other ran side by side, so the two together took about 21 minutes. The slower half is over the target for the fourth time. **Both initiatives of several parts, and the small change, are now measured;** the trial has eight runs of about ten.

**Release 2** kept to one full run and one rehearsal. Its halves were slower than any before; the next release was being built and tested on the other slot at the time, so the run was not alone. The trial has nine runs.

**Release 3** kept to one full run and one rehearsal. Both halves were over the target of 9 minutes again. The trial has ten runs, so its figures go to Einar.

**What the trial says, after eleven runs (2026-12-30), for Einar to decide.** GitHub took 9 to 12 minutes a run, and the slower local half 10 to 15 in the same period. Every run there failed on one test, the list that is 2 to 6 px too wide in Linux's fonts, which is a small fault of ours and not the runner's ([status.md](../status.md), open issues). Its other failures were tests too quick for a slower machine, each corrected, and two that failed locally as well. No failure was the runner's own. **Recommended:** correct the list, split the run in five parts instead of four, since it has grown to the limit of 12 minutes, and then let GitHub's run take the place of the local one. That frees both local stacks while a release is checked. Until he decides, the local run counts, as before.

## The trial: the browser suite on GitHub

`.github/workflows/browser-trial.yml`. **It is evidence for nothing:** the local run decides (architecture §8.5). It answers one question: could GitHub's runners replace the local run?

- **Start it when the full local run starts,** on the same commit: `gh workflow run browser-trial --ref <branch>`. Don't wait for it.
- **Write a line here afterwards,** whatever it said, and explain a difference from the local run as any other failure is explained.
- **After about ten runs** the figures go to Einar with a recommendation. What would speak for it: the same verdict as the local run each time, no failure that was the runner's own, and under 12 minutes.

| Date | Commit | GitHub | Slowest part | Local | Local time | A difference, and why |
|---|---|---|---|---|---|---|
| 2026-12-29 | `1dc16764`, GitHub; `732ac58e`, local (the same application; test files differ) | Failed: 2 tests. 10 min 10 s | 10 min 8 s | Failed: 3 tests | 10 min 7 s, both halves at once, on used databases | **None failed on both.** GitHub: a reload that read the page before the last save landed, and a list 2 to 6 px too wide in Linux's fonts (the first fixed the same day, see the run on `41805f2e`; the second in [status.md](../status.md), open issues). Local: two tests that data from the integration suites broke and one with a loose label, all three fixed in the change that brought this file |
| 2026-12-29 | `c72abce6` | Failed: the same 2 tests. 9 min 1 s | 9 min 1 s | Not run in full on this commit: no application code had changed | | The same two, so they are repeatable there and are no accident of the runner |
| 2026-12-29 | `0bedaddb` | Failed: the same 2 tests. 10 min 13 s | 10 min 12 s | Not run in full on this commit, as above | | The same two again |
| 2026-12-29 | `41805f2e` | Failed: 1 test. 9 min 48 s | 9 min 40 s | Passed: 245 tests | 10 min 40 s, both halves at once, on databases just reset | The list a few pixels too wide in Linux's fonts, as before. The reload that had failed in all three runs passes with its fix |
| 2026-12-30 | `b24570fd` | Failed: 1 test. 9 min 41 s | 9 min 21 s | Passed: 246 tests | 8 min 0 s and 12 min 18 s, the halves not begun together | The list a few pixels too wide in Linux's fonts, as before |
| 2026-12-30 | `c9fedd63` | Failed: 2 tests. 10 min 29 s | 10 min 19 s | Failed: 1 test | 7 min 50 s and 11 min 51 s, both halves at once, on databases just reset | The new decoration test failed on both, by its own fault, corrected in `c2c835cc`. GitHub also has the list a few pixels too wide in Linux's fonts, as before |
| 2026-12-30 | `a56265b8` | Failed: 3 tests. 9 min 36 s | 9 min 36 s | Failed: 1 test | 8 min 6 s and 10 min 19 s, both halves at once | The count of requests in `publish-while-saving.spec.ts` failed on both: the release makes one more read after a publication, and the test's number was corrected. GitHub also: ⌘K pressed before the text editor had read the caret (`links.spec.ts`), a wait its neighbours already had, added in `90e6291c`; and the list a few pixels too wide in Linux's fonts, as before |
| 2026-12-30 | `bb32b048` | Failed: 1 test. 9 min 57 s | 9 min 49 s | Passed: 259 tests | 7 min 57 s and 10 min 6 s, the first half after the rehearsal on the same slot | The list a few pixels too wide in Linux's fonts, as before |
| 2026-12-30 | `1bcdf5ba` | Failed: 1 test. 11 min 49 s | 11 min 39 s | Passed: 266 tests | 10 min 48 s and 15 min, both halves at once, with another branch being built beside them | The list a few pixels too wide in Linux's fonts, as before |
| 2026-12-30 | `9a51a909` | Failed: 1 test. 12 min | 11 min 51 s | Passed: 272 tests | 10 min 28 s and 12 min 57 s, begun apart, with another branch being built beside them | The list a few pixels too wide in Linux's fonts, as before |
| 2026-12-30 | `9eab1394` | Failed: 1 test. 11 min 27 s | 11 min 18 s | Passed: 280 tests, on `361d36b9` | 10 min 36 s and 13 min 17 s, one after the other on one stack, with reviews on the other | The list a few pixels too wide in Linux's fonts, as before |
