// The editor's interface text, in Icelandic for every tenant in v1 (spec §3.2). Later tasks add keys.

/**
 * The fewest characters in a new password (decision 113.8), as `password.help` and
 * `password.tooShort` say it. Auth enforces it, not the CMS: this is the number in Auth's
 * "Minimum password length" (docs/environment.md, section 2; locally `minimum_password_length` in
 * supabase/config.toml, which a repository check holds to this). Change the three together.
 */
export const PASSWORD_MIN_LENGTH = 10;

export const is = {
  app: {
    title: 'Litljómi vefstjórn',
    // The browser title of every page (Einar, 2026-12-28): `{page}` is the page's name.
    pageTitle: '{page} | Vefstjórn',
    signOut: 'Skrá út',
    help: 'Hjálp',
    helpEmail: 'einsi@vefstjorn.is',
    helpDialog: {
      title: 'Vantar þig aðstoð?',
      body: 'Ef þú þarft aðstoð við vefstjórnina eða vilt breyta einhverju sem ekki er hægt að breyta hér, geturðu sent Litljóma tölvupóst.',
      send: 'Senda tölvupóst',
      copy: 'Afrita netfang',
      copied: 'Netfang afritað', // DRAFT, not given by Einar
      close: 'Loka', // DRAFT, not given by Einar
      // Phase V, increment 4 (approved by Einar, 2026-12-29), SV-01: the request sent from the
      // dialog, shown only where the switch `help_request` is on. `attached` says what goes with it;
      // `or` stands over the address, which stays as the other way.
      request: {
        label: 'Lýstu því sem þig vantar aðstoð við',
        attached: 'Slóð síðunnar sem þú ert á, vafrinn og stærð gluggans fylgja með.',
        send: 'Senda beiðni',
        sending: 'Sendi…',
        sent: 'Beiðnin er komin til Litljóma. Svarið berst þér í tölvupósti.',
        failed: 'Ekki tókst að senda beiðnina. Reyndu aftur eða sendu tölvupóst á netfangið hér að neðan.',
        rateLimited: 'Of margar beiðnir í bili. Sendu tölvupóst á netfangið hér að neðan.',
        // The session ended, or the form was switched off meanwhile: trying again from here can't succeed.
        unavailable: 'Ekki er hægt að senda beiðnina héðan. Sendu tölvupóst á netfangið hér að neðan.',
        or: 'Eða sendu tölvupóst:',
      },
    },
    menu: 'Valmynd',
    closeMenu: 'Loka valmynd',
  },
  login: {
    title: 'Innskráning',
    emailLabel: 'Netfang',
    passwordLabel: 'Lykilorð',
    submit: 'Skrá inn',
    // One neutral message for every failed sign-in but a rate limit: a wrong password, an unknown
    // address and a network error alike, so it never shows whether an account exists (spec §4.4).
    failed: 'Innskráning tókst ekki. Athugaðu netfang og lykilorð og reyndu aftur.',
    // Auth's per-address limit (spec §4.4).
    rateLimited: 'Of margar tilraunir í bili. Reyndu aftur eftir nokkrar mínútur.',
    // After a failed invitation, reset or email-change link. A reset serves an invitee too (PW-03).
    linkInvalid: 'Hlekkurinn er ógildur eða útrunninn. Veldu „Gleymt lykilorð?“ til að fá nýjan.',
    forgotLink: 'Gleymt lykilorð?',
    // Phase C WS3 copy batch, approved by Einar on 2026-12-14: the line under „Innskráning“.
    lede: 'Vefstjórn Litljóma.', // Einar, 2026-12-14
    // After the first of an email change's two links (spec §4.4).
    emailChangeWaiting: 'Netfangið er staðfest. Breytingin tekur gildi þegar hitt netfangið hefur líka verið staðfest.',
    // The ink panel's line; the second part is set in the accent.
    panelLead: 'Þitt efni, ',
    panelRest: 'á þínum vef.',
  },
  // "Gleymt lykilorð?" (PW-03): the same confirmation whatever Auth answers, so it never shows
  // whether an account exists.
  forgot: {
    title: 'Gleymt lykilorð',
    intro: 'Sláðu inn netfangið þitt og við sendum þér hlekk til að velja nýtt lykilorð.',
    submit: 'Senda hlekk',
    sent: 'Ef netfangið er skráð færðu póst með hlekk innan skamms. Ef enginn póstur berst skaltu athuga netfangið og reyna aftur.',
    back: 'Til baka í innskráningu',
  },
  // The set-password page after an invitation or a reset link (PW-03). Auth's rules for a new
  // password are the only ones (spec §4.4; decision 113.8): a minimum length, `PASSWORD_MIN_LENGTH`
  // above, and not being among known leaked passwords. No rule about which characters.
  password: {
    title: 'Veldu lykilorð',
    account: 'Þú hefur skráð þig inn sem', // the address follows; reworded without „skráð/ur“ (OB-04)
    intro: 'Veldu lykilorð til að halda áfram. Framvegis skráir þú þig inn með netfanginu og lykilorðinu.',
    label: 'Nýtt lykilorð',
    help: `Að minnsta kosti ${PASSWORD_MIN_LENGTH} stafir.`,
    submit: 'Vista lykilorð',
    tooShort: `Lykilorðið þarf að vera að minnsta kosti ${PASSWORD_MIN_LENGTH} stafir.`,
    // Auth's check against known leaked passwords refused it (a hosted setting; outcome.ts).
    leaked: 'Þetta lykilorð hefur fundist í þekktum gagnalekum. Veldu annað lykilorð.',
    // Auth refused it as weak without a reason this page has a sentence for.
    weak: 'Þetta lykilorð er ekki nógu öruggt. Veldu annað lykilorð.',
    same: 'Veldu annað lykilorð en það sem þú ert með núna.',
    // Auth's reauthentication refusal: the link's session is more than a day old.
    stale: 'Of langt er liðið frá því að hlekkurinn var opnaður. Biddu um nýjan með „Gleymt lykilorð?“.',
    failed: 'Ekki tókst að vista lykilorðið. Reyndu aftur.',
    // The eye button at the end of a password field (ui/PasswordField.tsx): its name and tooltip.
    show: 'Sýna lykilorð', // Einar, 2026-11-17
    // An account with a verified TOTP factor (a platform admin, §4.4) gives its code first: Auth
    // sets such an account's password only from an aal2 session. The console's code step in Icelandic.
    codeIntro: 'Aðgangurinn þinn er varinn með auðkenningarappi. Sláðu inn sex stafa kóðann sem appið sýnir áður en þú velur lykilorð.',
    codeLabel: 'Sex stafa kóði',
    codeSubmit: 'Staðfesta',
    codeRefused: 'Kóðinn virkaði ekki. Reyndu aftur.',
    // Account names, approved by Einar on 2026-12-15: after an invitation the page has its own
    // heading, intro and button, and asks for the name with the password (its field reuses
    // `account.name`, `nameHelp` and `nameRequired`); a reset keeps `title`, `intro` and `submit`.
    titleInvite: 'Settu upp aðganginn þinn',
    introInvite: 'Skráðu nafnið þitt og veldu lykilorð til að halda áfram. Framvegis skráir þú þig inn með netfanginu og lykilorðinu.',
    submitInvite: 'Halda áfram',
  },
  // The account page (Einar, 2026-11-17): who is signed in, changing the password, and "Skrá út".
  // The password form reuses `password.label`, `help`, `submit`, `tooShort`, `leaked`, `weak`, `same`,
  // `failed`, `codeLabel` and `codeRefused`. Einar approved every string here as written on 2026-11-17;
  // `changed` was reworded without „skráð/ur“ since (OB-04).
  account: {
    title: 'Aðgangur', // the sidebar entry, the page's heading and browser title
    site: 'Vefur', // the heading over an only site, outside a tenant; several have `tenants.title`
    change: 'Breyta', // the password row's button, whose name for a screen reader is `changePassword`
    changePassword: 'Breyta lykilorði',
    currentPassword: 'Núverandi lykilorð', // the first field's label
    wrongCurrent: 'Núverandi lykilorð er ekki rétt.', // under the first field
    codeHelp: 'Aðgangurinn þinn er varinn með auðkenningarappi. Sláðu inn kóðann sem appið sýnir.', // under the code field, accounts with an authenticator only
    changed: 'Lykilorðinu hefur verið breytt. Búið er að skrá þig út á öðrum tækjum.', // after a change
    // „Gleymt lykilorð?“ (`login.forgotLink`) in the password form, approved by Einar on 2026-12-15:
    // the question, whose second button reuses `trash.cancel`, then what to do next. The same words
    // whatever Auth answers, so they never say that a mail was sent. `{email}` is the account's address.
    resetTitle: 'Endurstilla lykilorð',
    resetText: 'Fáðu hlekk sendan á {email} til að velja nýtt lykilorð.',
    resetSend: 'Senda endurstillingarhlekk',
    resetSending: 'Sendi…',
    resetAskedTitle: 'Athugaðu pósthólfið þitt',
    resetAsked: 'Opnaðu hlekkinn í tölvupóstinum til að velja nýtt lykilorð. Ef pósturinn berst ekki skaltu athuga ruslpóstinn eða reyna aftur síðar.',
    resetBack: 'Til baka',
    passwordHelp: 'Þú þarft að skrá þig inn aftur á öðrum tækjum.', // Einar, 2026-12-20; shown while the form is open
    session: 'Innskráning', // the row with „Skrá út“
    sessionHelp: 'Opin á þessu tæki.',
    // Account names, approved by Einar on 2026-12-15. The invitation's set-password page shares the
    // field's label and has `nameHelp` under it; the account page has `nameSeen`. `nameNone` and
    // `addName` stand in the card when the account has no name; the form reuses `trash.cancel`.
    name: 'Nafn',
    nameHelp: 'Fullt nafn þitt birtist í valmyndinni og hjá öðrum ritstjórum vefsins, og fornafnið í kveðjunni á forsíðunni.',
    nameSeen: 'Aðrir ritstjórar sjá nafnið þitt.',
    nameNone: 'Nafn vantar',
    addName: 'Skrá nafn',
    changeName: 'Breyta nafni',
    saveName: 'Vista nafn',
    nameRequired: 'Sláðu inn nafnið þitt.',
    nameFailed: 'Ekki tókst að vista nafnið. Reyndu aftur.',
    nameChanged: 'Nafninu hefur verið breytt.',
  },
  // Who edits the tenant, on its account page, and the invited person's page (decision 94; approved by
  // Einar on 2026-12-15). The form reuses `login.emailLabel` and
  // `trash.cancel`. `{email}`, `{date}` and `{site}` are filled in.
  editors: {
    title: 'Ritstjórar',
    help: 'Ritstjórar geta breytt efni, birt það og boðið öðrum.', // beside `only`
    only: 'Þú ert eini ritstjórinn',
    waiting: 'Boð í bið', // over the invitations
    more: 'Fleiri aðgerðir: {email}', // an invitation's menu
    invite: 'Bjóða ritstjóra',
    emailHelp: 'Viðkomandi fær boð í tölvupósti.',
    submit: 'Senda boð',
    sending: 'Sendi…',
    sent: 'Boð sent á {email}.',
    pendingSent: 'Boð sent {date}',
    pendingExpired: 'Boð útrunnið',
    pendingFailed: 'Ekki tókst að senda póstinn',
    resend: 'Senda aftur',
    cancel: 'Afturkalla boð',
    cancelled: 'Boðið hefur verið afturkallað.',
    alreadyAccepted: 'Boðið hefur þegar verið samþykkt.',
    invalidEmail: 'Sláðu inn gilt netfang.',
    alreadyEditor: '{email} er nú þegar ritstjóri.',
    rateLimited: 'Of mörg boð hafa verið send. Reyndu aftur síðar.',
    sendFailed: 'Ekki tókst að senda boðið. Reyndu aftur.',
    revoked: 'Ekki er hægt að bjóða þessu netfangi. Hafðu samband við Litljóma.',
    cancelFailed: 'Ekki tókst að afturkalla boðið. Reyndu aftur.',
    loadFailed: 'Ekki tókst að sækja ritstjórana. Reyndu aftur.',
  },
  invitation: {
    title: 'Boð í vefstjórn', // the invitation email's own small label
    text: 'Þér hefur verið boðið að gerast ritstjóri vefsins {site}.',
    accept: 'Samþykkja boð',
    none: 'Engin gild boð bíða þín.',
  },
  // The landing page of the invitation, reset and email-change links (decision 41.1): only its
  // button uses the link.
  confirm: {
    title: 'Ljúka innskráningu',
    intro: 'Smelltu á hnappinn til að skrá þig inn í Litljómi vefstjórn.',
    submit: 'Halda áfram',
    signedIn: 'Þú hefur þegar skráð þig inn',
    // M3-14: the question asked before a link replaces the visitor's session.
    signedInDetail: 'Áður en skipt er um aðgang sérðu hvaða aðgangi hlekkurinn tilheyrir.',
    replaceTitle: 'Skipta um aðgang?',
    replaceAccount: 'Þessi hlekkur skráir inn sem',
    replaceDetail: 'Ef þú skiptir skráist þú út af aðganginum sem er innskráður núna.',
    replace: 'Skipta um aðgang',
    keep: 'Hætta við',
    emailChangeTitle: 'Staðfestu breytingu á netfangi',
    emailChangeIntro: 'Smelltu á hnappinn til að staðfesta breytinguna. Hún tekur gildi þegar bæði gamla og nýja netfangið hafa staðfest hana.',
  },
  tenants: {
    title: 'Vefirnir þínir',
    none: 'Þú hefur ekki aðgang að neinum vef.',
  },
  tenant: {
    inactive: 'Vefur óvirkur',
    inactiveBody: 'Ekki er hægt að breyta efni þessa vefs eins og er.',
    contentTypes: 'Efnisflokkar',
    navigation: 'Efni vefsins',
    // The start page's greeting by the hour in Reykjavík (editor/home/HomeView.tsx `greeting`), without
    // and with the account's given name, `{name}` (Einar, 2026-12-15 and 2026-12-20).
    greeting: {
      day: 'Góðan daginn.',
      evening: 'Gott kvöld.',
      night: 'Gaman að sjá þig.',
    },
    greetingNamed: {
      day: 'Góðan daginn, {name}.',
      evening: 'Gott kvöld, {name}.',
      night: 'Gaman að sjá þig, {name}.',
    },
    // The tenant's start page, in its browser title, and its item in the sidebar.
    home: 'Yfirlit',
  },
  // The tenant home's overview. `{n}` and `{d}` are numbers; which of the two words applies is
  // decided in editor/overview.ts (singular when n ends in 1 but not in 11).
  overview: {
    viewSite: 'Skoða vef',
    lastPublished: 'Síðast birt',
    upToDate: 'Engar breytingar bíða birtingar.',
    nothingPublished: 'Ekkert hefur verið birt enn.',
    nothingOnSite: 'Ekkert er á vefnum eins og er.',
    today: 'í dag',
    yesterday: 'í gær',
    waitingOne: '{n} breyting bíður birtingar.',
    waitingMany: '{n} breytingar bíða birtingar.',
    // Phase C WS3 copy batch, approved by Einar on 2026-12-14: the start page's D1. „Sýna allar“ opens every waiting entry;
    // the nudge beside the content types appears only when images lack alt text.
    showAll: 'Sýna allar',
    // Phase V, increment 1 (OB-02), approved by Einar 2026-12-29: the way back from the full waiting list.
    showFewer: 'Sýna færri',
  },
  // The start page of I.2 (Einar, 2026-12-18; copy approved in the batch, decision 102). `{n}`, `{d}`
  // are numbers (singular when n ends in 1 but not in 11, editor/overview.ts); `{title}` an entry's.
  // Universal search (Einar, 2026-12-18; copy approved in the batch, decision 102).
  search: {
    open: 'Leita',
    title: 'Leita',
    results: 'Niðurstöður',
    places: 'Fara á',
    entries: 'Færslur',
    // The types a new entry can be made of, by the module's own words (Einar, 2026-12-18; decision 103).
    creates: 'Búa til',
    loading: 'Leita…',
    failed: 'Leitin tókst ekki. Reyndu aftur.',
    // Phase V, increment 5 (NV-03, NV-04), approved by Einar 2026-12-29, down to `words`: the search finds texts,
    // files and an open entry's actions. {q}: what was typed; {action}: the action's own words. `openFirst`
    // is said where no entry is open, `notNow` where the open one doesn't have the action now.
    label: 'Leita að færslum, skrám og aðgerðum',
    placeholder: 'Færslur, skrár, aðgerðir…',
    minChars: 'Sláðu inn minnst tvo stafi til að leita.',
    none: 'Ekkert fannst fyrir „{q}“. Leitað var í titlum og texta færslna og í heiti, alt-texta, myndatexta og ljósmyndara skráa.',
    more: 'Fleiri færslur passa við leitina. Skrifaðu meira til að þrengja hana.',
    recent: 'Þú breyttir síðast',
    files: 'Skrár',
    moreFiles: 'Sjá fleiri skrár',
    actions: 'Aðgerðir í þessari færslu',
    openFirst: '„{action}“ er gert í færslunni sjálfri. Finndu færsluna og opnaðu hana fyrst.',
    notNow: '„{action}“ á ekki við um þessa færslu núna.',
    linkNotCopied: 'Ekki tókst að afrita slóðina.',
    // Never shown: other words an action is found by, besides the words on its own button,
    // with commas between them (editor/entry-actions.ts).
    words: {
      publish: 'birta, gefa út, setja á vef',
      unpublish: 'fela, taka niður, taka af vef, afbirta, loka',
      openSite: 'opna á vef',
      preview: 'forskoða, skoða',
      copyLink: 'afrita slóð, tengill, deila',
      // Phase V, increment 6 (approved by Einar 2026-12-29), WR-10.
      copyEntry: 'afrita, tvöfalda, eintak',
      history: 'saga, fyrri útgáfur, endurheimta',
      trash: 'eyða, henda, fjarlægja',
    },
  },
  // Phase V, release 1 (decision 117): notes, who has an entry open, what changed since a visit, and „Allt er
  // rétt“. Approved by Einar 2026-12-30 with the built screens.
  people: {
    present: { one: '{name} er með þessa færslu opna', two: '{names} eru með þessa færslu opna' },
    and: '{a} og {b}',
    // „Birkir breytti síðast í gær kl. 16:20“, only where the reader wasn't the last to save.
    lastSaved: '{name} breytti síðast {when}',
    notes: {
      title: 'Minnispunktar',
      add: 'Nýr',
      addNamed: 'Nýr minnispunktur',
      // The field itself is the button's description, not part of its name.
      addToField: 'Skrifa minnispunkt við reitinn',
      hasNote: 'Minnispunktur við reitinn',
      edit: 'Breyta minnispunkti',
      menu: 'Fleiri aðgerðir á minnispunkti',
      change: 'Breyta',
      remove: 'Fjarlægja',
      text: 'Minnispunktur',
      remindOn: 'Minna á þetta',
      optional: '(má sleppa)',
      seenBy: 'Ritstjórar og Litljómi sjá minnispunkta. Þeir birtast aldrei á vefnum.',
      save: 'Vista',
      cancel: 'Hætta við',
      onFields: 'Við reiti:',
      goneField: 'Við reit sem er ekki lengur til',
      remind: 'Minnir á þetta {when}',
      added: 'Minnispunktur vistaður.',
      removed: 'Minnispunktur fjarlægður.',
      tooMany: 'Ekki er hægt að hafa fleiri en 100 minnispunkta við hverja færslu. Fjarlægðu einhvern sem á ekki lengur við.',
      gone: 'Þessi minnispunktur er ekki lengur til.',
      failed: 'Ekki tókst að vista minnispunktinn. Reyndu aftur.',
      removeFailed: 'Ekki tókst að fjarlægja minnispunktinn. Reyndu aftur.',
      signedOut: 'Innskráningin er útrunnin. Skráðu þig inn aftur í nýjum flipa og reyndu svo aftur hér.',
      notRead: 'Ekki tókst að sækja minnispunkta.',
      // After the last of the 200 due notes the start page lists. Approved by Einar with Release 1 (2026-12-30).
      more: 'Hér komast ekki allir minnispunktar fyrir. Fleiri birtast þegar þú fjarlægir minnispunkt eða færir dagsetningu hans.',
    },
    review: {
      confirmed: 'Síðast yfirfarið {when}',
      changed: 'Síðast breytt {when}',
      button: 'Allt er rétt',
      buttonFor: 'Allt er rétt: {type}',
      done: 'Skráð. Síðast yfirfarið í dag.',
      failed: 'Ekki tókst að skrá þetta. Reyndu aftur.',
      notRead: 'Ekki tókst að sækja hvenær efnið var síðast yfirfarið.',
      look: 'Skoða',
    },
    changes: {
      title: 'Breytingar frá síðustu heimsókn',
      notRead: 'Ekki tókst að sækja breytingar annarra.',
      // The mark in a list, for a pointer and a screen reader: „Birkir breytti í gær kl. 16:20“.
      mark: '{name} breytti {when}',
    },
    altsNotRead: 'Ekki tókst að telja myndir sem bíða alt-texta.',
    trashNotRead: 'Ekki tókst að lesa hvað eyðist á næstunni.',
    writeAlts: 'Skrá alt-texta',
    retry: 'Reyna aftur',
    alone: {
      text: 'Enginn annar hefur aðgang að vefstjórninni. Gott er að einhver geti hlaupið í skarðið.',
      invite: 'Bjóða ritstjóra',
      close: 'Loka ábendingu',
    },
  },
  home: {
    waiting: 'Bíður þín',
    // SI-02 (DRAFT): where nothing waits. `{what}` is the list of what was looked at, the last after `and`.
    quiet: {
      head: 'Ekkert bíður þín.',
      checked: 'Skoðað kl. {time}: {what}.',
      and: ' og ',
      drafts: 'óbirt uppköst',
      failed: 'birtingar sem mistókust',
      notes: 'minnispunktar sem komið er að',
      alts: 'myndir án alt-texta',
      review: 'efni sem þarf að yfirfara',
      links: 'tenglar (síðast athugaðir {day})',
      photos: 'aðsendar myndir',
    },
    waitingNote: 'Gestir sjá síðustu birtu útgáfuna þar til þú birtir.',
    neverPublished: 'aldrei birt',
    continue: 'Halda áfram',
    open: 'Opna',
    // One entry: its own day. Several: the window, and when the first goes (only the soonest is read).
    trashSoonOne: '{n} færsla eyðist varanlega {when}',
    trashSoonSeveralOne: '{n} færsla eyðist varanlega á næstu {days} dögum, sú fyrsta {when}',
    trashSoonSeveralMany: '{n} færslur eyðast varanlega á næstu {days} dögum, sú fyrsta {when}',
    inDaysOne: 'eftir {d} dag',
    inDaysMany: 'eftir {d} daga',
    today: 'í dag',
    activity: 'Virkni',
    noActivity: 'Ekkert hefur breyst síðustu 30 daga.',
    // „Þú birtir …“ and „Anna Jónsdóttir birti …“: the verb after „Þú“, and after a name.
    verbs: {
      published: { you: 'birtir', other: 'birti' },
      saved: { you: 'vistaðir', other: 'vistaði' },
      trashed: { you: 'settir í ruslakörfu', other: 'setti í ruslakörfu' },
      // Stage 7, approved by Einar 2026-12-28 (decision 111; canvas „VI.2“, board S72Texti3), down to
      // `olderAdded`: „Virkni“ as a diary.
      withdrawn: { you: 'tókst af vef', other: 'tók af vef' },
      details: { you: 'breyttir', other: 'breytti' },
      moved: { you: 'breyttir', other: 'breytti' },
      untrashed: { you: 'endurheimtir úr ruslakörfu', other: 'endurheimti úr ruslakörfu' },
    },
    // What follows „breytti“; `{file}` is the file's name.
    detailsOf: 'upplýsingum um {file}',
    detailsOfImagesOne: 'upplýsingum um {n} mynd',
    detailsOfImagesMany: 'upplýsingum um {n} myndir',
    detailsOfFilesOne: 'upplýsingum um {n} skrá',
    detailsOfFilesMany: 'upplýsingum um {n} skrár',
    orderOf: 'röð færslna',
    // Nobody is named: Litljómi's own acts but a publication or a withdrawal, and an import. The
    // line's bold part, then what was done to it.
    nobody: {
      details: { what: 'Upplýsingum um {file}', done: 'breytt' },
      detailsImagesOne: 'Upplýsingum um {n} mynd',
      detailsImagesMany: 'Upplýsingum um {n} myndir',
      detailsFilesOne: 'Upplýsingum um {n} skrá',
      detailsFilesMany: 'Upplýsingum um {n} skrár',
      moved: { what: 'Röð færslna', done: 'breytt' },
      trashed: 'Sett í ruslakörfu:',
      untrashed: 'Endurheimt úr ruslakörfu:',
    },
    groupOne: '{n} færslu',
    groupMany: '{n} færslur',
    groupMore: '{titles} og {n} til',
    timesOne: '{n} sinni',
    timesMany: '{n} sinnum',
    inLibrary: 'Í myndasafninu',
    detailFields: { caption: 'Myndatexti', credit: 'höfundur', default_alt: 'alt-texti', focal: 'þungamiðja' },
    unpublished: 'óbirt',
    onTheWay: 'á leiðinni',
    notConfirmed: 'ekki staðfest á vef',
    showMore: 'Sýna {n} til viðbótar',
    older: 'Sýna eldri',
    olderLoading: 'Sæki eldri virkni…',
    failed: 'Ekki tókst að sækja virknina.',
    olderFailed: 'Ekki tókst að sækja eldri virkni.',
    olderRetry: 'Reyna aftur',
    olderNone: 'Ekkert eldra er skráð.',
    olderAddedOne: '{n} lína bættist við',
    olderAddedMany: '{n} línur bættust við',
    you: 'Þú',
    litljomi: 'Litljómi',
    otherEditor: 'Annar ritstjóri',
    // A save no editor's session wrote (an import): nobody is named.
    savedByNobody: 'Breytingar vistaðar á',
    editors: 'Ritstjórar',
    youSuffix: '(þú)',
    invitesOne: '{n} boð bíður svars',
    invitesMany: '{n} boð bíða svars',
    account: 'Aðgangur',
    analytics: 'Umferð á vefnum',
    analyticsRange: 'Síðustu 30 dagar',
    thisPeriod: 'Þessir 30 dagar',
    previousPeriod: '30 dagar á undan',
    // `{figure}` is „Gestir“ or „Síðuflettingar“, the figure the chart draws.
    chartSummary: '{figure} á dag síðustu 30 daga, með 30 dögunum á undan til samanburðar',
    chooseFigure: 'Sýna á grafinu',
    top: 'Mest skoðað',
    topUnit: 'gestir',
    featured: 'Vinsæl færsla',
    frontPage: 'Forsíða vefsins',
    noPages: 'Engar síður skoðaðar á tímabilinu.',
    openAnalytics: 'Tölfræði',
    analyticsFailed: 'Tölurnar nást ekki í augnablikinu. Annað á síðunni virkar eins og áður.',
    analyticsLoading: 'Sæki tölur…',
    helpLine: 'Vantar þig aðstoð?',
    helpLink: 'Hafa samband við Litljóma',
  },
  // The weekly link check (ST-03; switch `link_check`). DRAFT, for Einar's approval, down to `checked`. The counts are
  // said on the start page, the rest on their own page. {day}: „3. janúar“; {when}: „í gær“, „fyrir 4 dögum“.
  links: {
    title: 'Tenglar',
    lede: 'Einu sinni í viku er athugað hvort tenglar í birtu efni virki.',
    empty: 'Engir bilaðir tenglar hafa fundist.',
    brokenCount: { one: '{n} tengill virkar ekki', many: '{n} tenglar virka ekki' },
    repairedCount: { one: '{n} tengill er kominn í lag', many: '{n} tenglar eru komnir í lag' },
    notRead: 'Ekki tókst að sækja stöðu tengla.',
    // Puts the start page's line away until the next weekly check, or until there is something new to say.
    putAway: 'Fela í viku',
    broken: { title: 'Virka ekki', about: 'Það sem tengillinn vísar á finnst ekki lengur. Leiðréttu hann eða fjarlægðu í færslunni og birtu hana. Þá fer hann af listanum innan fárra mínútna.' },
    repaired: { title: 'Komnir í lag', about: 'Þessir tenglar virka aftur. Þeir standa hér í viku.' },
    uncertain: { title: 'Óvíst', about: 'Ekki fékkst skýrt svar og tengillinn getur vel virkað hjá gestum. Opnaðu hann til að athuga það.' },
    inOne: 'Í færslunni',
    inMany: 'Í færslunum',
    since: 'Hefur ekki virkað síðan {day}',
    videoSince: 'Myndbandið hefur ekki fundist síðan {day}',
    worksSince: 'Komst í lag {day}',
    checked: 'Athugað {when}',
  },
  // A single page edited above the list it introduces (approved by Einar on 2026-12-16).
  intro: {
    none: 'Enginn inngangur enn.',
    start: 'Skrifa inngang',
    open: 'Opna',
  },
  singleton: {
    opening: 'Opna…',
    openFailed: 'Ekki tókst að opna færsluna. Reyndu aftur.',
  },
  entries: {
    new: 'Ný færsla',
    // Phase V, increment 6 (approved by Einar 2026-12-29), WR-12: under the title of a new entry, which
    // isn't made before something is written in it.
    notMade: 'Færslan verður til þegar þú byrjar að skrifa.',
    empty: 'Engar færslur ennþá.',
    untitled: 'Án titils',
    title: 'Titill',
    status: 'Staða',
    updated: 'Breytt',
    back: 'Til baka í lista',
    backHome: 'Til baka í efnisflokka',
    // A row's quiet action (RowActions): copies the entry's address on the site. Einar, 2026-11-16 (the Motion Lab's wording).
    copyLink: 'Afrita slóð',
    linkCopied: 'Slóð afrituð',
    // Phase V, increment 6 (approved by Einar 2026-12-29), WR-10: in „Meira“ and ⌘K. `copying` and
    // `copyFailed` are said under the bar.
    copy: 'Afrita færslu',
    copying: 'Bý til afrit…',
    copyFailed: 'Ekki tókst að afrita færsluna. Reyndu aftur.',
    // Phase C copy batch (DRAFT until Einar approves it): the entry's bar.
    bar: {
      history: 'Birting og fyrri útgáfur',
      more: 'Meira',
    },
    statuses: {
      draft: 'Uppkast',
      published: 'Birt',
      changed: 'Óbirtar breytingar',
      // H2 (DRAFT): an entry in the trash. Lists leave such entries out; its own page says so.
      archived: 'Í ruslakörfu',
    },
    // M2-10: the list's title search and status filter.
    filter: {
      label: 'Leit og sía',
      search: 'Leita í titlum',
      status: 'Staða',
      // H2 (DRAFT): every entry; the trash keeps the deleted ones.
      all: 'Allar',
      // Published once and then taken off the site; the same words as the publication badge.
      unpublished: 'Tekið af vef',
      clear: 'Hreinsa síu',
      none: 'Engar færslur passa við leitina.',
    },
    // The list's summary line under its heading (Einar, 2026-12-13): how many entries the list holds
    // under the search and status in force, and how many it shows when there are more („Sýna fleiri“).
    summary: {
      one: '{n} færsla',
      many: '{n} færslur',
      cappedOne: 'Sýni {shown} af {total} færslu',
      cappedMany: 'Sýni {shown} af {total} færslum',
    },
    // After the summary, when there are any (Einar, 2026-12-18): „59 færslur · 1 með óbirtum breytingum · 1 uppkast“.
    waiting: '{n} með óbirtum breytingum',
    draftOne: '{n} uppkast',
    draftMany: '{n} uppköst',
    // Phase V, increment 5 (NV-02, NV-05), approved by Einar 2026-12-29: the order an editor puts a list in. The menu
    // stands where the column headings don't; {label} is a column's own name („Titill, A–Ö“). `notSiteOrder` and
    // `siteOrder` are for a hand-ordered list shown in another order. `capped`: the list shows its last row.
    sort: {
      label: 'Raða eftir',
      asc: '{label}, A–Ö',
      desc: '{label}, Ö–A',
      newest: '{label}, nýjast fyrst',
      oldest: '{label}, elst fyrst',
      drafts: 'Staða, uppköst fyrst',
      live: 'Staða, birtar fyrst',
      notSiteOrder: 'Listinn er ekki í sömu röð og á vefnum.',
      siteOrder: 'Sýna röðina á vefnum',
    },
    capped: 'Aðeins fyrstu {n} færslurnar eru sýndar. Leitaðu til að finna aðrar.',
    // Phase V, increment 5 (ST-06), approved by Einar 2026-12-29: the card under an entry's form with the entries
    // that refer to it. It says which version refers, never that the site shows it. `askOne` and `askMany` are
    // the line „Taka af vef“ and „Eyða færslu“ add to their questions.
    uses: {
      title: 'Færslur sem vísa hingað',
      published: 'Í birtri útgáfu',
      draft: 'Í uppkasti',
      all: 'Sýna allar ({n})',
      failed: 'Ekki tókst að athuga hvaða færslur vísa hingað.',
      askOne: '{n} færsla vísar í þessa.',
      askMany: '{n} færslur vísa í þessa.',
    },
    // The switch between a list's views, for a screen reader (the same approval); the views' own names are the library's.
    views: 'Útlit lista',
    // A12: the list of a manually ordered type, in the order the site shows it. DRAFT, for Einar's batch.
    order: {
      column: 'Röð',
      help: 'Færslurnar birtast á vefnum í þessari röð. Dragðu færslu á nýjan stað eða notaðu örvarnar. Ný röð birtist á vefnum innan fárra mínútna.',
      filtered: 'Aðeins færslur sem passa við leitina eru sýndar. Hinar halda sínum stað.',
      handle: 'Færa „{title}“: dragðu, eða notaðu örvalyklana upp og niður',
      moveUp: 'Færa „{title}“ upp',
      moveDown: 'Færa „{title}“ niður',
      // A card's two buttons, where its neighbours stand beside it (Einar, 2026-12-18; decision 103).
      moveForward: 'Færa „{title}“ framar',
      moveBack: 'Færa „{title}“ aftar',
      saving: 'Vistar röðina…',
      moved: '„{title}“ er nú í sæti {n} af {total}.',
      failed: 'Ekki tókst að færa færsluna. Röðin er óbreytt. Reyndu aftur.',
      // Stage 6, approved by Einar 2026-12-28: the move's line once the new order is on the site, or not seen
      // there five minutes after the move. While it is on its way the line adds `library.publication.onTheWay`.
      arrived: 'Nýja röðin er komin á vefinn.',
      notSeen: 'Nýja röðin hefur ekki enn sést á vefnum. Kerfið reynir aftur.',
      // FOR EINAR'S APPROVAL (stage 6 fixes): `notSeen` without its last clause, for an order whose proof ran
      // out, where nothing tries again and „Kerfið reynir aftur.“ would not be true.
      notSeenFinal: 'Nýja röðin hefur ekki enn sést á vefnum.',
      // Phase V, increment 1 (NV-01), approved by Einar 2026-12-29: „Færa efst“ and „Færa í sæti…“. `more` names
      // the menu on a row or card; `toFront` is `toTop` on cards, whose buttons say „framar“ and „aftar“.
      // The dialog: its heading, the field with the line under it, what a wrong number answers, its button.
      more: 'Fleiri leiðir til að færa „{title}“',
      toTop: 'Færa efst',
      toFront: 'Færa fremst',
      toPlace: 'Færa í sæti…',
      placeTitle: 'Færa í sæti',
      placeLabel: 'Sæti',
      placeHelp: 'Tala frá 1 til {total}. Færslan er nú í sæti {n}.',
      placeInvalid: 'Sláðu inn tölu frá 1 til {total}.',
      placeSame: 'Færslan er þegar í sæti {n}.',
      placeMove: 'Færa',
      placeMoving: 'Færi…',
    },
  },
  editor: {
    saving: 'Vistar…',
    saved: 'Vistað',
    notSaved: 'Ekki vistað',
    conflict: 'Annar notandi breytti færslunni',
    conflictBody: 'Breytingarnar þínar eru enn á skjánum en hafa ekki verið vistaðar. Berðu saman útgáfurnar og veldu hvora þú vilt halda.',
    reload: 'Hlaða aftur',
    // Conflict resolution (spec §5.5, M2-11).
    resolve: {
      loading: 'Sæki nýju útgáfuna…',
      loadError: 'Ekki tókst að sækja nýju útgáfuna. Breytingarnar þínar eru enn á skjánum.',
      changed: 'Reitir sem eru ólíkir',
      same: 'Allir reitir eru eins í báðum útgáfum.',
      theirs: 'Nýja útgáfan',
      mine: 'Þín útgáfa',
      reloadTheirs: 'Hlaða nýju útgáfunni',
      reloadTheirsHint: 'Breytingarnar þínar hverfa og nýja útgáfan birtist í forminu.',
      keepMine: 'Halda minni útgáfu',
      // Phase V, increment 6 (approved by Einar 2026-12-29), WR-16: the second sentence.
      keepMineHint: 'Þín útgáfa er vistuð ofan á nýju útgáfuna og kemur í stað hennar í reitunum sem eru ólíkir. Hin útgáfan er áfram til undir „Fyrri útgáfur“ í sjö daga.',
      empty: '(tómt)',
      yes: 'Já',
      no: 'Nei',
      image: 'Mynd',
      entry: 'Færsla',
      video: 'Myndband',
    },
    signedOut: 'Innskráningin er útrunnin',
    signedOutBody: 'Breytingarnar þínar eru geymdar í þessum flipa. Skráðu þig inn aftur í nýjum flipa; þær vistast sjálfkrafa þegar þú kemur aftur hingað.',
    signIn: 'Skrá inn',
    restoredCopy: 'Óvistaðar breytingar sóttar',
    restoredCopyBody: 'Þessi flipi geymdi breytingar sem höfðu ekki verið vistaðar og þær eru nú komnar í formið. Þær vistast ekki fyrr en þú velur að vista þær.',
    restoredCopySave: 'Vista breytingarnar',
    restoredCopyDiscard: 'Henda þeim og opna vistuðu útgáfuna',
    retry: 'Reyna aftur',
    error: 'Ekki tókst að vista. Breytingarnar þínar eru enn á skjánum.',
    // Phase V, increment 6 (approved by Einar 2026-12-29): the type of the entry was changed by an
    // update while the form was open, so what is on the screen can't be saved from it (`outdated`).
    outdatedForm: {
      title: 'Formið er af eldri gerð',
      body: 'Vefstjórnin var uppfærð á meðan síðan var opin og ekki er hægt að vista héðan. Síðustu breytingarnar þínar eru enn á skjánum. Afritaðu það sem þú vilt halda og hladdu síðan síðunni aftur.',
    },
    // Release 3 of Phase V: somebody has set a time for the draft to be published since this form was opened (`locked`).
    lockedForm: {
      title: 'Færslan er læst',
      body: 'Búið er að velja tíma til að birta færsluna og ekki er hægt að breyta henni þangað til. Síðustu breytingarnar þínar eru enn á skjánum en vistuðust ekki. Afritaðu það sem þú vilt halda og hladdu síðan síðunni aftur.',
    },
    // The same batch (approved; the card's title as Einar worded it on 2026-12-29, the same for one and for many,
    // since „atriði“ is both), WR-10: a copied entry's own page. The card over the form names what is left to
    // look over; the note stands under each field, with its button. {field}: the field's name, for a screen reader.
    copied: {
      title: '{n} atriði til yfirferðar',
      body: 'Þessi færsla er afrit. Breyttu því sem á ekki lengur við og staðfestu hitt.',
      note: 'Kom með úr afritinu. Á þetta enn við?',
      noteText: 'Textinn kom með úr afritinu. Lestu hann yfir: nöfn, verð og dagsetningar geta leynst í honum.',
      confirm: 'Á enn við',
      confirmed: 'Staðfest: {field}',
      failed: 'Ekki tókst að staðfesta. Reyndu aftur.',
    },
    // The same batch (approved), WR-13: said once, at the next visit after a page was closed with something
    // unsaved: that it did not land, or, where that isn't known, that it isn't (editor/left-unsaved.ts).
    leftUnsaved: 'Síðustu breytingarnar þínar hér náðu ekki að vistast þegar þú lokaðir síðunni {when}.',
    leftUnsavedUnsure: 'Óvíst er hvort síðustu breytingarnar þínar hér náðu að vistast þegar þú lokaðir síðunni {when}. Farðu yfir færsluna.',
    unsupportedField: 'Þennan reit er ekki hægt að breyta hér ennþá. Gildi hans helst óbreytt.',
    entryLink: 'Tengill á aðra færslu. Honum er ekki breytt hér og hann helst óbreyttur.',
    // Approved by Einar, 2026-12-15: the link field and the rich-text link input share both. No client's
    // address as an example: every tenant reads them.
    invalidUrl: 'Ógild slóð. Notaðu fulla vefslóð (https://…), netfang (mailto:…) eða slóð á vefnum sjálfum sem byrjar á /. Ekki vistað.',
    // Shortened in Phase II, to the brevity of Upplýsingar's lines; approved by Einar on 2026-12-18.
    linkHelp: 'Vefslóð (https://…) eða slóð á vefnum sem byrjar á /.',
    // M2-07: a stored value of the wrong type (written outside this form) is shown, never silently replaced.
    invalidStored: 'Vistaða gildið passar ekki við þennan reit. Veldu eða sláðu inn nýtt gildi.',
    // M2-07: the scalar kinds' inputs. `{min}`, `{max}`, `{value}` and `{zone}` are filled in by the field.
    number: {
      integer: 'Heil tala',
      decimal: 'Tala, aukastafir á eftir kommu',
      range: 'frá {min} til {max}',
      atLeast: 'minnst {min}',
      atMost: 'mest {max}',
      invalid: 'Ógild tala. Ekki vistað.',
    },
    boolean: {
      yes: 'Já',
      no: 'Nei',
    },
    select: {
      placeholder: 'Veldu…',
      unknown: 'Gildið „{value}“ er ekki lengur í boði. Veldu annað.',
    },
    // Phase V, increment 1 (approved by Einar 2026-12-29), WR-07: a date and time is typed and
    // shown on the site's clock, Reykjavík's, wherever the editor's computer is.
    datetime: {
      help: 'Íslenskur tími, hvar sem þú ert.',
    },
    // The same batch, WR-08: beside a date, its weekday and how far away it is (editor/form/date-distance.ts).
    // „eftir“ takes the accusative and „fyrir“ the dative; 1, 21, 31 … take `one`, every other number
    // `many`. „um“ stands where the count is rounded.
    date: {
      line: '{weekday}, {distance}',
      today: 'í dag',
      tomorrow: 'á morgun',
      yesterday: 'í gær',
      ahead: 'eftir {amount}',
      ago: 'fyrir {amount}',
      aheadAbout: 'eftir um {amount}',
      agoAbout: 'fyrir um {amount}',
      // In lower case, inside a line; `analytics.weekdays` heads a tooltip with a capital.
      weekdays: {
        sun: 'sunnudagur',
        mon: 'mánudagur',
        tue: 'þriðjudagur',
        wed: 'miðvikudagur',
        thu: 'fimmtudagur',
        fri: 'föstudagur',
        sat: 'laugardagur',
      },
      units: {
        day: { accusative: { one: 'dag', many: 'daga' }, dative: { one: 'degi', many: 'dögum' } },
        week: { accusative: { one: 'viku', many: 'vikur' }, dative: { one: 'viku', many: 'vikum' } },
        month: { accusative: { one: 'mánuð', many: 'mánuði' }, dative: { one: 'mánuði', many: 'mánuðum' } },
        year: { accusative: { one: 'ár', many: 'ár' }, dative: { one: 'ári', many: 'árum' } },
      },
    },
    // The same batch (approved), WR-14: „?“ in an entry opens the list of keys (editor/form/FormKeys.tsx). The
    // rich text's rows use `richText`'s own words. `space` is the space bar's name on its key.
    keys: {
      title: 'Flýtilyklar',
      general: 'Almennt',
      search: 'Leita',
      listSearch: 'Leita í lista',
      save: 'Vista strax',
      show: 'Sýna flýtilykla',
      text: 'Í texta',
      // Phase V, increment 2 (approved by Einar 2026-12-29, WR-01): ⌘K in a text, which is the search's everywhere else.
      link: 'Tengill, með orð valin eða bendilinn í tengli',
      // Decision 122.4 (DRAFT): in a form with a text that takes tables.
      tableCell: 'Næsti reitur í töflu, eða sá fyrri',
      tableRow: 'Næsta lína í töflu, eða út úr henni',
      undo: 'Afturkalla',
      redo: 'Endurgera',
      typed: 'Í texta, slegið inn í byrjun línu',
      space: 'bil',
      lists: 'Í listum',
      moveItem: 'Færa atriði, á handfanginu',
      moveLine: 'Færa línu',
    },
    // M2-15: the list input. `{label}`, `{n}`, `{total}`, `{min}` and `{max}` are filled in by the field.
    list: {
      item: '{label} {n}',
      add: 'Bæta við',
      remove: 'Fjarlægja {item}',
      moveUp: 'Færa {item} upp',
      moveDown: 'Færa {item} niður',
      handle: 'Færa {item}: dragðu, eða notaðu örvalyklana upp og niður',
      moved: '{item} er nú í sæti {n} af {total}.',
      removed: '{item} var fjarlægt.',
      empty: 'Engin atriði enn.',
      range: 'Minnst {min} og mest {max} atriði.',
      atLeast: 'Minnst {min} atriði.',
      atMost: 'Mest {max} atriði.',
      // Media library L6, DRAFT: a list of images takes several files from the library at once.
      noRoom: 'Aðeins var pláss fyrir {n} í viðbót. Hinum var sleppt.',
      // Phase C copy batch: a list's items open and close.
      openAll: 'Opna alla',
      closeAll: 'Loka öllum',
      openItem: 'Opna {item}',
      closeItem: 'Loka {item}',
      // The editorial workspace's copy batch (approved by Einar, 2026-12-16): every list's count and its way back, and the lists with a view of their own.
      count: '{n} af {max}',
      gone: 'Fjarlægt: {item}.',
      undo: 'Afturkalla',
      undone: 'Afturkallað.',
      grip: 'Færa {item}: dragðu, eða notaðu örvalyklana',
      forward: 'Færa framar',
      back: 'Færa aftar',
      first: 'Færa fremst',
      more: 'Fleiri aðgerðir: {item}',
    },
    // The same batch: a list of images as a gallery, and the panel that edits one.
    gallery: {
      add: 'Bæta við mynd',
      altMissing: '{n} án alt-texta',
      previous: 'Fyrri mynd',
      next: 'Næsta mynd',
      crops: 'Svona sker vefurinn myndina',
      cropsAbout: 'Um skurðinn', // Phase II.1: its (i)'s name for a screen reader
      cropsVary: 'Skurðurinn fer eftir stærð skjásins; þetta eru dæmi.',
      // The focal point belongs to the file. `focalShared` while the tenant's automatic releases are off (switch
      // `shared_releases`): it reaches the site with the next publish of anything. `focalSharedSoon` once they are
      // on (stage 4b, docs/plans/publishing-architecture.md); approved with the activation (decision 109).
      focalShared: 'Þungamiðjan fylgir myndinni hvar sem hún er notuð og birtist á vefnum næst þegar eitthvað er birt.',
      focalSharedSoon: 'Þungamiðjan fylgir myndinni hvar sem hún er notuð og birtist á vefnum innan fárra mínútna.',
      edit: 'Breyta',
    },
    // The way around a long entry's sections, beside its form (Einar, 2026-12-18; decision 103).
    sections: 'Kaflar',
    // The same batch: the tabs of a workspace (several single pages edited side by side).
    workspace: {
      // Beside a tab whose page has changes that are not on the site.
      unpublished: 'Óbirt',
      // Beside a tab whose page has changes this browser tab still holds: the save did not go through.
      unsaved: 'Óvistað',
      // After a page is confirmed on the site: the module's forms of the other pages' names follow, joined
      // by `and`, each after `in` unless the module gives that page words of its own („á síðunni“).
      othersWait: 'Óbirtar breytingar eru enn',
      in: 'í',
      and: 'og',
      // Under a workspace's heading (Einar, 2026-12-18; decision 103).
      each: 'Hver síða er birt fyrir sig.',
    },
    // The same batch: a list of references as cards. A module may give its own words (`words`).
    cards: {
      words: {
        choose: 'Velja færslu',
        replace: 'Skipta um færslu',
        remove: 'Fjarlægja',
        search: 'Leita',
        none: 'Engin færsla passar við leitina.',
      },
      unpublished: 'Óbirt',
      taken: 'Þegar valið',
      missing: 'Færslan finnst ekki',
      missingHelp: 'Henni hefur verið eytt. Veldu aðra eða fjarlægðu hana.',
      allFacets: 'Allir flokkar',
      facet: 'Flokkur',
      chosen: '{n} af {max} valin',
    },
    outdated: {
      locked: 'Búið er að velja tíma til að birta færsluna. Hún getur ekki birst fyrr en uppkastið hefur verið uppfært. Hættu við birtinguna, uppfærðu uppkastið og veldu síðan tíma aftur.',
      lockedLeaves: 'Ef líka var valinn tími til að taka færsluna af vef er hætt við það um leið.',
      cancelAndUpdate: 'Hætta við birtingu og uppfæra',
      title: 'Uppkastið er á eldri útgáfu efnisflokksins',
      body: 'Efnisflokki þessarar færslu hefur verið breytt síðan uppkastið var vistað. Uppfærðu uppkastið til að geta breytt því og birt það. Efnið er fært á nýja sniðið; það sem er nú birt á vefnum breytist ekki.',
      update: 'Uppfæra uppkast',
      updating: 'Uppfærir…',
      failed: 'Ekki tókst að uppfæra uppkastið. Reyndu aftur.',
      cannotUpdate: 'Ekki er hægt að uppfæra þetta uppkast sjálfkrafa. Hafðu samband við kerfisstjóra.',
    },
    // Revision history and restore (spec §5.5, M2-16).
    // Stage 7, approved by Einar 2026-12-28 (decision 111; canvas „VI.2“, boards S72Texti1 and S72Texti2):
    // the versions, and the comparison a restore starts from. `{when}` is `at` of the publishing
    // controls. A number that ends in 1, but not in 11, takes the singular (`isSingular`).
    history: {
      title: 'Fyrri útgáfur',
      empty: 'Færslan hefur ekki verið birt.',
      // The line that says what a version changed: three fields at most, then how many more.
      first: 'Fyrsta birting',
      changed: 'Breytt:',
      changedMore: '{fields} og {n} til',
      schemaChanged: 'Efni breytt',
      restoredFrom: 'Endurheimt frá {when}',
      backUnchanged: 'Sett aftur á vefinn · efnið óbreytt',
      backChanged: 'Sett aftur á vefinn · breytt: {fields}',
      withdrawn: 'Tekið af vef',
      // Who published (decision 95), and who withdrew: the name alone.
      byMe: 'Þú',
      byLitljomi: 'Litljómi',
      byOther: 'Annar ritstjóri',
      publishedByMe: 'Þú birtir',
      publishedBy: '{name} birti',
      // Identical publications folded into the version they repeat.
      repeatedToday: 'Birt aftur óbreytt kl. {time}',
      repeatedOther: 'Birt aftur óbreytt {when}',
      repeatedOne: 'Birt aftur óbreytt {n} sinni, síðast {when}',
      repeatedMany: 'Birt aftur óbreytt {n} sinnum, síðast {when}',
      // The newest version's state on the site; its marks are `publish.controls`'.
      current: 'Á vefnum núna',
      notChecked: 'Birt, ekki staðfest á vef',
      notOnSite: 'Ekki á vefnum núna',
      lastConfirmed: 'Síðast staðfest á vefnum {when}',
      // Phase V, increment 6 (approved by Einar 2026-12-29), TM-09: when a version was on the site, only
      // where the evidence is recorded (`onSiteLines`).
      onSiteFrom: 'Á vefnum frá {from}',
      onSiteFromTo: 'Á vefnum frá {from} til {to}',
      retryingDetail: 'Vefurinn hefur ekki staðfest hana.',
      uncertainDetail: 'Óvíst er hvor útgáfan sést á vefnum.',
      withdrawalDetail: 'Færslan gæti enn sést á vefnum.',
      open: 'Opna útgáfuna frá {when}',
      older: 'Sýna eldri',
      // The comparison.
      versionOf: 'Útgáfan frá {when}',
      inThis: 'Í þessari útgáfu',
      onSite: 'Á vefnum núna',
      inNewest: 'Í nýjustu útgáfu, ekki staðfest á vef',
      inDraft: 'Í uppkastinu núna',
      sameInBoth: 'Eins í báðum: {fields}.',
      againstSite: 'Miðað við vefinn núna',
      wholeText: 'Sýna allan textann',
      imagesOne: '{n} mynd í þessari útgáfu, {m} á vefnum núna.',
      imagesMany: '{n} myndir í þessari útgáfu, {m} á vefnum núna.',
      imagesMarked: 'Þær sem eru ekki á vefnum eru merktar.',
      imagesReordered: 'Sömu myndir í annarri röð.',
      linksDiffer: 'Tenglar eru ólíkir.',
      formatDiffers: 'Snið textans er ólíkt.',
      loading: 'Sæki útgáfuna…',
      loadFailed: 'Ekki tókst að sækja útgáfuna.',
      // What a restore takes from the draft.
      lost: 'Hverfur úr uppkastinu',
      // Phase V, increment 6 (approved by Einar 2026-12-29), WR-16: the second sentence.
      lostDetail: 'Þessar óbirtu breytingar hverfa úr uppkastinu. Uppkastið eins og það er núna geymist í sjö daga undir „Fyrri útgáfur“.',
      lastSaved: '{name} vistaði síðast, {when}.',
      addedOne: '{n} mynd bættist við',
      addedMany: '{n} myndir bættust við',
      removedOne: '{n} mynd fór út',
      removedMany: '{n} myndir fóru út',
      orderChanged: 'Röðin breyttist',
      linksChanged: 'Tenglar breyttust',
      formatChanged: 'Snið textans breyttist',
      lostWarningOne: 'Óbirtar breytingar í {n} reit hverfa.',
      lostWarningMany: 'Óbirtar breytingar í {n} reitum hverfa.',
      restore: 'Endurheimta í uppkast',
      replace: 'Skipta uppkastinu út',
      siteUnchanged: 'Vefurinn breytist ekki fyrr en þú birtir.',
      restoring: 'Endurheimtir…',
      restored: 'Útgáfan frá {when} er komin í uppkastið. Birtu til að setja hana á vefinn.',
      // Phase V, increment 1 (approved by Einar 2026-12-29), OB-01: the same line when the restored
      // draft is what is published, so there is nothing to publish. It says nothing of the site: whether the
      // site has it is the publication status's to say (§7.4).
      restoredSame: 'Útgáfan frá {when} er komin í uppkastið. Uppkastið er nú eins og birta útgáfan og ekkert þarf að birta.',
      nothingToRestore: 'Uppkastið er eins og þessi útgáfa. Ekkert er að endurheimta.',
      sameAsDraft: 'Uppkastið er eins og þessi útgáfa.',
      // What the version refers to that is not there.
      trashedOne: '{n} mynd er í ruslakörfunni og eyðist {day}. Taktu hana þaðan áður en þú birtir.',
      trashedMany: '{n} myndir eru í ruslakörfunni og eyðast {day}. Taktu þær þaðan áður en þú birtir.',
      trashedManyFrom: '{n} myndir eru í ruslakörfunni og eyðast frá {day}. Taktu þær þaðan áður en þú birtir.',
      documentTrashedOne: '{n} skjal er í ruslakörfunni og eyðist {day}. Taktu það þaðan áður en þú birtir.',
      documentTrashedMany: '{n} skjöl eru í ruslakörfunni og eyðast {day}. Taktu þau þaðan áður en þú birtir.',
      documentTrashedManyFrom: '{n} skjöl eru í ruslakörfunni og eyðast frá {day}. Taktu þau þaðan áður en þú birtir.',
      entryTrashedOne: '{n} færsla er í ruslakörfunni og eyðist {day}. Taktu hana þaðan áður en þú birtir.',
      entryTrashedMany: '{n} færslur eru í ruslakörfunni og eyðast {day}. Taktu þær þaðan áður en þú birtir.',
      entryTrashedManyFrom: '{n} færslur eru í ruslakörfunni og eyðast frá {day}. Taktu þær þaðan áður en þú birtir.',
      openTrash: 'Opna ruslakörfu',
      goneOne: '{n} mynd er ekki lengur til og kemur ekki aftur. Sætið hennar verður autt í uppkastinu: fjarlægðu það eða veldu aðra mynd áður en þú birtir.',
      goneMany: '{n} myndir eru ekki lengur til og koma ekki aftur. Sætin þeirra verða auð í uppkastinu: fjarlægðu þau eða veldu aðrar myndir áður en þú birtir.',
      goneBoth: '{images} og {entries} eru ekki lengur til. Veldu aðrar áður en þú birtir.',
      goneBothImagesOne: '{n} mynd',
      goneBothImagesMany: '{n} myndir',
      entryGoneOne: '{n} færsla er ekki lengur til. Veldu aðra áður en þú birtir.',
      entryGoneMany: '{n} færslur eru ekki lengur til. Veldu aðrar áður en þú birtir.',
      documentGoneOne: '{n} skjal er ekki lengur til. Veldu annað eða fjarlægðu tengilinn áður en þú birtir.',
      documentGoneMany: '{n} skjöl eru ekki lengur til. Veldu önnur eða fjarlægðu tenglana áður en þú birtir.',
      imageGone: 'Myndin er ekki lengur til.',
      fileGone: 'Skjalið er ekki lengur til.',
      fileTrashed: 'Skjalið er í ruslakörfunni.',
      // Phase V, increment 3 (approved by Einar 2026-12-29), TM-13: one field of a version
      // put into the form, under each field that differs from the draft. `fetched` is the button once
      // pressed; `fetchedLine` stands beside the field in the form, before „Afturkalla“ (`list.undo`);
      // `fetchGone` in the button's place when the field refers to something that is deleted.
      fetchField: 'Sækja bara þennan reit',
      fetched: 'Sótt',
      fetchedLine: 'Sótt úr útgáfunni frá {when}.',
      fetchGone: 'Ekki er hægt að sækja þennan reit einan: hann vísar í mynd, skjal eða færslu sem er ekki lengur til.',
      entryGone: 'Færslan er ekki lengur til.',
      imageTrashedLabel: 'Mynd {n}, í ruslakörfu',
      imageGoneLabel: 'Mynd {n}, ekki lengur til',
      olderSchema: 'Útgáfan er á eldra sniði. Reitir sem eru ekki lengur til koma ekki með.',
      cannot: 'Útgáfan er á eldra sniði sem ekki er hægt að bera saman eða endurheimta hér. Hafðu samband við kerfisstjóra ef þú þarft á efninu að halda.',
      // What a restore waits for, and how one ends.
      saving: 'Vistar breytingarnar þínar…',
      savingDetail: 'Samanburðurinn uppfærist þegar þær hafa vistast.',
      publishing: 'Hægt er að endurheimta þegar birtingunni er lokið.',
      conflict: 'Uppkastinu var breytt á meðan þú skoðaðir útgáfuna. Ekkert var endurheimt.',
      conflictReload: 'Hlaða aftur',
      conflictDetail: 'Þá sérðu uppkastið eins og það er núna og hvað myndi hverfa.',
      signedOut: 'Innskráningin er útrunnin. Ekkert var endurheimt.',
      failed: 'Ekki tókst að endurheimta.',
      retry: 'Reyna aftur',
      failedDetail: 'Vefurinn er óbreyttur.',
      // Phase V, increment 6 (approved by Einar 2026-12-29), WR-16: a draft that something else
      // replaced, kept for seven days. Its rows above the versions, the comparison it opens in, and the
      // lines the form says once afterwards (`taken`, and `kept` only when the list has that very draft).
      replaced: {
        title: 'Fyrri uppköst',
        row: 'Uppkastið frá {when}',
        until: 'Geymt til {when}',
        byRestore: 'Vék fyrir útgáfu sem var endurheimt',
        byConflict: 'Vék þegar önnur útgáfa var valin',
        byTakeBack: 'Vék þegar annað uppkast var tekið aftur',
        take: 'Taka uppkastið aftur',
        taking: 'Tek uppkastið aftur…',
        safe: 'Það sem er í uppkastinu núna tapast ekki: það geymist í sjö daga eða er þegar til sem birt útgáfa.',
        same: 'Uppkastið er eins og þetta. Ekkert er að taka aftur.',
        gone: 'Þetta uppkast er ekki lengur geymt.',
        failed: 'Ekki tókst að taka uppkastið aftur.',
        taken: 'Uppkastið frá {when} er komið aftur. Vefurinn breytist ekki fyrr en þú birtir.',
        kept: 'Uppkastið sem vék er geymt í sjö daga undir „Fyrri útgáfur“.',
      },
    },
    // Phase II.1, approved by Einar on 2026-12-18: the alt text of one use of an image, in the picker
    // and in the image field (ui/AltField).
    alt: {
      label: 'Alt-texti',
      missing: 'Vantar',
      placeholder: 'Lýstu myndinni',
      here: 'Gildir aðeins hér.',
      // Phase V, increment 7's second release (approved by Einar 2026-12-30): this use is marked as decoration („Skrautmynd“ in the alt-text session).
      decorative: 'Skrautmynd',
      decorativeHelp: 'Skjálesari fer fram hjá myndinni. Skrifaðu texta ef hún segir lesandanum eitthvað.',
      fromLibrary: 'Úr safninu. Breyting gildir aðeins hér.',
    },
    // Phase V, increment 2 (approved by Einar 2026-12-29, MD-06): what a caption is called where two versions of a text are
    // compared („Myndatexti, Mynd 2“), as `alt.label` is for an alt text.
    caption: {
      label: 'Myndatexti',
    },
    image: {
      // Media library L6, DRAFT: changes the approved "Velja mynd", so the two buttons read apart.
      choose: 'Hlaða upp mynd',
      // Media library L6, DRAFT.
      fromLibrary: 'Velja úr safni',
      replace: 'Skipta um mynd',
      remove: 'Fjarlægja mynd',
      uploading: 'Hleð upp mynd…',
      type: 'Aðeins er hægt að nota JPEG-, PNG- eða WebP-myndir.',
      size: 'Myndin má ekki vera stærri en 20 MB.',
      uploadError: 'Ekki tókst að hlaða myndinni upp. Reyndu aftur.',
      previewError: 'Ekki tókst að sýna myndina.',
      alt: 'Alt-texti (lýsing myndarinnar hér)',
      // Phase V, increment 2 (approved by Einar 2026-12-29, MD-06): the caption of one image in a text, in its controls.
      caption: 'Myndatexti (undir myndinni hér)',
      // Phase C copy batch: an image used without alt text (the badge).
      altMissing: 'Alt-texta vantar',
      saveDefaultAlt: 'Nota sem sjálfgefinn alt-texta myndarinnar',
      defaultAltSaved: 'Sjálfgefinn alt-texti vistaður',
      focal: 'Smelltu á myndina til að velja þungamiðju',
      focalLabel: 'Þungamiðja myndarinnar',
      // Phase II.1: the short label in an image's panel (approved), and its (i)'s name for a screen reader.
      focalShort: 'Þungamiðja',
      focalAbout: 'Um þungamiðjuna',
      focalHelp: 'Smelltu á myndina eða færðu þungamiðjuna með örvatökkunum (með Shift í minni skrefum). Vefurinn sker myndina þannig að þungamiðjan sjáist.',
      focalAt: 'Þungamiðja: {x} % frá vinstri, {y} % ofan frá.',
      focalNone: 'Engin þungamiðja valin: myndin er skorin um miðjuna.',
      clearFocal: 'Fjarlægja þungamiðju',
      details: 'Upplýsingar um myndina (opnast í nýjum flipa)',
      // Phase II.1: the same link in an image's panel, with an arrow in place of the words in brackets.
      detailsShort: 'Upplýsingar um myndina',
      updateError: 'Ekki tókst að vista. Reyndu aftur.',
    },
    // A11: the video input. `{provider}` and `{id}` are filled in by the field.
    video: {
      url: 'Slóð myndbandsins',
      help: 'Límdu inn slóð myndbands á YouTube eða Vimeo.',
      recognised: 'Myndband á {provider}: {id}',
      unknown: 'Þetta er ekki slóð myndbands á YouTube eða Vimeo.',
      title: 'Titill myndbandsins',
      still: 'Kyrrmynd',
      providers: {
        youtube: 'YouTube',
        vimeo: 'Vimeo',
      },
    },
    reference: {
      loading: 'Sæki færslur…',
      // H2 (DRAFT): the archive is gone; a deleted entry is in the trash or deleted for good.
      missing: 'Valin færsla finnst ekki (henni hefur verið eytt)',
      loadError: 'Ekki tókst að sækja færslurnar.',
      unpublished: 'Þessi færsla er ekki birt. Birta þarf hana áður en hægt er að birta færsluna sem vísar í hana.',
    },
    richText: {
      toolbar: 'Sniðmótun',
      bold: 'Feitletrað',
      italic: 'Skáletrað',
      heading2: 'Fyrirsögn',
      heading3: 'Millifyrirsögn',
      bulletList: 'Punktalisti',
      orderedList: 'Númeraður listi',
      blockquote: 'Tilvitnun',
      hardBreak: 'Línuskil',
      link: 'Tengill',
      linkUrl: 'Vefslóð',
      setLink: 'Setja tengil',
      removeLink: 'Fjarlægja tengil',
      // LB-32, approved by Einar 2026-12-12: a link to a PDF of the library, in a field with `documents`.
      linkFile: 'Tengja við skjal',
      pickFile: 'Velja skjal', // the document picker's title and its confirm button (Einar, 2026-12-12)
      fileLinked: 'Tengill á skjalið {heiti}',
      // Phase V, increment 2 (approved by Einar 2026-12-29, WR-02): a link from a text to another entry. `linkEntry` is the
      // control's button and the picker's title; `entryLinked` names the entry a link leads to
      // (`{heiti}`: its title in „ “), and `entryLinkedOther` stands where the title is not known.
      linkEntry: 'Tengja við færslu',
      entryLinked: 'Tengill á færsluna {heiti}',
      entryLinkedOther: 'Tengill á aðra færslu',
      noFiles: 'Engin PDF-skjöl eru í safninu. Hladdu upp PDF-skjölum í safnið.',
      // LABAK stage 3 (DRAFT): the toolbar's button that inserts an image from the library, in a
      // field that allows images.
      image: 'Mynd',
      // Decision 122.4 (DRAFT): inline code, a table and „Innskot“, in a field whose module has each on.
      // `table` and `component` are also what „Fjarlægt: …“ and the comparisons call them. `{heiti}`: the
      // component's own label.
      code: 'Kóði',
      table: 'Tafla',
      component: 'Innskot',
      tableCaption: 'Heiti töflu',
      tableCaptionHelp: 'Heitið stendur við töfluna á vefnum og þarf að vera komið áður en birt er.',
      headingRow: 'Fyrirsagnir í efstu línu',
      headingColumn: 'Fyrirsagnir í fremsta dálki',
      addRow: 'Bæta við línu',
      removeRow: 'Fjarlægja línu',
      addColumn: 'Bæta við dálki',
      removeColumn: 'Fjarlægja dálk',
      removeTable: 'Fjarlægja töflu',
      tableFull: 'Tafla getur mest verið {columns} dálkar og {rows} línur.',
      removeComponent: 'Fjarlægja innskot',
      componentChoice: 'Útfærsla: {heiti}',
      componentUnknown: 'Þetta innskot er ekki lengur til á vefnum. Fjarlægðu það til að geta birt.',
      tableTooLarge: 'Taflan er of stór og kom ekki með. Tafla getur mest verið {columns} dálkar og {rows} línur.',
      droppedComponent: 'Innskot kom ekki með. Settu það inn af tækjastikunni.',
      cellsReplaced: 'Texti sem var fyrir í reitum töflunnar vék fyrir því sem kom inn.',
      invalid: 'Textinn inniheldur eitthvað sem ekki er hægt að vista. Síðasta gilda útgáfan er vistuð.',
      unreadable: 'Ekki er hægt að opna þennan texta hér. Gildi hans helst óbreytt.',
      // A10 (draft): one line after a paste that left something out.
      droppedImages: 'Myndum var sleppt úr textanum sem var límdur inn.',
      droppedTables: 'Töflum var sleppt úr textanum sem var límdur inn; texti þeirra kom inn sem málsgreinar.',
      droppedBoth: 'Myndum og töflum var sleppt úr textanum sem var límdur inn; texti taflnanna kom inn sem málsgreinar.',
    },
    // Named when a publish finds no slug.
    slug: {
      label: 'Slóð',
    },
    // Phase V, increment 3 (approved by Einar 2026-12-29): what guides the editor under a field
    // (editor/form/guide.ts). A notice informs and never refuses. A number that ends in 1, but not in
    // 11, takes the `One` form.
    guide: {
      // WR-03: a text against its limit. `near` in the last fifth before the limit, in quiet text; the
      // `over` lines once it is past it, as a notice. `overSaid` is what a screen reader hears once,
      // when the text first goes over (the figure changes with every keystroke).
      near: '{n} af {max}',
      overOne: '{n} staf of langt (hámark {max}). Uppkastið vistast, en stytta þarf textann áður en birt er.',
      overMany: '{n} stöfum of langt (hámark {max}). Uppkastið vistast, en stytta þarf textann áður en birt er.',
      overSaid: 'Textinn er of langur til að birta.',
      // A length to aim for (a module's `target`): quiet text over a thin bar, never a notice.
      targetWords: 'Um {n} orð. Nú {count}.',
      targetCharactersOne: 'Um {n} staf. Nú {count}.',
      targetCharactersMany: 'Um {n} stafi. Nú {count}.',
      // WR-06: a value that looks wrong for what the field holds, and a rule across two fields.
      // `{other}` is the other field's label, as a name in quotes, so that the core declines none.
      email: 'Þetta lítur ekki út eins og netfang. Athugaðu það.',
      phone: 'Þetta lítur ekki út eins og símanúmer. Athugaðu það.',
      notBeforeDate: 'Þessi dagsetning er á undan reitnum „{other}“.',
      notBeforeTime: 'Þessi tími er á undan reitnum „{other}“.',
      // MD-13: a picture smaller than its place on the site. In pixels of the file.
      smallBoth: 'Myndin er of lítil fyrir þennan stað og gæti orðið óskýr á vefnum. Hún er {width} × {height} px en hér þarf minnst {minWidth} × {minHeight} px.',
      smallWidth: 'Myndin er of lítil fyrir þennan stað og gæti orðið óskýr á vefnum. Hún er {width} px á breidd en hér þarf minnst {minWidth} px.',
      smallHeight: 'Myndin er of lítil fyrir þennan stað og gæti orðið óskýr á vefnum. Hún er {height} px á hæð en hér þarf minnst {minHeight} px.',
      // Beside a gallery's count, as „{n} án alt-texta“ is; and with a picture's name for a screen reader.
      gallerySmallOne: '{n} of lítil',
      gallerySmallMany: '{n} of litlar',
      smallShort: 'Myndin er of lítil fyrir þennan stað',
      // Where a hard limit stays (a draft's own bound, a file's alt text, caption or credit): what a
      // paste had no room for is shown, so that it can be copied and is never cut silently.
      cutOne: 'Textinn var of langur fyrir þennan reit. {n} stafur komst ekki fyrir:',
      cutMany: 'Textinn var of langur fyrir þennan reit. {n} stafir komust ekki fyrir:',
      cutCopy: 'Afrita það sem komst ekki fyrir',
      cutCopied: 'Afritað',
      cutDismiss: 'Loka',
    },
  },
  // Publication (spec §7.4; plan Task 25, decision 37.8). The labels are the spec's; no text may
  // promise removal from CDN, browser or search-engine caches ("Withdrawal and failure visibility").
  publish: {
    heading: 'Birting',
    publish: 'Birta',
    unpublish: 'Taka af vef',
    // Approved by Einar 2026-11-16: "Taka af vef" asks first, as archiving does.
    unpublishConfirm: 'Viltu taka færsluna af vef? Hún hverfur af vefnum en er áfram hér og þú getur birt hana aftur.',
    unpublishConfirmButton: 'Já, taka af vef',
    // Phase C copy batch (DRAFT): the menu item that opens the question.
    unpublishMenu: 'Taka af vef…',
    // Phase C copy batch (DRAFT): Birta while a request is on its way.
    publishing: 'Birtir…',
    cancel: 'Hætta við',
    // Phase V, Release 2 (decision 118): a set time to leave the site. They name the time
    // that was set, and promise minutes from it; nothing here says that the entry has left: that is the site's own proof (§7.4).
    schedule: {
      when: 'Hvenær?',
      now: 'Núna',
      later: 'Síðar',
      at: 'Dagur og tími',
      help: 'Íslenskur tími. Færslan fer af vefnum innan nokkurra mínútna frá þessum tíma.',
      set: 'Vista tímann',
      leaves: 'Fer af vef {when}',
      leaving: 'Fer af vef á næstu mínútum',
      change: 'Breyta tíma',
      cancel: 'Hætta við',
      cancelNamed: 'Hætta við að taka færsluna af vef {when}',
      setSaid: 'Færslan fer af vef {when}.',
      cancelledSaid: 'Hætt var við. Færslan fer ekki af vef af sjálfu sér.',
      empty: 'Veldu dag og tíma.',
      past: 'Þessi tími er liðinn. Veldu tíma sem er fram undan.',
      far: 'Veldu tíma innan fimm ára.',
      off: 'Ekki er hægt að velja tíma eins og er.',
      failed: 'Ekki tókst að vista tímann. Reyndu aftur.',
      cancelFailed: 'Ekki tókst að hætta við. Reyndu aftur.',
      notRead: 'Ekki tókst að sækja hvort færslan á að fara af vef síðar.',
      // The start page's list of what waits, and in the history beside a withdrawal that was set.
      agenda: 'Á dagskrá',
      agendaNotRead: 'Ekki tókst að sækja hvað er á dagskrá.',
      ahead: 'tími valinn fyrir fram',
      // The same for a publication. {when}: „á morgun kl. 10:00“, „5. jan. kl. 10:00“.
      publish: {
        menu: 'Birta síðar…',
        title: 'Birta síðar',
        body: 'Færslan birtist af sjálfu sér á þeim tíma sem þú velur, eins og hún er núna. Þangað til er hún læst. Hættu við birtinguna ef þú vilt breyta einhverju.',
        help: 'Íslenskur tími. Færslan birtist innan nokkurra mínútna frá þessum tíma.',
        appears: 'Birtist {when}',
        appearing: 'Birtist á næstu mínútum',
        cancelNamed: 'Hætta við að birta færsluna {when}',
        setSaid: 'Færslan birtist {when}.',
        cancelledSaid: 'Hætt var við. Færslan birtist ekki af sjálfu sér og nú er hægt að breyta henni.',
        cancelledBothSaid: 'Hætt var við birtinguna og við að taka færsluna af vef.',
        notRead: 'Ekki tókst að sækja hvort færslan á að birtast síðar.',
        setAnyway: 'Vista tímann samt',
        locked: 'Færslan er læst þar til hún birtist.',
        lockedHow: 'Hættu við birtinguna ef þú vilt breyta einhverju.',
        cancel: 'Hætta við birtingu',
        cancelBoth: 'Færslan á líka að fara af vef {when}. Ef þú hættir við birtinguna er hætt við það um leið.',
        // Added to the question of „Taka af vef“ now, while a publication waits.
        endsToo: 'Breytingar á henni eiga að birtast {when}. Hætt er við það um leið.',
        beforeLeaving: 'Færslan á að fara af vef fyrir þennan tíma. Veldu fyrri tíma eða breyttu því hvenær hún fer.',
        inFlight: 'Verið er að birta færsluna eða taka hana af vef. Reyndu aftur eftir smástund.',
        conflict: 'Færslunni var breytt annars staðar. Hladdu síðunni aftur og reyndu svo aftur.',
        noChanges: 'Færslan er þegar á vefnum eins og hún er núna.',
        gaps: 'Það vantar enn eitthvað í færsluna til að hægt sé að birta hana. Bættu úr því fyrst.',
        reference: 'Færslan vísar í aðra færslu sem verður ekki á vefnum á þessum tíma. Birtu hana fyrst eða veldu tíma fyrir hana líka.',
        outdated: 'Uppfæra þarf uppkastið fyrst. Hladdu síðunni aftur.',
        late: 'Ekki birt á réttum tíma',
        lateDetail: 'Meira en sólarhringur var liðinn frá tímanum sem var valinn og því var hætt við birtinguna. Birtu færsluna ef hún á enn erindi á vefinn.',
      },
      // A withdrawal that follows a publication that waits.
      whenLeaves: 'Hvenær á færslan að fara aftur af vefnum?',
      afterAppears: 'Veldu tíma eftir að færslan birtist.',
    },
    none: 'Ekki birt',
    inProgress: 'Í birtingu…',
    revalidated: 'Bíður eftir vefnum',
    // The check mark is an icon beside the text (PublishPanel), so screen readers do not read it.
    live: 'Birt á vef',
    removed: 'Tekið af vef',
    removedDetail: 'Færslan sést ekki lengur á þeim síðum vefsins sem voru athugaðar. Eldri afrit geta enn verið til um tíma í skyndiminni vafra, leitarvéla og annarra.',
    // A7 (draft): delivered, but no page of the site is checked for this kind of content, so it is never shown as confirmed.
    liveNothingChecked: 'Birt, ekki staðfest á vef',
    liveNothingCheckedDetail: 'Vefurinn tók við breytingunni, en engin síða vefsins er athuguð fyrir þessa tegund efnis. Því er ekki hægt að staðfesta að færslan sjáist þar.',
    removedNothingChecked: 'Tekið af vef, ekki staðfest á vef',
    removedNothingCheckedDetail: 'Vefurinn tók við breytingunni, en engin síða vefsins er athuguð fyrir þessa tegund efnis. Því er ekki hægt að staðfesta að færslan sé horfin þaðan.',
    invalid: 'Ekki hægt að birta:',
    invalidGeneric: 'efnið stenst ekki kröfur efnisflokksins',
    invalidDetail: 'Lagaðu reitina og birtu aftur.',
    outdated: 'uppkastið er á eldri útgáfu efnisflokksins',
    outdatedDetail: 'Uppfærðu uppkastið og birtu síðan aftur.',
    missingImage: 'mynd sem fannst ekki',
    missingImageDetail: 'Myndin fannst ekki í myndasafninu. Hladdu henni upp aftur og birtu síðan.',
    superseded: 'Færslunni var breytt eftir að þú ýttir á Birta. Birtu aftur.',
    rejected: 'Ekki heimilt að birta',
    failed: 'Birting mistókst. Reyndu aftur síðar.',
    // Release 2 of Phase V: the same two for a withdrawal, which nobody may be looking at when its time comes.
    rejectedUnpublish: 'Ekki heimilt að taka færsluna af vef',
    failedUnpublish: 'Ekki tókst að taka færsluna af vef.',
    deliveryFailed: 'Birting á vef mistókst',
    // Phase V, increment 1 (approved by Einar 2026-12-29), OB-05: said only once the system has
    // given up (24 hours of retries, privileged/worker/deliver.ts) or left the entry out of a release, so it
    // says that nothing more is tried by itself. No time is promised for the administrator's answer.
    deliveryFailedDetail: 'Kerfið reynir ekki aftur sjálfkrafa. Kerfisstjóra hefur verið gert viðvart.',
    notConfirmed: 'Ekki staðfest á vef',
    notConfirmedDetail: 'Færslan var send á vefinn en ekki tókst að staðfesta að hún birtist þar.',
    // Thread E: the same, for an unpublish (the entry must be gone, not shown).
    notConfirmedUnpublishDetail: 'Beiðnin var send á vefinn en ekki tókst að staðfesta að færslan sé horfin þaðan.',
    // M3-03: "live not confirmed, retrying", while the sweep retries the live check.
    notConfirmedRetrying: 'Ekki enn staðfest á vef, reynt aftur…',
    notConfirmedRetryingDetail: 'Færslan var send á vefinn en hefur ekki enn sést þar. Kerfið reynir aftur sjálfkrafa.',
    // Approved by Einar 2026-11-04 (not a draft): the same, for an unpublish (the entry must leave the site).
    notConfirmedRetryingUnpublishDetail: 'Beiðnin var send á vefinn en færslan hefur ekki enn horfið þaðan. Kerfið reynir aftur sjálfkrafa.',
    noSite: 'Enginn vefur tengdur',
    // Approved by Einar (not a draft): an entry published before its site was connected, checked there by the sweep.
    checkPending: 'Bíður athugunar á vefnum',
    checkPendingDetail: 'Færslan var birt áður en vefurinn var tengdur. Kerfið athugar hana þar sjálfkrafa.',
    // Approved by Einar (not a draft): the same, once the checks ran out without confirming it.
    checkFinal: 'Birt, ekki athugað á vef',
    checkFinalDetail: 'Færslan var birt áður en vefurinn var tengdur og hefur ekki verið athuguð þar.',
    requestFailed: 'Ekki tókst að senda beiðnina. Reyndu aftur.',
    // M5-01 (draft): a second unpublish from a stale panel, in the action's response only. It says nothing about what the site shows.
    notPublished: 'Ekkert var gert því færslan er ekki birt.',
    // M5-01 (draft): a publish that a newer unpublish cancelled. It says nothing about what the site shows.
    cancelled: 'Hætt var við birtinguna vegna beiðni um að taka færsluna af vef.',
    statusUnavailable: 'Ekki tókst að sækja stöðu birtingar.',
    // Phase V, increment 7's second release, approved by Einar on 2026-12-30: several entries published at once.
    // {n} is a count; `one` when it ends in 1 but not in 11. „Á leiðinni“ is never counted as published (Einar, 2026-12-29).
    several: {
      ready: 'Tilbúnar til birtingar',
      more: 'Með fleiri óbirtar breytingar',
      moreBody: 'Þessum færslum hafði verið breytt áður. Opnaðu þær og lestu yfir áður en þú birtir.',
      unpublished: 'Ekki á vefnum',
      unpublishedBody: 'Breytingin er í uppkastinu og fer á vefinn þegar færslan er birt.',
      open: 'Opna',
      publish: { one: 'Birta {n} færslu', many: 'Birta {n} færslur' },
      pick: 'Birta {title}',
      asking: 'Sendi beiðnir um birtingu…',
      allLive: { one: '{n} færsla er á vefnum', many: '{n} færslur eru á vefnum' },
      allPending: { one: '{n} færsla er á leiðinni', many: '{n} færslur eru á leiðinni' },
      live: '{n} á vefnum',
      pending: '{n} á leiðinni',
      // Einar's, 2026-12-30: a sentence, in a line of its own under the other counts.
      unproven: { one: 'Ekki tókst að staðfesta birtingu {n} færslu.', many: 'Ekki tókst að staðfesta birtingu {n} færslna.' },
      refused: { one: '{n} birtist ekki', many: '{n} birtust ekki' },
      unchanged: 'Færslan er óbreytt á vefnum.',
      // Why nothing was asked for: the entry holds a placeholder, or values that came with a copy.
      asks: 'Færslan þarf yfirlestur fyrst.',
      changed: 'Færslunni var breytt á meðan.',
      // No answer came, so the request may have arrived.
      unknown: 'Óvíst er hvort beiðnin barst. Opnaðu færsluna til að sjá stöðuna.',
    },
    // A10 (draft): shown until the panel's first status read answers, instead of "Ekki birt".
    loading: 'Sæki stöðu…',
    // A10 (draft): the entry is live, but its draft has saved changes that are not published.
    changed: 'Óbirtar breytingar',
    changedDetail: 'Á vefnum er síðasta birta útgáfan. Birtu til að setja breytingarnar þangað.',
    // A10 (draft): a publish refused for a reference, one line per reference:
    // "{field}: {target} {reason}", e.g. "Tengd verk 2: „Vorhátíð“ er ekki birt."
    // Phase C copy batch (R16): a refusal that says what to fix. The strip under the bar, then one
    // line under each field it names, from the problem's code, never its message (S25).
    refusal: {
      countOne: '{n} reitur þarfnast lagfæringar',
      countMany: '{n} reitir þarfnast lagfæringar',
      required: 'Fylltu út þennan reit til að geta birt.',
      emptyItem: 'Atriði {n} er tómt. Fylltu það út eða fjarlægðu það.',
      listMinOne: 'Bættu við að minnsta kosti einu atriði til að geta birt.',
      listMinMany: 'Hér þurfa að vera að minnsta kosti {n} atriði til að geta birt.',
      tooMany: 'Of mörg atriði. Fjarlægðu einhver og birtu aftur.',
      tooLong: 'Textinn er of langur. Styttu hann og birtu aftur.',
      // Phase V, increment 3 (approved by Einar 2026-12-29, WR-03): the same line with the excess, while the form still holds
      // a text over the limit. `{n}` ending in 1, but not in 11, takes `One`.
      tooLongByOne: 'Textinn er {n} staf of langur (hámark {max}). Styttu hann og birtu aftur.',
      tooLongByMany: 'Textinn er {n} stöfum of langur (hámark {max}). Styttu hann og birtu aftur.',
      notAnOption: 'Veldu einn af kostunum.',
      videoTitle: 'Myndbandið þarf titil til að geta birt.',
      videoStill: 'Myndbandið þarf kyrrmynd til að geta birt.',
      invalidLink: 'Slóðin er ekki gild. Notaðu fulla vefslóð (https://…), netfang (mailto:…) eða slóð á vefnum sjálfum sem byrjar á /.',
      // Decision 122.4 (DRAFT): a table without its caption, a component the site no longer has, and one without a valid choice.
      tableCaption: 'Tafla í textanum þarf heiti til að geta birt.',
      componentGone: 'Innskot í textanum er ekki lengur til á vefnum. Fjarlægðu það og birtu aftur.',
      componentChoice: 'Veldu útfærslu á innskoti í textanum og birtu aftur.',
      generic: 'Athugaðu þennan reit og birtu aftur.',
      // After `deliveryFailedDetail` when the delivery failed.
      draftUnchanged: 'Uppkastið er óbreytt.',
    },
    // Phase V, increment 3 (approved by Einar 2026-12-29), WR-05: the readiness line near the
    // publishing controls, from what the publish validator has against the draft as it was last saved
    // (editor/publish/readiness.ts). `missing` when every gap is something left empty, `toFix` when some
    // are there but must be changed. „Atriði“ and both verbs are the same for every number. It never says
    // that the entry is ready: with nothing to say it is not there. `within`: a place inside a group or a
    // list's item, „Dagskrá 2: Titill“.
    readiness: {
      missing: '{n} atriði vantar til að birta',
      toFix: '{n} atriði þarf að laga til að birta',
      within: '{outer}: {inner}',
    },
    // The same batch, WR-17: „XX“ typed where a fact is missing. The spot is marked while writing
    // (`note`, `noteIn` under a field that cannot mark it in the text), and publishing with one left asks
    // first, in a dialog (editor/publish/AskFirst.tsx). It asks and never refuses: „XX“ can be
    // a Roman numeral.
    placeholder: {
      note: 'Hér stendur „XX“. Spurt verður áður en birt er.',
      noteIn: '„XX“ stendur í: {places}. Spurt verður áður en birt er.',
      title: 'Birta með „XX“ í textanum?',
      bodyOne: '„XX“ stendur enn í þessum reit:',
      bodyMany: '„XX“ stendur enn í þessum reitum:',
      // Under the list, when it names only the first of them.
      more: 'og {n} til viðbótar',
      about: '„XX“ er oft sett þar sem upplýsingar vantar. Ef það á að standa, til dæmis sem rómversk tala, getur þú birt.',
      goOne: 'Fara í reitinn',
      goMany: 'Fara í fyrsta reitinn',
      open: 'Opna færsluna',
      confirm: 'Birta samt',
    },
    // Phase V, increment 6 (approved by Einar 2026-12-29), WR-10: the same question about a copied entry
    // with something not yet looked over; `askBoth` heads it when „XX“ is asked about too.
    askBoth: 'Birta færsluna svona?',
    copied: {
      title: 'Birta án þess að yfirfara afritið?',
      bodyOne: 'Þessi reitur er óbreyttur úr afritinu og hefur ekki verið staðfestur:',
      bodyMany: 'Þessir reitir eru óbreyttir úr afritinu og hafa ekki verið staðfestir:',
      confirm: 'Birta án yfirferðar',
    },
    // Stage 6, approved by Einar 2026-12-28: the publishing controls of B.2, two lines and one
    // action (editor/publish/controls.ts). „Vefurinn“ is what visitors see and its proof; „Uppkast“
    // what is saved here. `{when}` is `at`, or `today`/`yesterday` of the overview with the time
    // (`siteTime`). „{n} reitur/reitir“ is the draft line's mark for a refusal (board B7Stond).
    controls: {
      site: 'Vefurinn',
      draft: 'Uppkast',
      version: 'Útgáfan frá {when}',
      at: '{day} kl. {time}',
      notOnSite: 'Ekki á vefnum',
      noChanges: 'Engar óbirtar breytingar',
      neverPublished: 'Aldrei birt',
      confirmed: 'Staðfest',
      onTheWay: 'Á leiðinni',
      retrying: 'Reynt aftur',
      notConfirmed: 'Ekki staðfest',
      leftOut: 'Komst ekki',
      retryingDetail: 'Vefurinn hefur ekki staðfest hana. Kerfið reynir aftur sjálfkrafa.',
      // OB-05 (approved, the same batch): `exhaustedDetail` and `leftOutDetail` reworded, and
      // `exhaustedRetryDetail` for where „Reyna aftur“ stands at the line.
      exhaustedDetail: 'Kerfið reyndi í sólarhring án árangurs og reynir ekki aftur sjálfkrafa. Kerfisstjóra var gert viðvart.',
      exhaustedRetryDetail: 'Kerfið reyndi í sólarhring án árangurs og reynir ekki aftur sjálfkrafa. Veldu „Reyna aftur“ til að senda útgáfuna aftur. Kerfisstjóra var gert viðvart.',
      publishResolves: 'Birting sendir nýju útgáfuna á vefinn.',
      nothingChanged: 'Ekkert breyttist, hvorki uppkastið né vefurinn.',
      leftOutDetail: 'Nýja útgáfan komst ekki á vefinn vegna efnis hennar og kerfið reynir ekki aftur sjálfkrafa. Kerfisstjóra var gert viðvart.',
      failed: 'Birting mistókst',
      retry: 'Reyna aftur',
      open: 'Opna á vef',
      // Phase V, increment 1 (approved by Einar 2026-12-29), ST-02: beside „Afrita slóð“
      // (`entries.copyLink`) at the site line once the site has confirmed: the browser's own share sheet.
      share: 'Deila',
      fieldsOne: '{n} reitur',
      fieldsMany: '{n} reitir',
      // The pill in the bar below 1280 px and on a single page: the site's state wins when it is not
      // confirmed; only a confirmed site says „Óbirt“ or „Á vef“.
      pill: {
        onTheWay: 'Á leið',
        retrying: 'Reynt aftur',
        notConfirmed: 'Ekki staðfest',
        notOnSite: 'Ekki á vef',
        onSite: 'Á vef',
        changed: 'Óbirt',
        withdrawn: 'Tekið af vef',
      },
    },
    reference: {
      line: '{field}: {target} {reason}',
      unpublished: 'er ekki birt.',
      // H2 (DRAFT): the referenced entry is in the trash.
      archived: 'er í ruslakörfunni.',
      notFound: 'finnst ekki.',
      unknownEntry: 'færslan sem vísað er í',
      image: 'myndin sem vísað er í',
      detail: 'Birtu fyrst færslurnar sem vísað er í, eða veldu aðrar, og birtu síðan aftur.',
    },
  },
  // Decision 122.6 (DRAFT, the whole block): the address an entry will have, until it is first published, where the
  // module lets an editor choose it. At the site's line of the publishing controls, and in the dialog „Breyta slóð“ opens.
  address: {
    // Before the whole address, in both places.
    will: 'Slóðin verður',
    // In place of the address while there is none: no title; a title such as „???“; and one that waits for the next save.
    untitled: 'Slóðin verður til þegar titillinn er kominn.',
    unusable: 'Ekki er hægt að búa til slóð úr þessum titli. Veldu slóð eða breyttu titlinum.',
    unsaved: 'Slóðin verður til þegar færslan vistast næst.',
    notRead: 'Ekki tókst að sækja slóðina.',
    change: 'Breyta slóð',
    title: 'Slóð færslunnar',
    follows: 'Slóðin breytist með titlinum þangað til þú velur aðra.',
    chosen: 'Þessi slóð var valin og breytist ekki með titlinum.',
    automatic: 'Nota sjálfvirka slóð',
    part: 'Síðasti hluti slóðarinnar',
    last: 'Ekki er hægt að breyta slóðinni eftir að færslan birtist í fyrsta sinn.',
    save: 'Vista slóð',
    empty: 'Skrifaðu að minnsta kosti einn bókstaf eða tölustaf.',
    taken: 'Önnur færsla er með þessa slóð. Veldu aðra.',
    published: 'Færslan hefur verið birt og slóðinni verður ekki breytt.',
    trashed: 'Færslan er í ruslakörfunni og þar er ekki hægt að breyta slóðinni.',
    scheduled: 'Búið er að velja birtingartíma og þá er ekki hægt að breyta slóðinni. Hættu fyrst við birtinguna.',
    publishing: 'Verið er að birta færsluna og þá er ekki hægt að breyta slóðinni.',
    failed: 'Ekki tókst að vista slóðina. Reyndu aftur.',
    // A publish and a time for one, asked for from a page that showed another address than the entry has by then: a colleague changed
    // it, or the same editor in another tab. Nothing was published or set.
    changedPublish: 'Slóðin breyttist á meðan þú varst með færsluna opna. Færslan var því ekki birt. Skoðaðu slóðina og birtu svo aftur.',
    changedSchedule: 'Slóðin breyttist á meðan þú varst með færsluna opna. Tíminn var því ekki vistaður. Skoðaðu slóðina og veldu svo tímann aftur.',
    // For a screen reader, once the dialog has closed.
    chosenSaid: 'Slóðin er vistuð.',
    automaticSaid: 'Slóðin fylgir titlinum aftur.',
  },
  // ST-01 (DRAFT): „Svona birtist færslan“, in an entry's „Meira“: the card a shared link gets and the search result,
  // as the server read them from the site's preview. `{w}` and `{h}` are the picture's own size.
  shareCard: {
    title: 'Svona birtist færslan',
    sub: 'Lesið úr forskoðun vefsins, með uppkastinu eins og það er vistað.',
    // Einar's words (2027-01-02), for an entry the site shows only on a page it shares.
    sharedPage: 'Færslan hefur ekki eigin síðu. Hér sést hvernig síðan sem hún birtist á kemur út.',
    loading: 'Les síðuna á vefnum…',
    sharedHeading: 'Þegar tengli er deilt',
    searchHeading: 'Í leitarniðurstöðum',
    pictureAlt: 'Myndin sem fylgir tenglinum',
    untitled: 'Enginn titill',
    noPicture: 'Engin mynd fylgir. Tengillinn birtist þá án myndar.',
    pictureUnread: 'Ekki tókst að lesa myndina.',
    smallPicture: 'Myndin er {w} × {h} punktar. Stórt spjald þarf að minnsta kosti 1200 × 630.',
    noDescription: 'Engin lýsing fylgir. Þá velur þjónustan sjálf texta af síðunni eða sýnir engan.',
    noSearchDescription: 'Engin lýsing fylgir í leit. Leitarvélin velur þá texta af síðunni.',
    inexact: 'Útlitið er nálgun. Þjónustur stytta langa texta og geta sýnt eldri mynd um tíma.',
    failed: 'Ekki tókst að lesa síðuna. Reyndu aftur.',
    off: 'Þetta er ekki í boði fyrir þennan vef.',
  },
  // M3-12: the editor's preview button and its failures.
  preview: {
    open: 'Forskoða',
    opening: 'Opnar forskoðun…',
    // The button's accessible name: its text plus the "(opnast í nýjum flipa)" wording already used by `asset.details`.
    openLabel: 'Forskoða (opnast í nýjum flipa)',
    openingLabel: 'Opnar forskoðun… (opnast í nýjum flipa)',
    unsaved: 'Breytingar eru enn að vistast. Reyndu aftur eftir augnablik.',
    unavailable: 'Forskoðun er ekki í boði fyrir þennan vef.',
    failed: 'Ekki tókst að opna forskoðun. Reyndu aftur.',
    // PP-03 (DRAFT, the four below): the menu beside „Forskoða“ where the entry is shown on more pages than
    // the first; its button's words while a preview opens, since the row has no room there for `opening`;
    // and a page the entry has left since the menu was made (the menu then has the right ones).
    otherPages: 'Forskoða á annarri síðu (opnast í nýjum flipa)',
    newTab: '(opnast í nýjum flipa)',
    openingShort: 'Opnar…',
    pageLeft: 'Færslan er ekki lengur á þessari síðu. Veldu „Forskoða“ eða aðra síðu.',
    // Approved wording; `{reitir}` is the fields at fault by their labels, joined as the publish refusal joins them.
    invalid: 'Ekki hægt að forskoða fyrr en þetta er lagað: {reitir}',
    // PP-03 (DRAFT; the form is Einar's, decision 117.8): what stands on the site, in the preview only, where
    // a text or a picture is missing. `{reitur}` is the field's own label, undeclined.
    gap: '[Vantar: {reitur}]',
  },
  // „Deila forskoðun“ (PP-01), DRAFT, the whole block. `reader` is a page for somebody who has never seen the CMS.
  sharedPreview: {
    menu: 'Deila forskoðun…',
    title: 'Deila forskoðun',
    // Before a link is made.
    intro: 'Búðu til hlekk og sendu hann þeim sem á að lesa yfir. Hlekkurinn sýnir færsluna eins og hún er núna og sá sem fær hann getur svarað þér án þess að skrá sig inn.',
    question: 'Spurning til þess sem les yfir',
    questionDefault: 'Er í lagi að birta þetta svona?',
    rules: 'Hlekkurinn gildir í sjö daga. Allir sem hafa hann geta opnað forskoðunina og svarað.',
    // Where the page knows of no open link, which a colleague may have made; and where it knows of one.
    endsAny: 'Ef annar hlekkur er opinn fyrir þessa færslu lokast hann þegar þú býrð til nýjan.',
    endsThis: 'Hlekkurinn sem er opinn núna lokast þegar þú býrð til nýjan.',
    make: 'Búa til hlekk',
    // Once it is made. {when}: „6. janúar kl. 14:20“.
    made: 'Hlekkurinn er tilbúinn. Afritaðu hann núna, því hann sést ekki aftur eftir að þú lokar þessum glugga.',
    address: 'Hlekkur á forskoðun',
    copy: 'Afrita hlekk',
    copied: 'Hlekkur afritaður',
    copyFailed: 'Ekki tókst að afrita hlekkinn. Veldu hann í reitnum og afritaðu hann þaðan.',
    done: 'Loka glugganum',
    // While one is open.
    open: 'Hlekkurinn er opinn til {when}.',
    asked: 'Spurt er: {question}',
    lost: 'Ef hlekkurinn er týndur getur þú búið til nýjan. Þá lokast þessi.',
    older: 'Uppkastinu hefur verið breytt síðan. Hlekkurinn sýnir það eins og það var.',
    update: 'Sýna nýjustu útgáfuna',
    updated: 'Hlekkurinn sýnir nú nýjustu útgáfuna.',
    close: 'Loka hlekknum',
    closed: 'Hlekknum var lokað.',
    another: 'Búa til nýjan hlekk',
    back: 'Til baka',
    // On the entry.
    card: 'Deild forskoðun',
    show: 'Skoða',
    shut: 'Enginn hlekkur er opinn.',
    answers: 'Svör',
    none: 'Ekkert svar hefur borist.',
    ok: 'Í lagi',
    change: 'Þarf að breyta',
    changedSince: 'Uppkastinu hefur verið breytt síðan',
    askedThen: 'Spurt var: {question}',
    names: 'Nöfn eru eins og þau voru skrifuð í svarið og hafa ekki verið staðfest.',
    remove: 'Fjarlægja',
    removeNamed: 'Fjarlægja svar: {name}',
    removed: 'Svar fjarlægt.',
    notRead: 'Ekki tókst að sækja stöðu hlekksins og svör við honum.',
    errors: {
      auth: 'Innskráningin er útrunnin. Skráðu þig inn aftur í nýjum flipa og reyndu svo aftur hér.',
      question: 'Skrifaðu spurningu, í mesta lagi 500 stafi.',
      unsaved: 'Ekki tókst að vista breytingarnar og því var hlekknum ekki breytt. Reyndu aftur.',
      conflict: 'Færslunni var breytt annars staðar. Hladdu síðunni aftur og reyndu svo aftur.',
      not_found: 'Færslan er ekki lengur til eða er í ruslinu.',
      off: 'Ekki er lengur hægt að deila forskoðun á þessum vef.',
      not_open: 'Hlekkurinn er ekki lengur opinn. Þú getur búið til nýjan.',
      unavailable: 'Forskoðun er ekki í boði fyrir þennan vef.',
      error: 'Þetta tókst ekki. Reyndu aftur.',
    },
    reader: {
      title: 'Forskoðun',
      loading: 'Sæki forskoðun…',
      intro: 'Þú hefur fengið senda forskoðun af vefnum {site}. Skoðaðu hana og láttu vita hvort allt sé í lagi.',
      question: 'Spurningin til þín',
      open: 'Opna forskoðun',
      opening: 'Opnar forskoðun…',
      openAgain: 'Opna forskoðun aftur',
      note: 'Forskoðunin sýnir efnið áður en það er birt og getur verið ólík því sem er á vefnum núna.',
      answer: 'Svarið þitt',
      ok: 'Í lagi',
      change: 'Þarf að breyta',
      name: 'Nafnið þitt',
      comment: 'Athugasemd',
      optional: '(má sleppa)',
      whatChange: 'Hverju þarf að breyta?',
      send: 'Senda svar',
      sending: 'Sendi svar…',
      seenBy: 'Ritstjórar vefsins sjá nafnið og svarið.',
      thanks: 'Takk fyrir svarið',
      thanksBody: 'Svarið er komið til ritstjóra vefsins {site}. Þú mátt loka þessari síðu.',
      again: 'Senda annað svar',
      ended: 'Þessi hlekkur er ekki lengur opinn',
      endedBody: 'Hafðu samband við þann sem sendi þér hann ef þú þarft nýjan.',
      openFirst: 'Opnaðu forskoðunina og skoðaðu hana áður en þú sendir svar.',
      changed: 'Forskoðuninni hefur verið breytt síðan þú opnaðir hana. Opnaðu hana aftur og skoðaðu nýju útgáfuna áður en þú sendir svar.',
      full: 'Ekki er hægt að senda fleiri svör með þessum hlekk.',
      unavailable: 'Ekki er hægt að sýna forskoðunina núna. Reyndu aftur síðar eða láttu þann sem sendi þér hlekkinn vita.',
      failed: 'Þetta tókst ekki. Athugaðu nettenginguna og reyndu aftur.',
      retry: 'Reyna aftur',
      choose: 'Veldu „Í lagi“ eða „Þarf að breyta“.',
      needName: 'Skrifaðu nafnið þitt.',
      needComment: 'Skrifaðu hverju þarf að breyta.',
    },
  },
  asset: {
    title: 'Mynd',
    // M2-19: `{width}` and `{height}` are the image's size in pixels.
    dimensions: '{width} × {height} px',
  },
  // Media library L4 (docs-1.0:docs/plans/media-library.md section 10), DRAFT. `{n}`, `{u}`, `{width}`,
  // `{height}` and `{size}` are filled in by the code; which of a pair of words applies is decided
  // in editor/media/library-format.ts (singular when n ends in 1 but not in 11).
  library: {
    title: 'Myndasafn',
    // LB-32, approved by Einar 2026-12-12: the library's name, and its type filters, in a module
    // whose fields take PDF documents (`supportsDocuments`); other modules keep „Myndasafn“.
    titleDocuments: 'Myndir og skjöl',
    pdf: 'PDF-skjal',
    // Phase V, increment 7 (MD-12); copy approved 2026-12-29: no text was found in a PDF. It informs and blocks nothing, and says nothing of
    // how accessible a document with text is.
    scanned: 'Enginn lesanlegur texti fannst í skjalinu. Það getur takmarkað leit og notkun skjálesara.',
    filesOne: '{n} skrá',
    filesMany: '{n} skrár',
    unusedOne: '{u} ónotuð',
    unusedMany: '{u} ónotaðar',
    upload: 'Hlaða upp',
    search: 'Leita eftir heiti, alt-texta, myndatexta eða ljósmyndara',
    // Phase C, workstream 2 copy batch (DRAFT): the search field's placeholder; its label is the line above.
    searchShort: 'Leita',
    // Phase C WS2 (DRAFT): the end of the summary line under the heading, where files can be dropped.
    // Phase V, increment 1 (MD-08), approved by Einar 2026-12-29: was „dragðu skrár hingað“.
    dropHint: 'dragðu skrár hingað eða límdu mynd',
    sort: {
      // The sort menu's name, read by screen readers only. Not in the plan's list.
      label: 'Röðun',
      newest: 'Nýjast fyrst',
      oldest: 'Elst fyrst',
      name: 'Heiti A–Ö',
      largest: 'Stærst fyrst',
    },
    view: {
      grid: 'Sýna sem reiti',
      list: 'Sýna sem lista',
      // Phase V, increment 7 (MD-05); copy approved 2026-12-29: the files under the entries that use them.
      entries: 'Sýna eftir færslum',
    },
    filter: {
      // Phase C WS2 (DRAFT): the tabs' name, read by screen readers only.
      label: 'Sía',
      images: 'Myndir',
      documents: 'PDF-skjöl',
      missingAlt: 'Vantar alt-texta',
      unused: 'Ónotaðar',
    },
    meta: '{width}×{height} · {size}',
    col: {
      file: 'Skrá',
      type: 'Tegund',
      size: 'Stærð',
      dimensions: 'Mál',
      // Phase V, increment 7 (MD-12); copy approved 2026-12-29: how many pages a PDF has.
      pages: 'Síður',
      uploaded: 'Hlaðið upp',
      usage: 'Notkun',
    },
    more: 'Sýna fleiri',
    // The list's last page reached PostgREST's row limit. Not in the plan's list.
    capped: 'Aðeins fyrstu {n} skrárnar eru sýndar. Leitaðu til að finna aðrar.',
    empty: 'Engar skrár enn.',
    emptyBody: 'Hladdu upp myndum til að nota þær í efni vefsins.',
    none: 'Engar skrár passa við leitina.',
    detail: {
      close: 'Loka',
      back: 'Til baka í safnið',
      // Phase V, increment 7 (MD-07); copy approved 2026-12-29: the name editors see, and the file's own beside it where they differ.
      name: 'Heiti',
      nameHelp: 'Heiti skrárinnar í vefstjórn. Slóð skrárinnar á vefnum breytist ekki.',
      ownName: 'Skráarheiti',
      alt: 'Alt-texti',
      // Phase C WS2 (DRAFT, shortened): the default alt text's note.
      altHelp: 'Sjálfgefinn texti þegar myndin er valin í efni. Þar sem hún er þegar í notkun gildir textinn sem þar er skráður.',
      caption: 'Myndatexti',
      captionHelp: 'Birtist með myndinni þar sem vefurinn sýnir myndatexta.',
      credit: 'Ljósmyndari / heimild',
      creditHelp: 'Til dæmis nafn ljósmyndara. Birtist með myndinni þar sem vefurinn sýnir það.',
      save: 'Vista breytingar',
      // Only for a file used on the site. `nextPublish` while the tenant's automatic releases are off (switch
      // `shared_releases`); `liveSoon` once they are on and a changed file reaches the site by itself (stage 4b,
      // docs/plans/publishing-architecture.md). `liveSoon` approved with the activation (decision 109).
      nextPublish: 'Breytingar á myndatexta, ljósmyndara og þungamiðju birtast á vefnum næst þegar eitthvað er birt.',
      liveSoon: 'Breytingar á myndatexta, ljósmyndara og þungamiðju birtast á vefnum innan fárra mínútna.',
      original: 'Opna upprunalegu skrána (í nýjum flipa)',
      // Phase C WS2 (DRAFT): the foot's link; its name for a screen reader is the line above.
      openOriginal: 'Opna frumrit',
      // SVG files (decision 122.7), DRAFT for Einar: an SVG's original is saved, never opened. The second is read aloud.
      saveOriginal: 'Sækja frumrit',
      originalSaved: 'Sækja upprunalegu skrána',
    },
    usage: {
      title: 'Notkun',
      none: 'Þessi skrá er hvergi í notkun.',
      live: 'Á vefnum',
      draft: 'Í uppkasti',
      // Stage 6, approved by Einar 2026-12-28: an entry whose new content (a changed file's) is not proven on
      // the site yet.
      pending: 'Á leiðinni',
    },
    // Stage 6, approved by Einar 2026-12-28 (Direction I and badge variant 2): where a change to a file's
    // details is. The line after „Vistað“ (or „Afturkallað“) in its panel, then the card's badge.
    publication: {
      onTheWay: 'Á leið á vefinn…',
      arrived: 'Komið á vefinn',
      // After `arrived`, in the line's muted grey; {time} is HH:MM.
      at: 'kl. {time}',
      notSeen: 'Hefur ekki enn sést á vefnum. Kerfið reynir aftur.',
      badgePending: 'Á leið',
      // The problem badge's tooltip and accessible name.
      badgeProblem: 'Hefur ekki enn sést á vefnum.',
    },
    // Stage 6, approved by Einar 2026-12-28 (Direction U2): the undo beside a changed field. The button's
    // accessible name is `undo` and the field's label („Afturkalla: Myndatexti“).
    undo: {
      undo: 'Afturkalla',
      undone: 'Afturkallað',
      conflict: 'Ekki hægt að afturkalla. Myndinni hefur verið breytt síðan.',
    },
    // Phase V, increment 7's second release: the alt-text session (MD-01). Approved with the design on 2026-12-29, with
    // Einar's „yfirfarnar“ and „Lýsing fyrir skjálesara“, and the lines that came with the building on 2026-12-30.
    alts: {
      title: 'Alt-textar',
      waiting: { one: '{n} mynd bíður alt-texta.', many: '{n} myndir bíða alt-texta.' },
      // In the library, whose own „Vantar alt-texta“ counts the files with none, not the places they are used.
      places: { one: 'Alt-texta vantar á {n} stað í færslum.', many: 'Alt-texta vantar á {n} stöðum í færslum.' },
      order: 'Þær sem eru á vefnum koma fyrst.',
      stop: 'Hætta í bili',
      at: 'Mynd {n} af {total}',
      question: 'Af hverju er þessi mynd hér?',
      help: 'Segðu það sem lesandi missir af ef hann sér ekki myndina. Ein setning nægir oftast.',
      fromLibrary: 'Þessi lýsing kemur úr safninu. Breyttu henni ef hún á ekki við hér.', // Einar's, 2026-12-30
      readAloud: 'Lýsing fyrir skjálesara',
      reads: '„Mynd: {alt}“',
      readsNothing: 'Birtist hér um leið og þú skrifar.',
      save: 'Vista og næsta',
      saveLast: 'Vista og ljúka',
      decorative: 'Skrautmynd',
      skip: 'Sleppa',
      decorativeHelp: 'Skrautmynd bætir engu við textann. Skjálesari fer þá fram hjá henni.',
      reviewed: { one: '{n} mynd yfirfarin', many: '{n} myndir yfirfarnar' },
      stillWaiting: { one: '{n} bíður enn.', many: '{n} bíða enn.' },
      noneWait: 'Engin mynd bíður.',
      rest: 'Haltu áfram núna eða síðar, allt er vistað.',
      allSaved: 'Allt er vistað.',
      next: 'Næstu tíu',
      nextFew: 'Halda áfram',
      again: 'Fara yfir þær sem var sleppt',
      readyBody: 'Alt-textarnir eru í uppköstum og fara á vefinn þegar þú birtir færslurnar.',
      texts: { one: '{n} alt-texti', many: '{n} alt-textar' },
      images: { one: '{n} mynd', many: '{n} myndir' },
      done: 'Engar myndir bíða alt-texta', // Einar's, 2026-12-30
      doneBody: 'Myndir án alt-texta birtast hér þegar þær eru notaðar í færslu.',
      write: 'Skrifa alt-texta',
      // Why an answer was not saved.
      gone: 'Myndin er ekki lengur þar eða komin með alt-texta.',
      goneNext: 'Hér er sú næsta.',
      outdated: 'Uppfæra þarf uppkast færslunnar áður en hægt er að vista. Opnaðu færsluna eða slepptu myndinni.',
      locked: 'Færslan er læst þar til hún birtist á þeim tíma sem var valinn. Slepptu myndinni eða hættu við birtinguna í færslunni.',
      failed: 'Ekki tókst að vista. Reyndu aftur.',
      loadFailed: 'Ekki tókst að sækja myndirnar. Reyndu aftur.',
      entriesFailed: 'Ekki tókst að sækja færslurnar. Alt-textarnir eru vistaðir í uppköstum.',
    },
    // The same release: one file in another's place (MD-02), approved with the design on 2026-12-29 and the rest on 2026-12-30.
    replace: {
      title: 'Skipta um skrá',
      now: 'Núna',
      instead: 'Í staðinn',
      in: { one: 'Skipt verður um hana í {n} færslu', many: 'Skipt verður um hana í {n} færslum' },
      altsStay: 'Alt-textarnir haldast. Lestu þá yfir ef nýja myndin sýnir annað. Myndatexti og ljósmyndari eldri myndarinnar fylgja ekki með.',
      siteLater: 'Vefurinn breytist þegar þú birtir færslurnar. Eldri skráin verður áfram í safninu.',
      cancel: 'Hætta við',
      confirm: 'Skipta um skrá',
      busy: 'Skipti um skrá…',
      done: { one: 'Skipt var um skrá í {n} færslu', many: 'Skipt var um skrá í {n} færslum' },
      none: 'Ekki tókst að skipta um skrá. Reyndu aftur.',
      readyBody: 'Nýja skráin er í uppköstum og fer á vefinn þegar þú birtir færslurnar.',
      kept: 'Hér er eldri skráin enn',
      outdated: 'Uppfæra þarf uppkastið fyrst.',
      locked: 'Færslan er læst þar til hún birtist.',
      conflict: 'Verið var að breyta færslunni.',
      failed: 'Ekki tókst að vista. Reyndu aftur.',
      close: 'Loka',
      loadFailed: 'Ekki tókst að sækja færslurnar. Reyndu aftur.',
      unused: 'Engin færsla notar skrána.',
    },
  },
  // The photo request link (MD-10; decision 120; switch `photo_request`). DRAFT, for Einar's approval, but `sender.kept`, which
  // is his own sentence, word for word. {day}: „14. janúar“; {name}: a file's name, or the name somebody typed.
  photoRequests: {
    title: 'Myndabeiðnir',
    lede: 'Aðsendar myndir fara í safnið þegar þú tekur þær þangað. Þangað til sjá aðeins ritstjórar vefsins þær.',
    empty: 'Engar myndabeiðnir.',
    emptyBody: 'Búðu til hlekk og sendu hann þeim sem á myndirnar.',
    notRead: 'Ekki tókst að sækja myndabeiðnirnar.',
    // In the library, which leads to the requests, and on the start page.
    waiting: { one: '{n} aðsend mynd til yfirferðar', many: '{n} aðsendar myndir til yfirferðar' },
    listed: { one: '{n} myndabeiðni', many: '{n} myndabeiðnir' },
    see: 'Skoða',
    // The dialog.
    ask: 'Biðja um myndir',
    intro: 'Þú færð hlekk til að senda þeim sem á myndirnar. Viðkomandi þarf ekki aðgang að vefstjórninni.',
    asked: 'Hvað vantar?',
    askedExample: 'Þrjár myndir af inngangi hússins',
    lastDay: 'Síðasti dagur',
    shape: 'Lögun',
    shapes: { any: 'Skiptir ekki máli', landscape: 'Á breiddina', portrait: 'Á hæðina', square: 'Ferningur' },
    smallest: 'Minnsta stærð í px',
    optional: '(má sleppa)',
    width: 'Breidd',
    height: 'Hæð',
    make: 'Búa til hlekk',
    // Once it is made: with the link, this one time.
    once: 'Hlekkurinn er ekki sýndur aftur. Allir sem hafa hann geta sent myndir.',
    address: 'Hlekkur á myndabeiðni',
    copy: 'Afrita hlekk',
    copied: 'Hlekkur afritaður',
    copyFailed: 'Ekki tókst að afrita hlekkinn. Veldu hann í reitnum og afritaðu hann þaðan.',
    done: 'Loka glugganum',
    // A request in the list.
    openUntil: 'Opin til {day}',
    closed: 'Lokuð',
    atLeast: 'Minnst {width} × {height} px',
    atLeastWidth: 'Minnst {width} px á breidd',
    atLeastHeight: 'Minnst {height} px á hæð',
    full: 'Engar fleiri myndir komast í þessa beiðni.',
    none: 'Engin mynd bíður yfirferðar.',
    deletedOn: 'Myndir sem bíða eyðast {day}.',
    close: 'Loka beiðni',
    closeQuestion: 'Hlekkurinn hættir að virka og ekki er hægt að opna hann aftur. Myndir sem bíða yfirferðar eru hér áfram í 30 daga.',
    // The tray.
    tray: { one: '{n} mynd til yfirferðar', many: '{n} myndir til yfirferðar' },
    unnamed: 'Mynd án heitis',
    from: 'Frá: {name}',
    pixels: '{width} × {height} px',
    smaller: 'Minni en beðið var um',
    otherShape: 'Önnur lögun en beðið var um',
    notShown: 'Ekki er hægt að sýna myndina.',
    notShownAll: 'Ekki tókst að sækja myndirnar.',
    retry: 'Reyna aftur',
    beingTaken: 'Verið er að taka myndina í safnið.',
    take: 'Taka í safn',
    taking: 'Tek í safn…',
    taken: 'Komin í safnið: {name}',
    seeFile: 'Opna í safni',
    decline: 'Hafna',
    declineTitle: 'Hafna mynd',
    declineQuestion: 'Myndinni „{name}“ er eytt strax. Ekki er hægt að afturkalla það.',
    declineConfirm: 'Já, hafna og eyða',
    declined: 'Mynd hafnað: {name}',
    // It was declined, taken or deleted since the page was read.
    goneSince: 'Bíður ekki lengur yfirferðar: {name}',
    errors: {
      asked: 'Skrifaðu hvað vantar.',
      last_day: 'Veldu dag frá deginum í dag til {day}.',
      side: 'Skrifaðu heila tölu frá 1 til 20.000.',
      too_many: 'Hámarkið er tíu myndabeiðnir í einu. Lokaðu beiðni og farðu yfir myndirnar í henni til að geta búið til nýja.',
      auth: 'Innskráningin er útrunnin. Skráðu þig inn aftur í nýjum flipa og reyndu svo aftur hér.',
      off: 'Myndabeiðnir eru ekki lengur í boði á þessum vef.',
      busy: 'Verið er að taka myndina í safnið. Reyndu aftur eftir nokkrar mínútur.',
      unusable: 'Ekki er hægt að taka þessa mynd í safnið. Þú getur hafnað henni.',
      error: 'Þetta tókst ekki. Reyndu aftur.',
    },
    // The page of somebody who has the link and no account. {site}: the site's name.
    sender: {
      title: 'Myndabeiðni',
      loading: 'Sæki beiðnina…',
      heading: '{site} biður um myndir',
      asked: 'Hvað vantar',
      until: 'Síðasti dagur til að senda er {day}.',
      name: 'Nafnið þitt',
      rights: 'Með því að senda myndirnar staðfestir þú að þú megir deila þeim og að {site} megi nota þær.',
      reach: 'Myndirnar berast ritstjórum vefsins {site}. Upplýsingar í myndunum, svo sem tökustaður, fylgja með.',
      kept: 'Myndum sem ekki eru teknar í myndasafnið er eytt innan 30 daga frá lokun beiðninnar.',
      choose: 'Velja myndir',
      chooseMore: 'Velja fleiri myndir',
      rules: 'JPEG, PNG eða WebP, mest 20 MB hver. Myndirnar eru sendar um leið og þú velur þær.',
      left: { one: 'Hægt er að senda {n} mynd í viðbót.', many: 'Hægt er að senda {n} myndir í viðbót.' },
      noneLeft: 'Ekki er hægt að senda fleiri myndir með þessum hlekk.',
      dropped: { one: '{n} mynd komst ekki að og var ekki send.', many: '{n} myndir komust ekki að og voru ekki sendar.' },
      list: 'Myndirnar þínar',
      running: 'Komnar: {done} af {total}. Hafðu síðuna opna á meðan.',
      arrivedAll: { one: 'Takk. {n} mynd er komin til skila.', many: 'Takk. {n} myndir eru komnar til skila.' },
      failedSome: { one: '{n} mynd komst ekki til skila.', many: '{n} myndir komust ekki til skila.' },
      waiting: 'Í bið',
      sending: 'Sendi… {p} %',
      checking: 'Athuga myndina…',
      arrived: 'Komin',
      again: 'Reyna aftur',
      ended: 'Þessi hlekkur er ekki virkur',
      endedMeanwhile: 'Hlekkurinn er ekki lengur virkur. Ekki er hægt að senda fleiri myndir.',
      failed: 'Þetta tókst ekki. Athugaðu nettenginguna og reyndu aftur.',
      needName: 'Skrifaðu nafnið þitt áður en þú velur myndir.',
      // Why a file was not taken.
      reasons: {
        type: 'Þessi skrá er ekki JPEG, PNG eða WebP.',
        size: 'Myndin er stærri en 20 MB.',
        unreadable: 'Ekki er hægt að lesa þessa mynd.',
        // Refused, and the server doesn't say again why: true of all three above.
        refused: 'Ekki er hægt að taka við þessari mynd.',
        full: 'Komst ekki að. Beiðnin er full.',
        ended: 'Var ekki send. Hlekkurinn er ekki lengur virkur.',
        // It was sent, and the link ended before the server said whether it was let in.
        unsure: 'Óvíst er hvort myndin komst til skila. Hlekkurinn er ekki lengur virkur.',
        connection: 'Ekki tókst að senda myndina.',
      },
    },
  },
  // H2 (DRAFT): „Eyða" and the trash (docs-1.0:docs/plans/2026-12-03-trash.md section 7). `{n}` and `{name}`
  // are filled in by the code; which of a pair of words applies is decided in editor/trash/words.ts
  // (singular when n ends in 1 but not in 11).
  trash: {
    title: 'Ruslakarfa',
    delete: 'Eyða',
    confirmButton: 'Já, eyða',
    cancel: 'Hætta við',
    deleting: 'Eyði…',
    restore: 'Endurheimta',
    restoring: 'Endurheimti…',
    purge: 'Eyða endanlega',
    // Phase C WS3 copy batch, approved by Einar on 2026-12-14: „Eyða endanlega“'s question as a dialog, its title and its line.
    purgeTitle: 'Eyða endanlega?',
    purgeBody: 'Ekki er hægt að afturkalla það.',
    purgeConfirmButton: 'Já, eyða endanlega',
    failed: 'Það tókst ekki. Reyndu aftur.',
    // The entry form's section, on every entry but a singleton.
    entry: {
      title: 'Eyða færslu',
      // Phase C copy batch (DRAFT): the menu item that opens the question.
      menu: 'Eyða færslu…',
      confirm: 'Viltu eyða færslunni? Hún fer í ruslakörfuna og hægt er að endurheimta hana í 30 daga.',
      confirmPublished: 'Viltu eyða færslunni? Hún verður tekin af vef og fer í ruslakörfuna, þar sem hægt er að endurheimta hana í 30 daga.',
      failed: 'Ekki tókst að eyða færslunni. Reyndu aftur.',
      // The page of an entry in the trash (an old link).
      inTrash: 'Þessi færsla er í ruslakörfunni. Endurheimtu hana til að breyta henni.',
      slugTaken: 'Ekki er hægt að endurheimta færsluna: önnur færsla er komin með slóðina hennar.',
      singletonTaken: 'Ekki er hægt að endurheimta færsluna: síðan er þegar til.',
    },
    // A file's page and the library.
    file: {
      title: 'Eyða skrá',
      confirm: 'Viltu eyða skránni? Hún fer í ruslakörfuna og hægt er að endurheimta hana í 30 daga.',
      inUse: 'Ekki er hægt að eyða skránni því hún er í notkun. Fjarlægðu hana fyrst úr þessum færslum:',
      failed: 'Ekki tókst að eyða skránni. Reyndu aftur.',
    },
    library: {
      pick: 'Velja {name}',
      selectedOne: '{n} skrá valin',
      selectedMany: '{n} skrár valdar',
      confirmMany: 'Viltu eyða {n} skrám? Þær fara í ruslakörfuna og hægt er að endurheimta þær í 30 daga.',
      // Phase C WS2 (DRAFT): the question's title for several files, and the bar's name for a screen reader.
      titleMany: 'Eyða {n} skrám',
      selection: 'Valdar skrár',
      trashedOne: '{n} skrá fór í ruslakörfuna.',
      trashedMany: '{n} skrár fóru í ruslakörfuna.',
      inUse: '{name} er í notkun og henni var ekki eytt:',
    },
    // The trash's own page.
    page: {
      // Phase C WS3 copy batch, approved by Einar on 2026-12-14: the dialog's title when the database refuses (Gluggar 3).
      purgeRefusedTitle: 'Ekki hægt að eyða endanlega',
      empty: 'Ruslakarfan er tóm.',
      emptyBody: 'Eyddar færslur og skrár eru geymdar hér í 30 daga.',
      intro: 'Eyddar færslur og skrár eru geymdar hér í 30 daga og eyðast þá sjálfkrafa.',
      image: 'Mynd',
      document: 'Skjal',
      deletedToday: 'Eytt í dag',
      deletedYesterday: 'Eytt í gær',
      deletedDaysOne: 'Eytt fyrir {n} degi',
      deletedDaysMany: 'Eytt fyrir {n} dögum',
      byYou: 'af þér',
      purgeInOne: 'Eyðist sjálfkrafa eftir {n} dag',
      purgeInMany: 'Eyðist sjálfkrafa eftir {n} daga',
      purgeSoon: 'Eyðist sjálfkrafa innan skamms',
      restored: 'Endurheimt.',
      openEntry: 'Opna færsluna',
      openFile: 'Opna skrána',
      purged: 'Eytt endanlega.',
      gone: 'Þetta er ekki lengur í ruslakörfunni.',
      entryInUse: 'Ekki er hægt að eyða færslunni endanlega því vísað er í hana. Fjarlægðu tilvísanirnar fyrst úr þessum færslum:',
      fileInUse: 'Ekki er hægt að eyða skránni endanlega því hún er í notkun. Fjarlægðu hana fyrst úr þessum færslum:',
      stillPublic: 'Eldri útgáfa er enn á vefnum. Hægt verður að eyða endanlega eftir um tvær klukkustundir.',
      inFlight: 'Verið er að taka færsluna af vef. Reyndu aftur eftir smástund.',
    },
  },
  // Media library L5: several files per upload, DRAFT. `{p}`, `{done}`, `{total}`, `{n}`, `{f}` and
  // `{max}` are filled in by the code.
  upload: {
    title: 'Hlaða upp skrám',
    waiting: 'Í bið',
    uploading: 'Hleð upp… {p} %',
    processing: 'Vinn úr skránni…',
    done: 'Lokið',
    failed: 'Ekki tókst að hlaða skránni upp.',
    // LB-32, approved by Einar 2026-12-12: in a module that takes PDF documents.
    typeDocuments: 'Aðeins er hægt að hlaða upp JPEG-, PNG- eða WebP-myndum og PDF-skjölum.',
    // SVG files (decision 122.7), DRAFT for Einar: in a module with an image field that takes them. `typeSvg` also at that field;
    // `typeSvgOnly` where the file is to take an SVG's place. `svg`: why the file was refused, and what to change.
    typeSvg: 'Aðeins er hægt að nota JPEG-, PNG-, WebP- eða SVG-myndir.',
    typeSvgDocuments: 'Aðeins er hægt að hlaða upp JPEG-, PNG-, WebP- eða SVG-myndum og PDF-skjölum.',
    typeSvgOnly: 'Hér er aðeins hægt að nota SVG-mynd.',
    svg: {
      'svg-size': 'SVG-mynd má ekki vera stærri en 1 MB. Einfaldaðu teikninguna og flyttu hana aftur út.',
      'svg-limits': 'Teikningin er of flókin. Einfaldaðu hana og flyttu hana aftur út sem SVG.',
      'svg-style': 'Litir og línur í skránni eru í stílsniði (CSS). Flyttu myndina aftur út sem SVG og veldu „Presentation attributes“ í stað CSS.',
      'svg-text': 'Í skránni er texti sem þarf leturgerð. Breyttu textanum í útlínur („Create outlines“) og flyttu myndina aftur út sem SVG.',
      'svg-picture': 'Inni í skránni er ljósmynd eða önnur mynd. Taktu hana út eða hladdu myndinni upp sem PNG.',
      'svg-program': 'Skráin er vistuð á vinnusniði teikniforritsins. Vistaðu hana sem venjulegt SVG („Plain SVG“ í Inkscape) og hladdu henni upp aftur.',
      'svg-viewbox': 'Í skránni er engin nothæf stærð teikningarinnar (viewBox). Flyttu myndina aftur út sem SVG og hafðu viewBox með.',
      'svg-malformed': 'Ekki er hægt að lesa þessa SVG-skrá. Hún getur verið skemmd eða vistuð á eldra sniði. Flyttu myndina aftur út sem SVG.',
      'svg-content': 'Í skránni er fleira en einföld teikning, til dæmis strikalína, gríma, sía, hreyfing eða tengill. Einfaldaðu hana og flyttu hana aftur út sem SVG.',
    },
    pdfSize: 'PDF-skjal má ekki vera stærra en 50 MB.',
    pdfUnreadable: 'Ekki er hægt að opna þetta PDF-skjal. Það getur verið læst með lykilorði eða skemmt. Vistaðu það aftur sem PDF og reyndu á ný.',
    remove: 'Fjarlægja af lista',
    // Phase V, increment 7 (SI-09); copy approved 2026-12-29: the chosen file is already in the library, the same to the byte. {name} is
    // that file's name there. `see` opens it, `use` takes it, `anyway` uploads another copy.
    identical: 'Þessi skrá er þegar í safninu: {name}',
    see: 'Skoða skrá',
    use: 'Nota skrá',
    anyway: 'Hlaða samt upp',
    // Phase V, increment 7's second release, approved with the design on 2026-12-29: another file in the library has
    // this name. Not the same file, which is `identical` above. The PDF's lines: 2026-12-30.
    sameName: 'Önnur mynd í safninu heitir þetta. Á þessi að koma í hennar stað?',
    sameNameDocument: 'Annað skjal í safninu heitir þetta. Á þetta að koma í þess stað?',
    replace: 'Skipta um mynd',
    replaceDocument: 'Skipta um skjal',
    keepBoth: 'Halda báðum',
    askedOne: '{n} skrá bíður svars.',
    askedMany: '{n} skrár bíða svars.',
    identicalOne: '{n} skrá var þegar í safninu.',
    identicalMany: '{n} skrár voru þegar í safninu.',
    progress: 'Búið að hlaða upp {done} af {total} skrám.',
    resultOne: '{n} skrá er komin í safnið.',
    resultMany: '{n} skrár eru komnar í safnið.',
    failedOne: 'Ekki tókst að hlaða upp {f} skrá.',
    failedMany: 'Ekki tókst að hlaða upp {f} skrám.',
    tooMany: 'Mest er hægt að hlaða upp {max} skrám í einu. Þeim sem voru umfram var sleppt.',
    // Phase V, increment 1 (OB-03), approved by Einar 2026-12-29: after the sentence that says how many arrived,
    // where the search, the filter or the sort in use may hide the new files. Leads to the library, newest first.
    showNewest: 'Sýna nýjustu skrárnar',
  },
  // Media library L6: the library picker in forms, DRAFT. `{n}` is filled in by the code; which of
  // a pair of words applies is decided in editor/media/picker-selection.ts.
  picker: {
    titleOne: 'Velja mynd úr safni',
    titleMany: 'Velja myndir úr safni',
    confirmOne: 'Velja mynd',
    confirmMany: 'Velja {n} myndir',
    selectedOne: '{n} mynd valin',
    selectedMany: '{n} myndir valdar',
    empty: 'Engar myndir í safninu enn. Hladdu upp mynd til að byrja.',
    // The picker's files failed to load. Not in the plan's list.
    loadError: 'Ekki tókst að sækja myndirnar. Reyndu aftur.',
    // Phase C WS2 copy batch (DRAFT): the pane beside the files, and this use's alt text in it.
    pane: 'Valin mynd',
    // Nothing chosen: where a file can be dragged in, and on a touch screen, where it can't.
    paneEmpty: 'Veldu mynd eða dragðu hana hingað', // Phase II.1, approved by Einar on 2026-12-18
    paneEmptyTouch: 'Veldu mynd til að sjá hana hér.',
  },
  // Decision 100 (wording approved by Einar, 2026-12-17): „Tölfræði“, the site's figures from Litljómi's Umami. `{from}`, `{to}`,
  // `{n}` and `{change}` are filled in by the code (editor/analytics/format.ts).
  analytics: {
    title: 'Tölfræði',
    lede: 'Hve margir heimsækja vefinn, hvað þeir skoða og hvaðan þeir koma.',
    ranges: 'Tímabil',
    days: '{n} dagar',
    // The range's first and last day, today included: „10. des. – 17. des. 2026“.
    period: '{from} – {to}',
    loading: 'Sæki tölfræði…',
    // Beside the dates, while figures already shown (read over two minutes ago) are read again.
    refreshing: 'Uppfæri…',
    visitors: 'Gestir',
    visits: 'Heimsóknir',
    pageviews: 'Síðuflettingar',
    // The (i) beside each total: its button's name, and what the total counts, as Umami v3.5.1
    // counts it (decision 100). Visitors are Umami's sessions: a hash of the site, the address,
    // the browser and a salt that changes each month, so the count is an estimate. A visit is
    // counted only if it has a page view; page views count every view, repeats included.
    about: 'Hvað merkir „{metric}“?',
    explain: {
      visitors: 'Áætlaður fjöldi einstakra gesta á vefnum á völdu tímabili. Sami gestur getur talist oftar en einu sinni, sérstaklega yfir lengri tímabil eða ef hann notar mismunandi vafra eða tæki.',
      visits: 'Fjöldi heimsókna á vefinn. Sami gestur getur heimsótt vefinn oftar en einu sinni.',
      pageviews: 'Fjöldi skipta sem síður á vefnum voru skoðaðar. Endurteknar skoðanir telja með.',
    },
    // Against the period before, as Umami compares them; `{change}` is „+12%“ or „−8%“.
    change: '{change} frá fyrra tímabili',
    unchanged: 'Óbreytt frá fyrra tímabili',
    noPrevious: 'Ekkert á fyrra tímabili',
    chart: 'Á dag',
    // The chart's numbers as a table, for a screen reader.
    chartTable: 'Gestir og síðuflettingar á dag',
    // The table's first column, and the name of the chart's day for the keyboard (a slider).
    day: 'Dagur',
    // The chart's tooltip is headed by the day's weekday and date: „Fimmtudagur 17. des. 2026“.
    weekdays: {
      sun: 'Sunnudagur',
      mon: 'Mánudagur',
      tue: 'Þriðjudagur',
      wed: 'Miðvikudagur',
      thu: 'Fimmtudagur',
      fri: 'Föstudagur',
      sat: 'Laugardagur',
    },
    noVisits: 'Engar heimsóknir á tímabilinu.',
    pages: 'Mest skoðuðu síðurnar',
    page: 'Síða',
    noPages: 'Engar síður skoðaðar á tímabilinu.',
    referrers: 'Hvaðan gestir koma',
    referrer: 'Vefur',
    noReferrers: 'Engir gestir komu af öðrum vefjum á tímabilinu.',
    // Phase V, increment 1 (ST-05), approved by Einar 2026-12-29. A service that sends visitors from several
    // hosts (its website, its mobile site, its app) is one row under its plain name, with each host and
    // its own figure beneath, and no total: Umami's figure for a host is its distinct visitors, so two
    // hosts' figures can count one visitor twice (lib/analytics/sources.ts). The (i) beside the heading,
    // shown only when such a row is on the page: its button's name, and what it says.
    groupedAbout: 'Af hverju er engin samtala?',
    groupedExplain: 'Sumar þjónustur senda gesti eftir fleiri en einni leið, til dæmis frá vef og úr appi. Hver leið er sýnd með sinni tölu undir heiti þjónustunnar. Sami gestur getur komið eftir fleiri en einni leið og því eru tölurnar ekki lagðar saman.',
    // The services' plain names, by the key of lib/analytics/sources.ts: proper names, as each service writes its own.
    sources: {
      google: 'Google',
      gmail: 'Gmail',
      gemini: 'Gemini',
      youtube: 'YouTube',
      bing: 'Bing',
      duckduckgo: 'DuckDuckGo',
      yahoo: 'Yahoo',
      ecosia: 'Ecosia',
      brave: 'Brave',
      yandex: 'Yandex',
      baidu: 'Baidu',
      facebook: 'Facebook',
      messenger: 'Messenger',
      instagram: 'Instagram',
      threads: 'Threads',
      whatsapp: 'WhatsApp',
      linkedin: 'LinkedIn',
      x: 'X (Twitter)',
      pinterest: 'Pinterest',
      reddit: 'Reddit',
      tiktok: 'TikTok',
      snapchat: 'Snapchat',
      telegram: 'Telegram',
      bluesky: 'Bluesky',
      chatgpt: 'ChatGPT',
      perplexity: 'Perplexity',
      claude: 'Claude',
      copilot: 'Microsoft Copilot',
      outlook: 'Outlook',
    },
    contacts: 'Haft samband',
    // Decision 122.8 (DRAFT): the heading over the events a tenant's module names, where it gives none of its own.
    actions: 'Aðgerðir á vefnum',
    contactEvents: {
      'form-submit': 'Fyrirspurn send',
      'tel-click': 'Smellt á símanúmer',
      'mailto-click': 'Smellt á netfang',
    },
    // In the panel instead of the figures; nothing else on the page waits on Umami.
    notConfigured: 'Tölfræðin er ekki tengd enn.',
    failed: 'Ekki tókst að sækja tölfræðina. Reyndu aftur eftir smástund.',
  },
  // Phase V, increment 4 (SV-02), approved by Einar, 2026-12-29: the help page (`/t/<tenant>/help`) and the
  // ways to it. The page's heading is `app.help`; its own text, which is long, is in i18n/help.ts.
  help: {
    // The page: the label over its list of anchors, then the headings of its parts. `here` stands
    // over a module's note beside a task, `site` over its notes that belong to no task.
    index: 'Á þessari síðu',
    tasks: 'Leiðbeiningar',
    here: 'Á þessum vef',
    site: 'Um þennan vef',
    contact: 'Hafa samband',
    included: 'Hvað er innifalið',
    // The quiet link from a screen to the task it concerns (ui/HelpLink; in an entry, an item of
    // „Meira“), and its name where it opens in a new tab, beside the work in hand.
    link: 'Leiðbeiningar',
    linkNewTab: 'Leiðbeiningar (opnast í nýjum flipa)',
    // The help dialog's link to the page.
    guide: 'Leiðbeiningar um vefstjórnina',
  },
  notFound: {
    title: 'Síðan fannst ekki',
    back: 'Á forsíðu',
  },
  // M2-19: the page shown when a page fails to load, instead of the framework's English one.
  error: {
    title: 'Eitthvað fór úrskeiðis',
    body: 'Ekki tókst að sýna síðuna. Breytingar sem höfðu verið vistaðar eru óhultar. Reyndu aftur eftir augnablik.',
    retry: 'Reyna aftur',
    // Phase V, increment 4 (approved by Einar, 2026-12-29): where to turn when it does not pass.
    // `{netfang}` is `app.helpEmail`, as a link.
    contact: 'Ef þetta lagast ekki geturðu sent tölvupóst á {netfang}.',
  },
} as const;

export const t: typeof is = is;
