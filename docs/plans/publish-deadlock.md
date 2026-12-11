# A publish and an autosave deadlocked (R19)

**Status: evidence only. The cause is found and fixed on branch `publish-lock-and-save-first` (the account is in [history.md](../history.md), Incidents, 2026-12-09); kept until that is deployed.** Delete this file when R19 is closed.

Read from production on 2026-12-11, before Supabase's logs (about seven days) drop the records around 2026-12-16. The rows of the request and the audit log stay in the database. The tenant, the entry and the editor are left out on purpose: the request's id leads to them.

## What happened, 2026-12-09 (UTC)

| Time | What | Result |
|---|---|---|
| 15:07:58.810 | `request_publish`, draft version 16 (request `5d97235f-df59-4a92-a118-5d5493f73aa7`) | 200 |
| 15:07:59.104 | `worker_claim_request` | 200 |
| 15:07:59.274 | `worker_read_request` | 200 |
| 15:07:59.403 | `save_draft`, the same entry | 200 after 1,090 ms |
| 15:07:59.429 | `worker_commit_publish` | 500 after 1,122 ms: `40P01 deadlock detected`, attempt 1 of 5 |
| 15:13:04.452 | The sweep claims the request again, once its claim was five minutes old | 200 |
| 15:13:05.549 | `worker_commit_publish` | 200, and the request ends `superseded` |

The recorded reason: `{"code": "superseded", "draft_version": 17, "requested_version": 16, "validated_version": 16}`. So the autosave went through as version 17, and the publish of version 16 never happened. The entry's next request, at 16:30:34 for version 17, ended `failed_validation`. On 2026-12-11 version 17 was still the draft and hadn't been published.

## The Postgres log

At 15:08:00.477: `process 49290 detected deadlock while waiting for ShareLock on transaction 16763 after 1000.073 ms`. At 15:08:00.478, `ERROR 40P01 deadlock detected`, with the detail:

```
Process 49290 waits for ShareLock on transaction 16763; blocked by process 49287.
Process 49287 waits for ShareLock on transaction 16764; blocked by process 49290.
```

- **49290,** the one Postgres cancelled: `api.worker_commit_publish`, "while locking tuple (11,10) in relation "drafts"", at line 49, `select d.version, d.schema_version, d.data from cms.drafts d where … for update`.
- **49287,** which went through: `api.save_draft`.
- The log holds placeholders, never the values.

## What the functions lock, read the same day

`worker_commit_publish` locks the request, then the entry's row in `cms.entries`, then its row in `cms.drafts`. `save_draft` begins by updating the row in `cms.drafts`. For a deadlock it must then wait for something the commit holds. **What that is hasn't been traced:** a trigger or a foreign key that locks `cms.entries` is the first thing to look at.

## Not known

- How often this happens. Vercel's errors for the seven days to 2026-12-11 hold this one.
- What the editor saw during the five minutes and after `superseded`, and whether they know the page wasn't published.
- Whether the publish would have gone through without the deadlock, with the autosave arriving as it did.
- Whether the exactness guarantee (§6.2) held throughout. Nothing above says it didn't.
