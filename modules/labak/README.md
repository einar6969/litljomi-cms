# LABAK: the module, and what Hub work must know

The tenant `labak`, Landssamband bakarameistara, the association of Icelandic master bakers. `src/index.ts` is the model: types, fields, limits, labels and site checks. This page holds what the code can't say.

| | |
|---|---|
| Site | `https://labak.litljomi.is`. `labak.is` is still the old Joomla site |
| Site repository | `einar6969/landssamband-bakarameistara` (private). Its `README.md` covers the CMS integration |
| Local checkout | `~/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK/landssamband-bakarameistara`. Read the state from the remote, and never switch a checkout someone else is using |
| Vercel project | `landssamband-bakarameistara` |
| **Client workspace** | `~/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK`. Start with its `CLAUDE.md`, which governs what may be changed, pushed or sent on the client's side. The onboarding's records (plan, status, copy batch, the legacy-address map, Einar's rulings, the full content model) are in `project/2026-12-11-cms-onboarding/` |

## Rules

- **The site's `main` deploys `labak.litljomi.is`,** which the client can see. Work on a branch; the merge needs Einar's authorization. No site deployment for documentation alone.
- **The email, the invitation and the walkthrough are on hold by Einar's word.** No LABAK editor is invited. What is prepared, and how to resume, is in the workspace.
- **At the launch on `labak.is`, move the DNS first and deploy the site after it.** An article's share picture is addressed by the project's production domain as it was when the site was built (`VERCEL_PROJECT_PRODUCTION_URL`), so a build that knows `labak.is` while the name still leads to the old site shares pictures that don't open.
- **Copy is verbatim.** Nothing in an article, a member, the board, a cake or the contact details is corrected or added to. A difference worth keeping is listed for Einar.
- **The full backup of the old site is off-limits.** It holds credentials, and must never be read, restored or served. The Joomla extract in the workspace is the source of the 64 articles: read it, never change it.
- In the site's repository, the branch `hub-integration` is history: don't merge, rebase, reuse or delete it.
- **Names are final:** the tenant's slug, type and field names, and each field's kind.
- The vendored packages and the generated types are refreshed from here ([operations.md](../../docs/operations.md), section 2), never edited in the site.

## The model's reasons

Approved by Einar on 2026-11-22; labels on 2026-11-23.

- **`news`** is the shared library type with one added field, `gallery`. Its body allows images, which DLD's doesn't. The import set every article's slug: 21 kept the previous site's addresses and 43 came from the old site.
- **The site lists twelve articles a page.** The module computes which page an article is on, in the site's own order, the imported articles of one day included. `JOOMLA_SAME_DAY_ORDER` mirrors a list in the site: **change both together.**
- **`cake`** is listed by its year, which is text because a list's title must be. Cakes and members are ordered by hand.
- **Members are cards with their logos, each whole on white (`picture: 'whole'`), since a wide one loses its ends when cut, and the cakes a grid of pictures; the news is a table** (Einar, 2027-01-02). A card says the year of a cake and not its name: fifteen of the nineteen are named only „Kaka ársins“ and the year. A second line (`preview.detail`) is stored with each entry, so one added to a type here needs the entries already in production filled in.
- **A copied member's phone and email are asked about** (`confirmOnCopy`): left as they were, the site would send an enquiry to another company.
- **„Allt er rétt“ is asked** after twelve months for `member`, `board` and `contact` (Einar, 2027-01-02), and never for an article or a cake, which are of their day.
- **`member`** is at schema version 2: a stored title was misspelled, and a stored value is changed by a transform, not a label.
- **The help page's notes** (`help` in `src/index.ts`; [architecture.md](../../docs/architecture.md), §3.2) tell the editors, in Icelandic, what of this page they can't see in a form: what the home page and the news pages list, when the source button shows, and that the contact form's recipient isn't theirs to change. **Change a note when what it describes changes,** on the site or in the model; the module's tests hold the numbers in them to its constants. Never an agreement's terms, a price or a person's contact details: this repository is public.
- **What stays in the site's code:** the legal name and identity number, **the contact form's recipient** (an editor must never be able to redirect its mail), the texts of every page, navigation, the logo and banners, and the redirects from the old addresses.
