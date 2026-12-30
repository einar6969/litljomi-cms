# A photo request link: the security design (MD-10)

**Status: a proposal, written 2026-12-30 in Einar's absence. Nothing of it is built.** His disposition of MD-10 in [opportunities.md](../opportunities.md) is "Pursue, after PP-01 and subject to a security design of its own", and the programme leaves it to him to accept the change of the security boundary with that design. This is the design, corrected after an independent security review of its first text. What needs his word is at the end.

## What it does

An editor writes what is needed („Þrjár myndir af inngangi hússins, á breiddina“), by when, and optionally a shape and a smallest size. The CMS gives them a link, which they send themselves. The person who gets it needs no account: they open the page, read what is asked, type their name and add photos. The photos land in a tray that only the editors of that site see, marked „Bíður yfirferðar“. An editor takes a photo into the library or declines it. Nothing is in the library, in a draft or on the site until then.

## What is new at the boundary

Today everything in Storage is written by an editor with a session or by the worker. Here somebody who has no account, and whom nobody has vetted, puts bytes into the project. PP-01's reader gave a name and a comment; this person gives files. So the design rests on four things: they can write to one place and read nothing back; the number and size of the files are bounded before the first byte; nothing trusts them; and it reaches the library only by an editor's act, through the door every upload uses.

## The parts

**A bucket of its own, `media-inbox`, with no policy at all.** Private. 20 MB to a file, enforced by the bucket; JPEG, PNG and WebP, which the bucket checks only by what the upload says of itself, so the type is the server's to judge. No PDF. Written only through signed upload addresses that the server makes, one for each file, for one exact path (`{tenant}/{request}/{file}`, all three ids chosen by the server) and never with permission to overwrite. **No editor's session can read it, list it or sign an address into it:** the tray is read through a named entry of the privileged zone, which asks for the session, the membership and an active tenant each time. `media-private` is untouched: still written by editors alone.

**The link.** As PP-01's: 32 random bytes in the address's fragment, only the SHA-256 stored, every act a POST with a JSON body from the page's own origin, one and the same answer for unknown, closed, over and refused. It works while the request is open, its days are not over (14 from the start, 30 at most), the tenant is active, the switch `photo_request` is on, and whoever made it is still a member. An editor who has left and knows a colleague's link can use it as anybody can who has it.

**A place is reserved before an address is given.** The database, under the request's row lock, counts every place ever reserved, used or not, and stops at 40 to a request. A failed upload is tried again on the same place. At most ten requests in a tenant are open **or still hold files**, counted under a lock on the tenant. So one request holds at most 40 × 20 MB = 800 MB of finished files, and a tenant 8 GB, at any moment. The declared size, type and name are checked for the person's sake and trusted for nothing.

**What the count doesn't bound:** unfinished uploads and repeated traffic. One signed address can start any number of uploads in parts, and those parts have no row that the count or the sweep could see. Whether the host refuses such uploads for a bucket, and when it clears unfinished parts, is to be tried before anything is built. If neither has a good answer, this is an open cost risk that Einar accepts or doesn't.

**A place has four states: reserved, being judged, waiting, settled.** It is claimed for judging once, under a lock, and settled is final. When the person's page says that a file has arrived, the server judges it. If the page was closed before that, the sweep judges the file or deletes it, within 26 hours of the last address given for that place. One left half judged by a crash is settled by the sweep in the same way, and its file deleted.

**Judging a stranger's file.** This is the part that needs the most care, for the process that does it serves every client and holds the secret key.
- **Our own code reads first,** before any image library sees the file: its signature and its dimensions, by following the file's structure. Anything but the three types, or over the limits on pixels and memory, is deleted there. The library keeps limits of its own as well, since a header can say one thing and the file hold another.
- **The library's other decoders are blocked,** so that it can't be led to read an SVG or anything else.
- **One at a time, in a queue apart from the editors' own,** so that a flood on one link takes no place in theirs. A file is fetched only when its turn comes.
- **In a process without the secret key,** if a trial shows that this can be done where the CMS runs. If it can't, a flaw in the image library would be met in a process that holds the key. That is named in the first question below.

This covers files that nobody has chosen. **Once an editor accepts one, the same bytes are read by the ordinary registration, and at publish by the worker, in processes that hold the key, as every upload is.** A file made to look harmless until then would be met there.

Then type, size, dimensions and hash are recorded from the bytes. A file that isn't what it should be is deleted at once and the person told why. One that is smaller than asked, or of another shape, is taken and marked: the editor decides.

**What the person sees again:** the names of the files sent from this page while it is open. Never a picture, an address of one, the tray, the library, or what others sent on the same link. A link can therefore not be used to pass files on.

**The tray.** For each request the files, as thumbnails the server makes when the file is judged and keeps beside it in the same bucket. The original's bytes never go to an editor's browser from the tray. „Taka í safn“ claims the place under a lock, so that two editors can't both do it; the privileged entry reads the bytes and checks that their hash is the one judged; then they are written to `media-private` **with the editor's own session, under the policy there is today,** and registered by the same code as an ordinary upload, which reads and judges them anew. Then the file in the tray is deleted. „Hafna“ deletes it at once, through the privileged entry, since no policy lets an editor delete.

**What goes when.** A declined file at once; an accepted one when it is registered; everything else 30 days after the request is over, which is when it was closed or its last day, whichever came first. That is 60 days from arrival at the very most. A request in which nothing is left is deleted, name and all. The sweep does this whatever the switch or the tenant's status says, and removes every object in the bucket that no unsettled place names, as its file or its thumbnail, by listing the bucket and not the rows. That matters because **a signed upload address can't be taken back:** it lives for two hours, and an upload that was begun in parts may finish up to 24 hours after that. What arrives after a request is closed is shown to nobody, and is deleted by the sweep.

**Mail:** none. Decision 113.3 lists the mails there are, and photos arriving isn't one. A line in „Bíður þín“ says how many wait.

## What is stored about people

The name the person typed (at most 80 characters, shown as typed and unverified), the files' names, and the photos with their metadata, which can hold a place and a camera's owner. Both are seen by that site's editors alone and go as above. The library keeps the original with its metadata, as for every upload, and the public copy has none (decision 82). The name isn't put in the credit field by itself: an editor writes a credit. What has been deleted stays in the database's own backups for up to seven days. Nothing records that a link was opened.

## What could go wrong, and what holds it

| Risk | What holds it |
|---|---|
| Storage is filled, or its cost run up | Finished files: the count is taken before an address is given and never given back; the size is the bucket's own; ten requests to a tenant that are open or hold files; closing stops new addresses at once. **Unfinished parts and traffic are not bounded by this** |
| The link is used as a drop for sharing files | Nothing sent can be read back by whoever sent it, or by anyone without a session |
| Unlawful or hurtful material | It is private to that site's editors, declined with one press, and deleted within 60 days of arriving at the most. **It has been in the project meanwhile:** see the questions |
| A file made to harm the reader, or to use up the server | Our own reading of signature and dimensions first; three decoders and no others; a queue of its own; a process without the secret key if that can be done. The editor sees a thumbnail made by the server |
| A file is changed between the check and the acceptance | No overwriting, the hash is compared, and the bytes are judged anew when accepted |
| A path outside its folder, or another tenant's | The person never names a path; the ids are the server's; the address is for that path alone |
| A page or a program sends in somebody's name | The routes take JSON from the page's own origin only; the key is in the body; no cookie is used |
| An address is used after the request is closed | It can't be revoked. Nothing shows the file, and the sweep deletes it |
| The link is guessed or leaks | 256 bits; the fragment is in no log or referrer; what a leak gives is the right to send photos, and with it to use up the 40 places. The editor closes the request and makes another |
| The person sends somebody else's picture | Can't be known by the CMS. See the questions |

## Guarantee text that would change

- **§4.3:** two tables, the requests and their places.
- **§4.5:** the exact grants on them, and in the list of what an editor does through the privileged zone: reading the tray, taking a file out of it, declining.
- **§4.6:** the complete set of an editor's writes gains opening and closing a request, accepting and declining.
- **§5.6, the table of buckets:** a fourth row, `media-inbox`, read by the privileged zone alone and written through signed addresses the server makes.
- **§8.1:** the routes that answer without a session gain the request's; the privileged zone gains making upload addresses, and reading, judging and deleting what came.
- **§8.3:** the typed name, the files' names and the photos that wait; offboarding takes the bucket and the tables with it.
- **§8.5:** somebody who holds a link joins the personas the tests play.

Decision 113 names the Guarantees that may change with the increments it approved, and this isn't among them. So these are Einar's to approve in words. The design builds on the shared preview's (§7.5), and follows its release.

## How it would be built and checked

One migration (the bucket, without a policy, two tables, the functions, the switch), one public page, one tray, one step in the sweep. The probes to run first: that the bucket's limits hold for signed uploads and for uploads in parts, also where no type is given; that parts can be refused, or when they are cleared; that an address for one path writes no other and reads nothing; that nothing is overwritten; whether the judging can run without the secret key. The local stack answers some of them, and the hosted service has to answer the rest, on `demo`. Then the independent security review, the full suite and a dark release behind `photo_request`, as for the rest of Phase V.

The two halves can be built apart. What the field needs (shape, smallest size, an example) is also useful to an editor without any link, and touches no boundary.

## What needs Einar's word

1. **The new actor, the bucket and the reading of strangers' files on our server,** and with them the changes of Guarantee text above. Recommended: accept as written, on the condition that the judging runs without the secret key. If the trial says that it can't, the question comes back to him before anything is released. **What remains either way:** a file that an editor has accepted is read by the image library in processes that hold the key, as every editor's upload is today, only now its maker is a stranger. Moving those reads out too would remove that, and is a larger piece of work of its own.
2. **The page's words to the sender.** Two things. That the sender has the right to the photos and allows the site to use them: a legal statement in the client's name, so the words are his, and perhaps the client's. And who receives the photos, that a place recorded in them comes along, and how long they are kept.
3. **The limits:** 40 files to a request; ten requests to a site that are open or hold files; 14 days, 30 at most; 30 days in the tray afterwards. For one site that is 8 GB of finished files at the worst, and for a short while a little more, if files arrive late on addresses still valid, until the sweep has run. Storage is shared by all the clients. What the count doesn't bound is said above.
4. **Strangers' material in the project.** Files nobody has looked at could lie in our storage for up to 60 days. Whether the agreements with clients should say so is his to judge, and so is what an editor should do with something unlawful: „Hafna“ destroys it at once, which may not be what the law wants.
