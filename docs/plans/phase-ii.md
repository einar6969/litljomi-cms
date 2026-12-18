# Phase II: the editor's pages in the start page's design

**Status: the design, the technical approach and the copy are approved by Einar (2026-12-18), and all the stages below are authorized without a further approval between them.** The production release needs his explicit go-ahead at the end. What he ruled is [decision 103](../decisions.md#103).

**The reference** is the page „II · Lokahönnun“ on the canvas „DLD start page: three design directions“, and for the pages it has no board of, the approved boards on „II · Sjónræn fágun“: Uppsetning, Upplýsingar (J), Tölfræði, Myndir og skjöl, Ruslakarfa, Aðgangur. Where a board and this plan differ, the plan holds ([below](#where-the-build-differs-from-the-boards)).

**Not touched:** the database, server actions, grants, Auth, the worker, the SDK, the platform console, clients' sites, and DLD's handbook (a session of its own).

## What is built

### 1. Foundation

- **The work panel goes.** It is CSS alone (`shell.css`). Pages stand on the grey ground and white is for content. `:has(.page-home)` and its exceptions go with it, since every page now does what the start page did.
- **One `PageHeader`** (way back, title, a line under it, actions) replaces the `.head` markup each page repeats, and one list toolbar (tabs, search, clear, extra controls) replaces the three copies in the lists, the library and „Tölfræði“.
- **Breadcrumbs go.** `TopBar` stays below 1024 px, where it holds the menu button. An entry keeps its way back; the kicker that repeats the type's name goes.
- **A defect fixed on the way:** the field a type names as `preview.title` is drawn as a heading also on a single page, where it isn't the heading. That is why DLD's email field is so large. Only a field that is the page's heading gets that style.

### 2. Collections and their views

A list's item in the module's `structure` may name its views. The first is the default; with one, there is no switch; without any, the list is a table, as now.

```ts
{ type: 'project', label: 'Verk', views: ['table', 'grid'] }
```

| View | What it is |
|---|---|
| `table` | Today's table, plain or ordered by hand |
| `grid` | Image cards: picture, title, the date or contextual fact, status |
| `cards` | Compact cards: a small picture or initials, name, fact, status |

| Tenant | List | Views |
|---|---|---|
| DLD | Verk, Fréttir | `table`, `grid` |
| DLD | Starfsfólk | `cards` |
| demo | Events, Partners | `table`, `grid`: the playground, and the browser tests' ordered and unordered lists |
| LABAK, TORT | all | None named, so tables, as now |

- `defineModule` refuses an unknown view, a repeated one, an empty list, and views on a single page.
- **One set of rows.** The page reads what it reads today, in today's order: by hand, or newest change first (Fréttir too). Every view gets the same `ListRow`s, statuses and filter. Switching is done in the browser, with no request.
- **The choice is remembered in a small cookie** whose path is the list's own address (`/t/<tenant>/<type>`), so each tenant and collection has its own. It holds the view's name and nothing else, and the server checks it against the module's list. *Why not `localStorage`:* the server can't read it, so the page would arrive as a table and jump to the grid. The cookie travels with the page's own request and makes none. The browser reads it again when a page comes back from history or a prefetch. It lasts a year, is `SameSite=Lax` and `Secure`, and stays after signing out: it says nothing about who or what. A card's link keeps `prefetch={false}`, as a row's has.
- **Search and status stay,** since they are in the address, which a switch doesn't change.
- **Pictures** are the 480 px thumbnails the list already asks for, in the same batches of 50, held by the list so that a switch doesn't ask again. Their signed addresses last ten minutes, so a picture that fails to load is asked for once more, and shows the placeholder if that fails too. A file that has no thumbnail, and an entry that has no picture, get a quiet placeholder of the same size, with initials on a compact card. A full-size original is never loaded; today's table can fall back to one, and stops.

### 3. Order by hand, in every view

- **Dragging in the grid and the cards** is `useDragOrder`, which the form's galleries and cards already use. It moves from the form's folder to a shared place. Its "from, to" becomes the "before or after that entry" of `moveEntryAction`.
- **What the table does after a move is shared, not copied:** the optimistic order, one move at a time, the way back when a save fails, the focus on the moved entry's handle, and the status line move from `OrderedEntryTable` into one hook. **The table's own dragging stays as it is.**
- **Cards have a handle and ‹ ›,** always visible and quiet, 44 px. The table keeps its handle, up and down. A card's neighbours stand beside it, so „up“ and „down“ would be wrong there.
- **While a move is being saved** no other begins: a drag doesn't start, and a press of a button or key does nothing, as in the table today. The status line says „Vistar röðina…“.
- **In a filtered list** a move is relative to the entries shown, as today, and the line that says so stays.
- **One thing the hook lacks:** in one column, such as compact cards on a phone, it must judge by height instead of width. The axis follows the number of columns when a drag starts. The form's lists keep the axis they name.
- The existing instruction is true of all three views, since each has a handle and arrows. It stands above the list in each.

### 4. „Ný færsla“ and search

- A list's item may name `create` (the whole phrase, „Nýtt verk“, so the core never declines a name) and `icon`, one of a closed set. Without them: „Ný færsla“, or the type's label in the menu, and a neutral icon.
- The start page's menu, each list's button and a „Búa til“ group in search share them. The start page is otherwise unchanged.
- Icon names become type-checked: `IconName` is written as a union, but comes out as `string` today.

### 5. The entry editor and the workspaces

- **From about 1280 px, a publishing column** beside the form: status, Skýið, „Forskoða“, „Birta“, the way to the history panel, „Meira“, and the sections when there are three or more. Below it, today's bar. Testing decides the exact width.
- **There is one set of controls, placed by CSS,** never two copies of „Birta“. Publishing, its steps, the refusal strip and the live check keep their code.
- **The title stays the field it is** (`TitleInput`), with a visible underline and a pencil that is part of its label. Nothing about saving, validation or the address changes: the same field, the same autosave, the same slug rules.
- **Sections are white cards,** for every type; a type without sections is one card. A section may have a line of help and two columns. A field named as its section isn't named twice.
- **Fields keep the edge they have,** `--control`, 3:1 against white (WCAG 1.4.11), in every state. They take the boards' radius, spacing and label; a box inside a card's box goes, and the focus ring stays.
- **Upplýsingar** gets four sections in DLD's module.
- **Uppsetning** has its heading, the tabs as a segmented control, and the page's bar, which names the page and stays at the top on scroll. Each page is published by itself, as now. TORT's workspace follows, since it is the same component.

### 6. Phone and tablet

Xcode isn't installed on this machine, so there is no iOS Simulator, and no Android emulator either (found when the stage began, 2026-12-18). The edges are checked with emulated insets, in Chromium and WebKit, and the keyboard by what the browsers document: an iPhone's, and Chrome's under `interactive-widget=resizes-visual`, covers the page and what is pinned at its bottom, and lifts nothing over the field. A real iPhone and a real Android phone are to be tried before the release, and this is said to be unchecked until they have been.

- **Safe areas:** `viewport-fit=cover`, with every edge checked (top bar, drawer, pinned bar, sheets), not just the bottom.
- **The software keyboard:** „Birta“ must never cover the field being written in. If it does, the bar steps aside while the visible part of the window is much shorter than the window. Focus alone isn't the sign: with an external keyboard the bar stays.
- **Dialogs and sheets** are native and lie over the bar already. A test holds that.

### 7. The other pages

Tölfræði, Myndir og skjöl, Ruslakarfa and Aðgangur take the header, the toolbar and the cards. „Tölfræði“ keeps its figures, requests, loading and placeholders exactly; „Haft samband“ stays where it is.

### 8. Consolidation

Superseded styles and markup are removed in the stage that replaces them. No second component is left for a job that has one. [design-system.md](../design-system.md) is rewritten for the shell, lists, editor and workspaces, and §3.2 of the [architecture](../architecture.md) gains the module's new properties.

## Where the build differs from the boards

| On a board | Built as | Why |
|---|---|---|
| ˄ ˅ on compact cards | ‹ › | The cards stand side by side |
| No handle in the grid | A handle | Dragging is now in scope |
| „Útgáfusaga“ | „Fyrri birtingar“ | The panel it opens is already headed that |
| „Þú breyttir í dag kl. 09:12“ under the title | Left out | It goes stale with the first autosave, and Skýið says it better |
| „Gestir sjá útgáfuna frá í gær kl. 14:37…“, „Síðast birt…“ | „Gestir sjá síðustu birtu útgáfuna þar til þú birtir.“ | The time at hand is when a publish was committed, not when the site showed it |
| „Sýni 7 af 13“ in a gallery | All images, as now | Hiding them is a new behaviour |
| Kickers, „Breytt frá birtingu“, year groups, category chips, the „Hafa samband“ figure | Left out | Decision 103 |

## Order of work

One integration branch, one release. Each stage is a pull request into the branch, with its tests, and leaves the editor working.

1. **Foundation:** section 1, and the measurements to compare with.
2. **Collections:** sections 2 and 3.
3. **Creation:** section 4.
4. **Editing:** section 5.
5. **Phone and tablet:** section 6.
6. **The other pages:** section 7.
7. **Closing:** section 8, the whole suite, the reviews, Einar's look.

## Checks

**Tests**
- **Unit:** `defineModule`'s new refusals; the cookie (unknown, missing, another list's); "from, to" to "before or after", also in a filtered list; the drag's landing place in one column and in several; the shared move hook (success, refusal, a thrown error, a second move while one is saved).
- **Browser, per view:** mouse, touch and keyboard moves; Escape during a drag; a failed save; focus and announcement after each; search and status kept across a switch; the choice kept per tenant and collection; entries without pictures, and a picture whose address has expired.
- **Browser, the editor:** publishing, a refusal, preview, history and a restore at 375, 1024, 1280 and 1440 px; renaming before and after the first publication; unsaved text across sign-out; each page of a workspace published alone.
- The specs that read the old layout are brought up to date, not loosened: `list-widths`, `manual-order`, `list-search`, `workspace`, `media-library`, `introduction`, `design`, and the unit tests that read CSS.
- The whole browser suite on the integration branch, and once in WebKit for what this changes.

**Performance,** against the deployed version, on a production build
- No new database read, and no more requests on any page. A view switch makes none.
- „Tölfræði“ and the start page: the same requests to Umami, and the same loading.
- The decoded JavaScript of a list, an entry and the start page is compared. No new dependency.
- Dragging among 200 cards, recorded with the processor slowed four times. It is optimised only if frames are visibly lost.

**Review**
- One independent review of the whole against the requirement, looking for regressions in publishing, autosave, manual order, tenant isolation and permissions; one of the code's quality. Each stage gets a look as deep as it deserves.
- No separate security review, unless the change reaches the security boundary or a reviewer finds a reason.

**Einar's look:** screenshots at 1440 and 375 px, and recordings of a drag in the grid, the sticky bar and the phone's keyboard.

## Release

By [operations.md](../operations.md), section 8, after Einar's explicit approval: `packages/` and `modules/` change, so it isn't in the presentation lane. No migration. Checked on `demo` first, then DLD read-only. The way back is the previous deployment; an older version ignores the cookie.

## The copy batch

**Approved by Einar, 2026-12-18,** with his own wording for the lines of part 3. Everything else on the pages is today's text, already approved. `{n}` and `{title}` are filled in by the code.

**1. A new entry** (the modules)

| Tenant | List | Text |
|---|---|---|
| DLD | Verk | Nýtt verk |
| DLD | Fréttir | Ný frétt |
| DLD | Starfsfólk | Nýr starfsmaður |
| LABAK | Fréttir | Ný frétt |
| LABAK | Kaka ársins | Ný kaka ársins |
| LABAK | Félagsmenn | Nýr félagsmaður |
| TORT | Lögmenn | Nýr lögmaður |
| TORT | Aðrir starfsmenn | Nýr starfsmaður |
| TORT | Starfssvið | Nýtt starfssvið |
| demo | Events, Partners | New event, New partner |

**2. Every tenant** (`is.ts`)

| Where | Text |
|---|---|
| Search: the group of new entries | Búa til |
| A list's heading, after „59 færslur“, when there are any | {n} með óbirtum breytingum |
| The same, for drafts | {n} uppkast / {n} uppköst |
| The view switch, for a screen reader | Útlit lista |
| A card's buttons, for a screen reader | Færa „{title}“ framar / Færa „{title}“ aftar |
| The editor's column: the list of sections | Kaflar |
| A workspace, under its heading | Hver síða er birt fyrir sig. |

The singular „uppkast“ goes with 1, 21, 31 and so on, but not 11, by the rule „færsla“ and „færslur“ already follow (`EntryCells.tsx`). The boards had „með óbirtar breytingar“; the dative is the better Icelandic.

**3. DLD, Upplýsingar** (the module)

| Section | Line under it |
|---|---|
| Netfang og sími | Í fæti vefsins og á síðunni „Hafðu samband“. |
| Heimilisfang | Í fæti vefsins (með hlekk á kort) og á síðunni „Hafðu samband“. |
| Samfélagsmiðlar | Efst á hverri síðu og í fæti vefsins. |
| Fótur | Á eftir nafni og kennitölu stofunnar í fæti vefsins. |

He asked for the same brevity in the page's other help texts, keeping what matters. Where each detail shows was read in the site's code (`be449d7`), not on the live site.

**Reused as it is, in a new place:** „Sýna sem lista“ and „Sýna sem reiti“ (the library's), „Gestir sjá síðustu birtu útgáfuna þar til þú birtir.“ (the start page's), „Fyrri birtingar“ (the history panel's), and the handle's „Færa {item}: dragðu, eða notaðu örvalyklana“ (the form's lists').

## Left out

Markers for unpublished changes per section, news by year, category chips, more figures in „Tölfræði“, DLD's handbook, views for LABAK and TORT (looked at again once Phase II is live), and counts in a type's own word („59 verk“), which every module would have to decline.
