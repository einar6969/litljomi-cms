# LABAK: content model

| | |
|---|---|
| Written | 2026-11-22, first draft |
| State | **Approved by Einar on 2026-11-22** (E1, with E5 option a), with two clarifications folded in (STATUS.md, "Rulings") |
| Lives in | `modules/labak` in this repository, once approved. Nothing here goes into core |
| Needs from the platform | Nothing new for the types. One editor enhancement: inserting images into rich text, opted into per field (section 6, E5 option a) |

**What is hard to change afterwards:** the tenant's slug, the names of types and fields, each field's kind, and any limit that is later tightened. Loosening a limit, adding a field, adding a select option and changing a label are free. So limits are set on the tight side. Labels were approved in the copy batch of 2026-11-23 (copy-batch.md); `member` is at schema version 2 since then (PR #109).

## 1. Tenant

| | |
|---|---|
| Slug | `labak`, permanent, already on production |
| Name shown in the editor | The tenant's name, „Landssamband bakarameistara", in the sidebar and breadcrumbs; browser tabs read `{page} \| LABAK Vefstjórn` (`branding.shortName` `LABAK`). Corrected 2026-11-23 (copy-batch.md) |
| Locale | Icelandic |

## 2. What the editor sees

Left menu: **Fréttir**, **Félagsmenn**, **Kaka ársins**, **Stjórn**, **Tengiliðaupplýsingar**, and the Hub's own **Myndasafn**.

## 3. Types

Keys are English, as in the Hub's other modules. "From" is where the value lives today: the site's `main` (`aec9f95`) or the Joomla extract.

### 3.1 `news`, „Frétt" (64 at import)

The library's `newsType`, as today, with one added field. Schema version stays 1 (A9).

| Field | Kind | Required | Limits | Label (approved 2026-11-23) | From |
|---|---|---|---|---|---|
| `title` | text | yes | 200 | „Titill" | Joomla `title` |
| `date` | date | yes | — | „Dagsetning" | Joomla `publish_up` (date part) |
| `excerpt` | text, several lines | no | 400 | „Inngangur" | Joomla `introtext` for the 22 items with a `fulltext`; empty for the other 42 (A7) |
| `image` | image | yes | — | „Aðalmynd" | Joomla item image (`news-images/`) |
| `body` | rich text, images allowed (E5) | no | — | „Meginmál" | The whole Joomla article, through the site's article files (stage 5): for the 22 items with both parts, the `introtext` followed by the `fulltext`, so the article page shows both; for the other 42, the `introtext` |
| `source` | link | no | — | „Heimild" | Today's site's `source.href`, where it has one |
| `sourceLabel` | text | no | 80 | „Texti á heimildahnappi" | Today's site's `source.label` |
| `secondaryImage` | image | no | — | „Aukamynd" | Today's site (one article) |
| **`gallery`** (added) | list of image | no | at most 20 | „Fleiri myndir" | Empty at import: no Joomla item has a gallery |

- **Shown in lists by** `title`. **Order:** by `date` (the site, newest first). The editor's list shows last edited first, for every tenant.
- **Address:** `/frettir/{slug}`. The slug follows the title until first publish and never changes after. **The import sets every slug explicitly:** today's 21 stay exactly as they are, even where the restored Joomla title would suggest another; the 43 older ones are in [legacy-urls.md](legacy-urls.md).
- **Images:** the main image, images in the body (rich text's image node), and the gallery. Captions (4) and credits (9) from Joomla go to the library's per-file caption and credit.
- **Live check:** `/frettir/{slug}`, `/frettir`, and `/` for the 6 newest (as today's module).

### 3.2 `member`, „Félagsmaður" (12 at import)

| Field | Kind | Required | Limits | Label (approved 2026-11-23) | From |
|---|---|---|---|---|---|
| `name` | text | yes | 120 | „Nafn" | `name` |
| `address` | text | no | 120 | „Heimilisfang" | `address` |
| `location` | text | yes | 200 | „Staður" | `location` |
| `manager` | text | no | 120 | „Stjórnandi" | `manager` |
| `managerTitle` | select | no | Framkvæmdastjóri, Meistari, Framleiðslustjóri | „Starfsheiti stjórnanda" | `managerTitle` (the site's „Framkvæmdarstjóri" corrected on Einar's word, 2026-11-23: `member` schema version 2) |
| `phone` | text | no | 40 | „Sími" | `contact` |
| `fax` | text | no | 40 | „Fax" | `fax` |
| `email` | text | no | 200 | „Netfang" | `email` |
| `website` | link | no | — | „Vefsíða" | `website` |
| `facebook` | link | no | — | „Facebook" | `facebook` |
| `instagram` | link | no | — | „Instagram" | `instagram` |
| `logo` | image | yes | — | „Merki" | `logo` (all 12 have one) |

- **Shown in lists by** `name`. **Order:** by hand, today's order at import. A new member lands first.
- **No page of its own.** The site shows all members on `/um-felagid` (with the member dialog) and the first 6 on `/`.
- **Live check:** `/um-felagid`; `/` for the first 6.

### 3.3 `board`, „Stjórn" (a singleton)

| Field | Kind | Required | Limits | Label (approved 2026-11-23) | From |
|---|---|---|---|---|---|
| `chairman` | text | yes | 120 | „Núverandi formaður" | `board.current.chairman` |
| `members` | list of text (120) | no | at most 10 | „Aðrir í stjórn" | `board.current.members` |
| `deputies` | list of text (120) | no | at most 10 | „Varamenn" | `board.current.deputies` |
| `formerChairmen` | list of group: `name` (text, required, 120), `years` (text, required, 40) | no | at most 60 | „Formenn frá upphafi" (items: „Nafn", „Tímabil") | `board.formerChairmen` |

- `preview` and `orderBy` name `chairman` only because a type needs them (as DLD's singletons).
- **Live check:** `/um-felagid`.

### 3.4 `cake`, „Kaka ársins" (19 at import)

| Field | Kind | Required | Limits | Label (approved 2026-11-23) | From |
|---|---|---|---|---|---|
| `year` | text | yes | 4 | „Ár" | `year` |
| `name` | text | yes | 120 | „Heiti" | `name` (the archive's names are generic, kept as they are: „Kaka ársins 2019") |
| `image` | image | yes | — | „Mynd" | `image` (all 19 have one) |
| `description` | text, several lines | no | 1,000 | „Lýsing" | Empty at import |
| `news` | reference to `news` | no | — | „Tengd frétt" | Empty at import |

- **Shown in lists by** `year`: a text field, because the list's title must be text. **Order:** by hand, newest first (A10). The import sets today's order: 2023 to 2003.
- **No page of its own.** The site shows them in the CMS's order on `/kaka-arsins`: the first four as featured, the rest as the archive. The home page's Kaka ársins section shows the first cake's image and name; its other text stays in code.
- **Live check:** `/kaka-arsins`; `/` for the first.

### 3.5 `contact`, „Tengiliðaupplýsingar" (a singleton, DLD's shape)

| Field | Kind | Required | Limits | Label (approved 2026-11-23) | From |
|---|---|---|---|---|---|
| `email` | text | yes | 200 | „Netfang" | `organization.email` |
| `phone` | text | no | 40 | „Sími" | Empty at import |
| `address` | group: `line1` (text, required, 120), `line2` (text, 120) | no | — | „Heimilisfang" | Empty at import |
| `socials` | list of group: `label` (text, required, 40), `url` (link, required) | no | at most 8 | „Samfélagsmiðlar" | `organization.socialLinks` (one: Facebook) |

- The site picks a social link's icon from its address (facebook.com, linkedin.com; otherwise a plain link), so there's no platform field.
- Phone and address are shown only when filled in.
- **Live check:** `/` (the footer) and `/hafa-samband`.

## 4. What stays in code

| Stays | Why |
|---|---|
| The legal name, kennitala, short name, metadata and SEO defaults | Identity, not contact details (DLD left them in code too) |
| **The contact form's recipient** | An editor must never be able to redirect the form's mail |
| Page texts of every page; Lög, Sagan, Faggreinar and Nám in full; the home page's other sections | Rarely changed, long formal text (A4) |
| Navigation, the logo, the banners | Design |
| The redirect map (legacy-urls.md) | Migration data, frozen into the site, as DLD's |

## 5. Import

- One manifest of all five types (A14), written by a LABAK-only script from the site's files (plan, stages 5 and 7).
- Order of work: files, then news (no references between articles except in-site links, made entry links), then cakes (they may refer to news), then members, then the two singletons, opened as singletons and never created as ordinary entries.
- `order` lists: cakes 2023 → 2003, members in today's order.
- The import runs signed in as a separate import account with no authenticator.

## 6. Images in an article's body (E5, decided: option a)

**The gap.** The Hub's rich-text format has an image node, and the import can write it, so the 9 articles with images in their text (33 images; Joomla's tenth, item 25, holds only two PDF icons, dropped at stage 5) arrive intact and the site renders them. But **the editor has no button to insert an image into rich text** (`RichTextField.tsx`: "Inserting an image inside rich text is M2 (decision 37.7)"; DLD's enhancement list, B9: "the editor has no buttons"; never built). In the editor an imported body image is kept; it can't be inserted or replaced, and whether it can be removed cleanly with the keyboard isn't verified. Einar's acceptance check (plan, stage 8) needs all three.

**Options:**

| | What | Effect |
|---|---|---|
| **a. Build B9's image half, opted into per field** (recommended) | A rich-text field can allow images (an option on the field kind). If it does, the toolbar gains "Mynd", which opens the library's existing picker; alt text per use as the node already holds; replacing and removing through the same control. LABAK's `news.body` opts in. DLD's fields don't, so DLD's editor and handbook don't change: allowed under the freeze | Generic, for every tenant. App logic in the editor plus one field option, size M by B9's estimate. Review: one combined review, screenshots, and Einar sees it running before the PR (CLAUDE.md, visual work). Stage 3 stops being empty |
| b. Leave it | Imported body images stay and can be deleted; new images go in the gallery | No platform work. Fails the stage 8 check for body images, which would be narrowed by Einar's ruling |

Entry links (B9's other half) are not needed: the import writes in-site article links as entry links, and the editor keeps them.
