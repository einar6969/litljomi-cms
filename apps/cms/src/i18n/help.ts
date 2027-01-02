// The help page's own text (`/t/<tenant>/help`, SV-02), in Icelandic like the rest of the interface.
// It is long, so it stands beside is.ts and not in it; the page's short labels are `is.help`.
//
// Approved by Einar, 2026-12-29, with one voice throughout: the studio is „Litljómi“, and nobody says
// „ég“ or „við“. „Hvað er innifalið“ (`included`) is the studio's promise to its clients, in his own
// words: the same for every client, and never an agreement's terms.
//
// How a line is written:
// - A control is named by its key in is.ts, in braces and inside „ “: „{publish.publish}“. The page
//   fills it in (editor/help/build.ts), so an instruction can't name a button the interface doesn't
//   have, and a control that is renamed is renamed here too. Nothing else stands inside „ “ but the
//   two keys of `LITERAL_KEYS`. A key outside quotes is a sentence of the interface said whole.
// - `{library}`, `{orderedLists}`, `{passwordMin}` and `{email}` are the tenant's and the product's
//   own values (`HelpValues`).
// - A line with `when` is said only where that is true of the tenant (`HelpWhen`).
// - Nothing promises that withdrawn content is gone from browsers, CDNs or search engines
//   (docs/working.md, "What an editor sees").
import type { HelpTopic } from '@litljomi/cms-schema';

/**
 * What decides whether a line is said, each a fact about the tenant (editor/help/facts.ts):
 * `lists`: the navigation has a list, so entries are made and titled. `workspace`: single pages are
 * edited side by side in tabs. `singletons`: there is a single page. `orderedTable`: a hand-ordered
 * list is a table, where the first jump is „Færa efst“; `orderedBoth`: one is also shown as cards,
 * where it is „Færa fremst“; `orderedCards`: none is a table. `autoReleases`: what a file's details
 * and a new order change reaches the site by itself (the switch `shared_releases`); `nextPublish`:
 * it waits for the next publication. `schedules`: a time can be set for an entry to leave the site (the
 * switch `scheduled_withdrawal`), `publishLater`: or to be published at (`scheduled_publishing`). `linkCheck`: links in what is published are checked (the switch `link_check`). `sharesPreview`: an entry's preview can be shared (`shared_preview`, and a site that previews).
 * `asksForPhotos`: photos can be asked for by a link (`photo_request`). `contactActions`: „Tölfræði“ counts the
 * three contact actions; `namedActions`: it counts the events the tenant's module names instead (decision 122.8).
 * `textCode`, `textTables`, `textComponents`: some text takes inline code, tables or „Innskot“ (decision 122.4).
 * `choosesAddress`: an entry of one of the lists can be given an address before its first publication (the module's `chooseAddress`).
 */
export type HelpWhen = 'lists' | 'workspace' | 'singletons' | 'orderedTable' | 'orderedBoth' | 'orderedCards' | 'autoReleases' | 'nextPublish' | 'schedules' | 'publishLater' | 'linkCheck' | 'sharesPreview' | 'asksForPhotos' | 'contactActions' | 'namedActions' | 'textCode' | 'textTables' | 'textComponents'
  | 'choosesAddress';

export type HelpLine = string | { readonly when: HelpWhen; readonly text: string };
export type HelpTask = { readonly title: string; readonly lines: readonly HelpLine[] };

/** What the page fills in that is no control's name. */
export type HelpValues = {
  /** The library's name for this tenant: „Myndasafn“, or „Myndir og skjöl“ where it takes PDFs. */
  library: string;
  /** The hand-ordered lists by the module's own names, each in „ “: „Verk“ og „Starfsfólk“. */
  orderedLists: string;
  /** The fewest characters in a new password. */
  passwordMin: string;
  /** The help address. */
  email: string;
};

/** The two keys that are written as they are pressed, inside „ “: no control has their name. */
export const LITERAL_KEYS: readonly string[] = ['?', '/'];

const tasks: Record<HelpTopic, HelpTask> = {
  writing: {
    title: 'Skrifa og vista',
    lines: [
      // Phase V, increment 6 (approved by Einar 2026-12-29), WR-10: the last two sentences.
      { when: 'lists', text: 'Opnaðu færslu úr lista til að breyta henni, eða stofnaðu nýja með hnappinum efst á listanum. Fyrir flesta lista er líka hægt að stofna færslu með „{entries.new}“ á síðunni „{tenant.home}“. Með „{entries.copy}“ í „{entries.bar.more}“ býrðu til nýja færslu úr annarri. Afritið er alltaf uppkast og sýnir hvað þarf að yfirfara.' },
      { when: 'lists', text: 'Titill færslu er skrifaður efst á síðunni, þar sem stendur „{entries.untitled}“ á meðan hann vantar.' },
      'Það er enginn vistunarhnappur. Breytingar vistast sjálfkrafa á meðan þú skrifar: fyrst stendur „{editor.saving}“ og síðan „{editor.saved}“.',
      '„{editor.saved}“ merkir að uppkastið er geymt í vefstjórninni. Á vefinn fer það ekki fyrr en þú birtir.',
      'Til að vista strax ýtirðu á ⌘S á Mac eða Ctrl+S á öðrum tölvum.',
      'Ef „{editor.notSaved}“ stendur í rauðu tókst ekki að vista. Það sem þú skrifaðir er enn á skjánum og skilaboð á síðunni segja hvað er til ráða.',
    ],
  },
  preview: {
    title: '{preview.open}',
    lines: [
      '„{preview.open}“ stendur við hliðina á „{publish.publish}“ þegar uppkastið er annað en það sem er á vefnum.',
      'Forskoðunin opnast í nýjum flipa og sýnir vistaða uppkastið á vefnum sjálfum. Gestir vefsins sjá hana ekki.',
      // PP-03 (DRAFT, for Einar's approval): the second sentence here, and the two lines after it.
      'Efni sem á ekki síðu út af fyrir sig opnast á síðunni þar sem það sést. Ef færslan sést á fleiri síðum eru þær í valmyndinni við hliðina á „{preview.open}“.',
      'Uppkastið þarf ekki að vera tilbúið. Þar sem texta vantar stendur hvaða reit vantar og þar sem mynd vantar er grár flötur. Það á líka við um titil og kyrrmynd myndbands. Þetta sést aðeins í forskoðuninni. Tenglar á færslur sem eru ekki á vefnum sjást ekki í forskoðun.',
      'Ef annað vantar sem þarf til að birta færsluna, til dæmis dagsetningu, er ekki hægt að forskoða hana. Þá eru reitirnir sem þarf að laga taldir upp.',
      'Forskoðun gildir í stutta stund. Veldu „{preview.open}“ aftur ef vefurinn segir að henni sé lokið.',
      // PP-01 (DRAFT, for Einar's approval).
      { when: 'sharesPreview', text: 'Til að fá einhvern án aðgangs til að lesa yfir velurðu „{entries.bar.more}“ og „{sharedPreview.menu}“ og sendir viðkomandi hlekkinn. Hlekkurinn gildir í sjö daga og sýnir færsluna eins og hún var þegar þú bjóst hann til, þangað til þú velur „{sharedPreview.update}“. Svörin birtast við færsluna.' },
    ],
  },
  publishing: {
    title: '{publish.publish}',
    lines: [
      'Veldu „{publish.publish}“ þegar færslan er tilbúin. Það sem þú varst að skrifa vistast fyrst og fer með.',
      'Ef eitthvað vantar er færslan ekki birt. Rauð lína segir hve margir reitir þarfnast lagfæringar og vísar á hvern þeirra.',
      'Breytingar á birtri færslu fara ekki á vefinn fyrr en þú birtir aftur. Þangað til stendur „{entries.statuses.changed}“ við uppkastið og gestir sjá síðustu birtu útgáfuna.',
      { when: 'workspace', text: 'Þar sem nokkrar síður eru saman í flipum er hver síða birt fyrir sig. Hnappurinn segir hvaða síðu hann birtir.' },
      'Hvort breytingin er komin á vefinn sést á línunni „{publish.controls.site}“.',
      // Phase V, Release 3 (decision 118).
      { when: 'publishLater', text: 'Ef færslan á að birtast síðar velurðu „{entries.bar.more}“, „{publish.schedule.publish.menu}“ og síðan dag og tíma. Hún birtist þá sjálfkrafa, eins og hún var þegar þú valdir tímann. Þangað til er hún læst. Þú eða annar ritstjóri getur hætt við með „{publish.schedule.publish.cancel}“ og þá er aftur hægt að breyta henni.' },
      // Decision 122.6 (DRAFT, for Einar's approval).
      { when: 'choosesAddress', text: 'Slóð færslu verður til úr titlinum. Þar sem „{address.change}“ stendur á línunni „{publish.controls.site}“ geturðu valið aðra slóð, en aðeins áður en færslan er birt í fyrsta sinn.' },
      // ST-03 (DRAFT, for Einar's approval).
      { when: 'linkCheck', text: '{links.lede} Ef tengill virkar ekki stendur það undir „{home.waiting}“ á síðunni „{tenant.home}“. Þar sérðu líka í hvaða færslum hann er.' },
    ],
  },
  'site-status': {
    title: 'Staðan á vefnum',
    lines: [
      'Línan „{publish.controls.site}“ í færslunni segir hvað gestir sjá núna. Línan „{publish.controls.draft}“ segir hvað er vistað hér.',
      'Eftir birtingu stendur „{publish.controls.onTheWay}“ á meðan breytingin er send á vefinn.',
      '„{publish.controls.confirmed}“ merkir að kerfið hefur sótt síður vefsins og séð nýju útgáfuna þar. Fyrr er ekki sagt að hún sé komin.',
      '„{publish.controls.retrying}“ merkir að vefurinn hefur ekki staðfest útgáfuna enn. Kerfið reynir aftur sjálfkrafa og þú þarft ekkert að gera.',
      'Standi þar „{publish.controls.notConfirmed}“ segir setningin undir hvað er vitað. Skoðaðu vefinn og hafðu samband við Litljóma ef breytingin sést ekki þar.',
      'Á minni skjám opnast þessar línur í glugganum „{publish.heading}“ þegar staðan efst í færslunni er valin.',
    ],
  },
  unpublishing: {
    title: '{publish.unpublish}',
    lines: [
      'Opnaðu færsluna, veldu „{entries.bar.more}“ og síðan „{publish.unpublishMenu}“.',
      'Staðfestu með „{publish.unpublishConfirmButton}“.',
      // Phase V, Release 2 (decision 118).
      { when: 'schedules', text: 'Ef færslan á að fara síðar velurðu „{publish.schedule.later}“ og síðan dag og tíma. Hún er á vefnum þangað til og fer sjálfkrafa. Tíminn sést í færslunni og undir „{publish.schedule.agenda}“ á síðunni „{tenant.home}“. Þar til hann kemur getur þú eða annar ritstjóri breytt honum eða hætt við.' },
      'Færslan er áfram hér og þú getur birt hana aftur hvenær sem er.',
      'Þegar kerfið hefur séð að færslan er farin af síðum vefsins stendur „{publish.removed}“ á línunni „{publish.controls.site}“.',
      'Eldri afrit geta enn verið til um tíma annars staðar, til dæmis í skyndiminni vafra og leitarvéla. Yfir þeim ræður vefstjórnin ekki.',
    ],
  },
  history: {
    title: '{editor.history.title}',
    lines: [
      'Veldu „{editor.history.title}“ í færslunni. Á minni skjám er það klukkan efst á síðunni.',
      'Þar er hver birt útgáfa, með því sem breyttist og hver birti. Aðeins birtar útgáfur eru geymdar, ekki hver vistun.',
      'Veldu útgáfu til að bera hana saman við það sem er á vefnum núna.',
      '„{editor.history.restore}“ setur útgáfuna í uppkastið. Ef óbirtar breytingar hverfa við það segir glugginn hverjar þær eru og hnappurinn heitir „{editor.history.replace}“.',
      // Phase V, increment 6 (approved by Einar 2026-12-29), WR-16.
      'Uppkast sem víkur er geymt í sjö daga undir „{editor.history.title}“ og hægt er að taka það aftur.',
      'Endurheimt breytir ekki vefnum. Birtu færsluna til að setja útgáfuna þangað.',
    ],
  },
  images: {
    title: 'Myndir og alt-texti',
    lines: [
      'Í myndareit velurðu „{editor.image.choose}“ til að sækja mynd úr tölvunni eða „{editor.image.fromLibrary}“ til að nota mynd sem er þegar í safninu.',
      '{editor.image.type} {editor.image.size}',
      'Í reitinn „{editor.alt.label}“ skrifarðu stutta lýsingu á myndinni fyrir þá sem sjá hana ekki, til dæmis þá sem nota skjálesara.',
      'Alt-textinn gildir aðeins þar sem hann er skrifaður. Sama mynd getur haft annan texta annars staðar.',
      // Phase V, increment 7, the second release (approved by Einar 2026-12-30).
      'Ef alt-texta vantar stendur „{editor.alt.missing}“ við reitinn, en það kemur ekki í veg fyrir birtingu. „{library.alts.write}“ í „{library}“ opnar þær myndir, eina í einu. Þar merkirðu mynd „{library.alts.decorative}“ ef hún er aðeins til skrauts.',
      'Þungamiðjan segir vefnum hvað á að sjást þegar mynd er skorin. Smelltu á myndina þar sem aðalatriðið er. Hún fylgir myndinni hvar sem myndin er notuð.',
    ],
  },
  'text-images': {
    title: 'Myndir í texta',
    lines: [
      'Í texta sem tekur myndir er hnappurinn „{editor.richText.image}“ á tækjastikunni. Hann opnar safnið og myndin fer þar sem bendillinn er.',
      'Veldu mynd í textanum til að skrifa alt-texta hennar, skipta um mynd eða fjarlægja hana.',
      'Myndir sem fylgja texta sem er límdur inn annars staðar frá koma ekki með. Settu þær inn úr safninu.',
    ],
  },
  // Decision 122.4 (DRAFT, for Einar's approval). Every line waits for its option, so the task is there only where a text has one.
  'text-more': {
    title: 'Fleira í texta',
    lines: [
      { when: 'textCode', text: 'Með „{editor.richText.code}“ á tækjastikunni merkirðu það sem á að standa nákvæmlega eins og það er skrifað, til dæmis lén eða skipun.' },
      { when: 'textTables', text: 'Hnappurinn „{editor.richText.table}“ setur inn töflu þar sem bendillinn er. Skrifaðu heiti hennar í „{editor.richText.tableCaption}“. Það þarf að vera komið áður en þú birtir.' },
      { when: 'textTables', text: 'Þegar bendillinn er í töflunni eru hnappar hennar undir tækjastikunni, til dæmis „{editor.richText.addRow}“, „{editor.richText.addColumn}“ og „{editor.richText.headingRow}“. Með Tab ferðu í næsta reit.' },
      { when: 'textTables', text: 'Töflu úr Excel, Word eða Google Sheets geturðu límt beint í textann. Sameinuðum reitum er skipt upp og hver reitur verður ein lína af texta.' },
      { when: 'textComponents', text: 'Undir „{editor.richText.component}“ er það sem vefurinn teiknar sjálfur, til dæmis línurit. Í textanum sést aðeins spjald með heiti þess. Veldu „{preview.open}“ til að sjá hvernig það kemur út.' },
    ],
  },
  documents: {
    title: '{library.filter.documents}',
    lines: [
      'Hladdu PDF-skjalinu upp í „{library}“ með „{library.upload}“. {upload.pdfSize}',
      'Í texta sem tekur skjöl velurðu orðin sem eiga að vísa á skjalið, síðan „{editor.richText.link}“ á tækjastikunni og „{editor.richText.linkFile}“.',
      'Veldu skjalið og staðfestu með „{editor.richText.pickFile}“.',
      'Tengillinn virkar á vefnum þegar færslan hefur verið birt.',
    ],
  },
  library: {
    title: '{library}',
    lines: [
      'Í „{library}“ eru allar skrár vefsins. Þú bætir við með „{library.upload}“, með því að draga skrár inn á síðuna eða með því að líma mynd.',
      'Veldu skrá til að sjá upplýsingar um hana. Þar eru „{library.detail.alt}“, „{library.detail.caption}“ og „{library.detail.credit}“, sem þú vistar með „{library.detail.save}“.',
      'Alt-textinn í safninu er sjálfgefinn þegar myndin er valin í efni. Þar sem myndin er þegar í notkun gildir textinn sem þar er skráður.',
      { when: 'autoReleases', text: '{library.detail.liveSoon}' },
      { when: 'nextPublish', text: '{library.detail.nextPublish}' },
      '„{library.usage.title}“ sýnir í hvaða færslum skráin er. Flipinn „{library.filter.unused}“ sýnir skrár sem eru hvergi í notkun og „{library.filter.missingAlt}“ myndir án alt-texta.',
      // Phase V, increment 7, the second release (approved by Einar 2026-12-30).
      'Skrá sem er í notkun er ekki hægt að eyða. Fjarlægðu hana fyrst úr færslunum sem nota hana, eða settu aðra í staðinn með „{library.replace.title}“.',
    ],
  },
  // MD-10 (DRAFT, for Einar's approval). Every line waits for the switch, so the task is there only where it is on.
  'photo-requests': {
    title: '{photoRequests.title}',
    lines: [
      { when: 'asksForPhotos', text: 'Með „{photoRequests.ask}“ býrðu til hlekk fyrir þá sem eiga myndir en hafa ekki aðgang að vefstjórninni. Hægt er að senda allt að 40 myndir með hverjum hlekk, til og með síðasta degi eða þangað til þú velur „{photoRequests.close}“.' },
      { when: 'asksForPhotos', text: 'Aðsendar myndir eru undir „{photoRequests.title}“ þangað til þú velur „{photoRequests.take}“ eða „{photoRequests.decline}“. Þær sem enn bíða 30 dögum eftir að beiðninni lauk eyðast sjálfkrafa.' },
      { when: 'asksForPhotos', text: 'Ef aðsend mynd gæti verið ólögleg skaltu hvorki taka hana í safnið né hafna henni, því mynd sem er hafnað eyðist strax. Hafðu samband við Litljóma í {email}.' },
    ],
  },
  ordering: {
    title: 'Raða færslum',
    lines: [
      'Í {orderedLists} ræður þú röðinni: færslurnar birtast á vefnum í sömu röð og í listanum og ný færsla lendir efst.',
      'Dragðu færslu á nýjan stað á handfanginu, eða notaðu örvahnappana við hana. Á lyklaborði færirðu hana með örvalyklunum þegar handfangið er valið.',
      { when: 'orderedTable', text: 'Þrír punktar við færsluna opna valmynd með „{entries.order.toTop}“ og „{entries.order.toPlace}“, þar sem þú slærð inn númer sætisins.' },
      { when: 'orderedBoth', text: 'Þar sem færslurnar eru sýndar sem reitir heitir fyrri kosturinn „{entries.order.toFront}“.' },
      { when: 'orderedCards', text: 'Þrír punktar við færsluna opna valmynd með „{entries.order.toFront}“ og „{entries.order.toPlace}“, þar sem þú slærð inn númer sætisins.' },
      'Valmyndin er ekki í boði á meðan leit eða sía er virk, því þá sýnir listinn ekki alla röðina.',
      { when: 'autoReleases', text: 'Röðin vistast um leið og þú færir færslu og birtist á vefnum innan fárra mínútna, án þess að þú birtir.' },
      { when: 'nextPublish', text: 'Röðin vistast um leið og þú færir færslu og birtist á vefnum næst þegar eitthvað er birt.' },
    ],
  },
  trash: {
    title: '{trash.title}',
    lines: [
      'Færslu eyðirðu með „{entries.bar.more}“ og „{trash.entry.menu}“ og skrá með „{trash.delete}“ í safninu. Hvort tveggja fer í ruslakörfuna.',
      'Þar er það geymt í 30 daga og eyðist síðan sjálfkrafa.',
      'Birt færsla verður líka tekin af vef. Það getur tekið stund og færslan getur sést þar þangað til vefurinn hefur tekið við breytingunni.',
      'Í „{trash.title}“ færðu færslu eða skrá til baka með „{trash.restore}“. Endurheimt færsla er óbirt þar til þú birtir hana aftur.',
      '„{trash.purge}“ eyðir fyrir fullt og allt og það er ekki hægt að afturkalla. Ef stutt er síðan efnið var á vefnum getur þurft að bíða og reyna aftur síðar.',
      { when: 'singletons', text: 'Stökum síðum, sem aðeins er til eitt eintak af, er ekki hægt að eyða.' },
    ],
  },
  editors: {
    title: '{editors.invite}',
    lines: [
      'Veldu aðganginn þinn neðst í valmyndinni og síðan „{account.title}“.',
      'Veldu „{editors.invite}“, sláðu inn netfang viðkomandi og veldu „{editors.submit}“.',
      'Viðkomandi fær boð í tölvupósti og velur sér sjálfur nafn og lykilorð.',
      'Boð sem ekki hefur verið svarað er undir „{editors.waiting}“. Þar geturðu valið „{editors.resend}“ eða „{editors.cancel}“.',
      'Allir ritstjórar hafa sömu réttindi. {editors.help}',
      'Ritstjórar geta ekki tekið aðgang af öðrum. Hafðu samband við Litljóma ef einhver á að hætta sem ritstjóri.',
    ],
  },
  password: {
    title: '{account.changePassword}',
    lines: [
      'Veldu aðganginn þinn neðst í valmyndinni og síðan „{account.title}“.',
      'Veldu „{account.change}“ við „{login.passwordLabel}“, sláðu inn núverandi lykilorð og það nýja og veldu „{password.submit}“.',
      'Nýtt lykilorð þarf að vera að minnsta kosti {passwordMin} stafir, og lykilorð sem hefur fundist í þekktum gagnalekum er ekki tekið gilt.',
      'Eftir breytinguna þarftu að skrá þig inn aftur á öðrum tækjum.',
      'Ef þú manst ekki lykilorðið velurðu „{login.forgotLink}“ og færð hlekk í tölvupósti til að velja nýtt.',
    ],
  },
  keys: {
    title: '{editor.keys.title}',
    lines: [
      'Í færslu opnar „?“ listann „{editor.keys.title}“ með öllum flýtilyklum. Það á við þegar bendillinn er ekki í reit.',
      '⌘K, eða Ctrl+K á öðrum tölvum en Mac, opnar „{search.open}“.',
      'Í lista færir „/“ bendilinn í leitina.',
      '⌘S eða Ctrl+S vistar strax.',
      'Birting hefur engan flýtilykil. Hún er alltaf valin með hnappi.',
    ],
  },
  analytics: {
    title: '{analytics.title}',
    lines: [
      '„{analytics.title}“ sýnir umferð um vefinn síðustu 7, 30 eða 90 daga og breytinguna frá tímabilinu á undan.',
      '„{analytics.visitors}“ er áætlaður fjöldi einstakra gesta, „{analytics.visits}“ fjöldi heimsókna og „{analytics.pageviews}“ hve oft síður voru skoðaðar. Táknið (i) við hverja tölu segir nánar frá.',
      'Tölurnar eru áætlaðar. Sami gestur getur talist oftar en einu sinni, til dæmis ef hann notar fleiri en eitt tæki.',
      { when: 'contactActions', text: 'Listarnir sýna mest skoðuðu síðurnar og hvaðan gestir koma. „{analytics.contacts}“ telur fyrirspurnir og smelli á símanúmer og netföng, þar sem vefurinn skráir það.' },
      // Decision 122.8 (DRAFT): the same line for a tenant whose module names the events counted; its heading is the module's, so none is quoted.
      { when: 'namedActions', text: 'Listarnir sýna mest skoðuðu síðurnar og hvaðan gestir koma. Neðst eru taldar aðgerðir gesta á vefnum, þar sem vefurinn skráir þær.' },
      'Á síðunni „{tenant.home}“ sérðu umferðina síðustu 30 daga.',
    ],
  },
};

export const helpText = {
  /** The line under the page's heading. */
  lede: 'Leiðbeiningar um vefstjórnina, hvert þú leitar eftir aðstoð og hvað er innifalið.',
  tasks,
  /** „Hafa samband“: `before` stands over the address and `after` under it. No form is named: the page reads the same with or without one. */
  contact: {
    before: 'Ef eitthvað virkar ekki eins og þú átt von á, eða þú vilt breyta einhverju sem ekki er hægt að breyta hér, skaltu hafa samband við Litljóma.',
    after: 'Segðu hvaða síðu eða færslu málið varðar, hvað þú ætlaðir að gera og hvað gerðist. Skjámynd hjálpar oft.',
  },
  /**
   * „Hvað er innifalið“, in Einar's own words (2026-12-29): the studio's promise, general and the same
   * for every client, with no terms, prices or times. Change it only on his word.
   */
  included: ['Litljómi sér um rekstur og viðhald vefstjórnarkerfisins og veitir aðstoð við notkun þess. Önnur þjónusta fer eftir samkomulagi.'],
} as const;
