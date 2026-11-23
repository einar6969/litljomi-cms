# LABAK: slugs and old URLs

| | |
|---|---|
| Written | 2026-11-22, first draft |
| State | **Approved by Einar on 2026-11-22** (E1), with [content-model.md](content-model.md) |
| Source | `old-urls.csv` in the Joomla extract (LABAK workspace): 117 URLs built from the old site's database, covering everything the April 2026 crawl saw |
| Implemented in | The site's redirects (`src/core/config/legacy-redirects.ts`, applied by `next.config.ts`) at stage 6. **Verified on labak.litljomi.is on 2026-11-23**: 117 of 117 old addresses as below (10 pages, 41 month archives and 64 articles 308 to a page answering 200; the 2 intentional 404s), at 9.4 and again in the audit |

**Rules (A11):** today's 21 article slugs stay. The 43 older articles get new slugs in the site's convention: short, ASCII, keywords from the title, the year where it tells similar items apart. Letters are transliterated as the Hub's own slug suggestion does (þ → th, ð → d, æ → ae, ö → o, accents dropped). Old URLs redirect permanently (308) to the new page; an obsolete page with no sensible destination answers an intentional 404. Nothing is guessed: what was unclear is under "Checked".

**Checks run on the list below (2026-11-22):** 64 slugs, all different, all matching the Hub's slug rule (`^[a-z0-9]+(?:-[a-z0-9]+)*$`, at most 200), none equal to a test entry's slug on production.

## 1. Pages (12)

| Old URL | Outcome |
|---|---|
| `/index.php` | 308 → `/` |
| `/index.php/frettir` | 308 → `/frettir` |
| `/index.php/felagid` | 308 → `/um-felagid` |
| `/index.php/felagid/sagan` | 308 → `/um-felagid/sagan` |
| `/index.php/felagsmenn` | 308 → `/um-felagid` (the member list is on that page; it has no anchor today) |
| `/index.php/faggreinar` | 308 → `/faggreinar` |
| `/index.php/faggreinar/nam` | 308 → `/faggreinar/nam` |
| `/index.php/faggreinar/loeg` | 308 → `/um-felagid/log` (the old page is LABAK's statutes, "Lög Landssambands bakarameistara", the same text as the new page) |
| `/index.php/hafa-samband` | 308 → `/hafa-samband` |
| `/index.php/kaka-arsins` | 308 → `/kaka-arsins` |
| `/index.php/minar-sidur` | **404**, intentional: the members' login, which has no successor |
| `/index.php/minarsidur` | **404**, intentional: the members' area page, the same |

## 2. Month archives (41)

`/index.php/frettir/itemlist/date/<year>/<month>`, from 2017/2 to 2024/11: one pattern, 308 → `/frettir`. The new site has no archive by month.

## 3. Articles (64)

Each `/index.php/frettir/item/<id>-<alias>` 308 → `/frettir/<slug>`. The rule matches on the id, so the same item under another alias or none (`/item/<id>`) lands on the same article. Titles as in Joomla.

| Id | Joomla date | Title | Slug | | Old URL |
|---|---|---|---|---|---|
| 1 | 2018-11-29 | Fullveldiskaka LABAK fæst víða um land | `fullveldiskaka-faest-vida-um-land` | **new** | `/index.php/frettir/item/1-fullveldiskaka-labak-faest-vidha-um-land` |
| 6 | 2019-02-01 | Ályktun Landssambands bakarameistara vegna þriðja orkupakkans | `alyktun-thridji-orkupakkinn` | **new** | `/index.php/frettir/item/6-alyktun-landssambands-bakarameistara-vegna-thridhja-orkupakkans` |
| 7 | 2019-02-19 | Mennta- og menningarmálaráðherra fær fyrstu Köku ársins | `kaka-arsins-2019-menntamalaradherra` | **new** | `/index.php/frettir/item/7-mennta-og-menningarmalaradhherra-faer-fyrstu-koeku-arsins` |
| 8 | 2018-09-05 | Lágkolvetnafæði dregur úr lífslíkum | `lagkolvetnafaedi-lifslikur` | **new** | `/index.php/frettir/item/8-lagkolvetnafaedhi-dregur-ur-lifslikum` |
| 9 | 2018-11-22 | Súrdeigsbrauð eru vegan þrátt fyrir að innihalda mjólkursýru | `surdeigsbraud-vegan` | **new** | `/index.php/frettir/item/9-surdeigsbraudh-eru-vegan-thratt-fyrir-adh-innihalda-mjolkursyru` |
| 10 | 2018-07-05 | Fullveldiskaka LABAK | `fullveldiskaka-labak` | **new** | `/index.php/frettir/item/10-fullveldiskaka-labak` |
| 11 | 2018-05-31 | Nemakeppni í bakstri 2018 | `nemakeppni-2018` | **new** | `/index.php/frettir/item/11-nemakeppni-i-bakstri-2018` |
| 12 | 2018-03-16 | Íslenska bakaralandsliðið keppir í Danmörku | `bakaralandslidid-danmork-2018` | **new** | `/index.php/frettir/item/12-islenska-bakaralandslidhidh-keppir-i-danmoerku` |
| 13 | 2018-02-22 | Nemakeppni Kornax í bakstri – Forkeppnin haldin 2. mars | `nemakeppni-kornax-forkeppni-2018` | **new** | `/index.php/frettir/item/13-nemakeppni-kornax-i-bakstri-forkeppnin-haldin-2-mars` |
| 14 | 2018-02-22 | Kaka ársins afhent forsætisráðherra Katrínu Jakobsdóttur | `kaka-arsins-2018-katrin-jakobsdottir` | **new** | `/index.php/frettir/item/14-kaka-arsins-afhent-forsaetisradhherra-katrinu-jakobsdottur` |
| 15 | 2017-02-14 | Nýr félagsmaður í LABAK | `nyr-felagsmadur-2017` | **new** | `/index.php/frettir/item/15-nyr-felagsmadhur-i-labak` |
| 16 | 2017-02-17 | Kaka ársins afhent á Bessastöðum | `kaka-arsins-2017-bessastadir` | **new** | `/index.php/frettir/item/16-kaka-arsins-afhent-a-bessastoedhum` |
| 17 | 2017-03-07 | Nemakeppni í bakstri 2017 | `nemakeppni-2017` | **new** | `/index.php/frettir/item/17-nemakeppni-i-bakstri-2017` |
| 18 | 2017-03-07 | Aðalfundur LABAK 2017 | `adalfundur-labak-2017` | **new** | `/index.php/frettir/item/18-adhalfundur-labak-2017` |
| 19 | 2017-03-22 | Kona tekur sæti í stjórn LABAK í fyrsta sinn | `kona-i-stjorn-labak-2017` | **new** | `/index.php/frettir/item/19-kona-tekur-saeti-i-stjorn-labak-i-fyrsta-sinn` |
| 20 | 2017-03-22 | Úrslit í Nemakeppni í bakstri | `nemakeppni-2017-urslit` | **new** | `/index.php/frettir/item/20-urslit-i-nemakeppni-i-bakstri` |
| 21 | 2017-05-10 | Bakarar selja brjóstabollur til styrktar krabbameinsrannsóknum | `brjostabollur-2017` | **new** | `/index.php/frettir/item/21-bakarar-selja-brjostabollur-til-styrktar-krabbameinsrannsoknum` |
| 22 | 2017-06-28 | Bakarar styrkja krabbameinsrannsóknir um 1 milljón króna | `krabbameinsrannsoknir-styrkur-2017` | **new** | `/index.php/frettir/item/22-bakarar-styrkja-krabbameinsrannsoknir-um-1-milljon-krona` |
| 23 | 2017-08-31 | Berjadagar í bakaríum landsins | `berjadagar-2017` | **new** | `/index.php/frettir/item/23-berjadagar-i-bakarium-landsins` |
| 24 | 2017-09-20 | Íslenska bakaralandsliðið keppir í Stokkhólmi um helgina | `bakaralandslidid-stokkholmur-2017` | **new** | `/index.php/frettir/item/24-islenska-bakaralandslidhidh-keppir-i-stokkholmi-um-helgina` |
| 25 | 2017-12-21 | Framtíðarsýn LABAK breytt til að taka af öll tvímæli | `framtidarsyn-labak` | **new** | `/index.php/frettir/item/25-framtidharsyn-labak-breytt-til-adh-taka-af-oell-tvimaeli` |
| 26 | 2018-02-07 | Ungur bakarasveinn hlýtur silfurverðlaun Iðnaðarmannafélagsins í Reykjavík | `silfurverdlaun-idnadarmannafelagsins-2018` | **new** | `/index.php/frettir/item/26-ungur-bakarasveinn-hlytur-silfurverdhlaun-idhnadharmannafelagsins-i-reykjavik` |
| 27 | 2020-02-14 | Iðnaðarráðherra tók á móti köku ársins | `kaka-arsins-2020-idnadarradherra` | **new** | `/index.php/frettir/item/27-idhnadharradhherra-tok-a-moti-koeku-arsins` |
| 28 | 2021-01-12 | Kaka ársins er hraunkaka | `kaka-arsins-2021-hraunkaka` | **new** | `/index.php/frettir/item/28-kaka-arsins-er-hraunkaka` |
| 29 | 2021-06-01 | Ný stjórn Landssambands bakarameistara | `ny-stjorn-labak-2021` | **new** | `/index.php/frettir/item/29-ny-stjorn-landssambands-bakara` |
| 30 | 2022-02-17 | Iðnaðarráðherra fékk fyrstu köku ársins | `kaka-arsins-2022-idnadarradherra` | **new** | `/index.php/frettir/item/30-idhnadharradhherra-fekk-fyrstu-koeku-arsins` |
| 31 | 2021-11-19 | Rúnar Felixson bar sigur úr býtum | `runar-felixson-sigur-2021` | **new** | `/index.php/frettir/item/31-runar-felixson-bar-sigur-ur-bytum` |
| 32 | 2022-05-06 | Aðalfundur Landssambands bakarameistara | `adalfundur-labak-2022` | **new** | `/index.php/frettir/item/32-adhalfundur-landssambands-bakarameistara` |
| 33 | 2022-06-23 | Sigurður í Bernhöftsbakaríi nýr formaður LABAK | `nyr-formadur-labak-2022` | **new** | `/index.php/frettir/item/33-sigurdhur-i-bernhoeftsbakarii-nyr-formadhur-labak` |
| 34 | 2022-10-14 | Karen sigurvergari í Nemakeppni ársins | `nemakeppni-2022-karen` | **new** | `/index.php/frettir/item/34-karen-sigurvergari-i-nemakeppni-arsins` |
| 35 | 2023-01-11 | Brauð ársins 2023 er Kamútsúrdeigsbrauð | `braud-arsins-2023` | **new** | `/index.php/frettir/item/35-braudh-arsins-2023-er-kamutsurdeigsbraudh` |
| 36 | 2023-02-10 | Matvælaráðherra tók á móti fyrstu Köku ársins | `kaka-arsins-2023-matvaelaradherra` | **new** | `/index.php/frettir/item/36-matvaelaradhherra-tok-a-moti-fyrstu-koeku-arsins` |
| 37 | 2023-03-03 | Forðumst fúsk og svarta atvinnustarfsemi | `fordumst-fusk` | **new** | `/index.php/frettir/item/37-fordhumst-fusk-og-svarta-atvinnustarfsemi` |
| 38 | 2023-03-20 | Finnur Guðberg Ívarsson Íslandsmeistari ungbakara | `islandsmeistari-ungbakara-2023` | **new** | `/index.php/frettir/item/38-finnur-gudhberg-ivarsson-islandsmeistari-ungbakara` |
| 39 | 2023-03-28 | Josep Pascual með vinnusmiðju á Íslandi | `josep-pascual-vinnusmidja` | **new** | `/index.php/frettir/item/39-josep-pascual-medh-vinnusmidhju-a-islandi` |
| 40 | 2023-05-30 | Ný stjórn Landssambands bakarameistara | `ny-stjorn-labak-2023` | **new** | `/index.php/frettir/item/40-ny-stjorn-landssambands-bakarameistara` |
| 41 | 2023-05-30 | Sjö bakaranemar þreyttu sveinspróf | `sveinsprof-2023` | **new** | `/index.php/frettir/item/41-sjoe-bakaranemar-threyttu-sveinsprof` |
| 42 | 2023-06-22 | Fagnefnd danskra bakara og kökugerðarmanna í heimsókn | `fagnefnd-danskra-bakara` | **new** | `/index.php/frettir/item/42-fagnefnd-danskra-bakara-og-koekugerdharmanna-i-heimsokn` |
| 43 | 2023-06-23 | Brezel kringlan er bökuð á Íslandi | `brezel-kringlan` | **new** | `/index.php/frettir/item/43-brezel-kringlan-er-boekudh-a-islandi` |
| 44 | 2023-09-18 | Landsliðs bakara í 2. sæti á Norðurlandamótinu | `nordic-cup-2023` | **new** | `/index.php/frettir/item/44-landslidhs-bakara-i-2-saeti-a-nordhurlandamotinu` |
| 45 | 2023-10-01 | Glæsilegustu súrdeigsbrauð landsins | `glaesilegustu-surdeigsbraudin` | **new** | `/index.php/frettir/item/45-glaesilegustu-surdeigsbraudh-landsins` |
| 46 | 2023-10-15 | Hekla Guðrún sigurvegari í Nemakeppni Kornax | `nemakeppni-kornax-2023` | **new** | `/index.php/frettir/item/46-hekla-gudhrun-sigurvegari-i-nemakeppni-kornax` |
| 47 | 2023-10-25 | Formaður Labak í frægðarhöll bakara | `formadur-labak-fraegdarholl` | **new** | `/index.php/frettir/item/47-formadhur-labak-i-fraegdharhoell-bakara` |
| 48 | 2023-11-09 | Heimsins besta croissant! | `heimsins-besta-croissant` | today | `/index.php/frettir/item/48-heimsins-besta-croissant` |
| 49 | 2024-01-03 | Nina Métayer fyrst kvenna sem kökugerðarmaður ársins | `nina-metayer-kokugerdarmadur` | today | `/index.php/frettir/item/49-nina-metayer-fyrst-kvenna-sem-koekugerdharmadhur-arsins` |
| 50 | 2024-01-03 | Hátíðarkveðja frá stjórn Landssambandi bakarameistara | `hatidarkvedja-stjorn-2024` | today | `/index.php/frettir/item/50-hatidharkvedhja-fra-stjorn-landssambandi-bakarameistara` |
| 51 | 2024-01-05 | Galdurinn við að grennast með brauðáti! | `grennast-med-braudati` | today | `/index.php/frettir/item/51-galdurinn-vidh-adh-grennast-medh-braudhati` |
| 52 | 2024-01-24 | Brauð ársins 2024 | `braud-arsins-2024` | today | `/index.php/frettir/item/52-braudh-arsins-2024` |
| 53 | 2024-02-28 | Elíza Reid forsetafrú tók á móti fyrstu Köku ársins | `kaka-arsins-2024-eliza-reid` | today | `/index.php/frettir/item/53-eliza-reid-forsetafru-tok-a-moti-fyrstu-koeku-arsins` |
| 54 | 2024-03-01 | Heimsins frægasta kaka | `heimsins-fraegasta-kaka` | today | `/index.php/frettir/item/54-heimsins-fraegasta-kaka` |
| 55 | 2024-05-10 | Ný stjórn Landssambands bakarameistara | `ny-stjorn-labak-2024` | today | `/index.php/frettir/item/55-ny-stjorn-landssambands-bakarameistara` |
| 56 | 2024-06-03 | Heimsmót ungra bakara haldið á Íslandi | `heimsmot-ungra-bakara-island` | today | `/index.php/frettir/item/56-heimsmot-ungra-bakara-haldidh-a-islandi` |
| 57 | 2024-05-30 | Þrettán nemar þreyttu sveinspróf í bakaraiðn | `thretten-nemar-sveinsprof-2024` | today | `/index.php/frettir/item/57-13-nemar-threyttu-sveinsprof-i-bakaraidhn` |
| 58 | 2024-06-07 | Góður árangur íslenska liðsins á heimsmóti ungra bakara | `heimsmot-ungra-bakara-arangur` | today | `/index.php/frettir/item/58-godhur-arangur-islenska-lidhsins-a-heimsmoti-ungra-bakara` |
| 59 | 2024-08-28 | Anna Gísladóttir, hússtjórnarkennari er fallin frá | `anna-gisladottir-minning` | today | `/index.php/frettir/item/59-anna-gisladottir-husstjornarkennari` |
| 60 | 2024-09-16 | Íslenska liðið náði öðru sæti á Norðurlandamótinu í bakstri | `nordic-cup-2024-sidur-saeti` | today | `/index.php/frettir/item/60-islenska-lidhidh-nadhi-oedhru-saeti-a-nordhurlandamotinu-i-bakstri` |
| 61 | 2024-09-20 | Nýsveinar í bakaraiðn tóku á móti sveinsbréfum sínum | `nysveinar-sveinsbref-2024` | today | `/index.php/frettir/item/61-nysveinar-i-bakaraidhn-toku-a-moti-sveinsbrefum-sinum` |
| 62 | 2024-09-25 | Bakarastéttin fagnar 190 ára sögu | `bakarastettin-190-ara` | today | `/index.php/frettir/item/62-bakarastettin-fagnar-190-ara-soegu` |
| 63 | 2024-10-01 | Þáttur bakaraiðnaðar í menningarsögu Íslands | `bakaraidn-menningarsaga` | today | `/index.php/frettir/item/63-thattur-bakaraidhnadhar-i-menningarsoegu-islands` |
| 64 | 2024-10-10 | LABAK þakkar Árvakri og Sjöfn Þórðardóttur fyrir vandaða umfjöllun | `labak-arvakur-sjofnvidurkenning` | today | `/index.php/frettir/item/64-labak-thakkar-arvakri-og-sjoefn-thordhardottur-fyrir-vandadha-umfjoellun` |
| 65 | 2024-10-17 | Frábær frammistaða í Nemakeppni Kornax | `nemakeppni-kornax-2024` | today | `/index.php/frettir/item/65-frabaer-frammistadha-i-nemakeppni-kornax` |
| 66 | 2024-10-23 | Elisabete Ferreira heimsbakari ársins fyrst kvenna | `elisabete-ferreira-heimsbakari` | today | `/index.php/frettir/item/66-elisabete-ferreira-heimsbakari-arsins-fyrst-kvenna` |
| 67 | 2024-11-01 | 30. Südbak kaupstefnan haldin í Stuttgart | `sudbak-stuttgart-2024` | today | `/index.php/frettir/item/67-30-sued-bak-kaupstefnan-haldin-i-stuttgart` |
| 68 | 2024-11-07 | Hvað fæ ég fyrir minn snúð? | `hvad-fa-eg-fyrir-minn-snud` | today | `/index.php/frettir/item/68-hvadh-fae-eg-fyrir-minn-snudh` |

## 4. Checked, and left to Einar

- **Query-string variants** (`?start=`, `?view=`, `?limitstart=`): the redirects match the path, and the query passes through to a page that ignores it. Nothing to map.
- **`nordic-cup-2024-sidur-saeti`** is today's slug for item 60 ("Íslenska liðið náði öðru sæti…"), though "sidur" doesn't match "öðru". It stays (A11); a different slug would be a decision.
- **Paths outside the database** (Joomla's `component/…` forms, `/images/…` files linked from elsewhere) aren't listed. They answer 404, like any unknown path.
