# Design system

How Litljómi vefstjórn looks, reads and moves: the principles behind the interface and the conventions every screen follows. The values live in the stylesheets (`apps/cms/src/app/styles/`, tokens in `base.css`), the copy in `apps/cms/src/i18n/is.ts`, and the shared pieces in `apps/cms/src/ui/`. When this page and the code disagree, the code says what is built and this page is corrected.

Sections: Design philosophy · Visual foundations · Interaction principles · Interface patterns · Motion · Visual review

## Design philosophy

The editor is a working tool for people who publish a site's content a few times a week, in Icelandic. It should feel calm, precise and trustworthy: dense enough to see the work, never cramped, and quiet until something needs attention. The look is Litljómi's own. Geist's type and neutral restraint, and conventions chosen from the Supabase design system, informed it; neither is adopted as a component library.

These principles guide new work and its review. They say what to aim for, not what every screen has been audited against; what is built is described in the sections after them.

- **Neutral, role-based colour and a restrained hierarchy.** Colour is chosen by role (surface, line, text, state), not by taste per screen. Most of the interface is black, white and grey; hierarchy comes from type weight, size and spacing before colour.
- **Green means the site.** The publishing colour hierarchy is Litljómi's: green is reserved for publishing and for what is live, black for everyday primary actions, red for errors and destruction, amber for what needs a look.
- **One clear primary action per view.** A screen should have at most one filled button; secondary actions are outlined or quiet.
- **Quiet, meaningful status.** Status is a small pill with a word; the word carries the meaning and the colour only supports it. Only an error is tinted. Skýið, the brand's cloud, reports saving.
- **Motion that reports, never decorates.** Something moves only to say that a state changed ([Motion](#motion)).
- **Errors in context, and actionable.** An error is said where it happened, in a sentence that says what to do: a refused publish names each field and what to fix there. No toasts.
- **Proportionate confirmation of destruction.** What can't easily be undone asks first, in a dialog whose safe choice holds the focus. What can be undone, or restores, acts at once.
- **Useful empty and zero-result states.** An empty place says that it is empty and, where there is one, the next step; a search with no results says so and offers to clear the filter.
- **Progressive disclosure.** The everyday actions are in view; the rest is one step away, in „Meira“ or on a row's hover and focus.
- **Concise, action-oriented copy.** Buttons say what they do („Birta“, „Taka af vef“, „Eyða endanlega“); sentences are short and in plain Icelandic. All copy is Einar's, approved in one batch per piece of work ([working.md](working.md), "What an editor sees").
- **Density for the content and the audience.** Lists and tables are compact; forms give each field room and keep one readable column.
- **Accessible controls, comfortable touch.** Every control should be reachable and operable by keyboard, with a visible focus ring and a name a screen reader announces. The tokens provide the rest: `--control` gives a control's edge 3:1, and `--control-h` makes controls 44 px on touch screens.

## Visual foundations

**Colour, by role** (`base.css`):

| Role | Tokens | Use |
|---|---|---|
| Ground | `--backdrop` | The neutral grey behind the sidebar and the work panel, from 1024 px (decision 102) |
| Surfaces | `--canvas`, `--surface`, `--sidebar`, `--subtle`, `--muted`, `--hover` | White and near-white; fill separates where a line would be too much |
| Lines | `--border`, `--border-strong`, `--control` | Hairlines; `--control` where a control's edge must reach 3:1 (WCAG 1.4.11) |
| Text | `--ink`, `--ink-muted`, `--ink-subtle` | Default, secondary, tertiary |
| Publishing | `--accent`, `--accent-dot`, `--accent-text`, `--accent-subtle`, `--accent-line` | „Birta“ and what is live, nothing else |
| Attention | `--warn…` | Something to look at, not an error |
| Error and destruction | `--danger…` | Errors, refusals and destructive actions |
| Focus | `--focus` | The 2 px focus ring |
| Data | `--viz-line`, `--viz-bar`, `--viz-fill`, `--viz-2`, `--chip-up…`, `--chip-down…` | Charts and figures only: the green line (3.2:1) and its faint fill, the grey second series or previous period (3:1), and a change's chip, green up, red down. Never a status: publishing keeps `--accent` |

The platform console is the one dark surface (`.console`); there green may also be text.

**Type.** Geist throughout, in six sizes: 12, 13, 14 (body), 16, 20 and 28 px, and 32 px for the greeting on the start page, an entry's title, the sign-in heading and the totals on „Tölfræði“. Headings are 600 with tight tracking; everything else 400 or 500. Geist Mono only for slugs, IDs, codes, file sizes and key hints; times use Geist with tabular figures (`.num`). Bricolage Grotesque, at 500 with tight tracking, is for the wordmark and, since decision 102, for a page's heading, the start page's greeting and card headings, and the big figures; Geist stays for everything else.

**Shape and depth.** Radii 6 px (controls), 8 px (panels, notices), 12 px (cards, dialogs), 16 px (the start page's cards, the search), 20 px (the sidebar and the work panel). Separate with hairlines or fill; a shadow only where layers overlap (menus, dialogs).

**Spacing and density.** One spacing step is 4 px. Controls are 40 px with a pointer and 44 px on a touch screen or below 768 px (`--control-h`); icon buttons 36 px and 44 px. Some controls stay 44 px at every width, such as the order buttons of a hand-ordered list.

**Breakpoints.** 1024 px: below it, side columns fold into the page and the entry's bar changes shape. 768 px: below it, dialogs become sheets or full screens and controls grow to 44 px. Every screen works at 375 px without scrolling sideways.

**Buttons** (`ui/Button`): `primary` is the green „Birta“ and nothing else; `ink` (black) is the everyday primary; `secondary` is outlined; `quiet` has no box; `danger` is outlined with red text, filling faintly red on hover, so destruction is clear without shouting.

**Identity.** The „Litljómi“ wordmark and Skýið, the cloud that reports saving, are the brand's marks in the editor. The sign-in page keeps its ink panel with Skýið and its line. The interface speaks Icelandic, in the CMS's own terms („færsla“, „uppkast“, „birta“, „taka af vef“, „ruslakarfa“, „myndasafn“); a module names its own content types.

## Interaction principles

- **Keyboard first-class.** Everything a pointer does, a keyboard does, in a sensible order. The focus ring is always visible on `:focus-visible`. In a list, `/` moves to the search.
- **Dialogs** are `ui/Dialog`, a native modal `<dialog>`: Escape closes it, the page behind is inert, and the focus returns to what opened it. A question's „Hætta við“ takes the focus. A dialog stays open, and can't be closed, while its request is answered, and a refusal is said inside it.
- **Tooltips** are the editor's own, never the browser's `title`: one card (the menu's white, hairline, radius and shadow, 13 px type). An explanation beside a label is `ui/InfoTip`, a real button with an (i) whose tooltip describes it: it opens when a mouse rests on it, on keyboard focus and on a tap, stays while the pointer is on it, and closes on Escape, on leaving, or on a press elsewhere. It stays inside the window and the nearest `[data-tip-bounds]`, above the icon, or below it where there is no room. One is open at a time. A chart's tooltip is part of its chart (`editor/analytics/DailyChart.tsx`, under [Tölfræði](#tölfræði)), in the same card. Long names cut to one line in the lists still show the whole in the browser's own tooltip.
- **Menus** are `ui/Menu` (Radix `DropdownMenu`, the one third-party primitive): arrow keys, typeahead, Escape, and the focus back to the trigger. An item that acts says so before the menu closes.
- **Saving is automatic.** Skýið reports it; nothing asks to save. „Birta“ pressed while typing saves first and publishes what was typed.
- **Errors.** Field errors are said under their field in one line, from the problem's code, never a validator's raw message. A refused publish lists the fields with a link to each. A failure keeps the editor's work and says so.
- **Destruction.** Deleting an entry or a file, taking an entry off the site, and deleting from the trash for good each ask in a dialog that says what will happen. Deleting moves to the trash for 30 days; restoring acts at once.
- **Touch.** Touch screens can't hover: what a pointer finds on hover is shown on touch, or kept on the entry's page. Checkboxes and handles are 44 px. A finger's drag starts only on a handle.
- **Announcements.** Status that changes on its own (saving, publishing, a copied link, a moved entry, a changed password) is announced to a screen reader without moving the focus.

## Interface patterns

### Shell

A sidebar with the tenant (its module's brand mark, or its initial on an ink tile, beside its name), the content types in the module's own groups and names, the library and the trash (and „Tölfræði“ under them where the module has it), a workspace (several single pages, or several lists, in tabs) as one item, with help and the account at its foot: the account's name over its address, or „Aðgangur“ for an account without a name. A brand mark keeps the tile's height and its own proportions, up to twice as wide as tall, with no fill. From 1024 px the sidebar and the work stand as two white panels, 20 px round, 12 px apart on the grey ground; the sidebar floats, the full height of the window, and its current page is a quiet grey fill. The start page has no panel: its cards stand on the ground. Under the tenant, „Leita“ with its key (⌘K, or Ctrl K) opens universal search. Below 1024 px, and on a touch screen, the sidebar is a drawer behind a menu button and the work is white to the edges. A breadcrumb heads each page.

### Universal search

Cmd/Ctrl+K anywhere in a tenant, or „Leita“ in the sidebar, opens a dialog near the top: one field, then one list. Empty, the list is „Fara á“, the tenant's places (its content types, the library, the trash, „Tölfræði“), filtered as one types. From two characters it adds „Færslur“: up to eight entries whose title holds the text, newest change first, each with its picture, title, and type · status. The arrows move, Enter opens, Escape closes; the pointer marks the row under it. Under the list one quiet line says what is happening: two characters needed, searching, nothing found, or that the search failed.

### The start page

The reference is I.2 „Vefstofa — hlutlaus“ (decision 102); its cards are white, 16 px round, on the grey ground, at most 1240 px wide.
- **Heading.** The tenant's name as a small kicker (the page's h1), the greeting in Bricolage at 44 px („Góðan daginn, {given name}.“), and under it the site's status as a dot and a sentence (green when the site is up to date, amber when something waits or no site is connected) with the time of the last publication and the site's address. „Ný færsla“ (ink) at the right opens a menu of the module's types.
- **„Bíður þín“.** Only when something waits: entries with unpublished changes, then drafts never published (up to three), each with picture, title, status, type and time. A changed entry that can be published has „Forskoða“ and „Birta“ in its row, the entry page's own; the steps show in the row. Others have „Opna“ or „Halda áfram“. The reminders follow as quiet chips: images without alt text, and entries the trash deletes for good within seven days: one by its own day, several by the window and the first of them („3 færslur eyðast varanlega á næstu 7 dögum, sú fyrsta eftir 2 daga“).
- **„Umferð á vefnum“** (where the module names its website). „Síðustu 30 dagar“ and the period's dates under the heading, and a quiet „Tölfræði →“ at its right. Gestir and Síðuflettingar in Bricolage, each over its chip of change from the 30 days before, are a switch of two: the chosen one underlined in ink, the other's number grey until pointed at. The chart draws the chosen figure at once, with nothing read: this period as the green line over a faint fill, the 30 days before as a dashed grey line, the peak marked with its figure, dashed gridlines at round values on a value axis rounded to that figure, and dates a week apart. It is „Tölfræði“'s chart (`LineChart`): a day's tooltip names the day, then „Þessir 30 dagar“ and „30 dagar á undan · {its own day}“ with their marks; a mouse, a finger or the arrow keys move it. A key under it, and the figures as a table for a screen reader. It streams in after the rest, in a placeholder of its own size.
- **„Mest skoðað“.** „Vinsæl færsla“: the most visited published entry with a picture as a featured block, apart from the ranking, which keeps it in its numbered place; then the five most visited pages, ranked, each a name (an entry's published title, „Forsíða vefsins“, or the path in mono) over a thin green bar of its share of the first, with the count at the right.
- **„Virkni“.** The last 30 days by day („Í dag“, „Í gær“, or the date): who („Þú“, the editor's name, „Litljómi“ for a publication by Litljómi's account), the verb (birti, vistaði, setti í ruslakörfu), the title, type and time, and the picture. A dot on the avatar says the kind: green published, ring saved, grey trash. At most 12 lines.
- **„Ritstjórar“.** Only when the tenant has two or more editors, or open invitations: each by name, „(þú)“ for the reader, and a link to „Aðgangur“.
- Help is one quiet line at the foot: „Vantar þig aðstoð? Hafa samband við Litljóma“.
- **Below 1024 px** everything is one column, in the same order; the figures come before the most viewed.

### Content lists

- **The bar:** status tabs with their counts (Allar, Uppkast, Birt, Óbirtar breytingar, Tekið af vef), the title search at the bar's end, one hairline under both. Enter searches and keeps the status; there is no separate filter button.
- **Under the heading,** a line says how many entries the list holds under the search and status in force („14 færslur“), or how many it shows when it is cut at 200 („Sýni 200 af 243 færslum“).
- **A row:** the entry's picture when its type has one (a fixed box, so nothing moves when it arrives), the title, which wraps beside the picture and opens the entry as the picture does, and the type's contextual fact (a project's categories, a person's job title) beside it. A type ordered by a date shows that date in its own column. Status and the time of the last change close the row. **The list's own width decides its columns,** not the window's, since the sidebar takes 240 px from 1024 px: in a list narrower than 940 px the fact is a line under the title and the time a line under the status. A title always keeps room for its longest word and wraps only between words; where that word doesn't fit beside the picture on a phone, the title goes under the picture.
- **Quiet actions** („Afrita slóð“, a preview) appear at the title's end when the row is hovered or focused, moving nothing; on touch, and in a hand-ordered list below 768 px, they are on the entry's page.
- **A hand-ordered type** shows the order the site shows, with a handle and two move buttons, 44 px at every width; a dragged row shows where it will land. A new order reaches the site by itself.
- **Lists in one place** (a workspace of lists) have their tabs under the page's bar, where a workspace of single pages has its own; the page's heading is the list in view, and the status tabs below belong to it.
- **An introduction** stands between the heading and the list's bar: a card with its name, its state and „Meira“ on one line, and its one text under them, set as text (15/24 px, at most 760 px) and typed in place. A pencil at the text's end says so, and steps aside while it is written; a quiet ground does too, on hover and always on a touch screen. „Forskoða“ and „Birta …“ come when there is something to publish, in room the line already has; on a phone they come under the text, so nothing above what is typed moves. It stays while the list is searched.
- **Coming back** from an entry, its row is scrolled into view and marked briefly.
- **Empty:** „Engar færslur ennþá.“; no match: „Engar færslur passa við leitina.“ with „Hreinsa síu“. „Ný færsla“ stays in the heading.

### The entry editor

- **One bar,** sticky, on the form's 760 px column: „‹ {list}“, the title once the heading has scrolled away, the status pill and Skýið, then the history (a clock), „Meira“, „Forskoða“ and „Birta“. The title gives way first; nothing else shrinks. Below 1024 px: one 60 px bar at the top (back, name, state, Skýið, history, Meira), and „Forskoða“ and „Birta“ pinned at the bottom.
- **The form** has no card and no side panel: centred at 760 px, the type's sections (`sections` on `defineType`, in the module's words) under headings between hairlines. **The title is the heading,** typed in place: 32 px, borderless, a hairline on hover (always on touch), „Án titils“ in grey when empty. A single page keeps its name as its heading.
- **Publishing** shows three steps in the pill's place only on the way to the site; the live check's retry names itself as the third step. „Birt á vef“ shows its steps done for 2 s only when the page saw it happen, then the pill. From 1024 px Skýið steps aside meanwhile (still the page's status for a screen reader).
- **A refusal** is a red strip under the bar: how many fields need fixing and a link to each; each field named is marked and says in one line what to fix. On a phone the bar says just „Ekki hægt að birta“.
- **„Meira“** holds the secondary actions (Afrita slóð, Taka af vef…, Eyða færslu…); those that destroy ask in a dialog. The history opens as a side panel, a bottom sheet below 768 px: each publication's date and time, and under it, muted, who published, in the nominative and without „af“, so that no name is declined. It reads like a log: rows close together between hairlines, and restoring one is a borderless icon at the right, 44 px at every width.
- **Fields:** an optional yes/no is a switch (a required one keeps Já and Nei); an image without alt text gets `ui/AltMissing`, a nudge, never a block; a recognised video address is a card; a list of groups closes its items to their first text or the title of the entry they refer to, with „Opna alla“; on a phone a row says it whole, and inside another list's item its buttons go on a line below.

### A workspace, and lists that show what they hold

- **Tabs** under the bar's row, one per page, on a 1040 px column. A tab is one entry, and everything in the bar is that entry's: its name stands beside the way back, and the publish button says what it sends („Birta forsíðu“). A page with changes that are not on the site says „Óbirt“ beside its name, and one whose changes are only in this browser tab „Óvistað“: words, not a dot alone.
- **After a publication is confirmed,** a line under the bar names what went out and where changes still wait, each a link: „Forsíða hefur verið birt. Óbirtar breytingar eru enn í Þjónustu.“ Never before the proof, and nothing when nothing waits.
- **A list shows what it holds,** for every tenant: images are a gallery, one-line texts are lines, entries with pictures are cards, and anything else is a box per item. Its name is a heading; inside a group or another list's item it is a label like its neighbours'.
- **Every list's heading** carries the count („6 af 8“) and, after a removal, „Fjarlægt: Mynd 3. Afturkalla“, until the list changes again.
- **A gallery** shows each image in the site's main crop, or in 4:3 where the module names none, numbered, with a mark when alt text is missing. An image opens in the side panel: the whole image with its focal point, how the site cuts it, the alt text, and the way to the next. The crops are shown only where the site really cuts the image so.
- **Cards** show an entry's picture and title. A card opens the picker (pictures, a search, the categories); „…“ moves it and takes it out. Two entries of one title also show their address; an unpublished one says „Óbirt“; one that is gone says so and stays until the editor decides.
- **One reference** is its entry as a card, with its picture where its type has one: the card opens the same picker, for one entry, and a cross takes it out. Empty, it is a dashed place to fill. Entries without pictures are rows of words in the picker.
- **Lines** are typed in place, and a long one wraps: Enter adds, Backspace in an empty one removes. Where the site gives the first a place of its own, whichever line is first is set larger and named („Aðalfyrirsögn“).
- **An image with a fixed place** is a card named by its page, in that page's crop; while it is empty it says what the site shows there („Myndbandið birtist hér.“).
- **Order** is changed by dragging, by the handle's arrow keys, or from the menu or panel, so never by dragging alone. With a mouse the whole picture drags; a finger drags only the handle. Nothing moves until it is dropped: a 2 px line shows where.

### The media library and the picker

- **One toolbar,** the content list's: counted tabs on the left (each count through the filter its tab applies), the search, the sort and the view on the right. Enter searches; the sort applies itself.
- **A card** is its 4:3 thumbnail, the name and the size in mono, no box around it; the thumbnail carries the ring when the file is open or ticked. An image without alt text says „Alt vantar“ on its corner.
- **Selection is by checkbox,** top left: with a pointer on hover and focus and on every card once one is ticked; on a touch screen always, 44 px. The selection bar („Hætta við“, „Eyða“) lies over the tabs, so ticking moves nothing. „Eyða“ asks in a dialog.
- **A file's details** sit beside the files from 1024 px and open as a sheet over them below: headed by the file's name, then the preview with its focal point (the whole image in its own proportions, at most 340 px high, centred in a muted frame; never stretched, cropped or enlarged), the texts, „Notkun“, the facts in mono, and „Opna frumrit“ and „Eyða“ at the foot.
- **The picker** is a wide dialog (the whole screen below 768 px) with the library's tabs and a pane for the image in focus. Its „Alt-texti hér“ is this use's alt text: it starts from the field's own, else the file's default, goes to the form with the file, and never changes the default. Below 768 px the pane folds under the files and opens on a tap. Several chosen images are numbered in the order chosen.
- **Empty:** „Engar skrár enn.“ with a line on uploading; no match: „Engar skrár passa við leitina.“

### Tölfræði

The site's figures (decision 100), under the list's bar of tabs: „7 dagar“, „30 dagar“, „90 dagar“, and the period's first and last day under them. One overview panel leads: Gestir, Heimsóknir and Síðuflettingar side by side between hairlines, each name with an (i) that says in a tooltip what it counts, each number at 34 px in Bricolage, the page's largest type, over its change from the period before as a chip (green up, red down, grey unchanged; data colours, never a status) with its words muted. Under them, in the same panel, the chart by day: the visitors as the green data line over a faint green ground and the page views as a quieter grey line, on the same axes and never stacked, with a key beside its heading, round steps on a value axis with hairline gridlines, and dates a week apart counted back from today (every day of a week, every other week of a quarter). A day's figures are in a tooltip beside a hairline guide, with the day's two points ringed in white: headed by the weekday and date („Fimmtudagur 17. des. 2026“), then each line's mark, name and figure. A mouse finds the day nearest it, a finger taps or drags across (and the day stays until a tap elsewhere), and the keyboard moves by day with the arrow keys, the plot being a slider of days whose value a screen reader reads. The tooltip sits right of the guide, or left of it near the end, always inside the plot, and glides from day to day. A week keeps its points. A screen reader also gets the figures as a table. Then the lists: the most viewed pages on the left, the referring sites and the contact actions on the right; each page and site a row with its name (paths and hosts in mono, on one line, the whole in a tooltip) over a thin bar of its share of the first row's visitors, and the count at the right; the contact actions three figures side by side, the overview's in small. Everything but the figures is drawn at once and stays while the period changes: the tabs, the dates, the labels and headings, the chart's gridlines and dates, and the lists' column headings. Each figure waits in a placeholder of its own size; the chart's is a dashed wave with no values, so it can't be read as figures. A faint light passes over the placeholders, and a slow glint along the wave, only once they have been there 0.4 s, so a quick first read shows none; with reduced motion, neither moves. All the figures of a period come together, fading in. A period read shows at once, and its chart fades over the last. A period not yet read keeps the one in view, its own tab underlined and its own dates, while the chosen tab is marked with its words in ink and a faint underline; when the figures come, the tab, the dates and the figures change together. If they take longer than 0.4 s, the chosen period is shown with placeholders until they come, never with the figures of the one before. Figures read over two minutes ago are shown with „Uppfæri…“ and a small turning ring beside the dates while they are read again. A failure is one notice in the figures' place. The panel's own width decides the columns: below 760 px the lists stack, and below 600 px the totals become rows with the number at the right. When a period is read, and what the view holds meanwhile, is in [architecture.md](architecture.md), §2.3; the 0.4 s is `PENDING_MS` in `editor/analytics/AnalyticsView.tsx`.

### Account, sign-in and the rest

- **Account** is settings rows: a label with its line of help on the left, the value or control on the right, hairlines between. „Nafn“ comes first. „Breyta nafni“ and „Breyta lykilorði“ open their forms in place; a change closes the form and says so in the row. „Gleymt lykilorð?“, on the current password's label line, puts a question with the account's address in the password form's place, then what to do next; each step takes the focus, and neither says that a mail was sent. „Ritstjórar“, inside a tenant and below „Vefur“, lists its editors by name over address in hairline rows, then the invitations that wait with how each stands, „Senda aftur“ and „Afturkalla boð“ (which acts at once: the person can be invited again). „Bjóða ritstjóra“ opens its one field in place; what an action did is said under the list, a refusal under the field.
- **Accepting an invitation** is headed „Settu upp aðganginn þinn“ and asks for the name above the password, with the account row's label and help; its button is „Halda áfram“. A reset keeps „Veldu lykilorð“ and „Vista lykilorð“ and asks for the password alone. An editor's invitation then has a page of its own, „Boð í vefstjórn“, in the sign-in pages' frame: the account, the site it is for and „Samþykkja boð“.
- **Sign-in** is a split layout: the form centred at 380 px with a 32 px heading and 44 px controls, „Gleymt lykilorð?“ on the password label's line, and the ink panel with Skýið beside it. Every password, code and link page uses the same frame (`ui/AuthFrame`).
- **The trash, the tenant chooser, error and not-found** use the content list's hairline rows and its headings. In the trash, „Eyða endanlega“ asks in a dialog, which also says why it was refused and where the item is used; „Endurheimta“ acts at once; an empty trash says so and how long items are kept. Help is a centred dialog.

## Motion

Motion says what changed; it never decorates. The tokens are in `base.css`.

- Hover and focus change colour or opacity only (`--t-0`, out in `--t-0-out`). Nothing scales, presses or bounces.
- What opens, closes or changes state uses a short ease-out (`--t-1`, `--t-2`): centred dialogs fade, side panels and the drawer slide a short way in, the publish state recolours, a picked image's number appears, tooltips fade in (and out in `--t-0-out`). The chart's guide, points and tooltip glide from one day to the next in `--t-0`.
- Kept because they report something real: Skýið's save states (`editor/form/EntryForm.tsx`), the publish steps and their check when the page sees the entry go live (`editor/form/EditorBar.tsx`), the link-pending spinner, upload progress (by transform, never width), the return mark on the row you came back to, and „Tölfræði“'s placeholders and „Uppfæri…“ while figures are read (`app/styles/stats.css`; still with reduced motion).
- Reduced motion keeps the meaning: states swap at once (`base.css` zeroes the durations), and nothing waits on an animation.
- An animation shows the real state only and never runs ahead of it. Autosave, conflicts, announcements and the publication proof never depend on an animation.

## Visual review

Matching this page and passing tests don't show that a screen looks right. A change to how the editor looks is seen by Einar before it merges, at 1440 and 375 px, with a short recording when motion changes; how that runs, and what such a change may contain, is [the presentation lane in working.md](working.md#the-presentation-lane). When a reviewed change settles a convention, it is written here in the same change.
