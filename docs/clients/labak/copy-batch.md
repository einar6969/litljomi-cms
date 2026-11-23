# Copy batch: LABAK's strings (stage 10)

> **Decided by Einar on 2026-11-23** (STATUS.md, "Rulings"): decision 1 „Aðalmynd", decision 2 „Núverandi formaður", decision 3 **change** the value to „Framkvæmdastjóri" (member schema version 2), and every other string approved as listed. The tables below still show the strings as they were before the change.

Every string below is DRAFT until Einar approves it (PLAN.md, stage 10). Strings are quoted exactly as they are in the code and are not corrected in the tables; proposals are in "Needs a decision". Sources: `modules/labak/src/index.ts` on Hub `main` (`cc2c3e1`; deployed as `9d3d3ce`), and the site's `main` (`46df5b5`) for the two site strings.

## Counts

- **Editor (the module): 53 strings, 46 distinct.** Menu 5, type names 5, Frétt 10, Félagsmaður 15, Stjórn 9, Kaka ársins 5, Tengiliðaupplýsingar 9 (incl. the item labels of lists and groups, and the three select options).
- **Site (visitors): 2 new strings**, „Sími" and „Heimilisfang", shown only when the contact details have them.
- **Platform: none new.** The one new platform string, the toolbar's „Mynd", was approved on 2026-11-23 (STATUS.md, "Rulings").
- **Help texts and placeholders: none possible.** A field kind carries only a label (as DLD's batch found); anything an editor must be told goes in the label.

## The editor

### Menu and type names

| Where | String |
|---|---|
| Menu | Fréttir |
| Menu | Félagsmenn |
| Menu | Kaka ársins |
| Menu | Stjórn |
| Menu | Tengiliðaupplýsingar |
| Type | Frétt |
| Type | Félagsmaður |
| Type | Kaka ársins |
| Type | Stjórn |
| Type | Tengiliðaupplýsingar |

### Frétt (news)

| Field | String |
|---|---|
| `title` | Titill |
| `date` | Dagsetning |
| `excerpt` | Inngangur |
| `image` | Mynd |
| `body` | Meginmál |
| `source` | Heimild |
| `sourceLabel` | Texti á heimildahnappi |
| `secondaryImage` | Aukamynd |
| `gallery` | Fleiri myndir |
| `gallery` item | Mynd |

### Félagsmaður (member)

| Field | String |
|---|---|
| `name` | Nafn |
| `address` | Heimilisfang |
| `location` | Staður |
| `manager` | Stjórnandi |
| `managerTitle` | Starfsheiti stjórnanda |
| `managerTitle` option | Framkvæmdarstjóri |
| `managerTitle` option | Meistari |
| `managerTitle` option | Framleiðslustjóri |
| `phone` | Sími |
| `fax` | Fax |
| `email` | Netfang |
| `website` | Vefsíða |
| `facebook` | Facebook |
| `instagram` | Instagram |
| `logo` | Merki |

### Stjórn (board)

| Field | String |
|---|---|
| `chairman` | Formaður |
| `members` | Aðrir í stjórn |
| `members` item | Nafn |
| `deputies` | Varamenn |
| `deputies` item | Nafn |
| `formerChairmen` | Formenn frá upphafi |
| `formerChairmen` item | Formaður |
| `formerChairmen` item `name` | Nafn |
| `formerChairmen` item `years` | Tímabil |

### Kaka ársins (cake)

| Field | String |
|---|---|
| `year` | Ár |
| `name` | Heiti |
| `image` | Mynd |
| `description` | Lýsing |
| `news` | Tengd frétt |

### Tengiliðaupplýsingar (contact)

| Field | String |
|---|---|
| `email` | Netfang |
| `phone` | Sími |
| `address` | Heimilisfang |
| `address.line1` | Gata og húsnúmer |
| `address.line2` | Póstnúmer og staður |
| `socials` | Samfélagsmiðlar |
| `socials` item | Samfélagsmiðill |
| `socials` item `label` | Nafn miðils |
| `socials` item `url` | Hlekkur |

## The site

| Where | String | Shown |
|---|---|---|
| Footer and Hafa samband | Sími | Only when the contact details have a phone number (none today) |
| Footer and Hafa samband | Heimilisfang | Only when they have an address (none today) |

## Needs a decision

1. **„Mynd" for three things in one news item.** The main image field, the gallery's items, and the body toolbar's button (approved) are all „Mynd", so a screen reader hears „Mynd" for both the field and the button. **Proposal:** the news main image becomes „Aðalmynd", as DLD's news type has it. The gallery item and the cake's image stay „Mynd".
2. **„Formaður" twice on the board.** The current chairman field and each item of „Formenn frá upphafi" are both „Formaður". The list starts with the current chairman (2022 –), so „Fyrrverandi formaður" for the items would be wrong. **Proposal:** the field `chairman` becomes „Núverandi formaður"; the items stay „Formaður".
3. **The manager titles are stored as their own text.** The select's values are „Framkvæmdarstjóri", „Meistari" and „Framleiðslustjóri", the site's own words, which the site shows as they are. A value can't be renamed later without a schema change, so the spelling „Framkvæmdarstjóri" (the common form is „Framkvæmdastjóri") is permanent unless changed now. It is LABAK's own text, kept verbatim (A15). **Proposal:** keep it; list it for LABAK's content review.
4. **No change proposed, listed so the approval is a conscious one:** „Inngangur" (an empty one makes the site show the article's opening, A7); „Texti á heimildahnappi"; „Nafn" in three places (member, board names, former chairmen); „Heiti" for a cake's name next to „Ár".

## Found while collecting

- **The editor shows the tenant's full name, not „LABAK".** content-model.md §1 says the name shown in the editor is „LABAK"; in fact the sidebar and breadcrumbs show the tenant's name, „Landssamband bakarameistara", and only browser tabs read `{page} | LABAK Vefstjórn` (`branding.shortName`). Nothing to approve; content-model.md corrected.

## Applying it

Approved changes to labels go into `modules/labak/src/index.ts` in one small PR (one combined review; `pnpm check:schema` must report no breaking change, since labels aren't in the stored data), with an editor-changelog line, and a deploy on Einar's word. If every string is approved as it stands, nothing changes in code and only the approval is recorded.
