# A photo request link: the design as accepted (MD-10)

**Status: accepted by Einar on 2026-12-31 (decision 120), and being built as Release 5 of Phase V.** It was a proposal, written 2026-12-30 and corrected after an independent security review; his answers changed it in one place, how the tray's pictures are drawn, and the trials below were run first. When the release is out, what is here goes to the architecture and this page is deleted ([working.md](../working.md), "Planning").

## What it does

An editor writes what is needed („Þrjár myndir af inngangi hússins, á breiddina“), by when, and optionally a shape and a smallest size. The CMS gives them a link, once, which they send themselves. The person who gets it needs no account: they open the page, read what is asked, type their name and add photos. The photos land in a tray that only the editors of that site see, marked „Bíður yfirferðar“. An editor takes a photo into the library or declines it. Nothing is in the library, in a draft or on the site until then.

**Left out:** a good and a bad example on the sender's page. A picture from the library shown to a stranger would be something read back through the link.

## What is new at the boundary

Today everything in Storage is written by an editor with a session or by the worker. Here somebody who has no account, and whom nobody has vetted, puts bytes into the project. So the design rests on five things: they can write to one place and read nothing back; the number and size of the files are bounded before the first byte; nothing trusts them; **nothing of ours decodes a file before an editor has taken it;** and it reaches the library only by an editor's act, through the door every upload uses.

## The parts

**A bucket of its own, `media-inbox`, with no policy at all.** Private. 20 MB to a file, enforced by the bucket; JPEG, PNG and WebP, which the bucket checks only by what the upload says of itself, so the type is the server's to judge. No PDF. Written only through signed upload addresses that the server makes, one for each file, for one exact path (`{tenant}/{request}/{place}`, all three ids chosen by the server) and never with permission to overwrite. **No editor's session can read it, list it or sign an address into it:** the server signs, through a named entry of the privileged zone, which asks for the session, the membership, an active tenant and the switch each time. `media-private` is untouched: still written by editors alone.

**The link.** As the shared preview's (§7.5), with its helpers and not its tables: 32 random bytes in the address's fragment, only the SHA-256 stored, every act a POST with a JSON body from the page's own origin, one and the same answer for unknown, closed, over and refused. It works while the request is open, its days are not over (14 from the start unless the editor chooses another last day, 30 at most), the tenant is active, the switch `photo_request` is on, and whoever made it is still a member. An editor who has left and knows a colleague's link can use it as anybody can who has it. The page is `/photo-request`, and its three routes are under `/api/photo-request/`: what is asked, a place, and that a file has arrived.

**A place is reserved before an address is given.** The database, under the request's row lock, counts every place ever reserved, used or not, and stops at 40 to a request. A failed upload is tried again on the same place: a place is given at most three addresses. At most ten requests exist in a tenant at a time, counted under a lock on the tenant; a request exists exactly as long as it is open or still holds a file that waits. So one request holds at most 40 × 20 MB = 800 MB of finished files, and a tenant 8 GB, at any moment. The declared size, type and name are checked for the person's sake and trusted for nothing.

**What the count doesn't bound:** unfinished uploads and repeated traffic. A signed address can start any number of resumable uploads, each held to the bucket's size, and their parts have no row that the count or the sweep could see (tried, below). **The switch is not turned on for a client before what such parts can do to the project's storage and availability on the hosted service is known and written down** (decision 120.9).

**A place has three states: reserved, waiting, settled.** Settled is final and says how: taken, declined, refused or expired.

- **Reserved:** an address has been given. When the person's page says that a file has arrived, the server judges it. A place is claimed for judging under a lock, by one caller at a time, for five minutes, and at most three times: so a page that says "arrived" again and again makes the server fetch a file at most three times. **A server instance fetches and judges one file at a time,** whoever's it is, with a few waiting; one more is told that the file is looked at soon, and the sweep does it. Forty places said to have arrived together would otherwise be held in memory together (the security review's finding).
- **Waiting:** judged, and in the tray.
- **Settled:** nothing shows it, and its file is deleted.

If the page was closed before it said so, the sweep judges the file, a few at a time. A reserved place whose last address is more than 26 hours old, and that has no file, is settled: an address lives for two hours, and an upload begun in parts may finish up to 24 hours after that. When a request is closed or its days are over, every place still reserved is settled at once.

**Judging a stranger's file: our own code, and no image library.** The file's bytes are read once, by code of ours that follows the file's structure and decodes no pixel: its signature, that it is one of the three types whatever it called itself, its dimensions from its header, that it is within the limits on pixels and parts that an editor's upload is held to (§5.6), and its SHA-256. A file that isn't what it should be is settled as refused and deleted, and the person told why. **The module that judges loads no image library, and a test holds that.** Nothing is drawn from it on the server: no thumbnail is made or kept.

**Once an editor takes one, the same bytes are read by the ordinary registration, and at publish by the worker, in processes that hold the secret key, as every upload is.** A file made to look harmless until then would be met there, as it would today if an editor uploaded a photo that somebody had mailed them. Einar has accepted this (decision 120.3).

**What the person sees again:** the names of the files sent from this page while it is open. Never a picture, an address of one, the tray, the library, or what others sent on the same link. A link can therefore not be used to pass files on.

**The tray.** For each request, the files that wait. **The editor's browser draws them:** for each file shown, the privileged entry makes a signed address that lives five minutes, only for a place that waits, in a tenant the session is a member of. The pictures are loaded as they come into view. Whether a picture is smaller than asked, or of another shape, is said beside it from the size the browser reports; the editor decides.

- **„Taka í safn“** claims the place under a lock, so that two editors can't both do it. The privileged entry reads the bytes and checks that their hash is the one judged; then they are written to `media-private` **with the editor's own session, under the policy there is today,** and registered by the same code as an ordinary upload, which reads and judges them anew. The file in the library has the place's id, so an attempt that was cut short is finished by the next and makes no second file. Then the place is settled and the file in the tray deleted.
- **„Hafna“** settles the place and deletes its file at once, through the privileged entry, since no policy lets an editor delete.

**What goes when.** A declined or refused file at once; a taken one when it is registered; everything else 30 days after the request is over, which is when it was closed or its last day, whichever came first. That is 60 days from arrival at the very most. A request in which nothing waits is deleted when it is over, name and all. The sweep does this whatever the switch or the tenant's status says, and removes every object in the bucket that no reserved or waiting place names, by listing the bucket and not the rows. That matters because **a signed upload address can't be taken back:** what arrives on one after its place is settled is shown to nobody, and is deleted by the sweep.

**Mail:** none. Decision 113.3 lists the mails there are, and photos arriving isn't one. A line in „Bíður þín“ says how many wait.

## What must always hold

The rule the tests try in random orders of events (decision 115): reserving, addresses, arrivals said once or many times, judging that is cut short, taking and declining by two editors at once, closing, the days running out, the switch going off and on, and the sweep between any two of them.

1. A request never has more than 40 places, counted from the first, whatever became of them.
2. A tenant never has more than ten requests.
3. A place's state only moves forward: reserved, then waiting or settled; waiting, then settled. Settled never changes.
4. A file is in the library at most once for a place, and only after an editor took it.
5. No signed address for reading is made for a place that doesn't wait, or for a session that isn't a member of its tenant.
6. An object in `media-inbox` that no reserved or waiting place names is gone after the next sweep.
7. A place is fetched for judging at most three times.
8. Nothing a sender is answered differs between a link that never was, one that is closed, one whose days are over, one whose tenant is suspended and one whose switch is off.

## What is stored about people

The name the person typed (at most 80 characters, shown as typed and unverified), the files' names, and the photos with their metadata, which can hold a place and a camera's owner. Both are seen by that site's editors alone and go as above: a settled place keeps neither name. The library keeps the original with its metadata, as for every upload, and the public copy has none (decision 82). The name isn't put in the credit field by itself: an editor writes a credit. What has been deleted stays in the database's own backups for up to seven days; the files are in no backup. Nothing records that a link was opened.

## What could go wrong, and what holds it

| Risk | What holds it |
|---|---|
| Storage is filled, or its cost run up | Finished files: the count is taken before an address is given and never given back; the size is the bucket's own; ten requests to a tenant; closing stops new addresses at once. **Unfinished parts and traffic are not bounded by this:** to be known on the hosted service before any client has the switch |
| Traffic out of Storage is run up through our server | A file is fetched for judging at most three times, and once when it is taken |
| The link is used as a drop for sharing files | Nothing sent can be read back by whoever sent it, or by anyone without a session |
| Unlawful or hurtful material | It is private to that site's editors, declined with one press, and deleted within 60 days of arriving at the most. **It has been in the project meanwhile.** „Hjálp“ says what to do: not to decline it, and to get in touch |
| A file made to harm the reader, or to use up the server | No image library reads a file nobody has taken; our own reading is linear in its size, and of one file at a time on an instance. The editor's browser draws it, as it would a picture in a mail |
| A file that says it is a picture and is something else | The bucket takes the three types by name only (tried: a page of HTML called a JPEG is stored). Our own reading settles what it is before any address for reading is made |
| A file is changed between the check and the taking | No overwriting, the hash is compared, and the bytes are judged anew when taken |
| A path outside its folder, or another tenant's | The person never names a path; the ids are the server's; the address is for that path alone |
| A page or a program sends in somebody's name | The routes take JSON from the page's own origin only; the key is in the body; no cookie is used |
| An address is used after the request is closed, or after its file was declined | It can't be revoked (tried). No new address for reading is made for it, and the sweep deletes it. **For up to five minutes** an address for reading that was made before the decline, and is still in that editor's browser, would show what came instead: one of the three types by name, unjudged, to that editor alone, and never taken |
| The link is guessed or leaks | 256 bits; the fragment is in no log or referrer; what a leak gives is the right to send photos, and with it to use up the 40 places. The editor closes the request and makes another |
| The person sends somebody else's picture | Can't be known by the CMS. The page says what sending means |

## What was tried, 2026-12-31

On a local stack, Storage 1.84.25, with a private bucket that has no policy. **Not yet on the hosted service:** that is done on `demo` when the release is out and its switch is on there.

| Tried | Found |
|---|---|
| A signed address, used for its own path | Stored |
| The same address a second time; with a header asking to overwrite | Refused: the file exists |
| Its token on another path, and on another bucket | Refused: the signature |
| A type outside the three; no type at all | Refused |
| A file over the bucket's size, in one request and in parts, with the length declared and without | Refused |
| A page of HTML that calls itself a JPEG | **Stored, and served as `image/jpeg`.** The type is ours to judge |
| Without a session: read, list, delete, ask for an address to read or to write | Nothing read, nothing listed, nothing deleted, no address |
| The upload token used to read | Refused |
| The same address after the server deleted its file | **Stored again,** for the address's two hours. The sweep's to remove |
| Thirteen resumable uploads begun on one address, none finished | **All accepted.** No row exists for any until it is finished |
| A second resumable upload finished on a path that has a file by now, with and without a header asking to overwrite | Refused: the file exists |

**Image transformations stay off** (decision 120.4). They were the first answer for the tray's pictures, and are a setting of the whole project: on, anybody can have any public image resized through a public address, there are 528 of those, the plan allows 100 source images a month, and with the spend cap on an allowance that is used up refuses the rest of the month and, repeated, can restrict the organisation.

## Guarantee text that changes

- **§4.3:** two tables, the requests and their places.
- **§4.5:** the exact grants on them, and in the list of what an editor does through the privileged zone: the tray's addresses, taking a file out of it, declining.
- **§4.6:** the complete set of an editor's writes gains opening and closing a request, taking and declining.
- **§5.6, the table of buckets:** a fourth row, `media-inbox`, read by the privileged zone alone and written through signed addresses the server makes. And that a file nobody has taken is read by our own code only.
- **§8.1:** the routes that answer without a session gain the request's; the privileged zone gains making addresses to write and to read, and reading, judging and deleting what came.
- **§8.3:** the typed name, the files' names and the photos that wait; offboarding takes the bucket's folder and the rows with it.
- **§8.5:** somebody who holds a link joins the personas the tests play.

Each is amended in the change that makes it true (decision 113.11).

## How it is built and checked

One migration (the bucket, without a policy, two tables, the functions, the switch), one public page with three routes, one tray, one step in the sweep. One branch and one pull request. The independent security review and the check against the architecture; the rule above tried in random orders; the database suite and the upgrade rehearsal; the full browser suite once; then a dark release behind `photo_request`, the trials above repeated on `demo`, and Einar's look at the sender's page and the tray before it merges.

## Words

Einar's, for the sender's page: „Myndum sem ekki eru teknar í myndasafnið er eytt innan 30 daga frá lokun beiðninnar.“ The rest of the copy goes to him in one batch with the screens.
