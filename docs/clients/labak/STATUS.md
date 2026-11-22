# LABAK onto the Hub: status

The living record of LABAK's onboarding, the Hub's second client. Rulings are Einar's words. Checked means checked at the source on the date given. **The platform** (production, the deploy log, the editor changelog) has its own record: [docs/platform/STATUS.md](../../platform/STATUS.md). **The plan:** [PLAN.md](PLAN.md).

| | |
|---|---|
| Last updated | 2026-11-22 |
| Where things stand | **Stages 0–2 done** (E1 and E5 option a approved 2026-11-22). Stages 3 and 4 move to a dedicated CMS session (Einar, 2026-11-22); the first attempts were stopped before they wrote anything. Stage 5 (the dataset) runs in the LABAK session. Nothing on production changed |
| Next action | The CMS session starts from [START.md](START.md): stages 3 and 4 |
| Sessions | CMS work in its own session; the LABAK session keeps coordination, the site repository and the dataset ([START.md](START.md), section 2) |
| Rule | Technical onboarding is independent of LABAK; no step waits on them (A15, A18) |

## Today (2026-11-22, checked at the source)

- **Hub:** `main` = `origin/main` at `df5ff50` before this record; `production` = `2c45651`. No open PR.
- **Tenant `labak`** on production (read-only): status active; one member (Einar, editor); 8 `news` entries at schema version 1, one published (`30-sudbak-kaupstefnan-haldin-i-stuttgart`, live on labak-hub), three with a locked slug; 9 library files (4.5 MB); 12 releases, all delivered, the last on 2026-11-04; 6 revisions; 9 publish requests; one site record, `https://labak-hub.litljomi.is`, active.
- **Module `modules/labak`:** one type, `news` (the library's `newsType` with `secondaryImage` and `sourceLabel`).
- **Site repository** (`einar6969/landssamband-bakarameistara`): `main` = `aec9f95` (2026-11-01), static content, Next.js 16.4.3, no static export; deploys labak.litljomi.is (Vercel project `landssamband-bakarameistara`). Branch `hub-integration` = `376402b`, historical (A1).
- **labak-hub.litljomi.is** and **labak.litljomi.is** answer 200.

## Rulings

### 2026-11-22: the reassessment

From one conversation, in the order given. The full exchange is in the LABAK workspace session of that day.

- On starting fresh: "**Let's start from the site's current `main` branch and follow the established DLD onboarding process properly.**" Preserved: "**The existing `hub-integration` branch as historical evidence, without merging it. The permanent `labak` tenant slug. All original source material, exports, URL mappings, images and other migration assets. Any useful implementation knowledge, where still applicable.**" And: "**The objective is a fresh integration, not a new website.**"
- On scope: "**Let's proceed with these five content areas: Fréttir — all 64 articles, using the current Hub capabilities. Meðlimir LABAK — structured member directory. Stjórn LABAK — current board, deputies and previous chairmen. Kaka ársins — structured annual entries. Tengiliðaupplýsingar — using the existing singleton pattern from DLD. No standalone gallery. The remaining static pages can stay in code.**"
- On Kaka ársins: "**Use manual ordering, with the newest cake first. The website should respect the order delivered by the CMS, and the first four entries should automatically appear as featured cakes.**"
- On articles: "**No generic HTML conversion tool.**" "**For the 22 articles with genuine introductory text, preserve the original Joomla `introtext` as the excerpt. For the remaining 42, leave the excerpt empty and let the website derive a preview from the beginning of the article body.**" "**The 21 existing manually written excerpts should not automatically become part of the import.**" "**The original wording must remain intact throughout the migration, including the articles with embedded images, formatting and links.**" "**Also, preserve the two existing PDF links. We don't need to introduce document-library support; the PDFs can remain ordinary site assets.**"
- On article images: "**Each article should therefore support: A main/featured image. Images embedded within the article body. An optional gallery containing multiple images, displayed together on the article page. All three should be editable through the CMS.**"
- On the schema: "**I don't want to introduce schema version 2 purely for the sake of exercising the Hub's migration capabilities.**"
- On test data: "**Use the Supabase MCP to remove the eight test entries and their associated test data directly from the `labak` tenant. Remove the obsolete `labak-hub` site record and retire the old Vercel project. Remove the nine test media files as well, provided they aren't referenced by anything we intend to retain. Keep the permanent `labak` tenant and its identity intact.**" "**No cleanup needs to happen now. Include it in the roadmap at the appropriate stage.**"
- On slugs: "**My preference is to preserve the current website's established article slugs wherever practical. The old Joomla URLs should redirect to the appropriate new URLs, with redirects maintained in the site's code, following DLD's approach.**" "**If any conflicts or ambiguities arise, flag them rather than inventing mappings.**"
- On confirmations, superseding his earlier view: "**I don't want to contact LABAK for content confirmations at stage 2, or make those confirmations a dependency for onboarding.**" "**For the board, members, Kaka ársins and contact details, use the content already available on the current website and in our existing source material. Preserve it faithfully rather than attempting to correct or supplement information we haven't verified.**" "**I still want the standard local rehearsal, source verification, import checks and independent review. I'm removing the client-confirmation dependency, not the technical quality gates.**"
- On R2: "**I accept the current no-backup arrangement and do not want to revisit backup provisioning as part of LABAK's onboarding.**"
- On the freeze: "**I don't want the freeze interpreted as a blanket prohibition on improving the Hub, but neither should it be ignored.**"
- **The approval:** "**Looks good. I approve the revised roadmap. Let's proceed with stage 0 and follow `ONBOARDING.md` from there.**" With three clarifications: "**Not every old URL needs a redirect. For obsolete pages without a sensible destination, an intentional 404 or 410 is fine.**" "**Technical onboarding should proceed independently of LABAK. The invitation and walkthrough can be arranged afterward and shouldn't block technical completion.**" "**Include an explicit acceptance check confirming that the main image, images embedded in the article body, and optional gallery images can all be inserted, replaced and removed through the CMS without editing code.**" And: "**No need to stop for approval at every routine step—follow the established autonomy rules and bring me decisions that genuinely require my input, particularly production deletion, deployment and other consequential changes.**"

### 2026-11-22: E1 and E5

- "**I approve E1 and E5 option A.**"
- "**Ensure the 22 articles with separate Joomla `introtext` and `fulltext` display both parts on the published article page. No original content should be lost.**" Applied: their body is the `introtext` followed by the `fulltext` (the leads carry no formatting); the excerpt repeats the `introtext` for cards.
- "**Explicitly preserve the 21 existing article slugs during import, even when restoring their original Joomla titles. Keep the existing imperfect slugs unchanged.**"
- "**For E5, proceed with the opt-in rich-text image functionality using the existing media picker. DLD's editor experience must remain unchanged, and I want to see the functionality working before the PR opens, as proposed.**"
- "**Please continue with the approved onboarding process under the established autonomy rules. No further architectural reassessment is needed unless you encounter a genuine blocker.**"

## Found on the way (2026-11-22)

- **The editor's entry list** shows a type not ordered by hand by last edit, newest first (`[type]/page.tsx`), not by its date field. The bundle carries `sortAt`, and a hand-ordered type is delivered in the editors' order. Hence A10.
- **42 of the 64 Joomla items have an empty `fulltext`**: their `introtext` is the whole article, including all 21 on today's site. The 22 with a separate lead are 52 to 398 characters, within `excerpt`'s 400. Hence A7.
- **No Joomla item has a gallery or video.** Captions on 4 images, credits on 9. Two PDFs, both in item 25.
- **Today's site differs from Joomla in titles and dates**, not only in body text: for example item 49's date (Joomla 2024-01-03, site 2023-12-20), item 55's (2024-05-10 against 2024-04-19), and titles shortened or with punctuation dropped (items 50, 51, 60, 64, 68). Item 67's Joomla title holds a soft hyphen ("Süd­bak"). Stage 5 restores the originals and lists what might be worth keeping (E2).
- **The old "Lög" page under Faggreinar** (`/index.php/faggreinar/loeg`) is LABAK's own statutes, the same as the new `/um-felagid/log` (checked against the April capture). Not ambiguous after all.
- **The editor can't insert an image into rich text.** The format and the import can; the toolbar has no image button (E5).
- **Storage objects can't be deleted by SQL** on Supabase (`protect_objects_delete` on `storage.objects`); the test files go through the Storage API at stage 9.1.

## Open

- None waiting on Einar. Next decisions: E2 at stage 5, E3 and E4 at stage 9.
