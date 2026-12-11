# Moving the CMS's addresses for DLD to `dld.is` (A5)

**Status: rehearsed locally on 2026-12-11; runs once, at Einar's word, after `dld.is` serves the new site.** Einar approved changing all three addresses in one statement, and this scope, on 2026-12-11. **Running the exact text below on production needs his explicit approval, which should say whether it covers the way back too.** When it is done, its outcome goes to [status.md](../status.md), [history.md](../history.md) and [modules/dld/README.md](../../modules/dld/README.md), and this file is deleted.

**Scope.** The three addresses the CMS holds for DLD's site, and proof that publishing, preview and the live check work afterwards. DNS, the domains in Vercel, mail, indexing, redirects from the old site and the launch itself belong to DLD's workspace.

## What has to be true first

DLD's project provides these. Check each; don't run the statement until all hold.

1. `https://dld.is` is served by the Vercel project `dld`, the same project and deployment as `dld.litljomi.is`, and **doesn't redirect**. `https://www.dld.is` redirects to it with 308 (Einar, 2026-12-11).
2. The name servers `ns0`, `ns1` and `ns2.c.is` all give the new address, and at least an hour has passed since the last of them changed (the records' lifetime is 3,600 s). The CMS may otherwise still reach the old server; it would fail safely and retry.
3. These answer as below, with no `location` header:

   ```sh
   for p in / /verk /frettir /api/cms/revalidate /api/cms/preview; do curl -s -o /dev/null -w "%{http_code} %{redirect_url} $p\n" "https://dld.is$p"; done
   ```

   `200` for the three pages, `405` for `revalidate` (it takes POST only), `401` for `preview`.
4. `https://dld.litljomi.is` **still serves the site and doesn't redirect.** Until the statement has run, the CMS uses it, and it follows no redirect.

Editors needn't stop: both addresses serve one deployment, so a publish is confirmed whichever is recorded.

## The statement

It runs as the database's owner (the SQL editor or the Supabase connector): no API role may change `base_url` or `revalidate_url`. Nothing audits them, so the row it returns and [history.md](../history.md) are the record.

Read-only check first. It must give `1, 1, 0`:

```sql
select (select count(*) from cms.sites where id = '17a3d252-8cad-4ebf-b264-ba44c0b88f1b' and active
          and base_url = 'https://dld.litljomi.is'
          and revalidate_url = 'https://dld.litljomi.is/api/cms/revalidate'
          and preview_url = 'https://dld.litljomi.is/api/cms/preview') as to_change,
       (select count(*) from cms.sites s join cms.tenants t on t.id = s.tenant_id where t.slug = 'dld') as dld_sites,
       (select count(*) from cms.sites where base_url = 'https://dld.is') as already_there;
```

Then this, alone. It is one statement, so it happens whole or not at all, and it changes nothing unless every old value is as expected:

```sql
update cms.sites as s
set base_url       = 'https://dld.is',
    revalidate_url = 'https://dld.is/api/cms/revalidate',
    preview_url    = 'https://dld.is/api/cms/preview'
from cms.tenants as t
where t.id = s.tenant_id
  and t.slug = 'dld'
  and t.status = 'active'
  and s.id = '17a3d252-8cad-4ebf-b264-ba44c0b88f1b'
  and s.active
  and s.base_url       = 'https://dld.litljomi.is'
  and s.revalidate_url = 'https://dld.litljomi.is/api/cms/revalidate'
  and s.preview_url    = 'https://dld.litljomi.is/api/cms/preview'
returning s.id, t.slug, s.base_url, s.revalidate_url, s.preview_url, s.active;
```

**Verify:** one row, with the three new addresses. No row: nothing changed. Stop and look. The secrets are untouched and stay valid.

## Afterwards

1. **Preview:** an editor's „Forskoða“ opens on `https://dld.is/…` and shows the draft.
2. **Publishing:** the next publish reaches „Birt á vef“. Nothing is published in `dld` as a test: wait for an editor's own, or ask Einar for one. Read-only, its delivery says `ok`, `ok`:

   ```sql
   select r.number, d.notify_status, d.live_status, d.last_error from cms.site_deliveries d join cms.releases r on r.id = d.release_id
   where d.site_id = '17a3d252-8cad-4ebf-b264-ba44c0b88f1b' order by r.number desc limit 3;
   ```
3. **Only then may `dld.litljomi.is` redirect.** Leave it serving for at least a day: while it does, going back is one statement.

## Going back

If publishes aren't confirmed, or `dld.is` has to point at the old server again: remove any redirect from `dld.litljomi.is` **first**, then run:

```sql
update cms.sites as s
set base_url       = 'https://dld.litljomi.is',
    revalidate_url = 'https://dld.litljomi.is/api/cms/revalidate',
    preview_url    = 'https://dld.litljomi.is/api/cms/preview'
from cms.tenants as t
where t.id = s.tenant_id
  and t.slug = 'dld'
  and t.status = 'active'
  and s.id = '17a3d252-8cad-4ebf-b264-ba44c0b88f1b'
  and s.active
  and s.base_url       = 'https://dld.is'
  and s.revalidate_url = 'https://dld.is/api/cms/revalidate'
  and s.preview_url    = 'https://dld.is/api/cms/preview'
returning s.id, t.slug, s.base_url, s.revalidate_url, s.preview_url, s.active;
```

One row again, with the old addresses. A publish that failed meanwhile is retried by the sweep for 24 hours and settles by itself.

## The rehearsal

Local, stack slot 2, 2026-12-11: production's CMS code (`0a73e09`; its app code is production's), the real `dld` module and DLD's real site (`e5f0c8d`), one running site reached at two addresses. The old address could be switched from serving to redirecting with 308.

| Step | Result |
|---|---|
| Publish at the old address | Confirmed |
| The statement; again | 1 row; 0 rows. Secrets and state unchanged |
| Publish, a new image, a withdrawal, at the new address | Confirmed. The old address got no request |
| „Forskoða“ in a browser | Opens on the new address with the draft; a visitor still gets the published page |
| The old address redirects afterwards | No effect on publishing |
| The reverse statement; again | 1 row; 0 rows. The row is exactly as before; publish and preview work |
| **The wrong order:** the old address redirects first | The publish isn't confirmed (`notify_failed`, 308) and the site doesn't show it. After the statement, the sweep's retry confirms it, in about a minute |
| The statement during a publish | That publish is confirmed |
| Production's exact text, on a row with production's values | Forward 1, 0; back 1, 0 |

**What it doesn't show:** real DNS, certificates, Vercel's own redirect, and Vercel's cache across two host names (here one local process). The first publish after the move shows the last.

**For DLD's project:** the old site answers `https://dld.is` with a permanent redirect to `www` and no expiry, the opposite of the new one. Chromium keeps such a redirect: a visitor who has it gets `ERR_TOO_MANY_REDIRECTS` on the new site until their cache is cleared (reproduced locally, 2026-12-11; Safari and Firefox not tried). Einar keeps `dld.is` with the 308 from `www`; the concern is recorded, not acted on.
