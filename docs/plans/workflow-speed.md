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
| | | | | | | |

## The trial: the browser suite on GitHub

`.github/workflows/browser-trial.yml`. **It is evidence for nothing:** the local run decides (architecture §8.5). It answers one question: could GitHub's runners replace the local run?

- **Start it when the full local run starts,** on the same commit: `gh workflow run browser-trial --ref <branch>`. Don't wait for it.
- **Write a line here afterwards,** whatever it said, and explain a difference from the local run as any other failure is explained.
- **After about ten runs** the figures go to Einar with a recommendation. What would speak for it: the same verdict as the local run each time, no failure that was the runner's own, and under 12 minutes.

| Date | Commit | GitHub | Slowest part | Local | Local time | A difference, and why |
|---|---|---|---|---|---|---|
| | | | | | | |
