# „Deila forskoðun“: the design (PP-01)

**Status: written 2026-12-30 in Einar's absence** (decision 118), from his disposition of PP-01 in [opportunities.md](../opportunities.md) and from step 3 of increment 10 in [phase-v-programme.md](phase-v-programme.md). He has not seen it. It is deleted when the release closes; what holds then stands in the architecture.

## What it does

An editor makes a link and sends it themselves to somebody without an account. The link opens a page of the CMS with the editor's question, a way to the preview, and „Í lagi“ or „Þarf að breyta“ with a comment. One entry, view only, seven days, closed at any time. The reader sees the version that was shared and nothing later, until an editor chooses to update what the link shows. An answer belongs to the version it was given on, and the entry says when the draft has changed since. Publishing never waits for an answer.

## The parts

**The key.** 32 random bytes, made on the server when the link is made, given to the editor once and stored only as its SHA-256. The address is `/shared-preview#<key>`: a fragment never reaches a server, a log, a `Referer` or a program that fetches links to show a card. The page itself is the same for everybody, reads nothing by itself on a GET, and sends the key in the body of a POST. A key that has been lost is replaced, not shown again: a new link ends the old.

**One open link per entry.** The row (`cms.shared_previews`) holds the tenant, the entry, who made it, the question, the key's hash, a frozen copy of the draft (data, schema version, draft version) and of what the library says of its files (caption, credit, alt text, focal point), a number that goes up each time the copy is replaced, when it ends and when it was closed. The database copies both from the entry and the library itself, under the entry's lock and at the version the editor had on the screen; no content comes from the caller.

**A link works while all of this holds,** asked in one place and on every request: it is not closed, its seven days are not over, the entry is not in the trash, the tenant is active, the switch `shared_preview` is on, and the person who made it is still a member. Anything else gives one and the same answer, that the link is no longer open, and an unknown key gives that too.

**The preview.** The ordinary ten-minute site token, whose `entry_id` is **the link's own id**. The preview endpoint asks first whether the id is a link's. If it is, it serves the frozen copy or refuses; it never goes on to the entry. If it is not, everything is as before. So a token made from a link can't show the live draft, a token made for an editor can't show a frozen copy, and closing a link stops an open preview at its next request. The frozen copy goes through the same function as every draft (`judgeDraft`), so it is judged, marked and projected in the same way. Its answer leaves out `entryUrl` and `fields`: an outsider gets no address in the CMS and no „Breyta“.

**The answer.** A name as typed (at most 80 characters), a verdict, a comment (at most 2,000; needed with „Þarf að breyta“), and the number of the copy it was given on. It belongs to the version seen: the page sends one only for a copy that was opened from it, and says so until then. When that copy has been replaced since, the answer is refused and the reader asked to look at the newer one. At most 20 answers to a link. It is kept as long as the entry, any editor can remove it, and it is shown as plain text with the words that the name is as it was typed.

**The mail.** When an answer arrives, the person who made the link gets one mail that says so and leads to the entry. Nothing the reader typed is in it. It goes through `cms.editor_mails` and waits for the switch `publish_mail`, as the others do.

**What goes when.** Closing a link and moving the entry to the trash end it at once and delete the frozen copy; the sweep does the same when the seven days are over. A link that ended with no answer is deleted with it.

## What is stored about people

A reader's typed name and comment, beside the entry, for the editors of that site alone. Nothing records that a link was opened, by whom or how often: that would be a record of somebody's doings (decision 117.3). The person who made the link is stored, since the mail goes to them and their access is asked; the editor does not show it (117.1).

## Guarantee text that changes (§7.5)

- "Minting a token is the authorization check for preview" gains the second way in: a link's key, checked by its hash, mints a token for that link's frozen copy alone.
- "The token covers that entry's draft as it is saved at the time of each request" is said of an editor's token. A link's token covers the frozen copy, whatever is saved later.
- "The preview endpoint returns only what its token covers" gains what a link's answer leaves out.

Einar's disposition says the first two in his own words; nothing further is decided here.

## What could go wrong, and what holds it

| Risk | What holds it |
|---|---|
| A link is forwarded | It proves access, not identity (PP-01). One entry, seven days, closable; the name is said to be unverified |
| A key leaks from a log or a referrer | It is in the fragment and in POST bodies only, never logged; the page sends no referrer |
| A program that opens links answers or ends something | A GET does nothing. Every act is a POST with a JSON body from the page's own origin |
| A token from a link shows something else | The id is a link's, looked up first, and never falls through |
| A closed link goes on showing the draft | The link is asked on every request to the endpoint, not only when a token is made. What the browser has already drawn stays drawn |
| An expired preview shows the published page in its place | SDK 0.5.0 sends the browser to the page that says it has ended, and 0.5.1 also a tab that is loaded again, or draws another page in itself, after another preview was opened in the same browser. The switch goes on for a tenant only when its site runs 0.5.1 |
| A caption written after the link was made reaches the reader | The files' details are frozen with the draft. Other entries are read as published, never as drafts |
| Pictures of the draft | Signed addresses that live no longer than the token, as in every preview. One already handed out works until then, at most ten minutes after a link is closed |
| Somebody fills an editor's inbox or entry | 20 answers to a link; one mail to an answer; no text of theirs in a mail |
| An editor who has left goes on reading | The link ends with their membership |
| The CMS's error answers tell which links exist | One answer for unknown, closed, expired and refused |

## The same release

**ST-01, „Svona birtist færslan“.** What a shared link and a search result will look like, read from the site's own preview page. The server makes the editor's own preview token, opens the site's preview route with it and follows redirects on that site's own origin only, reads the head within limits of time and size, and takes the picture only from the site or from our own storage. Behind a switch, `share_card`, because no client's site has been tried.

**SI-02, „the quiet day“.** When „Bíður þín“ is empty, the start page says so, and names what was looked at and when. It names a check only when its read succeeded; a read that failed is said to have failed, as today, and then the day is not quiet.
