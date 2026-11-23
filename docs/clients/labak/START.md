# Starting a session: LABAK's client-facing stages (12–14)

Written 2026-11-23 at the end of the CMS session that ran LABAK's onboarding. The earlier hand-over that started that session (2026-11-22) is in git history (`81a4872`).

**Don't start this work on your own.** Einar put stages 12–14 on hold on 2026-11-23: "Stages 12–14 are on hold until further notice. They are intentionally deferred, not tasks for you to pick up later in this session." He resumes them by starting a new session; this file is where that session begins.

## Read first, in this order

1. `CLAUDE.md` (this repository): autonomy, and what needs Einar's word. Messages to clients and editor copy are his.
2. `docs/agents/CONTEXT.md`, then `docs/clients/labak/AGENT-CONTEXT.md`.
3. `docs/clients/labak/STATUS.md`: the top table, "State at handoff", "Rulings" and "Open".
4. `docs/clients/ONBOARDING.md`, steps 12, 13 and 14: who does what, and the traps.
5. The LABAK workspace's own `CLAUDE.md` (`/Users/einarzoega/Documents/Litljómi ehf/Projects/2026/LAW Takeover/LABAK/`): the rules for anything client-facing (drafts only, Einar sends, every claim checked, the email history kept verbatim). Client details, addresses and drafts stay there; this repository is public.

## What is true at the handoff

Verified 2026-11-23 (STATUS.md, "State at handoff"). Check it again at the source before relying on it.

- labak.litljomi.is reads the CMS on production: tenant `labak`, 97 entries all published, 124 files, release 56. The site's `main` is `79dcdda`; Hub `production` is `76f1ad4`.
- The tenant's only member is Einar. No LABAK editor is invited.
- Nothing has been sent to LABAK about the CMS. The last email in the history is from 2026-11-17.
- labak.litljomi.is is the staging host. labak.is is still the old site; launching it is separate work (PLAN.md §7), not part of these stages.

## What is prepared

- **The handbook, approved by Einar** ("Approved, make PDF"): `drafts/2026-11-23-handbok-vefstjorn/Handbok-vefstjorn-labak.pdf` in the LABAK workspace (A4, 35 pages, „þú"), with its Markdown source and its 16 screenshots. It describes the editor at production `76f1ad4`.
- **The content-review list**: `project/2026-11-22-labak-content-review.md` in the workspace. What is known to be out of date or incomplete in the imported content, for LABAK to correct through the CMS after handover. It is handed over, never a condition (Einar, 2026-11-22).
- **DLD's precedent**: one email with the handbook attached, the first editor invited the same day, the walkthrough as a meeting (`docs/clients/dld/STATUS.md`; DLD's invitation and walkthrough checklists are named there and kept in DLD's workspace).

## What remains, in order

1. **Before anything: is the handbook still right?** Read the editor changelog in `docs/platform/STATUS.md` for every line after #110. Any change an editor can see since then must be in the handbook, with its screenshots re-shot, before it goes to LABAK (ONBOARDING.md, "Before anything: the records"). Read the email history, and ask Einar whether anything has come from LABAK since 2026-11-17.
2. **Stage 12, the email.** Depends on: step 1. The coordinator drafts it in the workspace (`correspondence/drafts/`); Einar reads it, approves its wording, sends it himself and says when it is out; the sent text goes into the email history. One email. It goes with the handbook, and asks LABAK to name in writing who will edit, with each person's address. What else it says (the content-review list, the walkthrough) is Einar's call.
3. **Stage 13, the invitations.** Depends on: LABAK's written answer naming its editors. Only those addresses. Einar runs one `provision editor` per address (runbook §2, step 8; tenant `labak`, its id in STATUS.md), after checking each address character by character. The coordinator checks each membership read-only afterwards. A link lasts 24 hours; a wrong address is handled as step 8 says.
4. **Stage 14, the walkthrough.** Depends on: at least one editor invited. Einar holds it; the coordinator writes a checklist in the workspace. Before it, try on production, through the live editor and on a throwaway draft looked at with "Forskoða" and then archived (never published), anything nobody has yet done there: inserting, replacing and removing an image in an article's text, the gallery („Fleiri myndir"), reordering members or cakes. These were proved on the local rehearsal only; a focal point and a publish were checked on production by Einar. At the walkthrough Einar says that an archived entry can't be brought back by an editor and that a file can't be deleted from the library.
5. **After the walkthrough:** what it taught goes into ONBOARDING.md, steps 13 and 14 (both still say "to be completed after a client's walkthrough"), and STATUS.md and PLAN.md record the stages done.

## Worth knowing

- **Publish a few entries at a time.** A burst of twelve publishes saturated production's database on 2026-11-23 and failed one release, which recovered by itself (platform STATUS.md, "Open", the release 52 follow-up). If LABAK's editor will publish many entries at once, mention it to Einar.
- **Open Hub findings** that an editor could meet are in platform STATUS.md, "Open": „Endurheimta" on the live version leaves "Óbirtar breytingar" until the next publish; replacing a main image keeps the old alt text. Both wait for the editor freeze to end.
- **The freeze** (DLD's, called 2026-11-17) still holds until DLD's walkthrough. Any editor change before LABAK's walkthrough also makes LABAK's handbook wrong.
