# A photo request link: the security design (MD-10)

**Status: a proposal, written 2026-12-30 in Einar's absence. Nothing of it is built.** His disposition of MD-10 in [opportunities.md](../opportunities.md) is "Pursue, after PP-01 and subject to a security design of its own", and the programme leaves it to him to accept the change of the security boundary with that design. This is the design. What needs his word is at the end.

## What it does

An editor writes what is needed („Þrjár myndir af inngangi hússins, á breiddina“), by when, and optionally a shape and a smallest size. The CMS gives them a link, which they send themselves. The person who gets it needs no account: they open the page, read what is asked, type their name and add photos. The photos land in a tray that only the editors of that site see, marked „Bíður yfirferðar“. An editor takes a photo into the library or declines it. Nothing is in the library, in a draft or on the site until then.

## What is new at the boundary

Today everything in Storage is written by an editor with a session or by the worker. Here somebody who has no account, and whom nobody has vetted, puts bytes into the project. PP-01's reader gave a name and a comment; this person gives files. So the design rests on four things: they can write to one place and read nothing back; what they write is bounded before the first byte; nothing trusts it; and it reaches the library only by an editor's act, through the door every upload uses.

## The parts

**A bucket of its own, `media-inbox`.** Private. JPEG, PNG and WebP, 20 MB, both enforced by the bucket. No PDF. Written only through signed upload addresses that the server makes, one for each file, for one exact path (`{tenant}/{request}/{file}`, all three ids chosen by the server) and never with permission to overwrite. Members of the tenant may read their own tenant's folder; nobody else, and nobody through a policy may write or delete. `media-private` is untouched: still written by editors alone.

**The link.** As PP-01's: 32 random bytes in the address's fragment, only the SHA-256 stored, every act a POST with a JSON body from the page's own origin, one and the same answer for unknown, closed, over and refused. It works while the request is open, its days are not over (14 from the start, 30 at most), the tenant is active, the switch `photo_request` is on, and whoever made it is still a member.

**A place is reserved before an address is given.** The database, under the request's row lock, counts every place ever reserved, used or not, and stops at 40 to a request; at most ten requests are open in a tenant at a time. So the most one link can put into Storage is 40 × 20 MB = 800 MB, whatever its holder does, and what one tenant can have waiting is 8 GB. The declared size, type and name are checked for the person's sake and trusted for nothing.

**After the upload** the page says that the file has arrived. The server reads the object back and derives type, size, dimensions and hash from its bytes with the same `inspectImage` as every upload. A file that isn't what it should be is deleted at once and the person told why. One that is smaller than asked, or of another shape, is taken and marked: the editor decides.

**What the person sees again:** the names of the files sent from this page while it is open. Never a picture, an address of one, the tray, the library, or what others sent on the same link. A link can therefore not be used to pass files on.

**The tray.** For each request the files, as thumbnails the CMS server makes from the bytes, as for any image; an editor's browser never opens the original from the tray. „Taka í safn“ copies the bytes to `media-private` **with the editor's own session, under the policy there is today,** and registers them through the same code as an ordinary upload, which reads and judges them anew. Then the file in the tray is deleted. „Hafna“ deletes it at once.

**What goes when.** A declined file at once; an accepted one when it is registered; everything else 30 days after the request is over. A request in which nothing is left is deleted, name and all. The sweep does this, and also removes every object in the bucket that no waiting place names. That matters because **a signed upload address can't be taken back:** it lives for two hours, and an upload that was begun in parts may finish up to 24 hours after that. What arrives after a request is closed is never shown, and is deleted by the sweep.

**Mail:** none. Decision 113.3 lists the mails there are, and photos arriving isn't one. A line in „Bíður þín“ says how many wait.

## What is stored about people

The name the person typed (at most 80 characters, shown as typed and unverified) and the photos with their metadata, which can hold a place and a camera's owner. Both are seen by that site's editors alone and go as above. The library keeps the original with its metadata, as for every upload, and the public copy has none (decision 82). The name isn't put in the credit field by itself: an editor writes a credit. Nothing records that a link was opened.

## What could go wrong, and what holds it

| Risk | What holds it |
|---|---|
| Storage is filled, or its cost run up | The count is taken before an address is given and never given back; size and type are the bucket's own; ten open requests to a tenant; closing stops new addresses at once |
| The link is used as a drop for sharing files | Nothing sent can be read back by whoever sent it, or by anyone without a session |
| Unlawful or hurtful material | It is private to that site's editors, declined with one press, and deleted within 30 days. **It has been in the project meanwhile:** see the questions |
| A file made to harm the reader | Images only, by their bytes; the editor sees a thumbnail made by the server. The decoder is the one that reads editors' uploads, with the same limits on pixels, memory and time. **Its input now comes from strangers,** so it must be kept up to date, and is started only for a file whose type, size and dimensions passed |
| A file is changed between the check and the acceptance | No overwriting, and the bytes are judged anew when accepted |
| A path outside its folder, or another tenant's | The person never names a path; the ids are the server's; the address is for that path alone |
| A page or a program sends in somebody's name | The routes take JSON from the page's own origin only; the key is in the body; no cookie is used |
| An address is used after the request is closed | It can't be revoked. Nothing shows the file, and the sweep deletes it |
| The link is guessed or leaks | 256 bits; the fragment is in no log or referrer; what a leak gives is the right to send photos, no more |
| The person sends somebody else's picture | Can't be known by the CMS. See the questions |

## Guarantee text that would change

- **§5.6, the table of buckets:** a fourth row, `media-inbox`, read by members of the tenant in the path, written through signed addresses the server makes.
- **§8.1:** the routes that answer without a session gain the request's; the privileged zone gains the making of upload addresses.
- **§8.3:** the typed name, and photos that wait.

Decision 113 names the Guarantees that may change with the increments it approved, and this isn't among them. So these three are Einar's to approve in words.

## How it would be built and checked

One migration (the bucket, its read policy, two tables, the functions, the switch), one public page, one tray, one step in the sweep. The probes to run first, on a local stack: that the bucket's limits hold for signed and for resumable uploads; that an address for one path writes no other; what a finished upload does after its object was deleted. Then the independent security review, the full suite and a dark release behind `photo_request`, as for the rest of Phase V.

The two halves can be built apart. What the field needs (shape, smallest size, an example) is also useful to an editor without any link, and touches no boundary.

## What needs Einar's word

1. **The new actor and the bucket,** and with them the three changes of Guarantee text above. Recommended: accept as written.
2. **The page's words on rights.** Recommended: one sentence before sending, that the sender has the right to the photos and allows the site to use them. It is a legal statement in the client's name, so the words are his, and perhaps the client's.
3. **The limits:** 40 files to a request, ten open requests to a site, 14 days with 30 at most, 30 days in the tray. They bound cost: 8 GB for one site at the very worst.
4. **Strangers' material in the project.** Files nobody has looked at would lie in our storage for up to 30 days after a request is over. Whether the agreements with clients should say so is his to judge.
