# TORT: the module, and what Hub work must know

The tenant `tort`, TORT lögmenn (TORT ehf.), a law firm in Reykjavík specialising in skaðabótaréttur and vátryggingaréttur. `src/index.ts` is the model: types, fields, limits, labels and site checks. This page holds what the code can't say.

| | |
|---|---|
| Site | `https://tort.litljomi.is`. Public and `noindex` until Einar authorizes the launch |
| Site repository | `einar6969/tort-logmenn` (private). Its `README.md` is the site's own reference |
| Local checkout | `~/litljomi-projects/projects/tort-logmenn/tort-logmenn`. Read the state from the remote |
| Vercel project | `tort-logmenn`. **Connected to GitHub** since 2026-12-15, and kept so by Einar's decision: a push to the site's `main` goes live, and a push to any other branch makes a public `noindex` preview |
| State | Live from the CMS since 2026-12-15. Not launched. The firm's first editor was invited on 2026-12-16: [status.md](../../docs/status.md) |
| **Client workspace** | `~/litljomi-projects/projects/tort-logmenn`. Start with its `CLAUDE.md`. The plan, the model and the contract with the website are the `project/cms-*.md` files there |

## Rules

- **The site's `main` deploys `tort.litljomi.is`.** Work on a branch; the merge needs Einar's authorization.
- **The handover is parked at Einar's word** (2026-12-15), but for the first editor's invitation, sent on 2026-12-16: the handbook, the contact form's mail settings, any other invitation, the walkthrough, deleting the site's older deployments, and the launch. No contact with the firm until he says so. **The older deployments hold the content in their code,** texts and portraits, at public addresses of their own, where a withdrawal in the CMS doesn't reach.
- **The site has no Vercel protection on any address, by Einar's decision** (2026-12-15). [operations.md](../../docs/operations.md), step 11a, says Standard Protection: it doesn't apply here and must not be introduced.
- **The address is `tort.litljomi.is`, and at the launch it becomes `tortlogmenn.is`** (Einar, 2026-12-16). The domain is registered (ISNIC's register, the same day). Until then don't use `tortlogmenn.is` in configuration or content. **`tort.is` is the firm's older site and stays a site of its own:** the new one treats it as another site, so links to it open in a new tab (decision 99).
- **Names are final:** the tenant's slug, type and field names, and each field's kind. Loosening a limit, making a required field optional, adding a field and changing a label are free.
- The client's copy is verbatim. What the firm has yet to confirm is listed in the workspace and holds nothing up.
- The vendored packages and the generated types are refreshed from here ([operations.md](../../docs/operations.md), section 2), never edited in the site.

## The model's reasons

Approved by Einar on 2026-12-15.

- **`lawyer` and `staff` are two types.** Only lawyers have a page and a CV. It couldn't be one type: a type either has pages or it doesn't, and a site check sees only an entry's id, type, slug and date. Someone who moves from one to the other becomes a new entry.
- **The menu** (Einar, 2026-12-16): `lawyer` and `staff` are two tabs of „Starfsfólk“, `home` and `about` two tabs of „Uppsetning“, and `practice-page` is edited above the practice areas it introduces. Only where an editor meets them: the types, their addresses and what publishes are as they were.
- **`home` is at version 2** since 2026-12-16: `experienceHeading` and `experience`, the groups of lawyers under „Reynsla“, went when the site's new look had no place for them. What was stored at version 1 is kept and read without them. The two names are retired and never used again. No field refers to a person now, so a withdrawn lawyer no longer keeps `home` from being published; only a link in a text can still lead to one.
- **A published lawyer or member of staff isn't checked on the home page,** because the site has shown no people there since its new look of 2026-12-16. A withdrawn one must be gone from it all the same, whatever the site shows.
- **`practice-area.name` holds 40 characters,** since the site sizes it to fill the page's width and a longer one is too small to read on a phone. `summary` and `body` are separate because the home page shows only the first.
- **`contact` is checked on all six fixed pages,** because each shows the details in its header or footer. **`contact.email` is only what the page shows:** where enquiries are sent is a server setting on the site, never in the CMS.
- **`privacy` has no draft notice.** That is a launch switch in the site's code. The policy describes what the site does, so a change to the site's form, hosting, mail service, cookies or images may call for a change to this entry.
- **People are cards, the practice areas a table** (Einar, 2027-01-02): a person is found by the face, and a practice area has no picture.
- **A copied person's email address is asked about** (`confirmOnCopy`): one left from the entry it was copied from looks right on the page and sends enquiries to somebody else. The picture, the job title and the CV are not asked about.
- **„Allt er rétt“ is asked** after six months for `lawyer` and `staff`, and after twelve for `contact` and `privacy` (Einar, 2027-01-02). The other types are never asked about.
- **The help page's notes** (`help` in `src/index.ts`; [architecture.md](../../docs/architecture.md), §3.2) tell the firm's editors, in Icelandic, what of this page they can't see in a form: where the order they set shows, that only a lawyer has a page, why a practice area's name is short, that the shown address isn't where enquiries go, and what stays in the site's code. **Change a note when what it describes changes,** on the site or in the model. Never an agreement's terms, a price or a person's contact details: this repository is public.
- **Rich text takes neither images nor documents.** Images in rich text load from the CMS's storage, and the policy says the site's images come from the site itself.

**What stays in the site's code:** the menu, page titles and search texts, button and form labels, fixed headings, the kennitala, the links to tort.is, the logo and the layout.

**The pages that prove the editors' order** (decision 107; `ordered` in `src/index.ts`): `/starfsfolk`, every lawyer and every member of staff, and both `/` and `/starfssvid`, every practice area, each in the delivered order, read row by row. The check reads one type at a time, so lawyers and staff each prove their own order on the one page. All were checked on the site at release 21, for the order in the HTML and on screen at desktop, tablet and phone widths. On those pages the site must keep one marker per entry of the type, in the order it is shown, and no second list of the type; a change of layout that reorders them (CSS `order`, a reversed row, a carousel) is a change of the declaration too.

**What the site must do with the model:** show people and practice areas in the delivered order, and **handle an unpublished single page without failing:** its content and its marker go together, every page still answers 200, and nothing in code stands in for what was withdrawn, since a check reads markers and not text. A release that can't be read is another matter and still fails. The 404 page and the sitemap are rendered on request, or Vercel would keep them as they were at the last deployment ([operations.md](../../docs/operations.md), section 2, Site 8c).

**The import of 2026-12-15:** 21 entries and 14 portraits. The manifest, the ledger and the report are in the workspace's `project/cms-export/`; they are the record of it, so they aren't changed.
