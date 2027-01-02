# DLD: the module, and what Hub work must know

The tenant `dld`, Dagný Land Design, an Icelandic landscape architecture studio. `src/index.ts` is the model: types, fields, limits, labels and site checks. This page holds what the code can't say.

| | |
|---|---|
| Site | `https://dld.is`, since 2026-12-16 |
| Site repository | `einar6969/dld` (private). Its `README.md` is the site's own reference, with the integration in "Litljómi CMS Hub" |
| Local checkout | `~/litljomi-projects/projects/DLD/dld-is`. It can be stale: read the state from the remote |
| Vercel project | `dld` |
| Umami website | `4ab8d9d1-4991-455d-bfa2-41afcc5a6219` at `e.litljomi.is`, the module's `analytics` (decision 100): DLD is the pilot of „Tölfræði“ ([architecture.md](../../docs/architecture.md), §2.3). It is in Umami's team „Vefstjórn“, which is what lets the CMS read it. The site sends `form-submit`, `tel-click` and `mailto-click`, which the page counts as contact actions |
| **Client workspace** | `~/litljomi-projects/projects/DLD`. Start with its `CLAUDE.md`, which says where things are; the current state and open items are in `project/project-brief.md`. The onboarding's records (plan, recon, copy batches, Einar's rulings, the full content model) are in `project/history/cms-onboarding-2026-12-11/` |

## Rules

- **Every push to the site's `main` is live at once** on the client's live site. Work on a branch; the merge needs Einar's authorization. No site deployment for documentation alone.
- **Their editors publish on production.** Try things on `demo`, never in `dld`.
- **The client's copy is verbatim.** Nothing is reworded, corrected or translated.
- **Names are final:** the tenant's slug, type and field names, and each field's kind. Loosening a limit, making a required field optional, adding a field or an option, and changing a label are free. The stored value of a category is never renamed.
- Checks in the site's repository: `npx tsc --noEmit && npm run build && npm run test:cms`. No lint script and no CI. A build needs `CMS_DELIVERY_BASE_URL` and `CMS_TENANT`.
- The vendored packages and the generated types are refreshed from here ([operations.md](../../docs/operations.md), section 2), never edited in the site.

## The model's reasons

Approved by Einar on 2026-11-12, with additions on 2026-12-03.

- **`project`** has one list of images, the first being the cover. Projects and people are ordered by hand; a new one comes first until someone moves it.
- **`news`** is a type of the tenant's own, not the shared one: the shared type's `excerpt` and `source` show nowhere on this site, and a field that does nothing misleads an editor. The fields they share are identical except `image`, which is optional here and required there, so adopting it later means keeping it optional (`extendType` can).
- **A news post's main image („Aðalmynd“) is optional** (Einar, 2026-12-15, on DLD's request): a post may be a video or a text alone. The site has taken such posts since `ddd4d9b`: on cards and when shared, the hero video's still stands in, then the first video's that has one, and a card without any is text only. A project still needs at least one image.
- A **Christmas card** is a news post whose full date is stored and whose year alone is shown. The label on a post („Frétt“, „Verkefnapistill“, „Jólakveðja“) is derived by the site.
- **`contact`** isn't called `settings`: a type shouldn't take a name the editor's own pages may want. The editor calls it „Upplýsingar“, not „Tengiliðaupplýsingar“, because it also holds the footer's text.
- **`services`** holds up to three featured projects for each of eight services. A field's key is the service's slug on the site. **It is the site's only source of „Tengd verk“** (Einar, 2026-12-12): the 22 selections that were a fallback in the site's code were entered here in the same order (release 296), and the fallback was removed (`dld-is` PR #2). An empty list shows none.
- **`site-images`** („Stakar myndir“) are optional: an empty one falls back to the site's own file. A publish is confirmed on `/` and on `/um-okkur`, so the site keeps the entry's marker on both, beside the video too. ⚠ Going back to a deployment of the site from before that marker (`b4f6eea`, 2026-12-16) makes every publish of the entry fail its check. `/` stays first: it is the page „Forskoða“ opens.
- **„Ný færsla“ on the start page** offers a project and a news post, not a staff member (Einar, 2026-12-20; `createOnHome: false`). That one is made on „Starfsfólk“ or from the search.
- **„Uppsetning“** (Einar, 2026-12-16) is a workspace of `home`, `services` and `site-images`: three tabs, three entries, each published by itself. The introduction's image shows on the home page but is an image of `site-images`, so Forsíða has a shortcut to it.
- **The crops the editor shows** (`frames`) are the site's own boxes: the hero fills the window (`min-h-svh`, shown as 1440 × 900 and 390 × 664), the introduction is 4:3, the top of Um okkur 8:3 and below 768 px 3:2, all cut around the focal point. Checked against the site on 2026-12-16. **Change them when the site's layout changes.** The share image has none: the site sends it whole.
- **A copied staff member's email address is asked about** (`confirmOnCopy`; Einar, 2027-01-02): left as it was, it looks right on the page and sends enquiries to somebody else.
- **A copied project's „Staðreyndir“ are asked about as one** (`confirmOnCopy` on the group; Einar, 2027-01-02): client, year, contractors, collaborators, location, role and award are all another project's. It is one question for the group: **changing any one of them, or „Á enn við“, answers it for all seven** ([architecture.md](../../docs/architecture.md), §5.5).
- **„Allt er rétt“ is asked** after twelve months for `person` and `contact` (Einar, 2027-01-02). The other types are never asked about.
- **`home` and `services` are themselves pages of the site** (`ownPage`), so their share card says nothing of a shared page. `person`, `site-images` and `contact` are shown on pages they share, and it says so.
- **The help page's notes** (`help` in `src/index.ts`; [architecture.md](../../docs/architecture.md), §3.2) tell DLD's editors, in Icelandic, what of this page they can't see in a form: where the order they set shows, a news post without a main image, the Christmas card's year, the works beside a service, and what stays in the site's code. **Change a note when what it describes changes,** on the site or in the model. Never an agreement's terms, a price or a person's contact details: this repository is public.
- **PDF documents** (LB-32, Hub decision 90): the project's and the news post's `body` have `documents: true`, so editors upload PDFs to the library and link to them from the text. The site receives a plain link to the public copy. **It shows no file size or page count after it** (`fileFacts={false}` in both places that use the renderer; Einar, 2027-01-02).

**What stays in the site's code,** and the client has been told is fixed: the services and their texts, page texts and headings, navigation, the logo on the site itself (the editor shows DLD's mark, `src/mark.ts`, beside the tenant's name, as `branding.mark`), the categories' labels and order (mirrored here: a new one is a change in both), and the redirects from the old WordPress addresses.

**The pages that prove the editors' order** (decision 107; `ordered` in `src/index.ts`): `/verk`, every project, and `/um-okkur`, every person, each in the delivered order, read row by row. Both were checked on dld.is at release 522, for the order in the HTML and on screen at desktop, tablet and phone widths. On those pages the site must keep one marker per entry of the type, in the order it is shown, and no second list of the type (a featured row on `/verk` would fail the proof for good); a change of layout that reorders cards (CSS `order`, a reversed row, a carousel) is a change of the declaration too. The home page's featured projects, „Tengd verk“ on `/thjonusta` and „Fleiri verk“ are selections of their own and declare nothing; the filter on `/verk` works in the browser, so only the page as served, „Allt“, is proven.

**What the site must do with the model:** show projects and people in the delivered order; skip a reference whose target is unpublished, and drop a repeated one; take image sizes from the delivered values; keep its fallbacks for a news post without a main image, and for an empty alt text, excerpt and slogan list.
