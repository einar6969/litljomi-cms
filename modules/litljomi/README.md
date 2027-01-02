# Litljómi: the module, and what Hub work must know

The tenant `litljomi`, Litljómi's own marketing site ([decision 122](../../docs/decisions.md#122)). `src/index.ts` is the model: types, fields, limits, labels and site checks. This page holds what the code can't say, and the table that the content's export and the site's integration are built from.

| | |
|---|---|
| Site | `https://litljomi.is` |
| Site repository | `einar6969/litljomi.is` (private). Its rulebooks, `docs/SEO_RULES.md` and `docs/editorial-design-system.md`, bind work there |
| Umami website | `b82f8ef4-2492-4bbc-824d-cd0494201b6b` at `e.litljomi.is`, the module's `analytics` |
| State | Being built; no tenant exists yet. Where the work stands: [the plan](../../docs/plans/litljomi-onboarding.md) |

## Rules

- **The site's `main` deploys `litljomi.is`.** Work on a branch; the merge needs Einar's authorization.
- **The content is carried word for word** (122.3). Nothing is reworded or corrected on the way.
- **Names are final once content is stored:** the tenant's slug, type and field names, each field's kind, and the stored value of every choice. Loosening a limit, making a required field optional, adding a field or a choice, and changing a label are free.
- **The structure and the copy are approved** (Einar, 2027-01-02): labels, help texts, notes and event labels. A change to a string goes to him.
- **The site needs `@litljomi/rich-text` 0.2.9 or later** before an article is published: an older renderer drops words in code without a sign.

## Every field, and the site's key it answers to

The site's types are `Project` (`src/core/model/project.ts`), `Article` (`src/core/model/article.ts`) and `VefskodunSite` (`src/core/model/vefskodun-scores.ts`). "Joined" means found by the work's `slug`. `*` is required. A list is delivered as `[{ _key, value }]`.

### `work` (from `Project`, and `VefskodunSite` joined)

| Field | Kind | The site's key and type | Note |
|---|---|---|---|
| (the entry's address) | slug | `slug: string` | Set by the import. 14 of the 31 differ from the automatic one |
| (the order by hand) | | The order of `allProjects` in `src/core/data/projects/index.ts` | |
| (published or not) | | `published: boolean` | All 31 are |
| `name`* | text, 60 | `name: string` | |
| `nameAccusative` | text, 60 | `nameAccusative?: string` | Optional. The source leaves it out of 12 works and sets it equal to `name` in four (Dagný Land Design, Fortuno, SOS Tölvuhjálp, Brettakantar.is), which are carried as they are: the site falls back to `name`, so it renders the same either way |
| `about`* | text, 120 | `category: string` | One line about the client |
| `year`* | text, 4 | `year: string` | |
| `liveUrl`* | link | `links.live?: string` | `{ href }`. An address without a path gets a `/` at its end (one work: Önnu Konditorí) |
| `service`* | choice | `role: string` | The stored value is the string the site prints |
| `mainImage`* | image | `heroImage: string` | Alt text: the site's code makes it from the name today |
| `images`* | list of images, 1 to 12 | `images: string[]` | Sizes come with each image, in place of `gallery-dimensions.json` |
| `menuImage` | image | `railImage?: string` | 4:5 |
| `mark` | image, SVG too | `heroTrust?: { mono: string }` | |
| `statement`* | text, 200 | `summary[0]` | The case page's large heading |
| `points`* | list of texts, 1 to 12, 200 each | `summary[1…]` | |
| `narrative`* | rich text | `description: string[]` | One paragraph for each string. The site puts the first picture after the first half of the blocks, as today |
| `outcomes` | list, up to 4, of `value`* (12), `label`* (24), `body` (160) | `outcomes?: { value, label, body? }[]` | |
| `challenges` | list, up to 6, of `challenge`* (200), `solution`* (200) | `challenge?: string[]` and `solution?: string[]` | Pair n is `challenge[n]` with `solution[n]` |
| `technologies`* | list of choices | `tech: TechKey[]` | The value is the key in `TECH`, in display order |
| `seoDescription`* | text, 250 | `seoDescription: string` | |
| `proofCard` | yes or no | `VefskodunSite.showcase?: boolean`, joined | Empty is no |
| `inAverage` | yes or no | `VefskodunSite.included: boolean`, joined | Empty is no |
| `matchWords` | list of texts, up to 12, 30 each | `VefskodunSite.matchTags?: string[]`, joined | |
| `scores` | group | `VefskodunSite`, joined | See "Scores" |

Every work joins: all 31 have a record in the scores file under their own `slug`.

### `article` (from `Article`)

| Field | Kind | The site's key and type | Note |
|---|---|---|---|
| (the entry's address) | slug | `slug: string` | Set by the import. All 12 differ from the automatic one |
| (published or not) | | `published: boolean` | All 12 are |
| `title`* | text, 120 | `title: string` | |
| `category`* | choice | `category: ArticleCategory` | The same three values. `verkefni` has no article yet |
| `excerpt`* | text, 300 | `excerpt: string` | |
| `seoDescription`* | text, 250 | `seoDescription: string` | |
| `date`* | date | `date: string` | See "Articles of one day" |
| `updated` | date | `updated?: string` | |
| `cover` | image | `cover?: { src, alt, width, height }` | None has one |
| `shareImage` | image | `shareImage?: { src, width, height }` | The site never prints its alt text |
| `body`* | rich text with images, code, tables and components | `blocks: ArticleBlock[]` | The next table |

| `ArticleBlock` or `Inline` | In `body` |
|---|---|
| `h2` | `heading`, level 2. The anchors are made from the words, as today |
| `p` | `paragraph` |
| `quote` | `blockquote` with one paragraph |
| `list`, `ordered` | `bulletList`, `orderedList` |
| `table`: `caption`, `head`, `rows` | `table` with `caption`, `headingRow` and `headingColumn` both true; `head` is its first row |
| `chart` | `component` named `chart`, with the chart's name as its `choice` |
| `figure`: `src`, `alt`, `caption` | `image` with `alt` and `caption` |
| `vefskodun` | `component` named `vefskodun`, without a choice |
| `{ strong }`, `{ em }`, `{ code }`, `{ text, href }` | The marks `bold`, `italic`, `code`, `link` |

### The charts

The entry names the chart and the site draws it. Today each chart's data and words stand in the article's own file and have no name, so **the site's second part moves the five into its code under these names**:

| `choice` | The chart today | Its kind |
|---|---|---|
| `security-headers` | `hradi-og-oryggi-wordpress`, the first chart („61% WordPress-vefja senda engan…“) | `bars` |
| `performance-scores` | `hradi-og-oryggi-wordpress`, the second („Miðgildin munar 8 stigum…“) | `dots` |
| `loading-times` | `hradi-og-oryggi-wordpress`, the third („Stærsta efni birtist eftir 9,4 sekúndur…“) | `span` |
| `nextjs-in-iceland` | `hverjir-nota-nextjs`, the first („Frá opinberum stofnunum til banka…“) | `names`, tiles |
| `nextjs-abroad` | `hverjir-nota-nextjs`, the second („Formúla 1, Chanel og Nintendo…“) | `names`, rows |

A new chart is built and deployed in the site first, and then named in `CHARTS`. A chart's words count towards an article's reading time, so the site adds them from its own data.

### `front`

| Field | Kind | The site's key and type | Note |
|---|---|---|---|
| `works`* | list, 1 to 6 | The works that have `homeSpotlight`, by `homeSpotlight.order` | The list's order is the order |
| `works[].work`* | reference to a work | The work | |
| `works[].line`* | text, 160 | `HomeWork.line`, which is that work's `cardDescription` | The only three of them that are carried |
| `featuredArticle` | reference to an article | `Article.featured?: boolean` | None today. Empty: the newest article is in front |

### `faq-web-design`, `faq-cms`, `faq-email`

| Field | Kind | `faq-web-design`: `src/content/faqs.ts` | `faq-cms`: `efnisstjornunarkerfiFaq`; `faq-email`: `netfongFaq` |
|---|---|---|---|
| `groups`* | list, 1 to 8 | `faqsByCategory`, in the order of `categories` | One group |
| `groups[].heading` | text, 60 | `FAQCategory.title` | Empty |
| `groups[].questions`* | list, 1 to 12 | `FAQCategory.faqs` | `items` |
| `…question`* | text, 160 | `question: string` | `question: string` |
| `…answer`* | rich text | `answer: string`, one paragraph | `answer: FaqInline[]`, one paragraph with its links |

The page `/vefsidugerd` builds its `FAQPage` data from the same answers, as plain text. `netfongFaq` writes the storage's size into an answer from a constant (`netfongFacts.storageGb`): the export writes the sentence as the page shows it, and a change of the constant no longer reaches it.

### `details`

| Field | Kind | The site's key and type |
|---|---|---|
| `email`* | text, 200 | `siteMetadata.structuredData.contactEmail`, and the same address as `EMAIL` in `src/content/service-landing.ts` |
| `location`* | text, 80 | `footer.location` |
| `profiles` | list of links, up to 8 | `siteMetadata.socials.sameAs: string[]` |
| `scores` | group | The `VefskodunSite` with the slug `litljomi`. Always in the average and never a proof card |

### Scores

| In `scores` | Kind | `VefskodunSite` |
|---|---|---|
| `performance`, `seo`, `accessibility`, `bestPractices` | whole number, 0 to 100 | `scores.*: number \| null`. Empty is `null` |
| `lcpMs` | whole number | `lcpMs: number \| null` |
| `measuredOn` | date | `fetchedAt: string`, the day alone |

`name` and `url` in the scores file are the work's own `name` and `liveUrl`. `generatedAt`, `strategy`, `runs` and `partial` describe a run of the script and are not carried, and neither is a record's own `error`, which none has today.

### Not carried over (122.14)

- **`cardDescription`,** a redundant legacy key. Three of the 31 live on as `front.works[].line`.
- **`psi`,** a placeholder that is 0 in every work, and the case page's row for it, which is switched off today (`SHOW_PSI` in the site's `case-meta-rail.tsx`).
- `vefskodun-scores.json` and `gallery-dimensions.json`, once the entries carry what they held.

### What stays in the site's code (122.13)

Every page's own copy, the quote wizard and the forms, the Vefskoðun tool, the list of add-on services, navigation, the feature flags, the search strings of the fixed pages, and the charts. **Where enquiries are sent is a server setting,** never in the CMS: `details.email` is only what visitors see.

## The model's reasons

- **The order of the works decides two things:** the page `/verkefni`, and which comes first among Vefskoðun's proof cards when works have the same performance (Einar, 2027-01-02). No field of its own says the second.
- **`details` holds both the email address and the location** (Einar, 2027-01-02): 122.12's "its address" is both.
- **Articles of one day** keep their order by their address. The platform promises no order among entries of a date, so the site sorts by day, newest first, and then by slug (`byNewest` in its `article-select.ts`), as it does today; both come with the entry. The imported articles therefore stand exactly as they do now. An editor who wants another order within a day chooses the address before the first publication. The editor's own list goes by last edit until „Dagsetning“ is sorted by.
- **The address may be chosen** for works and articles (`chooseAddress`), until the first publication.
- **Challenges are pairs,** one list and not two: the site sets each challenge beside its solution, and all four works that have them have as many of each.
- **An outcome list holds four,** because the site has a layout for one to four cards.
- **The Vefskoðun box is an innskot** beside the charts: it stands at a chosen place inside every one of the twelve articles.
- **The questions have groups,** since `/vefsidugerd` shows its fifteen in four. The other two pages use one group without a heading.
- **A work is never checked on the home page while it is published,** because which works stand there is in `front` and a check can't read it. A withdrawn one must be gone from it.
- **A client's mark is white,** for the dark band on `/vefsidugerd`. It is the only field that takes SVG files.
- **The brand mark** (`src/mark.ts`) is Einar's file with the `viewBox` set to the bounds of the stroked drawing, 391.99 by 235.03.
- **„Tölfræði“ counts four events.** `tilbod-skref` and `tilbod-villa` are left out (one fires for each step of the wizard, the other is a fault to fix and not a visitor's action), and so are `ferlid-chapter`, `nav-menu-article` and `ctx-menu`, which say how the site is moved about in. `form-submit` is every form on the site, the quote wizard included. There is no telephone link.
- **„Allt er rétt“ is asked** after twelve months for a work, the questions and the details, and never for an article (122.15).
- **The help page's notes** say what an editor can't see in a form. **Change a note when what it describes changes.**

## What the site must do with the model

- Put the entry's marker where `site` in `src/index.ts` checks: a work on its page and its row on `/verkefni`; an article on its page and on `/greinar`; `front` on `/` and `/greinar`, also when no article is chosen; each `faq-*` on its page; `details` on `/hafa-samband` and `/vefskodun`. Never in a layout: the header's rail and the footer carry none. Mark the works in the home page's lineup too, so that a withdrawn one is proven gone.
- **`/verkefni` proves the editors' order** (decision 107): one marker for each work in the order shown, and no second list of works. Read in the site's code on 2027-01-02 (one row under another; „Listi“ is drawn only in the browser); **still to be checked on screen** at desktop, tablet and phone widths in the rehearsal.
- Skip a reference whose target is unpublished, and drop a work that stands twice in the lineup: the platform refuses neither.
- Handle an unpublished single page without failing: its content and its marker go together, and every page still answers 200.
- Answer 404 on `/greinar` while no article is published, as today.
- **Sort Vefskoðun's proof cards by performance, and then by the works' order** (Einar, 2027-01-02), both the works whose match words fit and the ones that fill the remaining places. Today ties fall in the order of the site's scores file. The three default cards change with it, to the first three by hand among the top scorers: with the data of that day, Drangi, Dagný Land Design and Fortuno in place of Stemma, Brettakantar.is and Dagný Land Design. **The change is expected and approved.**
- **Move the five charts' data and words into the site's code,** under the names in "The charts", before the article files are deleted. The export doesn't hold them: it carries only each chart's name.
- **Read the contact address from `details` everywhere.** It is also hard-coded as `EMAIL` in `src/content/service-landing.ts`, which doesn't follow the CMS until the site is changed.
- **Mind the storage size on `/netfong`.** One of its answers takes the figure from `netfongFacts.storageGb` today. Once the answer comes from the CMS it is plain text there, while the rest of the page still follows the constant: a change is made in both.
- Do without the scores file's run details (`generatedAt`, `strategy`, `runs`, `partial`): they are not carried.
