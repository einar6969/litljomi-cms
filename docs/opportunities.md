# Product opportunity inventory

Every known opportunity to improve Litljómi CMS for the people who use it: 103 records in eight domains, from two discovery reviews made on 28 December 2026. This is the single reference for evaluating and choosing product work. It is not a roadmap, and **nothing in it authorizes work.**

**Einar is setting the dispositions,** record by record, since 28 December 2026. A record still marked Open is undecided. Pursue in part names what is chosen and what is still open; an open part is neither deferred nor rejected. Pursue means the opportunity belongs in the product; it does not start the work. The choice is Einar's, recorded in the last column of each table: Pursue, Explore further, Defer or Reject. A decision that follows from a record is written in [decisions.md](decisions.md) as any other, and the record's disposition is changed in the same change. The section "Independent assessment" is advice from the review and decides nothing.

What binds is unchanged by this document: the Guarantees in [architecture.md](architecture.md), Einar's decisions in [decisions.md](decisions.md), and the rules in `CLAUDE.md`. Where a record touches one, its row says so, and the ruling comes before the work. What is true of the product now is in [status.md](status.md); this page says what it could become.

**Sections:** How to read a record · the eight domains (WR, NV, MD, CK, TM, ST, PP, SV) · Larger capabilities · Constraints and earlier decisions · Retained observations and considerations · Independent assessment · Completeness and traceability · The discovery behind this inventory

## How to read a record

Each row is one opportunity. Its identifier is stable: two letters for the domain and a number, such as `WR-03`. Identifiers are never reused, and a new record takes the next number in its domain.

| Column | What it holds |
| --- | --- |
| Opportunity | A title, then what would be built or changed |
| Need and benefit | The problem an editor or client has today, and what improves |
| Evidence and sources | The kind of evidence, the confidence in it, the original findings it comes from, and the main outside reference |
| Value · Effort | A first estimate. Value to users is High, Medium or Low. Effort is S (days), M (one to two weeks) or L (longer, or a design and decision first) |
| Bears on it | Related records, earlier decisions and Guarantees, and questions that need an answer |
| Disposition | Open until Einar sets it: Pursue, Explore further, Defer or Reject |

**Original findings** are cited as `I-A2` for Phase I and `II-S7` for Phase II. The letters repeat between the two reports, so the numeral matters.

**Evidence is one of four kinds:**

- **Deficiency:** a shortcoming verified in the product, either seen in the running editor or read in the code.
- **Hypothesis:** reasoned, not yet verified.
- **Shown elsewhere:** another product or institution does this, on a page a research stream opened.
- **Concept:** an original idea; no product was found doing it.

A record can carry two kinds, for example a verified deficiency whose proposed remedy is shown elsewhere.

## WR. Writing and the form

Eighteen records about the moment of writing: the gestures, guidance and safety an editor meets inside an entry. Most are small, and none adds a screen.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| WR-01 | **Links by paste, by typing and by ⌘K.** A URL pasted over selected words links them; a typed address becomes a link; ⌘K inside a text opens „Tengill“ and stays search elsewhere. | These are the linking habits people bring from Word, Gmail and Docs. Today the address stays plain text and ⌘K takes the caret out of the text. | Deficiency, seen and read (`autolink` and `linkOnPaste` are off in `tiptap.ts`). High confidence. I-A1, I-A2 | High · S | Why the two settings are off is not recorded; link validation may be the reason. NV-03 shares the ⌘K key | **Pursue.** ⌘K opens „Tengill“ only when words are selected or the caret is in a link; otherwise it stays search |
| WR-02 | **Link to another entry from a text.** Pick an entry in the link control of rich text, as the link field already allows. | Editors paste full addresses, which is slower and unchecked. | Deficiency, read: the format has entry links and the editor cannot make one (status page, “Not built”). High. I-A3 | Medium · M | CK-03 and ST-06 gain from entry links being real references | **Pursue.** Designed together with WR-01, since both change the link control |
| WR-03 | **Length guidance: a counter near a limit, or a soft target.** A count appears in the last fifth of a hard limit. Where the module prefers, a field says „um 25 orð“ with a thin bar instead. | Limits are enforced today by silently cutting typed or pasted text, so a truncated name can go live. | Deficiency, read (`maxLength`, no counter). Remedy shown elsewhere: [Ulysses goals](https://help.ulysses.app/goals). High. I-A4, II-C8 | Medium · S | Two forms of one need; a module would choose per field | **Pursue.** Pasted text that is too long is never cut silently: the editor says what did not fit. The soft target is used only where the site’s design calls for it |
| WR-04 | **Help in the form: under any field, and only when it applies.** Every field kind can carry a help line, and a line can depend on another field’s value: „Þú valdir viðburð: bættu við lokatíma.“ | Only image fields show help, and all modules hold seven help lines. The client’s PDF handbook explains what the form could say in place. | Deficiency, read (`field-kind.ts`). Conditional help shown elsewhere: [Kirby’s info field](https://getkirby.com/docs/reference/panel/fields/info). High. I-A5, II-C9 | High · S to M | Help text is editor copy, approved by Einar in batches. Starts moving the handbook into the product; see SV-02 | **Pursue,** both parts. Help is written only where an editor could plausibly hesitate |
| WR-05 | **Readiness before publishing.** A quiet line, „3 atriði vantar til að birta“, links to each gap. On the preview, gaps are pinned where they show, with „fara í fyrstu villu“. | Required fields are checked only at publish, so the editor presses and is refused. Drafts stay lenient. | Deficiency, read (validation at publish). Preview annotations shown elsewhere: [Wagtail](https://docs.wagtail.org/en/stable/releases/7.4.html). High. I-A6, II-C4 | Medium · S to M | The preview half depends on PP-03, since preview is refused for an unfinished draft (§7.5). CK-01 uses the same place | **Pursue in part:** the line in the form, which appears only once the editor has started writing. **Open:** the marks on the preview, decided together with PP-03 |
| WR-06 | **Fields that know what they hold.** Email, phone and address formats, and rules across fields such as an end date not before the start. | A mistyped address on a contact page publishes without comment. | Deficiency, read: no format or cross-field rules in the schema. High. I-A7 | Medium · M | A schema change: a breaking change needs a version and a transform, and a field name is never reused with another meaning (§5.3) | **Pursue,** the rules across fields included. A format that looks wrong gives a notice, not a refusal |
| WR-07 | **Times in the site’s time zone.** A date-time is entered and shown in the site’s zone, not the computer’s. | An editor abroad publishes the wrong hour. | Deficiency, seen: „Tími í tímabelti tölvunnar þinnar“. High. I-A8 | Low now · S | — | **Pursue.** |
| WR-08 | **Every date says how far away it is.** Beside the field: „föstudagur, eftir 6 daga“ or „fyrir 3 vikum“. | A wrong year or weekday is caught at a glance. | Shown elsewhere: [Google Docs date chips](https://support.google.com/docs/answer/10710316?hl=en). High. II-C1 | High · S | CK-05 checks a weekday written in text against the date | **Pursue.** |
| WR-09 | **Dates typed as words.** „næsta fimmtudag kl. 20“ is understood and echoed in full before it is kept. | Faster than a calendar control, and closer to how people think of dates. | Shown elsewhere: [Things](https://culturedcode.com/things/support/articles/9780167/), [Fantastical](https://www.macstories.net/reviews/fantastical-for-iphone-review/). Medium: Icelandic parsing is untested. II-C2 | Low to Medium · M | Would replace native date inputs; WR-08 is the cheaper part | Open |
| WR-10 | **„Afrita færslu“, with this year’s version.** Copy an entry. The copy lists every date, price and name it carries, and each is confirmed or changed before publishing. | Events, yearly items and staff repeat; today editors retype. A plain copy lets old dates ride along. | Deficiency, seen: „Meira“ has no copy. Habit of reusing old pages observed in [a forum thread](https://news.ycombinator.com/item?id=45081752). Confirmation step is a concept. High. I-A9, II-T10 | High · S to M | The copy alone is the smaller part. TM-08 offers last year’s entry at the right time | **Pursue.** |
| WR-11 | **Turn an entry into another type.** Copy an event into a news item; matching fields carry over and the product says which did not. | Saves retyping when one thing becomes another. | Shown elsewhere: [Sanity](https://www.sanity.io/docs/user-guides/field-copy-and-paste). High that it exists; fit is modest. II-I11 | Low · M | Builds on WR-10 | Open |
| WR-12 | **No entry until something is written.** „Ný færsla“ creates nothing until the first keystroke, or an untouched empty draft removes itself. | Abandoned „Án titils“ drafts collect under „Bíður þín“ and dilute it. | Deficiency, seen (two on demo’s start page) and read (`actions.ts`). High. I-A10 | Medium · S to M | — | **Pursue.** |
| WR-13 | **Save on the way out.** Flush the pending save when the tab closes or hides. | Auto-save waits 1.5 s; the last sentence before closing a laptop can be lost with no sign. | Deficiency, read: no `pagehide` or `beforeunload` save. Figma treats a file as unsaved until the server confirms ([post](https://www.figma.com/blog/behind-the-feature-autosave/)). High. I-A11 | Medium · S | — | **Pursue.** |
| WR-14 | **Keys people already press.** ⌘S confirms „Vistað“, ⌘Enter publishes, and „?“ lists the keys. | Habit; nothing answers ⌘S today. | Deficiency, read: only ⌘K, `/` and arrow handlers. That the browser’s save dialog opens is a hypothesis. I-A12 | Low to Medium · S | A publish shortcut needs care beside the rule of one deliberate primary action | **Pursue in part:** ⌘S and „?“. **Open:** ⌘Enter to publish |
| WR-15 | **Undo that names itself.** „Afturkalla: mynd fjarlægð úr myndasafni færslunnar“, then the form scrolls to the place and marks it. | Form-level undo exists only inside rich text and for removed list items. | Deficiency, read. Shown elsewhere: [Apple’s guidance](https://developer.apple.com/design/human-interface-guidelines/undo-and-redo.md), [Linear](https://linear.app/changelog/undo-actions). High. II-C6 | Medium · M | Linear uses undo in place of most confirmations; the design system prefers confirmation proportionate to the damage | Open |
| WR-16 | **A safety copy of a replaced draft.** Keep the draft that „Skipta uppkastinu út“ or a restore overwrote, for a few days. | The replacement is final today; the product says „Ekki er hægt að afturkalla“. | Deficiency, seen. High. I-A13 | Medium · M | Architecture §10.2 excludes history inside a draft. This is a net, not history, and still needs Einar’s decision | Open |
| WR-17 | **A placeholder that cannot go live.** Type `XX` where a fact is missing; the spot is marked and publishing with one left asks first. | „Dagsetning XX“ never reaches the site. | Shown elsewhere: [Ghost](https://ghost.org/help/what-are-tk-reminders/), [Buttondown](https://buttondown.com/blog/2025-12-05-tk-reminders). High. II-S1 | High · S | Which marker suits Icelandic writers is open. Belongs with CK-01 | **Pursue.** It asks and never refuses, since „XX“ can be a Roman numeral |
| WR-18 | **Put the new item where it belongs.** Drag „Bæta við“ to a position in a list and the item is made there. | No add-then-move, in a form list or among 58 projects. | Shown elsewhere: [Things’ Magic Plus](https://culturedcode.com/things/support/articles/2803582/). High that it exists. II-C7 | Low to Medium · M | NV-01 is the simpler remedy for ordered entries | Open |

## NV. Finding and moving around

Seven records about lists, search and getting to the right place.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| NV-01 | **„Færa efst“ and „Færa í sæti…“.** Move an ordered entry to the top or to a numbered place in one action. | DLD orders 58 projects by hand; a new one travels a step or a drag at a time. | Deficiency, seen („Verk“, 58 cards with arrows). High. I-B1 | High for DLD · S | WR-18 is the richer alternative | **Pursue.** |
| NV-02 | **Sort a table by its columns.** Click a heading to sort by title, date or status. | Lists have one fixed order; finding the oldest item or sorting members by name is impossible. | Deficiency, read (no sort handler) and seen. High. I-B2 | Medium · S to M | CK-08 covers correct Icelandic sort order | **Pursue.** Includes correct Icelandic alphabetical order, from CK-08 |
| NV-03 | **Search that does things, remembers, and knows your words.** ⌘K opens on recent entries, finds files, and runs actions. „fela“ and „taka niður“ reach „Taka af vef“. An empty result says what was searched. | Search finds titles only; „birta“ returned „Engin færsla fannst“. | Deficiency, seen. Shown elsewhere: [Superhuman’s palette](https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/), [Storyblok](https://www.storyblok.com/cl/improved-content-search). High. I-B3, II-C5 | Medium · M | Shares ⌘K with WR-01 | **Pursue.** Extends decision 102.5: search reaches files and actions, beyond entry titles |
| NV-04 | **Search inside the text.** Find an entry by a phrase in its body. | Editors remember a phrase, not a title. LABAK has 64 news items. | Deficiency by decision: search is titles only. High. I-B4 | Medium, rising · M | Decision 102.5 and §10.2 set titles only. CK-08 adds matching across Icelandic word forms. SV-10 would show how often searches come up empty | Open |
| NV-05 | **Paging past 200.** Lists and the entry picker continue beyond 200 rows. | No client is near the cap; kept in view. | Deficiency, read (`MAX_ROWS = 200`). High. I-B5 | Low now · S | — | **Pursue.** |
| NV-06 | **Point at the site to edit it.** On the live site or the preview, a signed-in editor clicks a sentence and lands in its field. | The starting thought is “that page is wrong”, not “which list is this in”. | Shown elsewhere: [Webflow’s `?update`](https://webflow.com/updates/content-editing-improvements-bundle), [Ghost’s site toolbar](https://ghost.org/changelog/admin-toolbar.md), [Hygraph](https://hygraph.com/changelog). High. II-C3 | High · M | The SDK’s preview already carries a marker per field. On the live site it would need the site to know an editor is present; sites must not depend on the CMS except for preview (§7.3) | **Pursue in part:** from the preview. **Open:** from the live site |
| NV-07 | **Welcome back.** For someone who edits rarely: unfinished work, what a colleague changed since the last visit, what is due. A dot marks entries changed since you looked. | Occasional editors lose the thread between visits. | Shown elsewhere: [Google Docs](https://support.google.com/docs/answer/190843?hl=en). High. II-K5 | Medium · M | Extends „Bíður þín“. PP-07 marks changes made by Litljómi | Open |

## MD. Images and files

Fourteen records about getting pictures and documents in, describing them, and keeping them right.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| MD-01 | **An alt-text session, led by a question.** One queue: image large, one field, Enter for the next. The field starts empty and asks „Af hverju er þessi mynd hér?“, shows how the answer is read aloud, and offers „skrautmynd“ per use. | A live DLD project shows „5 án alt-texta“; lay editors do not know what to write. | Deficiency, seen. Method shown elsewhere: [W3C decision tree](https://www.w3.org/WAI/tutorials/images/decision-tree/). High. I-C1, II-S12 | High · M | **Correction kept:** Phase I suggested a machine-drafted text. [Microsoft Research](https://www.microsoft.com/en-us/research/publication/designing-tools-for-high-quality-alt-text-authoring/) found that starting from automatic text gave worse results than an empty box. Whether a use can be marked decorative today was not checked | **Pursue.** No machine-written text |
| MD-02 | **„Skipta um skrá“, asked at the right moment.** Replace a file everywhere it is used. Uploading a name that exists asks: replace the one used on three pages, or keep both? | A wrong photo or updated PDF means re-picking the new file in every entry. | Deficiency, read (no replace). Prompt shown elsewhere: [Air](https://help.air.inc/en/articles/5989742-explore-duplicate-detection), [Enable Media Replace](https://wordpress.org/plugins/enable-media-replace/). High. I-C2, II-I6 | High, most for PDFs · M | A Guarantee in §5.6 says a public file never changes and that replacing an image makes a new asset. So this is either a new asset put in at every use, or a change to that Guarantee; Einar’s decision. §5.6 also limits what may be promised about copies already public. A real owner’s [replaced PDF kept serving from cache](https://wordpress.org/support/topic/disable-pdf-caching/), so the confirmation must be earned. Air matches by file name only | Open |
| MD-03 | **A place for the current document.** „Nýjasta ársskýrsla“ or „Gildandi verðskrá“ is a slot with one lasting address; a new file replaces the old and earlier years are listed beneath. | Links to a yearly document break or go stale when the file is renewed. | Concept, supported by [NHS guidance](https://service-manual.nhs.uk/content/pdfs-and-other-non-html-documents) to link to a page, not a file. Medium. II-I7 | High for associations and firms · M | A model pattern for modules. The lasting address would be the slot’s, pointing at a new asset each time, since a public file never changes (§5.6 Guarantee). A PDF is reachable only as a rich-text link today (decision 90). Related: MD-02 | Open |
| MD-04 | **Phone photos as they come.** Accept or convert HEIC, and make the upload field state its accepted types. | HEIC is refused. Photos passed from a phone to a computer arrive as HEIC. | Deficiency, read (JPEG, PNG, WebP only). How often it happens is a hypothesis. I-C3 | High if frequent · S to M | **Correction kept:** iPhones convert to JPEG when the field lists its types and leaves HEIC out ([WebKit](https://bugs.webkit.org/show_bug.cgi?id=267277)), so the gap may be only files that reach a computer first. Test on a real phone before building. SV-10 would count refusals | Open |
| MD-05 | **The library grouped by entry.** A view that groups files by the entry that uses them, with no filing. | Folders and tags are designed and unbuilt, and they cost upkeep; the system already knows each file’s use. | Deficiency, read („Notkun“ exists per file). Grouping is a concept. Medium. I-C4 | Medium, rising with DLD’s library · M | Folders and tags are items B5 and B6 on the status page, undecided | Open |
| MD-06 | **Captions on images in a text.** Set the caption the format already carries. | Nothing in the editor sets it. | Deficiency, read (`rich-text-images.ts`). High. I-C5 | Low to Medium · S | — | **Pursue.** |
| MD-07 | **Rename a file.** Change the displayed name. | `IMG_4032.jpg` stays unfindable, since search matches the name. | Deficiency, read. High. I-C6 | Low to Medium · S | Sanity now names untitled assets consistently ([changelog](https://www.sanity.io/changelog)) | **Pursue.** |
| MD-08 | **Paste a picture from the clipboard.** Into the library or an image field. | A screenshot or copied image cannot be pasted. | Deficiency, read. High. I-C7 | Low · S | — | **Pursue.** |
| MD-09 | **Credit and caption read from the file.** Upload fills „Ljósmyndari“, „Myndatexti“ and alt text from the metadata a professional’s photo carries. | Removes typing, and credits photographers correctly. | Shown elsewhere as a standard: [IPTC photo metadata](https://iptc.org/std/photometadata/documentation/userguide/). High that the fields exist. II-I5 | High for DLD · S to M | Whether upload reads these fields today was not checked. The public copy is stripped of metadata by §5.6; reading at upload does not conflict | **Pursue.** |
| MD-10 | **A photo request link, with what the slot needs.** „Sendu myndirnar hingað fyrir föstudag“ goes to a photographer without an account. Files land in a tray marked „bíður yfirferðar“. The link can carry shape, minimum size and a good and a bad example. | Material sits with other people; it arrives by email in the wrong shape. | Shown elsewhere: [Dropbox file requests](https://help.dropbox.com/share/create-file-request), [Duda](https://www.duda.co/client-management), [Frontify’s do and don’t](https://help.frontify.com/en/articles/2388957-dos-and-don-ts). The slot specification is a concept. High. II-I2, II-I3 | High for DLD · M to L | An upload by someone without an account is a new kind of actor at the security boundary. The two parts can be built apart | Open |
| MD-11 | **The phone as this field’s camera.** The image field shows a code; the phone opens a one-button page and the photo appears in that field. | Capturing on site without transferring files. | Concept on the web, after [Apple Continuity Camera](https://support.apple.com/102332). Medium. II-I4 | Medium · M | Related: MD-04, MD-10 | Open |
| MD-12 | **What a PDF is, said for it.** The site shows „PDF, 2,4 MB, 18 síður“ unprompted. At upload: „Þetta skjal er skannað: enginn texti sem hægt er að lesa eða leita í.“ | Visitors know what they will open; editors learn a document is inaccessible. | Shown elsewhere: [GOV.UK](https://insidegovuk.blog.gov.uk/2014/12/16/improving-how-attachments-and-change-notes-display-on-publication-pages) (2014), [PAC checker](https://pac.pdf-accessibility.org/en). High. II-I8 | Medium · M | Decision 90: no viewer, thumbnails or page extraction for PDFs. A page count reads the file, so it touches that ruling | Open |
| MD-13 | **A warning for a picture that will look wrong here.** „Myndin er of lítil fyrir þennan stað“, said at the slot and never blocking. | An invisible failure is caught before publishing. | Shown elsewhere: [Sanity](https://www.sanity.io/changelog), [Cloudinary’s focus score](https://cloudinary.com/documentation/image_quality_analysis). High. II-I9 | Medium · S to M | The module’s `frames` already describe each slot | **Pursue.** Informs, never blocks |
| MD-14 | **Where a picture came from, asked once.** At upload: who took it and may we use it. „Veit ekki enn“ is allowed and shows later as a thing to settle. | Provenance in ten years; no copyright letters. | Shown elsewhere: [Guardian Grid](https://github.com/guardian/grid/discussions/3574), whose lesson is one plain status over many icons. High. II-P3 | Medium · S to M | Extends the existing credit field. Related: MD-09, PP-09 | Open |

## CK. Checks and assistance

Fourteen records about catching mistakes a non-expert would not look for, Icelandic language quality, and help from machines.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| CK-01 | **Checks for what you meant.** Before publishing, a short list: a link reading „smelltu hér“, alt text that is a file name, last year’s number in a title, text that mentions a document with none linked, a link to a test address. | These are mistakes editors do not know to look for. | Shown elsewhere: [Buttondown’s preflight](https://docs.buttondown.com/preflight), [Sa11y](https://sa11y.netlify.app/), [Editoria11y](https://classic.drupal.org/project/editoria11y). High. II-S2 | High · M | Needs CK-02 to stay calm. Shares a place with WR-05 and WR-17. Each message is editor copy | **Pursue.** Starts with a few checks |
| CK-02 | **„Ég skoðaði, þetta er í lagi“.** Each check is an error, a warning or a tip. A warning can be dismissed with a reason, and the product remembers who and when. | Checkers that cannot be told this stop being read. | Shown elsewhere: [Editoria11y](https://classic.drupal.org/project/editoria11y), [WordPress Accessibility Checker](https://wordpress.org/plugins/accessibility-checker/), [Microsoft’s three tiers](https://support.microsoft.com/en-us/office/rules-for-the-accessibility-checker-651e08f2-0fc3-4e10-aaca-74b4a67101c1). High. II-S3 | High · S to M | The rule for CK-01, CK-03 to CK-05 and ST-03. PublishPress lets a studio set each rule to off, reminder or blocking per site ([plugin](https://wordpress.org/plugins/publishpress-checklists/)) | **Pursue.** |
| CK-03 | **The echo check.** A phone number, fee, name or date changes; the product says where the old value still stands, including inside running text. | One fact lives in several places and only one gets updated. | Concept, proposed independently by three research streams. Medium. II-S4 | High · M | Needs text search over entries; see NV-04 and CK-08. Related: PP-08, ST-09 | Open |
| CK-04 | **A house list.** The organisation’s own names and terms, kept once and marked gently while writing. A wrong rule can be reported to the studio from the mark. | „Landssamband bakarameistara“, never „Landsamband“. No training session needed. | Shown elsewhere: [the Guardian’s Typerighter](https://uk.news.yahoo.com/made-typerighter-guardian-style-guide-130428957.html), [iA Writer’s style check](https://ia.net/writer/support/editor/style-check), [GOV.UK’s A to Z](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/style-guides/a-to-z-style-guide/). High. II-S5 | Medium · M | The client’s copy is verbatim: marks suggest, never rewrite. Word forms need CK-08. Who keeps the list, studio or client, is open | Open |
| CK-05 | **Facts that can be checked are checked.** The weekday written matches the date; a name is spelled as in the staff list; a phone number matches the contact page. | Small embarrassments are avoided. | Concept, from newspaper sub-editing. Medium. II-S6 | Medium · M | Related: WR-08, CK-03, CK-04 | **Pursue in part:** the weekday against the date. **Open:** names against the staff list, and phone numbers against the contact page |
| CK-06 | **Icelandic typography, done for you.** Straight quotes become „ “; a non-breaking space joins a number to its unit and a date to its month; ranges get the right dash. | Correct quotes are a keyboard nuisance for every Icelandic writer. | Shown elsewhere per locale: [JoliTypo](https://packagist.org/packages/jolicode/jolitypo). Its Icelandic coverage was not checked. Medium. II-S7 | High · S to M | Open: fix while typing, or when the site renders and leave stored text untouched. The closed rich-text format (§5.4) is unaffected | **Pursue.** Applied while typing; stored text is untouched |
| CK-07 | **Long words that break properly.** Add break points at compound boundaries when a site is built. | Browsers other than Firefox do not hyphenate Icelandic, so a long compound in a heading can overflow a phone screen. | Deficiency as a hypothesis: the browser gap is on [a support table](https://caniuse.com/mdn-css_properties_hyphens_language_icelandic); the clients’ sites were not checked. Remedy shown elsewhere: [BinPackage](https://github.com/mideind/BinPackage). II-S8 | High if confirmed · M | Concerns the sites and the renderer more than the editor. BinPackage is Python, so it needs a service or a build step; its data is CC BY-SA 4.0. Look at the live sites on a phone first | Open |
| CK-08 | **Icelandic grammar in the product.** Names in the right case („Breytt af Jóni“); search that finds „Laugavegur“ from „Laugavegi“; lists sorted by given name with á, ð, þ, æ and ö in order. | A product that sounds and sorts native. | Shown elsewhere: [beygla](https://alexharri.com/blog/icelandic-name-declension-trie), [W3C on names](https://www.w3.org/International/questions/qa-personal-names), [GreynirEngine](https://github.com/mideind/GreynirEngine). High that the tools exist. II-S9 | Medium · S to M | Three separable parts. The interface mostly avoids declension by its phrasing today; search and sorting were not checked. beygla’s default guesses unknown names (about 74% right by its author’s test); its strict mode declines only known names | **Pursue in part:** alphabetical order, with NV-02. **Open:** names in the right case, and search across word forms |
| CK-09 | **„Þetta er enska“.** Mark an English title or phrase inside Icelandic text with one action. | Screen readers then use the right voice. DLD has English project titles. | Shown elsewhere: [CKEditor](https://ckeditor.com/docs/ckeditor5/latest/features/language.html). High. II-S10 | Medium · M | Adds a mark to the closed rich-text format, a Guarantee in §5.4 | Open |
| CK-10 | **Icelandic proofreading.** A „Lesa yfir“ pass that suggests and never rewrites, using Miðeind’s Málstaður. | Mainstream tools cover Icelandic spelling at most: Microsoft’s editor has spelling only and LanguageTool has no Icelandic. Editors publish unchecked text. | Shown elsewhere with a price: [Málstaður’s API](https://mideind.is/en/greinar/forritaskil-api-a-malstad), 1 kr. per 100 characters on top of a subscription. Whether browsers check Icelandic is a hypothesis, untested. I-A14, II-S11 | Medium to High · M | Costs money and sends client text to a third party; data retention was not stated. Both are Einar’s. GreynirCorrect is the open-source engine, not examined. Falls under CK-12 | Open |
| CK-11 | **„Hvað gestir taka eftir“.** Before publishing, one sentence of consequence: „Ný mynd á forsíðu. Opnunartími breytist úr 10 í 11. Fréttin færist efst.“ | The editor sees the effect, not only the changed fields. It can be forwarded as a receipt. | Concept, proposed independently by three streams. Medium. II-S13 | Medium · M | The field comparison exists. Where an entry shows is ST-06. Only what can be proven may be said (§7.4) | Open |
| CK-12 | **A position on machine help.** Decide where text may be sent, and that nothing is written without the editor. Candidate uses that only suggest: a read-through (CK-10), a share description (ST-01), drafts from sent-in material (CK-13). | No document mentions it, for or against. | Deficiency, read: no decision or Guarantee. Every vendor that shipped it in 2025 and 2026 made it propose and never publish ([Prismic](https://prismic.io/updates), [Kontent.ai](https://kontent.ai/learn/docs/content-items/review-content-with-ai)). High. I-G1 | High · L, policy first | Einar’s decision. Constraints: EU region and processor terms (§8.3), the client’s copy is verbatim. Machine-drafted alt text is advised against; see MD-01 | Open |
| CK-13 | **Send it in.** Forward an email, send a photo and two lines, or dictate. A draft appears in the right type with fields filled and every guess marked. Nothing is published without the editor. | The tool to beat is emailing the text to someone ([essay](https://www.contenthere.net/2010/02/the-myth-of-occasional-cms-user.html)). Writing is the barrier, not knowing. | Concept; crude forms exist as post by email. Medium. II-I1 | High · L | Depends on CK-12. A new way in at the security boundary. Speech recognition for Icelandic is on [Miðeind’s API](https://mideind.is/en/greinar/forritaskil-api-a-malstad) at 1.000 kr. per hour. Three inputs that can be built apart | Open |
| CK-14 | **A Word file dropped in becomes a draft.** Text keeps headings and lists; pictures inside it go to the library. | Text starts elsewhere; agencies ask clients to [send images apart from Word files](https://www.web-ideas.com.au/how-should-you-send-files-for-updates). | Concept, after [GOV.UK’s paste conversion](https://insidegovuk.blog.gov.uk/2022/07/29/how-were-saving-publishers-time-by-converting-formatted-text/). Medium. II-I10 | Low to Medium · M | Paste from Word already works well and drops images with a notice | Open |

## TM. Time and truth

Thirteen records about content over time: when it starts, when it ends, whether it is still true, and what the past held.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| TM-01 | **An end date, with a chosen outcome.** „Taka af vef þann…“, or on that date stop featuring the entry, move it to the archive, or unpin it. | A passed event, holiday hours or a closed application stay up until someone remembers. | Deficiency, read: no scheduling of any kind. Outcomes shown elsewhere: [PublishPress Future](https://wordpress.org/plugins/post-expirator/); [Google archives posts after six months](https://support.google.com/business/answer/7662907?hl=en). High. I-D1, II-T7 | High · M to L | §10.2 leaves scheduling out and records no reason; Einar’s decision. The publishing Guarantees need a scheduled actor; the per-minute sweep exists. Outcomes other than withdrawal need each site’s support | **Pursue in part** (reopens §10.2): the entry leaves the site at a chosen time. Set alone or together with TM-02. An end date by itself leaves the draft free to edit. **Open:** the other outcomes (no longer featured, archived, unpinned), discussed with TM-06 |
| TM-02 | **Publish later, and fail loudly.** „Birta þann…“ for a new entry or for a change to a live one. If the person who scheduled it has lost access by then, nothing publishes and people are told. | Christmas greetings, an agreed announcement, “new fees from 1 January” written in December. Someone must be at a computer at that moment today. | Deficiency, read. Shown elsewhere: [DatoCMS re-checks permission](https://www.datocms.com/product-updates/scheduled-publishing-now-follows-the-same-rules-as-the-publish-button.md), [PublishPress Revisions](https://wordpress.org/plugins/revisionary/). High. I-D2, II-T8 | High · M to L | As TM-01. Success may be shown only once proven (§7.4). In Sanity, setting a time does not schedule until confirmed ([guide](https://www.sanity.io/docs/user-guides/content-releases)). Teams suggests a later time only when the hour is odd ([Microsoft](https://support.microsoft.com/en-US/viva/insights/schedule-send-suggestions-in-teams-chat)) | **Pursue** (reopens §10.2), under these rules. What was scheduled is exactly what is published: the draft is locked while it waits, and editing never silently cancels the schedule, so the editor cancels it knowingly first. A publication and a withdrawal can be set together. The wording promises minutes, not the second, and „Staðfest“ waits for the site. A failed scheduled publication or withdrawal shows on the start page and is mailed to the person who scheduled it: one specific mail, not a general notification system (decision 94) |
| TM-03 | **Review prompts and a confirmed-on date.** The start page says „Starfsfólk var síðast yfirfarið fyrir 9 mánuðum“. „Allt rétt“ records who confirmed and when, separately from the last edit. The date can show on the site as „Yfirfarið“. | Staff, contact details and hours go wrong silently. “Unchanged and true” becomes provable. | Shown elsewhere: [Notion verified pages](https://www.notion.com/help/wikis-and-verified-pages), [Google asks owners to confirm holiday hours even when unchanged](https://support.google.com/business/answer/6303076?hl=en), [Guru](https://help.getguru.com/docs/verifying-and-unverifying-cards). A department’s research found readers skip “out of date” banners and trust a “reviewed” line ([DBT](https://digitaltrade.blog.gov.uk/2026/04/20/how-were-preventing-ai-misinformation-at-dbt/)). High. I-D3, II-T1, II-T6 | High · M | The module names which types age and how fast. Showing the date on the site is optional and needs the site. Risk: a confirmation clicked blindly. Related: TM-04, ST-09, SV-05 | **Pursue in part:** the prompts and the confirmed-on date, shown to editors. **Open:** showing the date on the site as „Yfirfarið“ |
| TM-04 | **Stale is private, with a reason.** At its review date an entry shows a quiet mark to editors only. The reminder carries a note written earlier: „Athuga gjaldið eftir aðalfund“. | No public embarrassment, and the future editor knows why. | Shown elsewhere: [Document360](https://docs.document360.com/docs/review-reminders), [a Drupal module](https://classic.drupal.org/project/content_review_due), [a WordPress plugin](https://wordpress.org/plugins/content-lifecycle-manager) with snooze. High. II-T2 | High · S to M | Part of TM-03, kept apart because it can be chosen alone. Trello fades cards that sit untouched ([card aging](https://support.atlassian.com/trello/docs/using-the-card-aging-power-up)), a visual alternative | **Pursue.** Built with TM-03 |
| TM-05 | **Perishable sentences.** The product reads explicit dates in the text and, when one has passed, asks once: reword, remove or leave. | „verður haldinn 3. mars“ is still on the site on 5 March, and the site looks abandoned. | Concept, proposed independently by several streams. Nearest product: [Kontent.ai on content decay](https://www.kontent.ai/blog/). Medium. II-T3 | High · M | Explicit Icelandic dates can be read without machine learning; phrases like „í næstu viku“ cannot. It must ask, never assert | Open |
| TM-06 | **„Úrelt“ is not „mistök“.** Taking something down asks one question. Outdated: the page stays reachable with a line saying so, or points to its replacement. A mistake: it is gone now. | One „Taka af vef“ serves two different intentions today. | Shown elsewhere: [GOV.UK, withdraw or unpublish](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/plan-manage-content/retire-content/). High. II-T4 | Medium · L | Each site must render a withdrawn state; a platform feature that modules opt into (§3.3). §12 lists archive without deletion among things not to bring back without a decision. Addresses are permanent (decision 81) and there are no redirects (§10.2) | Open |
| TM-07 | **A public note when a fact changes.** Changing a fee or deadline offers „Segja lesendum hvað breyttist?“. The site shows „Uppfært 4. mars: nýtt félagsgjald“. Typos need none. | Public honesty about what changed and when. | Shown elsewhere: [GOV.UK change notes](https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/writing-guidelines/change-notes/). High. II-T5 | Medium · M | Optional per module; the site must show it. Related: CK-11 | Open |
| TM-08 | **„Árshringurinn“: the organisation’s year.** The studio fills in each client’s real calendar once. Three weeks ahead the start page says „Í fyrra birtuð þið þetta 12. febrúar. Byrja á því?“ | Not being caught out by one’s own calendar: bolludagur and Kaka ársins for the bakers, HönnunarMars for the studio. | Concept. Medium. II-T9 | High · M | Possible only because the studio knows each client. Risk: generic holiday reminders. Related: WR-10 | Open |
| TM-09 | **When each version was on the site.** History reads „Á vefnum 3. maí – 14. júní“. | A law firm or association can answer what the site said on a given day. | Shown elsewhere: [DatoCMS](https://www.datocms.com/product-updates/see-exactly-when-each-version-of-a-record-was-live). High. II-T11 | Medium · S | Bound by §7.4 and decision 111.3: nothing is claimed that is not recorded, the site’s confirmation included. Whether the record shows when a version was actually on the site, and not only when it was published, was not checked | **Pursue.** Claims nothing where no confirmation is recorded |
| TM-10 | **A notice band with an end date.** One prepared switch for the day everything changes: closure, storm, bereavement. A band on every page, removed by itself on the date given. | Calm on the day; a closure posted [only on social media](https://www.searchinfluence.com/blog/avoid-customers-crying-in-your-parking-lot-a-cautionary-tale/) sent a customer to a locked door. | Concept. Medium. II-T12 | Medium · M | A module pattern on each site. The end date depends on TM-01. Rehearse before it is needed | **Pursue.** Built after TM-01, as a pattern each site opts into |
| TM-11 | **Weeding day.** Once a year, fifteen minutes: the oldest and least-read entries one at a time. Keep, refresh or archive. It ends with a tally. | Pruning without guilt. | Concept, from librarians’ practice; [Yoast](https://yoast.com/features/) flags stale and orphaned content. Low to Medium. II-T13 | Low now · M | Needs readership per entry (ST-04) and an archive state (TM-06). Suits a site with years of content | Open |
| TM-12 | **A named moment.** „Sumaropnun“ and „Vetraropnun“ saved by name and swapped back in each season. | Seasonal text returns without retyping. | Concept, after [Figma’s named versions](https://help.figma.com/hc/en-us/articles/360038006754). Medium. II-K9 | Low to Medium · M | History is the published versions (§5.5); a name is an addition to one | Open |
| TM-13 | **Restore one field from the past.** From history: „Sækja bara þennan reit“. | Last summer’s opening-hours text, without restoring the whole version. | Shown elsewhere: [Apple Pages](https://support.apple.com/guide/pages/tan7f1de6ec5/mac). High. II-K8 | Medium · S to M | The history panel already compares field by field | **Pursue.** |

## ST. The site as a whole, and beyond its pages

Fourteen records about the site’s health and reach, and about the organisation’s facts where they live outside the site.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| ST-01 | **„Svona birtist færslan“.** A preview of the share card and the search result, as the site will emit them, with a warning for an image too small for a large card. | Editors cannot see how a shared link will look before publishing. | Deficiency, seen and read: no share or search preview. High. I-E1 | High · M | Facebook wants 1200 × 630 and caches the preview per address, so a replaced image does not update old shares ([Meta](https://developers.facebook.com/docs/sharing/webmasters/images/)). Google may rewrite titles ([guidance](https://developers.google.com/search/docs/appearance/title-link)). A drafted description would fall under CK-12 | **Pursue.** |
| ST-02 | **After publishing: copy, share, and the post itself.** The confirmed state offers „Afrita slóð“ and „Deila“, a ready text for Facebook and a paragraph for the newsletter. Or the reverse: paste a Facebook post to start a news item. | The moment after „Staðfest“ is when an editor posts the link. Some small organisations post on social media and never on the site. | Deficiency, seen: „Afrita slóð“ sits under „Meira“. The post text is a concept. In a 2018 survey about one in five small firms used social media instead of a site ([Clutch](https://clutch.co/press-releases/small-businesses-use-social-media-instead-website-despite-risks)). I-E2, II-O3 | Medium to High · S for the buttons, M for the texts | Generated wording would fall under CK-12; a copy of the entry’s own lead does not. Related: CK-11 as a receipt | **Pursue in part:** the copy and share buttons. **Open:** the ready-made texts, and starting a news item from a Facebook post |
| ST-03 | **A broken-link line, with manners.** A weekly check reports „2 tenglar virka ekki“ on the start page. It repeats after seven days, not daily, says when a link is repaired, and calls an unreachable link uncertain, not broken. | Links in texts, registration addresses and videos rot unnoticed. | Deficiency, read: no link check. Etiquette shown elsewhere: [Oh Dear](https://ohdear.app/feature/broken-page-check), [Buttondown](https://buttondown.com/blog/link-checking), [a DatoCMS plugin](https://www.datocms.com/product-updates/find-broken-website-links-in-records-and-across-your-datocms-project.md) that lists each address once with every place it appears. High. I-E3, II-R7 | Medium to High · M | Could run on the existing sweep. Dismissal as in CK-02 | **Pursue.** Needs a security review |
| ST-04 | **Figures on the entry, and „Þetta var lesið“.** One line in the entry, „120 gestir síðustu 30 daga“. A week after publishing, one sentence once: „214 lásu fréttina, 31 komu af Facebook.“ And a first: „Nýja síðan fannst á Google.“ | Authors lose motivation without feedback ([Nielsen Norman Group](https://www.nngroup.com/articles/intranet-content-authors/)). | Deficiency, seen: figures live on their own page. Firsts shown elsewhere: [Search Console](https://support.google.com/webmasters/answer/9337910). High. I-E4, II-O5 | Medium · M | Decision 103.7 left more figures out; each period costs five requests to Umami; figures are never stored (decisions 100, 101). Only DLD has analytics. Search Console needs access the CMS does not have. Low numbers can demoralise | Open |
| ST-05 | **„Tölfræði“ in plain words.** Pages by title, not by raw path. Sources grouped under one plain name each, where the page now lists raw host names and app identifiers, several for one service. | A client can read it unaided, and one service is no longer split across several rows. | Deficiency, seen. High. I-E5 | Medium · S | — | **Pursue.** Extends decision 103.7: wording and grouping in „Tölfræði“ change; no new figures |
| ST-06 | **„Birtist á“: where an entry is used.** The entry lists the pages and entries that show or link to it. | Before withdrawing a project it helps to see that the home page features it. | Hypothesis: no such line was found; the withdraw dialog was not opened on a referenced entry. Shown elsewhere: [Sanity’s incoming references](https://www.sanity.io/docs/changelog/studio-NS43LjA). I-E6 | Medium · S to M | Withdrawal is never refused because of references (a publishing Guarantee); this informs, it does not block. Feeds CK-11 and PP-08 | **Pursue.** |
| ST-07 | **Is the contact form working, said exactly.** A scheduled test message goes through the form. The product says „the form accepted a test on 3 March“, never “the form works”. | A count of no enquiries can mean none were sent or that the form is broken; a silent form is the costliest failure a small site has. | Deficiency, read: submissions are counted and nothing tests the form. Method shown elsewhere: [a form monitor](https://wordpress.org/plugins/localreach-form-monitor/) that states acceptance is not delivery. High. I-E7, II-R6 | Medium to High · M | Forms are outside the platform by §1.3; the test would live with each site or with the studio. LABAK’s form recipient is deliberately not editable | Open |
| ST-08 | **What the machines say about you.** Four times a year the product asks AI assistants the ten questions a visitor would ask and shows each answer, dated and verbatim, beside what the site says. | The site’s most important reader is becoming an assistant, and no small organisation can see what it says. | Concept. One department found [a stale page had fed a wrong figure into an AI answer](https://digitaltrade.blog.gov.uk/2026/04/20/how-were-preventing-ai-misinformation-at-dbt/). Low to Medium. II-O1 | Unknown; potentially High · M | Answers vary between runs, so they are shown as quotations, never as findings. Costs money per query. Try once by hand for one client before any design | Open |
| ST-09 | **One truth for hours and address.** Hours and phone live once. The product shows where else they are stated, such as the Google listing, and whether those agree as far as it can check. Before a holiday: „Er þetta rétt um jólin?“ | Contradictory facts send people to a locked door. | Concept on an existing practice: [Google’s special-hours prompts](https://support.google.com/business/answer/6303076?hl=en). Medium. II-O2 | Medium; higher for a client with a door · M to L | It may claim agreement only where it checked. Reading a Google listing needs access. Related: TM-03, CK-03 | Open |
| ST-10 | **The print twin.** An event yields an A4 notice for the door from the same facts, in the site’s typography. | The paper on the door matches the site. | Concept. Low to Medium. II-O4 | Low to Medium · M | The studio already produces designed documents outside the CMS; this may belong there | Open |
| ST-11 | **A quiet alarm when visits stop.** A sudden fall in visitors raises a signal to the operator first, and to the client only if it is real. | A silent drop usually means something broke. | Shown elsewhere: [Plausible’s drop alert](https://plausible.io/docs/traffic-spikes). High. II-O6 | Medium · S to M | An operator signal. Figures are read on request, not stored (decision 100), so a periodic read is new | Open |
| ST-12 | **An unlisted entry.** Published and reachable by its address, absent from lists and search. | A members’ notice, a soft launch, or showing a finished page to one person. | Shown elsewhere: [Shopify unlisted products](https://www.shopify.com/editions/winter2026). High. II-O7 | Low to Medium · M | Each site must honour it. Another route to PP-01 | Open |
| ST-13 | **An event can be cancelled or moved.** A state on the event, shown on the site and in its data for search engines. | Better than deleting the event or editing its title. | Shown elsewhere: [Google’s event statuses](https://developers.google.com/search/docs/appearance/structured-data/event). High. II-O8 | Medium · S to M | A model pattern for a module with events. Iceland is not among the regions Google lists for the event display, so promise no rich result | Open |
| ST-14 | **An accessibility statement as a page type.** A guided form: standard followed, known gaps, how to complain, date; with a yearly “still true?” prompt. | A client with a legal duty can meet it without help. | Shown elsewhere: [W3C’s generator](https://www.w3.org/WAI/planning/statements/generator/). High that the format exists. II-R9 | Low unless a client is a public body · M | The public-sector directive is [in force in the EEA](https://www.efta.int/eea-lex/32016l2102); the Accessibility Act is [not yet incorporated](https://www.efta.int/eea-lex/32019l0882). Iceland’s own act and its dates were read only in a secondary source. Open: is any client a public body | Open |

## PP. People and working together

Twelve records about the people around an entry: reviewers without accounts, colleagues, successors, and those named or pictured on the site.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| PP-01 | **„Deila forskoðun“, with a recorded answer.** A link for someone without an account: one entry, read-only, expiring. It asks one thing in prepared words, such as “please check the facts”. The „í lagi“ is kept with the entry, and if the draft changes afterwards, it says so. | The lawyer whose profile it is or a board chair wants to see a page first. Today the choices are a screenshot or publishing first. | Deficiency, read: preview is one entry, ten minutes, the editor’s own browser. Shown elsewhere: [GOV.UK’s fact-check link](https://guidance.publishing.service.gov.uk/publish-update-retire-content/standard-content-types/send-standard-review/), [Kirby 5](https://getkirby.com/releases/5), [Contentstack](https://www.contentstack.com/docs/headless-cms/about-preview-sharing.md), [Storyblok’s changed-after-approval flag](https://www.storyblok.com/cl/release-merging). GOV.UK’s publishers [sent screenshots](https://insidegovuk.blog.gov.uk/2022/07/13/how-we-made-it-easier-for-publishers-to-share-previews-of-their-work/) before they had one. High. I-F1, II-R3 | High · M to L | Changes a Guarantee (§7.5) and decision 96 (no token renewal): Einar’s decision. A link proves access, not identity. Approval must stay optional: lead time [deters publishing](https://www.nngroup.com/articles/intranet-content-management/). The link and the recorded answer can be built apart | Open |
| PP-02 | **Suggest a rewrite on the page.** The reviewer marks a sentence and types what it should say; the editor applies it in one action and the reviewer is named in the history. | “Change that sentence” becomes an exact change. | Shown elsewhere: [BugHerd](https://bugherd.com/features), [Google Docs suggestions](https://support.google.com/docs/answer/6033474?hl=en), [GitHub](https://docs.github.com/en/pull-requests/how-tos/review-pull-requests/incorporating-feedback-in-your-pull-request). High. II-R2 | Medium · L | Depends on PP-01. Names in history are bound by §4.4 | Open |
| PP-03 | **Preview an unfinished draft.** Preview works before the draft could be published, clearly marked incomplete. | The moment an editor most wants to see a page is while it is half done. | Deficiency, read (`PreviewButton.tsx`). Others allow it: [Statamic](https://statamic.com/blog), [Kirby 5](https://getkirby.com/releases/5), [Wagtail](https://docs.wagtail.org/en/stable/releases/7.4.html). High. I-F2 | High · M | A Guarantee in §7.5 allows only a publishable draft; Einar’s decision. The status page lists two related preview defects. WR-05’s preview half depends on this | Open |
| PP-04 | **One note per entry.** „Bíð eftir myndum frá ljósmyndara“, shown on the entry and under „Bíður þín“. No threads, no mentions. | Two editors share a site and have nowhere to say why a draft waits. | Deficiency, read: no notes exist. Sanity shows a linked task beside Publish and keeps self-reminders silent ([tasks](https://www.sanity.io/docs/studio/tasks)). High. I-F3 | Medium · S to M | About work in progress; PP-05 is about lasting knowledge | Open |
| PP-05 | **A note in the margin for the next keeper.** On a field: „Formaðurinn vill þetta orðalag“. It appears when someone starts editing there and carries its age. | Institutional memory where it matters; it survives a change of keeper. | Concept in a CMS, after [Apple’s Quick Notes](https://support.apple.com/guide/notes/apdf028f7034). The Guardian built [Pinboard](https://uk.news.yahoo.com/pinboard-transforming-communication-across-newsroom-155525487.html) because staff left notes inside article text. Medium. II-K1 | High · M | A note must never publish. Stale notes clutter, hence the age. Related: PP-11 | Open |
| PP-06 | **„Anna er með þessa færslu opna“.** Show who is in an entry, with a calm way to take over. | The conflict comparison arrives after both people have done the work. | Deficiency, read: no presence. Shown elsewhere: [Ghost](https://ghost.org/changelog/editor-presence.md) (December 2026), [CloudCannon](https://cloudcannon.com/documentation/user-guides/editing-in-cloudcannon/editing-sessions-and-collaboration/), [Payload](https://payloadcms.com/docs/admin/locked-documents). High. I-F4 | Medium · M | §10.2 excludes real-time collaboration; presence is not co-editing, and the line is Einar’s to draw. Craft instead merges newer published changes into an open draft ([docs](https://craftcms.com/docs/5.x/system/drafts-revisions)) | Open |
| PP-07 | **Changes you did not make are marked.** When Litljómi edits a client’s content, the field says so until the editor has seen it. | Answers “did someone change my text?” at the field. | Shown elsewhere: [Google marks its own edits to a business profile](https://support.google.com/business/answer/3480441?hl=en). High. II-K6 | Medium · M | Edits to a draft are not audited today and only the last editor is kept (environment.md). §4.4 governs how Litljómi’s account is named | Open |
| PP-08 | **„Starfsmaður hættir“ as one act.** The product lists every place the person appears: staff page, project credits, news, photos, contact addresses. Each gets a decision. | The most loaded routine change is done completely. A departing lawyer’s name and likeness should be promptly removed, by [Michigan’s guidance](https://www.michbar.org/journal/Details/ArticleID=5195). | Concept. Medium. II-P1 | High for a firm or studio · M to L | Finding a name in text needs CK-08 and text search (NV-04). Past projects may rightly keep the name. Arrival is the mirror case. Related: CK-03, PP-09 | Open |
| PP-09 | **Who is in the picture.** Optionally name the people in a photo, by hand, with a note of consent. „Fjarlægja þessa manneskju alls staðar“ is then answered in minutes. | Consent can be withdrawn and published images are hard to recall ([NSPCC](https://sport.nspcc.org.uk/resource-library/feature-boxes/key-info-photography)). | Shown elsewhere in large systems: [Asset Bank](https://www.assetbank.co.uk/blog/attaching-model-release-forms-to-assets). Medium. II-P2 | Medium · M | No face recognition. What Icelandic law requires was not established: ask Persónuvernd’s guidance or a lawyer. The editor must not promise recall (§5.6). Risk: a compliance form on every upload | Open |
| PP-10 | **„Hverjir komast inn“.** A plain page: who can edit, when each last signed in, and a nudge when only one person can. | Access and knowledge often live in one person; a company [lost all access when its IT friend died](https://wordpress.org/support/topic/lost-access-to-website-due-to-a-death/). | Concept. „Ritstjórar“ lists editors today, seen. Medium. II-K2 | High · S | Ending a membership is Einar’s alone (decision 94). Showing last sign-in touches §4.4 | Open |
| PP-11 | **The handover book.** Built from what actually happens: what is updated when, by whom, which pages nobody has touched in two years, plus the margin notes. | A new keeper reads it in ten minutes. | Concept. Low to Medium. II-K3 | Medium · M to L | Only observed facts and human notes, never generated filler. Draws on PP-05, PP-10 and TM-08 | Open |
| PP-12 | **A stronger door.** A longer minimum password, and a second factor or passkeys for editors. | The minimum is six characters; the product publishes to a law firm’s site. | Deficiency, read (`is.ts`); one-time codes are for administrators only. High. I-F10 | Medium · S | Decision 72 says no password rules, and §4.4 accepts Auth’s minimum of 6 characters, so a longer minimum reverses a ruling. Sign-in by email and password is a Guarantee in §4.4, which already allows a one-time-code step for administrators; passkeys are a new sign-in method and would change it, and a second factor for editors extends it. Decision 62: no CAPTCHA or lockout. An Auth setting on production is Einar’s. One commenter expects volunteers to [stumble over which address they used](https://news.ycombinator.com/item?id=45081752) | Open |

## SV. The studio and its clients

Eleven records about help, communication and the relationship. Several may belong outside the CMS, as a practice of the studio.

| ID | Opportunity | Need and benefit | Evidence and sources | Value · Effort | Bears on it | Disposition |
| --- | --- | --- | --- | --- | --- | --- |
| SV-01 | **„Eitthvað er að hér“: a request with context, a state and an ending.** From any screen, or a spot on the site, a request to the studio that attaches the page, the entry and the browser. The client sees its state and gets a short mail when it is received and when it is done. | „Hjálp“ is an address to copy. Every request starts a round of questions. | Deficiency, seen (the dialog). Shown elsewhere: [Marker.io’s two mails](https://help.marker.io/en/articles/6561333-notifications), [Duda’s pinned comments](http://www.duda.co/features/client-management-site-comments), [Webflow’s captured context](https://webflow.com/blog/faster-feedback-cycles-in-webflow). In one agency’s log of [209 requests from 18 clients](https://www.metanow.com/blog/cloud-solutions-28/website-maintenance-what-actually-breaks-and-how-often-718), content changes were among the largest groups. High. I-F6, II-R1 | High for support load · S for context, M for state and mails | Mail to editors: decision 94. The form alone needs no decision | **Pursue in part:** the request with its context. **Open:** its state, and the mails (decision 94) |
| SV-02 | **The handover kit, and help in place.** What the agreement covers, whom to call, and a short recording of the client’s own site for each task, offered on the screen where the task is done. | “Who do I call, and is this included?” “What an editor’s first sign-in stumbles on” is an open question in onboarding. | Shown elsewhere: [Wix Studio’s client kit](https://support.wix.com/en/article/wix-studio-creating-a-client-kit-5293562), [Help Scout’s suggestions by page](https://docs.helpscout.com/article/1264-content-suggestions-by-url), [a Craft guide plugin](https://packagist.org/packages/wbrowar/guide). High. I-F8, II-R4 | Medium to High · M | **Competing recommendations kept:** Phase I proposed a first-session path of three steps on the start page. Phase II found Umbraco [retired guided tours](https://github.com/umbraco/Announcements/issues/29) for lack of use. A sandbox to practise in ([UC San Diego](https://blink.ucsd.edu/go/cmstraining)) is a third form. Decision 102 declined a handbook on the start page. Related: WR-04 | Open |
| SV-03 | **„Nýtt“ where something changed.** A dot on the changed control, gone after first use, explains it in place. | About 60 editor-visible changes shipped from 15 to 28 December, with no way for an editor to notice them. | Deficiency, read (the editor changelog). Practice shown elsewhere: [announcing at different volumes](https://dotwork.com/release-notes/in-app), skipping first-week users and remembering dismissals. High. I-F7 | Medium · S to M | Decision 102 declined a changelog on the start page; this is a mark in place, and whether it differs enough is Einar’s call | Open |
| SV-04 | **A mail when your publish did not arrive.** One specific mail to the editor whose publication the site never confirmed. | An editor who publishes and closes the laptop learns of a failure only at the next visit. | Deficiency, read: failures alert the operator only. High. I-F5 | Medium · S to M | Decision 94: no general notification system. Whether one named mail is outside that is Einar’s decision | Open |
| SV-05 | **„Vefurinn þinn í nóvember“: a monthly letter that starts with the decision.** Visitors, most read, what was published, what needs care. It opens with what the client must decide, skips empty sections, carries two hand-written lines, and waits for the studio’s confirmation before sending. | The site feels alive to its owner, and Litljómi is seen looking after it. | Deficiency: no such letter. Design shown elsewhere: [a report template](https://xcloud.host/wordpress-maintenance-report-template/), [ManageWP](https://managewp.com/guide/client-report/), [Simple Analytics](https://docs.simpleanalytics.com/email-reports). High. I-F9, II-R5 | High for the business · M | Decisions 94 (mail) and 100 (figures not stored). The studio already produces weekly analytics reports by hand outside the CMS. A message to a client is Einar’s to send. Related: TM-03, ST-03 | Open |
| SV-06 | **„Þú baðst um þetta“.** When something a client asked for is built, that client is told, by name of the request. | Reads as care, at almost no cost. | Shown elsewhere: [Canny](https://help.canny.io/en/articles/1291127-status-change-emails). High. II-R8 | Low to Medium · S | With three clients it can be done by hand. Follows from SV-01 | Open |
| SV-07 | **„Ef Litljómi hverfur“.** Always visible: what is backed up and what is not, how to download everything, who holds the domain, whom to call. | It answers the real risk of hiring one person, and the question a prospect will ask: can we take our content with us. | Practice shown elsewhere: [a published cancellation promise](https://ciwebgroup.com/current-customers/cancellation), [an exit pack](https://wp-umbrella.com/?p=5715). Medium. II-K4 | High for trust · M to L | It must state that stored files have no backup today (R2 on the status page) and that there is one maintainer (R5). On-demand export was dropped in decision 56 (B12). All of it is Einar’s | Open |
| SV-08 | **„Árbók“.** Each January, a printable volume of everything the organisation published that year, in order, with pictures. | Earned pride, and an archive outside the web. | Concept. Low. II-K7 | Low to Medium · M | Offered, never pushed; a thin year looks sad. May be a studio document more than a CMS feature | Open |
| SV-09 | **The site’s birthday.** On the launch anniversary: before and after, what was added, the most-read story, and an invitation to a yearly review. | A ritual that marks the relationship. | Concept, after [an agency’s annual roadmap call](https://wp-umbrella.com/?p=5715). Low. II-R10 | Low · S | A studio practice more than a feature | Open |
| SV-10 | **A friction record.** Count what refuses people: publish refusals by reason, uploads rejected by format, searches with no result, sessions that end on an error. No personal data; read by the operator. | Turns every record here from an opinion into a number. | Hypothesis: no such record was found; the audit log covers actions, not failures. I-G2 | High · S | Changes what production stores; a review at the security boundary applies. Informs MD-04, NV-04 and most of WR | **Pursue.** Needs a security review |
| SV-11 | **Watch one real session.** Sit beside an editor at DLD for one ordinary session, say nothing, and write down every hesitation. | Every decision so far rests on design judgement and review, not observed use. Three editors is few enough to simply watch. | Phase I’s first recommendation and first blind spot; it had no number there. The Phase II stream on real behaviour could not reach forums or review sites, which makes this more valuable. | High · S | Not a product change. Contact with a client is Einar’s to arrange | **Pursue.** Einar’s to arrange |

## Larger capabilities

Thirteen capabilities are each made of several records. The records stay separate so that any one can be chosen alone; this table shows which belong together and which one the others lean on.

| Capability | Records | The piece the others lean on |
| --- | --- | --- |
| Content that knows whether it is still true | TM-03, TM-04, TM-05, TM-06, TM-07, TM-11, ST-09 | TM-03, the confirmation record |
| Starting and ending on a date | TM-01, TM-02, TM-10 | A scheduled actor in the publishing model, one decision for all three |
| Recurring content | WR-10, TM-08, TM-12, TM-13 | WR-10, the copy |
| The check before publishing | WR-05, WR-17, CK-01, CK-02, CK-03, CK-05, CK-11 | CK-02, tiers and dismissal |
| Review by someone outside | PP-01, PP-02, PP-03, ST-12 | PP-01, and the Guarantee in §7.5 |
| The site’s health on the start page | MD-01, ST-03, ST-07, ST-08, ST-11, TM-03 | The existing idiom of a line that appears only when true |
| Icelandic, done properly | CK-04, CK-06, CK-07, CK-08, CK-09, CK-10 | None; each stands alone |
| Material coming in | MD-04, MD-08, MD-09, MD-10, MD-11, CK-13, CK-14 | CK-13 leans on the policy in CK-12; the rest stand alone |
| Documents that are renewed | MD-02, MD-03, MD-12 | MD-02, replace |
| People on the site | PP-08, PP-09, MD-14, CK-03 | Text search across entries (NV-04, CK-08) |
| Continuity of keeping | PP-05, PP-10, PP-11, NV-07, SV-07 | PP-05 and PP-10 |
| After publishing | ST-01, ST-02, ST-04, CK-11 | None |
| The studio’s service | SV-01, SV-02, SV-03, SV-05, SV-06 | SV-01 |

Learning from use (SV-10, SV-11) sits under all of them: it supplies the evidence most records lack.

## Constraints and earlier decisions

These rulings and Guarantees bear on the records. None is changed by this inventory. A record that touches one needs Einar’s decision on the ruling before it needs anything else.

| Source | What it says | Records it touches |
| --- | --- | --- |
| Architecture §10.2 and §12 | Left out deliberately, each reopened when a client needs it and not without a decision: scheduled publishing, approval workflows and more roles, several languages, real-time collaboration, history inside a draft, changing an address after publishing and redirects, cropping per use, uploaded video, full-text search, rollback of a release, archive without deletion | TM-01, TM-02, TM-06, WR-16, NV-04, PP-06 |
| §7.5 Guarantee, decision 96 | Only a publishable draft is previewed; one entry per token; ten minutes; no token renewal | PP-01, PP-02, PP-03, WR-05 |
| §7.4 Guarantee | Success is never shown before its proof exists | TM-02, CK-11, ST-07, every new status or claim |
| §7.3 | Sites never depend on the CMS, except for preview | NV-06 |
| §5.3 and §5.4 Guarantees | A breaking change to a content type needs a version and a transform, and a field name is never reused with another meaning; the rich-text format is a closed set | WR-06, CK-09, CK-06 |
| §5.5 | One draft per entry; history is the published versions | WR-16, TM-12 |
| §5.6 Guarantee, decision 90 | A public file never changes, and replacing an image makes a new asset. Originals private, public copies stripped of metadata; the editor must not promise recall; PDF is the one document type, with no viewer, thumbnails or page extraction | MD-02, MD-03, MD-09, MD-12, PP-09 |
| §1.3 and §3.3 Guarantees | No application data such as forms; analytics figures are never stored; nothing client-specific in core, so a new need is a platform feature that modules opt into | ST-07, ST-04, ST-11, TM-06, TM-10, ST-12, ST-13 |
| §4.4, decision 94 | One role. Every editor may invite; ending a membership is Einar’s. No generalized notification system | PP-10, PP-12, SV-01, SV-04, SV-05 |
| §8.3 | EU region; Litljómi is the processor | CK-10, CK-12, CK-13, ST-08 |
| Decisions 100, 101 and 103.7 | Analytics read on request, DLD the sole pilot, five requests per period; more figures in „Tölfræði“ left out | ST-04, ST-05, ST-11, SV-05 |
| Decision 102 and 102.5 | No changelog or handbook on the start page; search is by title | SV-02, SV-03, NV-03, NV-04 |
| Decision 81 | Addresses are permanent from first publish; nobody sets one by hand | TM-06, MD-03 |
| Decisions 55 and 56 | Single-tenant restore dropped (55); on-demand export dropped (56; B12 on the status page) | SV-07 |
| §4.4 Guarantee, decisions 62 and 72 | Sign-in is by email and password; magic links and emailed codes sign nobody in. No password rule beyond Auth’s minimum of 6 characters; no CAPTCHA or lockout | PP-12 |
| Decision 111.3 | Nothing is claimed that is not recorded, the site’s confirmation included | TM-09, TM-03 |
| Decision 107.8 | Undo beside the field, in place of a history of a file’s values | WR-15 |
| Status page, R2 and R5 | Stored files have no backup; one maintainer | SV-07 |
| Status page, B5 and B6 | Tags and folders in the library designed, not built | MD-05 |
| The design system and `CLAUDE.md` | No toasts; one filled action per view; motion reports and never decorates; alt text is a nudge, never a block; all editor copy is Einar’s, approved in batches; visual work is seen by him before it merges | Every record with new wording or a new screen |

## Retained observations and considerations

These items from the two reports are not opportunity records. They are kept here so that nothing is lost: small defects, design rules, advice against, and questions without answers.

### Small things noticed in the product

Seven observations from Phase I, each a fix or a check, not a capability. **OB-01 to OB-05: Pursue** (Einar, 2026-12-28). OB-06 and OB-07 are open.

| ID | Observation | Evidence |
| --- | --- | --- |
| OB-01 | After restoring the version already live, the green line says „Birtu til að setja hana á vefinn“ while the status says „Á vef“ | Seen; related to a known defect on the status page |
| OB-02 | On the start page, the way back from the full waiting list is labelled „Hreinsa síu“ | Read |
| OB-03 | After an upload the library returns to newest-first and drops the filter in use | Read |
| OB-04 | „skráð/ur“ appears in several strings; a neutral phrasing would read better | Read |
| OB-05 | A failed delivery says „Kerfisstjóra hefur verið gert viðvart“ and gives the editor no expectation of when | Read; related to SV-04 |
| OB-06 | DLD’s list thumbnails did not load in the browser pane used for the review, none of 58 after three seconds. Probably the pane, not the product | Hypothesis; one look in an ordinary browser settles it |
| OB-07 | Markdown-style typing (` ##  `, ` -  `) did not convert in the test. The code leaves those rules on, so the test input probably bypassed them | Hypothesis |

### Design rules that came out of the research

| ID | Rule | Source |
| --- | --- | --- |
| RL-01 | Any feature that suggests or resurfaces pictures needs a quiet „Ekki stinga upp á þessari“ | II-P4, after [Google Photos](https://support.google.com/photos/answer/9454489) |
| RL-02 | A “reviewed and up to date” line works where an “out of date” banner is skipped | II-T6; carried in TM-03 and TM-06 |
| RL-03 | A checker must accept “I looked, it is fine”, or it stops being read | II-S3; carried in CK-02 |
| RL-04 | Machine help proposes and never publishes | II, comparison with Phase I G1; carried in CK-12 |
| RL-05 | Repeat a warning weekly, not daily, and say when it is resolved | II-R7; carried in ST-03 |
| RL-06 | Celebrate a rare true milestone; never streaks, scores or countdowns | II assessment, after [a study of streak designs](https://mobbin.com/blog/streaks-are-about-losing-a-study-of-859-streak-designs) |
| RL-07 | The start-page idiom, a line that appears only when it is true, is the place new capability should surface | Phase I executive assessment |

### Advice against, from the two reports

Both reports advised against these. That is the reviews’ assessment, not a decision; each remains Einar’s to take up.

| ID | Advised against | Reason given | Report |
| --- | --- | --- | --- |
| NR-01 | A page builder or free-form blocks | The closed format is why the sites stay well designed | I |
| NR-02 | Roles and approval steps | The preview link (PP-01) covers the real need | I |
| NR-03 | Threaded comments, mentions, tasks and assignments | One note (PP-04) suits two or three people | I, II |
| NR-04 | Folders, tags, versions and stacks in the library | Grouping by entry (MD-05) gives structure without filing | I, II |
| NR-05 | A content calendar | Volumes are a few entries a week | I |
| NR-06 | A changelog page, a guided tour, a sandbox to earn access | Marks and help in place (SV-02, SV-03) do the job | I, II |
| NR-07 | Dark mode | No user is asking | I |
| NR-08 | Real-time co-editing | Presence (PP-06) prevents the conflict at less cost | I |
| NR-09 | Streaks, scores and celebration | The research argues against fear-based streaks | II |
| NR-10 | Agents that edit from a chat window | For these editors the form is not the obstacle; getting material to it is | II |
| NR-11 | Automatic redirects | Permanent addresses make them unnecessary | II |

### Secondary ideas from the research streams

These came back from the ten Phase II research streams and were not carried into the Phase II report. They are recorded here so they are not lost. None has been assessed in depth.

| ID | Idea | Kind |
| --- | --- | --- |
| SI-01 | A page of short timestamped updates for an unfolding day such as an annual meeting, with key moments starred | Shown elsewhere ([Quintype](https://help.quintype.com/en_US/articles/how-to-create-a-live-blog)) |
| SI-02 | „The quiet day“: when nothing needs doing, the start page says so, with what was checked and when | Concept |
| SI-03 | Closing the house: a designed end of life, the site as a dated record with forms off and an export to the board | Concept |
| SI-04 | A two-language ledger: each English passage shows what changed in the Icelandic since it was translated | Concept; several languages are out by §10.2 |
| SI-05 | A plain or easy-read („auðlesið“) version of a key page, linked from the original | Shown elsewhere ([Auðlesið](https://audlesid.is/)) |
| SI-06 | A listen button, and a preview of how names are read aloud | Shown elsewhere ([Stjórnarráðið](https://www.stjornarradid.is/um-vefinn/hlusta-hnappur/)) |
| SI-07 | Client-shaped words: prompts and empty states name the client’s real things | Concept; module labels already do part of this |
| SI-08 | Studio rounds: a quarterly note on what the studio noticed and quietly fixed, with one suggestion | Concept |
| SI-09 | Similar shots collapse into one tile; duplicates merge keeping the best file and the most metadata | Shown elsewhere ([Google Photos](https://support.google.com/photos/answer/14169846)) |
| SI-10 | Tell people who downloaded a file that it has changed | Shown elsewhere ([Dash](https://www.dash.app/blog/digital-asset-management-features)) |
| SI-11 | A “pick your favourites” link so a partner chooses gallery images without an account | Shown elsewhere ([Pic-Time](https://help.pic-time.com/en/articles/11403128-beta-where-do-i-see-my-client-s-collections-and-favorites)) |
| SI-12 | Search the words inside PDFs and pictures | Shown elsewhere ([Google Drive](https://support.google.com/drive/answer/176692?hl=en)) |
| SI-13 | The visitor’s unanswered question: site searches with no result reach the editor | Concept |
| SI-14 | „I’m away two weeks“: a colleague gets the dated items that will lapse | Concept |
| SI-15 | A “finish editing” step that hands a draft to the person who publishes | Shown elsewhere ([Framer](https://www.framer.com/help/articles/on-page-editing/)); one role makes it less needed |
| SI-16 | An annual review conversation with each client, and a written note for the case that the studio’s one person is unavailable | Practice shown elsewhere ([WP Umbrella](https://wp-umbrella.com/?p=5715)) |

### Questions without answers

- **What do the three editors actually do?** No observation exists. SV-10 and SV-11 are the remedy.
- **Does Icelandic law put an accessibility duty on any client?** The national act was read only in a secondary source. Bears on ST-14 and MD-12.
- **What does Icelandic law require for pictures of people?** Not established. Bears on PP-09 and MD-14.
- **Do the clients’ sites overflow on long Icelandic words today?** Not checked. Bears on CK-07.
- **Does upload read a photo’s embedded credit and caption? Can a use be marked decorative?** Not checked. Bear on MD-09 and MD-01.
- **How often are phone photos refused?** Unknown. Bears on MD-04.
- **Why are link-on-paste and auto-linking switched off?** Not recorded. Bears on WR-01.
- **Not tried in Phase I:** sign-in, invitation and password flows, uploads, a real phone, Firefox and Safari, and LABAK’s and TORT’s workspaces.
- **Exact wording on cited pages.** The Phase II streams read pages through a tool that summarises them. Open a page before quoting it.

## Independent assessment

This section is the review’s advice. It decides nothing, orders nothing in time, and every record above stays open whatever is said here.

The records fall into six groups by weight. The grouping follows two tests: does the record extend what the product already is (proven claims, lines that appear only when true, one studio that knows its clients), and how much of its value rests on evidence instead of reasoning.

| View | Records | Why |
| --- | --- | --- |
| Evidence first | SV-11, SV-10 | Most High ratings in this inventory rest on reasoning. These two are cheap and re-rank everything else |
| Small, verified, and needing no ruling | WR-01, WR-03, WR-04, WR-05 (the readiness line), WR-08, WR-10, WR-12, WR-13, WR-17, NV-01, NV-02, ST-02 (the buttons), SV-01 (the context), TM-13, MD-06, MD-07, and OB-01 to OB-05 | Each is days of work and most are verified deficiencies. None was found to touch a Guarantee or an earlier decision. Each still needs Einar’s disposition, and its wording his approval |
| The strongest new capabilities | MD-01, TM-03 with TM-04, CK-01 with CK-02, ST-01, CK-06, NV-06, MD-09, PP-05, PP-08, TM-08, MD-10, ST-03, TM-05, CK-03 | They open the dimensions the product lacks: truth over time, the sub-editor’s checks, material coming in, people, continuity |
| Valuable, and waiting on a ruling of Einar’s | TM-01, TM-02, PP-01, PP-03, CK-12 and with it CK-10 and CK-13, SV-04, SV-05, SV-07, NV-04, PP-06, PP-12, SV-03, WR-16, CK-09, MD-12, TM-06, TM-09, PP-10, MD-02 with MD-03, ST-05 | Each touches a Guarantee, an earlier decision, money, or mail to clients. The ruling comes before any estimate is worth making |
| Test cheaply before believing | CK-07, MD-04, ST-08, ST-09, ST-06, ST-07 | Each rests on a hypothesis that an hour of checking would settle |
| Lower, for now | WR-02, WR-06, WR-07, WR-09, WR-11, WR-14, WR-15, WR-18, NV-03, NV-05, NV-07, MD-05, MD-08, MD-11, MD-13, MD-14, CK-04, CK-05, CK-08, CK-11, CK-14, TM-07, TM-10, TM-11, TM-12, ST-04, ST-10, ST-11, ST-12, ST-13, ST-14, PP-02, PP-04, PP-07, PP-09, PP-11, SV-02, SV-06, SV-08, SV-09 | Real, but smaller, later, dependent on another record, or without a client asking. Several would rise with one observed need |

### Where the advice changed between the reports

- **Alt text.** Phase I suggested a machine-drafted text; Phase II’s evidence is against it. MD-01 carries the corrected form.
- **A first-session path.** Phase I proposed it; Phase II’s evidence favours help in place. SV-02 carries both, unresolved.
- **iPhone photos.** Phase I rated it High if frequent; Phase II suggests the gap may be narrow. MD-04 says to test first.
- **Rankings.** Phase I’s shortlist led with the alt-text session and end dates; Phase II’s led with confirmed-on dates and the quiet checks. Both orders are superseded by this table and neither is a decision.

### Rulings best taken together

Seven rulings unlock most of the fourth group, and they interact, so they are better taken in one sitting: scheduling (§10.2), preview for outsiders and for unfinished drafts (§7.5), machine help (no ruling exists), mail to editors and clients (decision 94), full-text search (decision 102.5), presence (§10.2), and what the studio promises about backup and export (decision 56). The others in that group each wait on a ruling of their own: CK-09 (§5.4), MD-02 with MD-03 and MD-12 (§5.6, decision 90), PP-10 and PP-12 (§4.4), ST-05 (decision 103.7), TM-06 (§12), TM-09 (§7.4), WR-16 (§10.2) and SV-03 (decision 102).

## Completeness and traceability

Every numbered finding in both reports is represented: 124 inside a record and one as a design rule. The check was made finding by finding against the two reports, and then record by record in the other direction.

### The counts

|  | Count |
| --- | --- |
| Numbered findings in Phase I | 48 |
| Numbered findings in Phase II | 77 |
| Findings in all | 125 |
| Findings merged with another | 43, into 21 records |
| Findings kept as a record of their own | 81 |
| Findings kept as a design rule, not a record | 1 (II-P4, as RL-01) |
| Records added from an unnumbered recommendation | 1 (SV-11) |
| **Opportunity records** | **103** |
| Small observations kept (OB) | 7 |
| Design rules kept (RL) | 7 |
| Advice against, kept as open (NR) | 11 |
| Secondary ideas from the research streams (SI) | 16 |
| Open questions kept | 9 |

Records by domain: WR 18, NV 7, MD 14, CK 14, TM 13, ST 14, PP 12, SV 11.

The 21 merged records are WR-01, WR-03, WR-04, WR-05, WR-10, NV-03, MD-01, MD-02, MD-10, CK-10, TM-01, TM-02, TM-03, ST-02, ST-03, ST-04, ST-07, PP-01, SV-01, SV-02 and SV-05. Each joins a Phase I finding with the Phase II finding that extends or corrects it, except WR-01 and MD-10, which join two findings from one report. TM-03 joins three.

### Phase I, finding by finding

| Phase I group | Where each finding is now |
| --- | --- |
| A. Writing in the form | A1 → WR-01 · A2 → WR-01 · A3 → WR-02 · A4 → WR-03 · A5 → WR-04 · A6 → WR-05 · A7 → WR-06 · A8 → WR-07 · A9 → WR-10 · A10 → WR-12 · A11 → WR-13 · A12 → WR-14 · A13 → WR-16 · A14 → CK-10 |
| B. Lists and finding things | B1 → NV-01 · B2 → NV-02 · B3 → NV-03 · B4 → NV-04 · B5 → NV-05 |
| C. Images and files | C1 → MD-01 · C2 → MD-02 · C3 → MD-04 · C4 → MD-05 · C5 → MD-06 · C6 → MD-07 · C7 → MD-08 |
| D. Time | D1 → TM-01 · D2 → TM-02 · D3 → TM-03 |
| E. The site as a whole | E1 → ST-01 · E2 → ST-02 · E3 → ST-03 · E4 → ST-04 · E5 → ST-05 · E6 → ST-06 · E7 → ST-07 |
| F. People, help and the relationship | F1 → PP-01 · F2 → PP-03 · F3 → PP-04 · F4 → PP-06 · F5 → SV-04 · F6 → SV-01 · F7 → SV-03 · F8 → SV-02 · F9 → SV-05 · F10 → PP-12 |
| G. Two things never discussed | G1 → CK-12 · G2 → SV-10 |
| Small things noticed (7) | OB-01 to OB-07, in the report’s order |
| Blind spots (6, and 2 smaller) | Nobody has watched an editor → SV-11, SV-10 · The site as the unit → the ST domain, TM-03 · Time → the TM domain · People around the editor → PP-01 · Machine help → CK-12 · The relationship, and export → SV-01, SV-05, SV-07 · The phone as capture → MD-04, MD-10, MD-11 · Light-only → NR-07 |
| Prioritized recommendations | Watch one session → SV-11 · the orderings → superseded, noted in the assessment · the seven decisions → the constraints table and each record’s “Bears on it” |
| Not recommended (7 bullets, 8 items) | NR-01 to NR-08 |
| What was not tried | Questions without answers |

### Phase II, finding by finding

| Phase II group | Where each finding is now |
| --- | --- |
| T. Truth over time | T1 → TM-03 · T2 → TM-04 · T3 → TM-05 · T4 → TM-06 · T5 → TM-07 · T6 → TM-03 and RL-02 · T7 → TM-01 · T8 → TM-02 · T9 → TM-08 · T10 → WR-10 · T11 → TM-09 · T12 → TM-10 · T13 → TM-11 |
| K. Continuity of keeping | K1 → PP-05 · K2 → PP-10 · K3 → PP-11 · K4 → SV-07 · K5 → NV-07 · K6 → PP-07 · K7 → SV-08 · K8 → TM-13 · K9 → TM-12 |
| O. The site’s outward relations | O1 → ST-08 · O2 → ST-09 · O3 → ST-02 · O4 → ST-10 · O5 → ST-04 · O6 → ST-11 · O7 → ST-12 · O8 → ST-13 |
| I. Content coming in | I1 → CK-13 · I2 → MD-10 · I3 → MD-10 · I4 → MD-11 · I5 → MD-09 · I6 → MD-02 · I7 → MD-03 · I8 → MD-12 · I9 → MD-13 · I10 → CK-14 · I11 → WR-11 |
| P. People who are on the site | P1 → PP-08 · P2 → PP-09 · P3 → MD-14 · P4 → RL-01 |
| S. The sub-editor’s desk | S1 → WR-17 · S2 → CK-01 · S3 → CK-02 · S4 → CK-03 · S5 → CK-04 · S6 → CK-05 · S7 → CK-06 · S8 → CK-07 · S9 → CK-08 · S10 → CK-09 · S11 → CK-10 · S12 → MD-01 · S13 → CK-11 |
| C. Craft details | C1 → WR-08 · C2 → WR-09 · C3 → NV-06 · C4 → WR-05 · C5 → NV-03 · C6 → WR-15 · C7 → WR-18 · C8 → WR-03 · C9 → WR-04 |
| R. The studio and its clients | R1 → SV-01 · R2 → PP-02 · R3 → PP-01 · R4 → SV-02 · R5 → SV-05 · R6 → ST-07 · R7 → ST-03 · R8 → SV-06 · R9 → ST-14 · R10 → SV-09 |
| The six new dimensions | Truth over time → TM · Continuity of keeping → PP-05, PP-10, PP-11, NV-07, SV-07 · Outward relations → ST-08 to ST-13 · Content coming in → MD-09 to MD-11, CK-13, CK-14 · The sub-editor’s desk → CK-01 to CK-11 · People on the site → PP-08, PP-09, MD-14 |
| Corrections to Phase I (3) | Alt text → MD-01 · First-session path → SV-02 · HEIC → MD-04 |
| Where the outside view sharpens Phase I (12 rows) | Each row is carried in the merged record for its Phase I item, and in PP-03, PP-06 and CK-12 as added evidence |
| The twelve taken furthest, and “worth a decision” | Superseded by the assessment here; the decisions are in the constraints table |
| Leave (6) | NR-03, NR-04, NR-06, NR-09, NR-10, NR-11 |
| What the research could not establish | Questions without answers |
| Sources and their gaps | Each record’s main outside reference is linked in its row; the limits of the sources are in the last section |

### What this check does not cover

The outside links were carried over from the Phase II report as written. They were not opened again for this inventory.

## The discovery behind this inventory

This section keeps what the two discovery reports held beyond their findings: the assessment of the product as it stood, the strengths to protect, the new dimensions the outside view opened, and how the work was done. With it, this document stands alone. The two reports themselves are kept among Einar's private Claude documents as the original record; nothing in them is needed to use this inventory.

### The product as it stood on 28 December 2026

Litljómi CMS is finished inside the entry and young around it. The loop of edit, preview, publish, verify and recover is at the level of mature commercial systems, and in one respect ahead of them: it never says "live" before the site has confirmed it.

The maturity is uneven by dimension, not by screen. Four dimensions were almost empty:

- **Time.** Nothing can be published later, expire, or be flagged as old.
- **The site as a whole.** The editor knows entries. It does not know broken links, how a page looks when shared, or which content has gone stale.
- **People.** Two editors on one site cannot leave each other a note, see who has an entry open, or show a draft to someone without an account.
- **Learning.** Help is one email address. About 60 editor-visible changes shipped in two weeks with no way for an editor to notice them, and the product records nothing about where editors struggle.

The work before the review went almost entirely into publishing truthfulness, visual coherence and navigation. That work is done well enough that more of it now returns less.

One caution governs everything else. Three editors at two clients used the product when this was written. The largest unknown is not a missing feature but what those people actually do, and no evidence of that existed.

### Strengths to preserve

Any record above should be weighed against these. Several are rare in the industry.

- **Publishing tells the truth.** The status is two lines, „Vefurinn“ and „Uppkast“, and „Staðfest“ appears only after the site answers. Most systems report success when a database row is saved.
- **History an editor can read.** „Fyrri útgáfur“ says what changed in plain words, shows a word-level comparison with the site, and before a restore lists exactly which unpublished changes will be lost.
- **Saving is invisible and safe.** „Vistar…“ and „Vistað“ as words, no save button, and edits survive an expired session.
- **Conflicts are compared, not locked.** A second editor's change produces a field-by-field comparison and a choice.
- **The start page says what needs you.** „Bíður þín“, the trash countdown and the alt-text reminder turn a dashboard into a short to-do list.
- **Media has depth where it counts.** Alt text per use, a focal point with crop previews, „Notkun“, deletion refused while a file is in use, and paste from Word that says what it dropped.
- **Constraint is a feature.** A closed rich-text format, permanent addresses and one role mean an editor cannot break the site's design. This is why the product can be calm.
- **Design discipline.** One filled action per view, green reserved for what is live, no toasts, errors in place, and a real 375 px layout with the publish actions docked at the bottom.
- **Accessibility is built in.** Keyboard reordering, live regions, focus return, reduced motion.
- **One Icelandic voice.** Approved copy, no name said twice, status as a word.

### Six dimensions the outside view opened

Several were reached by three or four research streams independently.

1. **Truth over time.** Content has a period of validity that is separate from its versions. A fact can be confirmed without being changed, a sentence can go out of date while its page stays live, and taking something down because it is old differs from taking it down because it is wrong. The TM domain.
2. **Continuity of keeping.** The real user is a succession of keepers over years. Small sites die when the keeper leaves, and no product treats the handover as its problem. PP-05, PP-10, PP-11, NV-07, SV-07.
3. **The site's outward relations.** An organisation's facts live beyond its pages: in AI assistants' answers, in the Google listing, on Facebook, on paper. ST-08 to ST-13.
4. **Content coming in.** The competitor is not another CMS; it is emailing the text to someone. Material starts in an inbox, a phone, a photographer's folder or a Word file, and the form is the last step of a journey the product never sees. MD-09 to MD-11, CK-13, CK-14.
5. **The sub-editor's desk.** Quiet checks for mistakes a non-expert does not know to look for. For Icelandic this is sharper: browsers other than Firefox do not hyphenate it, grammar checking is close to absent in mainstream tools, and correct quotation marks are a keyboard nuisance. CK-01 to CK-11.
6. **People who are on the site.** Staff arriving and leaving, a portrait someone wants removed, a photographer's credit, consent for a picture of a child. These are obligations to persons, and removal matters as much as publishing. PP-08, PP-09, MD-14.

Four ideas were proposed independently by three or more streams, and no product was found doing any of them: sentences that expire (TM-05), the echo of a changed fact elsewhere on the site (CK-03), a plain statement of what visitors will notice (CK-11), and a year that remembers last year (TM-08).

### How the discovery was done

**Phase I, from within.** The live editor at `vefstjorn.is` was used on 28 December 2026: every screen of the `demo` tenant at 1211 and 375 px wide, with test edits to one demo entry that were then discarded. DLD's workspace was looked at and not touched. The editor application, the schema and rich-text packages and the four client modules were read, as were the architecture, the decisions that touch the editor, the design system, the status page and the editor changelog. Outside comparison in Phase I came from working knowledge of other systems, with no page fetched.

**Phase II, from outside.** Ten research streams ran in parallel, each independent and none shown the Phase I findings: structured CMSs from the author's side; site builders and boutique CMSs; newsroom, newsletter, government and wiki publishing; productivity software and document editors; asset management and photo tools; the service layer between a studio and its clients; content quality, accessibility and Icelandic language technology; what non-technical site keepers say and do; a harvest of editor-facing release notes from 2025 and 2026; and first-principles invention from the lives of these organisations.

**Phase III, consolidation.** Both reports were merged into this inventory and cross-checked finding by finding in both directions.

**Limits of the evidence.**

- Sign-in, invitation and password flows, uploads, a real phone, Firefox and Safari, and LABAK's and TORT's workspaces were not tried.
- The research streams read outside pages through a tool that summarises them. Each link supports the claim beside it, but a page should be opened before it is quoted. The links were not opened again during consolidation.
- The invention stream opened no pages; its concepts are marked Concept unless another stream verified them.
- Reddit and the review sites could not be reached, so the evidence on real behaviour rests on support forums, practitioner posts, and research on government and intranet publishers, not on small Icelandic organisations.
- The release-notes harvest was thin for Craft, Contentful, Directus, Prismic, Contentstack, Builder.io, Kirby, Squarespace, Wix Studio, Duda and Drupal's new distribution. Adobe Lightroom, Pixieset, Superhuman's help centre, island.is and the Alþingi law page refused automated reading.
- Two outside pages, one of Cloudinary's and one of Umbraco's, carried text addressed to AI readers. The streams reported it and did not act on it.
