// Content for the screenshots: pictures, projects (one of them published) and the front page, in the
// workspace tenant of console-admin's arrange-workspace, which retires what an earlier run left.
// `--no-deps` skips this and uses what is there.
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import sharp from 'sharp';
import { t } from '../../src/i18n/is';
import { ageFileChange, arrangeLinks, arrangeWorkspace, clearPhotoRequests, lookHistory, lookNotes, lookPeople, lookStage6, setSwitch } from '../support/console-admin';
import { apiRows, editorHeadersOf } from '../support/editor-api';
import { requireLoopback, SUPABASE_URL } from '../support/local';
import { PERSONA_EMAILS, PERSONA_PASSWORD } from '../support/personas';
import { withComment } from '../support/pictures';
import { submitSignIn } from '../support/sign-in';
import { mark, svgFile } from '../support/marks';
import { expect, test } from '../support/test';
import { LOOK_ALONE_SESSION, LOOK_DEMO_IDS, LOOK_DEMO_SESSION, LOOK_IDS, LOOK_SESSION, picture, type LookDemoIds, type LookIds } from './look';

const TITLES = ['Torgið við höfnina', 'Garður á þaki – svalir og skjól', 'Leiksvæði', 'Skipulagstillaga að nýju útivistarsvæði við ána', 'Stígar', 'Uppkast án myndar'];

test('content', async ({ page }) => {
  const { email } = await arrangeWorkspace();
  await submitSignIn(page, email, PERSONA_PASSWORD);
  await page.waitForURL('**/t/dld');
  mkdirSync(dirname(LOOK_SESSION), { recursive: true });
  await page.context().storageState({ path: LOOK_SESSION });

  await page.goto('/t/dld/assets');
  const run = Date.now().toString(36);
  const upload = page.waitForRequest((r) => r.method() === 'POST' && r.url().startsWith(`${SUPABASE_URL}/storage/`));
  await page.locator('input[type=file]').first().setInputFiles(
    await Promise.all(Array.from({ length: 8 }, async (_, i) => ({ name: `landslag-${run}-${i}.jpg`, mimeType: 'image/jpeg', buffer: await picture(i, run) }))),
  );
  const editor = await editorHeadersOf(await upload);
  let assets: { id: string }[] = [];
  await expect(async () => {
    assets = await apiRows(editor, `asset_list?select=id&filename=like.landslag-${run}*&order=filename`);
    expect(assets).toHaveLength(8);
  }).toPass({ timeout: 60_000 });

  const rpc = async (name: string, body: object) => {
    const response = await fetch(requireLoopback(`${SUPABASE_URL}/rest/v1/rpc/${name}`), {
      method: 'POST',
      headers: { ...editor, 'content-type': 'application/json', 'content-profile': 'api' },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${name} answered ${response.status}: ${text}`);
    return text ? (JSON.parse(text) as unknown) : null;
  };
  const [tenant] = await apiRows<{ id: string }>(editor, 'my_tenants?select=id&slug=eq.dld');
  const items = (values: unknown[]) => values.map((value, i) => ({ _key: `k${i}`, value }));
  const image = (i: number) => ({ _ref: assets[i % assets.length]!.id, _kind: 'asset', alt: i % 2 ? '' : 'Hæðir og himinn' });
  const save = (id: string, data: object, title: string | null) =>
    rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: data, p_schema_version: 1, p_title: title, p_sort_at: null, p_preview_detail: null });

  const projects: string[] = [];
  for (const [i, title] of TITLES.entries()) {
    const id = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'project', p_slug: `verk-${run}-${i}`, p_schema_version: 1 })) as string;
    await save(id, { title, images: items(i === TITLES.length - 1 ? [] : [image(i), image(i + 1), image(i + 2)]) }, title);
    projects.push(id);
  }
  const home = (await rpc('create_singleton_entry', { p_tenant_id: tenant!.id, p_type: 'home', p_schema_version: 1 })) as string;
  await save(home, { slides: items([0, 1, 2, 3].map(image)), featured: items(projects.slice(0, 3).map((_ref) => ({ _ref, _kind: 'entry' }))), slogans: items(['Frá skipulagi niður í minnstu úrlausn']) }, null);
  // A single page whose first text says nothing of which page it is: it is named by its label wherever entries are listed.
  const contact = (await rpc('create_singleton_entry', { p_tenant_id: tenant!.id, p_type: 'contact', p_schema_version: 1 })) as string;
  await save(contact, { email: 'stofa@example.is' }, 'stofa@example.is');

  // Increment 7: a file with a name of its own in the CMS, and a scanned document (a picture on every page).
  await rpc('rename_asset', { p_asset_id: assets[0]!.id, p_name: 'Torgið við höfnina, horft til norðurs' });
  await rpc('rename_asset', { p_asset_id: assets[1]!.id, p_name: 'Garður á þaki' });
  const scanned = await PDFDocument.create();
  const photo = await scanned.embedJpg(await picture(2, run));
  for (let page = 0; page < 3; page += 1) scanned.addPage([595, 842]).drawImage(photo, { x: 0, y: 200, width: 595, height: 446 });
  await page.locator('input[type=file]').first().setInputFiles({ name: 'Fundargerð 1987.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await scanned.save()) });
  let scan = '';
  await expect(async () => {
    const [row] = await apiRows<{ id: string }>(editor, 'asset_list?select=id&name=eq.Fundargerð 1987.pdf&archived_at=is.null&order=created_at.desc&limit=1');
    expect(row).toBeDefined();
    scan = row!.id;
  }).toPass({ timeout: 60_000 });

  // One is published, so the history and „Taka af vef“ have something to show.
  await page.goto(`/t/dld/project/${projects[0]}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.noSite, { timeout: 60_000 });

  // A second one published, then changed, for the publishing controls with unpublished changes (stage 6).
  await page.goto(`/t/dld/project/${projects[1]}`);
  await page.getByRole('button', { name: t.publish.publish, exact: true }).click();
  await expect(page.getByTestId('publish-state')).toHaveText(t.publish.noSite, { timeout: 60_000 });
  await rpc('save_draft', { p_entry_id: projects[1], p_expected_version: 2, p_data: { title: TITLES[1], images: items([image(1)]) }, p_schema_version: 1, p_title: TITLES[1], p_sort_at: null, p_preview_detail: null });

  // Stage 6: the tenant's site (nothing listens there) and its switches, turned on once the publish is
  // done, so no release is built towards it; and three changes no release has read: two on their way,
  // one not seen on the site five minutes after it was made. The teardown turns them off.
  await lookStage6(true);
  // The form in „Hjálp“ (SV-01), for its picture; nothing is sent.
  await setSwitch('dld', 'help_request', true);
  const caption = (i: number, text: string) =>
    rpc('save_asset_details', { p_asset_id: assets[i]!.id, p_focal_x: null, p_focal_y: null, p_default_alt: i % 2 ? null : 'Hæðir og himinn', p_caption: text, p_credit: 'Dagný Land Design' });
  await caption(0, 'Torgið við höfnina, horft til norðurs');
  await caption(1, 'Garður á þaki');
  await ageFileChange(assets[1]!.id);
  await caption(2, 'Leiksvæði');

  // Stage 7: four projects with a week's history each, and four published today (look-history).
  let made = 0;
  const bare = async (name: string, i: number) => {
    const id = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'project', p_slug: `saga-${run}-${made += 1}`, p_schema_version: 1 })) as string;
    await save(id, { title: name, images: items([image(i)]) }, name);
    return id;
  };
  const entries = { clean: await bare('clean', 0), dirty: await bare('dirty', 0), refused: await bare('refused', 0), waiting: await bare('waiting', 0) };
  const others: string[] = [];
  for (const [i, name] of ['Baðhús við Lón', 'Skólagarðurinn', 'Safnreiturinn', 'Gestastofa á Heiði'].entries()) others.push(await bare(name, i));
  const [mine] = await apiRows<{ updated_by: string }>(editor, `entry_list?select=updated_by&id=eq.${projects[2]}`);
  await lookHistory({ entries, others, assets: assets.map((a) => a.id), me: mine!.updated_by });

  // Decision 113.1: four published projects set to leave the site, for the entry, the question and „Á dagskrá“.
  await setSwitch('dld', 'scheduled_withdrawal', true);
  for (const [i, days] of [1, 6, 40, 400].entries()) {
    const at = new Date(Date.now() + days * 86_400_000);
    at.setUTCHours(i ? 23 : 10, i ? 59 : 0, 0, 0);
    await rpc('schedule_unpublish', { p_entry_id: others[i], p_due_at: at.toISOString() });
  }

  // And one that waits to be published, with a list, texts and a time to leave the site to follow.
  await setSwitch('dld', 'scheduled_publishing', true);
  const locked = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'project', p_slug: `birtist-${run}`, p_schema_version: 1 })) as string;
  await save(locked, { title: 'Vetrargarðurinn', lead: 'Upplýstur garður sem er opinn allan veturinn', images: items([image(0), image(1)]) }, 'Vetrargarðurinn');
  const soon = new Date(Date.now() + 86_400_000);
  soon.setUTCHours(9, 0, 0, 0);
  await rpc('schedule_publish', { p_entry_id: locked, p_expected_version: 2, p_due_at: soon.toISOString() });
  await rpc('schedule_unpublish', { p_entry_id: locked, p_due_at: new Date(soon.getTime() + 14 * 86_400_000).toISOString() });

  // ST-03: what the weekly link check would have found, one of each kind and an address in several projects.
  await setSwitch('dld', 'link_check', true);
  await arrangeLinks('dld', [
    { address: 'https://www.example.is/verkefni/2019/skipulagstillaga-vid-hofnina.pdf', state: 'broken', entries: [projects[0]!, projects[1]!, others[0]!, contact], days: 9 },
    { address: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', state: 'broken', entries: [others[1]!], days: 3 },
    { address: 'https://is.example.org/wiki/G%C3%B6ngust%C3%ADgar', state: 'repaired', entries: [projects[1]!], days: 2 },
    { address: 'https://www.example.com/keppnir/urslit', state: 'uncertain', entries: [others[2]!, others[3]!], days: 1 },
  ]);

  // Increment 6: a draft that „Halda minni útgáfu“ replaced, and the one that replaced it, taken over in its turn.
  const replaced = await bare('Bryggjusvæðið', 2);
  const over = (version: number, data: object, title: string) =>
    rpc('save_draft_over', { p_entry_id: replaced, p_expected_version: version, p_data: data, p_schema_version: 1, p_title: title, p_sort_at: null, p_preview_detail: null });
  await over(2, { title: 'Bryggjusvæðið við gömlu höfnina', images: items([image(3), image(4)]) }, 'Bryggjusvæðið við gömlu höfnina');
  await over(3, { title: 'Bryggjan', images: items([image(3)]) }, 'Bryggjan');

  // WR-13: one project for each notice about what was left unsaved.
  const lost = await bare('Göngustígurinn', 4);
  const unsure = await bare('Útsýnispallurinn', 5);

  // Decision 117: a project with notes, which the other editor saved last and has open.
  const noted = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'project', p_slug: `minnispunktar-${run}`, p_schema_version: 1 })) as string;
  await save(noted, { title: 'Garður á þaki', lead: 'Skjólgóður garður á þaki fjölbýlishúss við höfnina', images: items([image(1), image(2)]) }, 'Garður á þaki');
  await lookNotes({ entry: noted, me: mine!.updated_by });

  writeFileSync(LOOK_IDS, JSON.stringify({ ...entries, leaving: others[0]!, locked, replaced, lost, unsure, noted, scan, run, project: projects[0]!, asset: assets[0]!.id, changed: projects[1]!, draft: projects[2]!, bare: projects.at(-1)!, pending: assets[2]!.id } satisfies LookIds));
});

test('the one editor of a site', async ({ page }) => {
  await submitSignIn(page, PERSONA_EMAILS.editor_labak, PERSONA_PASSWORD);
  await page.waitForURL('**/t/labak');
  mkdirSync(dirname(LOOK_ALONE_SESSION), { recursive: true });
  await page.context().storageState({ path: LOOK_ALONE_SESSION });
});

test('content on demo', async ({ page }) => {
  await submitSignIn(page, PERSONA_EMAILS.editor_demo, PERSONA_PASSWORD);
  await page.waitForURL('**/t/demo');
  mkdirSync(dirname(LOOK_DEMO_SESSION), { recursive: true });
  await page.context().storageState({ path: LOOK_DEMO_SESSION });

  await page.goto('/t/demo/assets');
  const run = Date.now().toString(36);
  const upload = page.waitForRequest((r) => r.method() === 'POST' && r.url().startsWith(`${SUPABASE_URL}/storage/`));
  // The gallery asks for 1600 px of width: one picture under it, one over.
  const wide = withComment(await sharp(await picture(3, run)).resize(2000, 1500).jpeg().toBuffer(), run);
  await page.locator('input[type=file]').first().setInputFiles([
    { name: `litil-${run}.jpg`, mimeType: 'image/jpeg', buffer: await picture(1, run) },
    { name: `stor-${run}.jpg`, mimeType: 'image/jpeg', buffer: wide },
  ]);
  const editor = await editorHeadersOf(await upload);
  let assets: { id: string; filename: string }[] = [];
  await expect(async () => {
    assets = await apiRows(editor, `asset_list?select=id,filename&filename=like.*-${run}.jpg&order=filename`);
    expect(assets).toHaveLength(2);
  }).toPass({ timeout: 60_000 });

  const rpc = async (name: string, body: object) => {
    const response = await fetch(requireLoopback(`${SUPABASE_URL}/rest/v1/rpc/${name}`), {
      method: 'POST',
      headers: { ...editor, 'content-type': 'application/json', 'content-profile': 'api' },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`${name} answered ${response.status}: ${text}`);
    return text ? (JSON.parse(text) as unknown) : null;
  };
  const [tenant] = await apiRows<{ id: string }>(editor, 'my_tenants?select=id&slug=eq.demo');
  // Titles late in the alphabet: a reference picker reads the first 200 by title, and these stay out of the specs' way.
  const event = async (slug: string, title: string, data: object) => {
    const id = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'event', p_slug: `${slug}-${run}`, p_schema_version: 1 })) as string;
    await rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: { title, startDate: '2027-05-10', ...data }, p_schema_version: 1, p_title: title, p_sort_at: null, p_preview_detail: null });
    return id;
  };
  const video = (title: string) => ({ videos: [{ _key: 'v0', value: { url: 'https://vimeo.com/1', title, still: null } }] });
  const long = 'Upptaka frá vorhátíðinni í Hörpu þar sem kórinn og hljómsveitin fluttu saman ný og gömul lög fyrir fullum sal. ';
  const photos = () => ({ gallery: [assets[0]!, assets[1]!].map((asset, i) => ({ _key: `p${i}`, value: { _ref: asset.id, _kind: 'asset', alt: i ? 'Salurinn séður frá sviðinu' : 'Kórinn á sviðinu' } })) });
  // „Deila forskoðun“ (PP-01): the key is made here, as the server makes it.
  await setSwitch('demo', 'shared_preview', true);
  const keyed = (page = '/shared-preview') => {
    const key = randomBytes(32).toString('base64url');
    return { hash: createHash('sha256').update(key).digest('hex'), path: `${page}#${key}` };
  };
  const [link, ended] = [keyed(), keyed()];
  const shared = await event('deilt', 'Þorláksmessutónleikar', { location: 'Harpa' });
  const share = (hash: string) => rpc('share_preview', { p_entry_id: shared, p_expected_version: 2, p_question: 'Er dagsetningin rétt og er staðurinn réttur?', p_key_hash: hash });
  await share(ended.hash);
  await share(link.hash);
  // MD-10: three requests for photos, the keys made here as above; what was sent comes by the sender's own page, at the end.
  await clearPhotoRequests('demo');
  await setSwitch('demo', 'photo_request', true);
  const [door, garden, hall] = [keyed('/photo-request'), keyed('/photo-request'), keyed('/photo-request')];
  const ask = (hash: string, asked: string, over: object = {}) => rpc('open_photo_request', { p_tenant_id: tenant!.id, p_asked: asked, p_last_day: null, p_shape: null, p_min_width: null, p_min_height: null, p_key_hash: hash, ...over });
  await ask(door.hash, 'Þrjár myndir af inngangi hússins, helst í dagsbirtu og án bíla.', { p_shape: 'landscape', p_min_width: 1000, p_min_height: 700 });
  await ask(garden.hash, 'Myndir frá garðveislunni í sumar', { p_last_day: new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10) });
  const closedRequest = await ask(hall.hash, 'Myndir af salnum eftir breytingar');
  // Decision 122.7: a light and a dark mark as SVG files, each a partner's logo.
  await page.locator('input[type=file]').first().setInputFiles([svgFile(`merki-dokkt-${run}.svg`, mark('#171717', run)), svgFile(`merki-ljost-${run}.svg`, mark('#ffffff', run))]);
  let marks: { id: string; filename: string }[] = [];
  await expect(async () => {
    marks = await apiRows(editor, `asset_list?select=id,filename&filename=like.merki-*-${run}.svg&order=filename`);
    expect(marks).toHaveLength(2);
  }).toPass({ timeout: 60_000 });
  const marked = async (title: string, asset: string) => {
    const id = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'partner', p_slug: null, p_schema_version: 1 })) as string;
    await rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: { title, logo: { _ref: asset, _kind: 'asset', alt: 'Merki félagsins' } }, p_schema_version: 1, p_title: title, p_sort_at: null, p_preview_detail: null });
    return id;
  };
  const ids: LookDemoIds = {
    lightMark: await marked('Ljósasmiðjan', marks[1]!.id),
    darkMark: await marked('Myrkrasmiðjan', marks[0]!.id),
    lightFile: marks[1]!.id,
    askedAt: door.path,
    askedClosedAt: hall.path,
    share: await event('deila', 'Þrettándabrenna', { location: 'Harpa' }),
    shared,
    sharedAt: link.path,
    endedAt: ended.path,
    help: await event('hjalp', 'Þjóðlagasmiðja', { endDate: '2027-05-01', category: 'workshop', location: 'Harpa' }),
    near: await event('nalaegt', 'Þjóðlagakvöld', { program: video(long.repeat(2).slice(0, 172)) }),
    over: await event('yfir', 'Þorrablót', { program: video(long.repeat(2).slice(0, 212)) }),
    target: await event('markmid', 'Þrettándagleði', { program: { intro: 'Kvöldstund með söng og dansi við höfnina fyrir alla fjölskylduna.' } }),
    gallery: await event('myndir', 'Þjóðhátíðardagskrá', { program: photos() }),
    alt: await event('alt', 'Þjóðdansakvöld', { program: photos() }),
    address: await event('fylgir', 'Sumartónleikar við höfnina', { location: 'Miðbakki' }),
    chosen: await event('valin', 'Hausttónleikar í Hörpu', { location: 'Harpa' }),
  };
  // Decision 122.6: an address that follows the title, and one that was chosen, as they read on a site. Those of earlier content make room.
  for (const old of await apiRows<{ id: string }>(editor, 'entry_list?select=id&type=eq.event&archived_at=is.null&slug=in.(sumartonleikar-vid-hofnina,hausttonleikar)')) await rpc('trash_entry', { p_entry_id: old.id });
  await rpc('set_slug', { p_entry_id: ids.address, p_slug: 'sumartonleikar-vid-hofnina' });
  await rpc('choose_slug', { p_entry_id: ids.chosen, p_slug: 'hausttonleikar', p_chosen: true });
  writeFileSync(LOOK_DEMO_IDS, JSON.stringify(ids));
  // Two answers by the reader's own page, and the draft changed after them.
  const r = t.sharedPreview.reader;
  // An answer needs the preview opened first. No site is up here, so another page stands in for it.
  await page.route('**/api/shared-preview/open', (route) => route.fulfill({ json: { url: new URL('/login', page.url()).href, copy: 1 } }));
  for (const [name, verdict, field, comment] of [
    ['Jóna Jónsdóttir', r.change, r.whatChange, 'Tónleikarnir byrja klukkan átta en ekki sjö. Annað er rétt.'],
    ['Páll Pálsson', r.ok, r.comment, ''],
  ] as const) {
    // A new page each time: the same address with another fragment is no load.
    await page.goto('about:blank');
    await page.goto(link.path);
    const preview = page.waitForEvent('popup');
    await page.getByRole('button', { name: r.open }).click();
    await (await preview).close();
    await page.getByRole('radio', { name: verdict }).check();
    await page.getByLabel(r.name).fill(name);
    await page.getByLabel(field).fill(comment);
    await page.getByRole('button', { name: r.send }).click();
    await expect(page.getByRole('heading', { name: r.thanks })).toBeVisible();
  }
  await rpc('save_draft', { p_entry_id: shared, p_expected_version: 2, p_data: { title: 'Þorláksmessutónleikar', startDate: '2027-05-11', location: 'Harpa' }, p_schema_version: 1, p_title: 'Þorláksmessutónleikar', p_sort_at: null, p_preview_detail: null });
  const small = await sharp(await picture(4, run)).resize(600, 450).jpeg().toBuffer();
  const tall = await sharp(await picture(5, run)).resize(1000, 1400, { fit: 'cover' }).jpeg().toBuffer();
  for (const [path, name, files] of [
    [door.path, 'Jóna Jónsdóttir', [['inngangur-ad-framan.jpg', await picture(0, run)], ['IMG_2041.jpg', small], ['Inngangurinn séður frá bílastæðinu við aðalgötuna.jpg', tall], ['IMG_2043.jpg', await picture(6, run)]]],
    [hall.path, 'Páll Pálsson', [['salur.jpg', await picture(2, run)]]],
  ] as const) {
    await page.goto('about:blank');
    await page.goto(path);
    await page.getByLabel(t.photoRequests.sender.name).fill(name);
    await page.getByTestId('photo-chooser').setInputFiles(files.map(([file, buffer]) => ({ name: file, mimeType: 'image/jpeg', buffer })));
    await expect(page.locator('[data-testid="photo-line"][data-state="arrived"]')).toHaveCount(files.length, { timeout: 30_000 });
  }
  await rpc('close_photo_request', { p_request_id: closedRequest });
  // ST-01: „Svona birtist færslan“ in an event's „Meira“.
  await setSwitch('demo', 'share_card', true);

  // Increment 8: partners to go stale, events a colleague has changed and left notes on, and one for the trash.
  for (const [i, name] of ['Hljómahöllin', 'Bakaríið við höfnina', 'Vélsmiðjan'].entries()) {
    const id = (await rpc('create_entry', { p_tenant_id: tenant!.id, p_type: 'partner', p_slug: null, p_schema_version: 1 })) as string;
    await rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: { title: `${name} ${i + 1}` }, p_schema_version: 1, p_title: `${name} ${i + 1}`, p_sort_at: null, p_preview_detail: null });
  }
  const events: string[] = [];
  for (const [i, name] of ['Þakkargjörð', 'Þorláksmessa', 'Þrettándabrenna', 'Þorraþræll', 'Þjóðsagnakvöld', 'Þangskurðardagur', 'Þúfnaganga', 'Þvottadagur'].entries()) events.push(await event(`folk-${i}`, name, {}));
  const waiting: string[] = [];
  for (const [i, name] of ['Hafnardagar', 'Jólamarkaður', 'Kvöldganga', 'Sumarhátíð', 'Vetrarsund', 'Vorhreinsun'].entries()) waiting.push(await event(`bidur-${i}`, name, {}));
  // A picture without an alt text, and the site's one „Site info“, so that every kind of line waits.
  await event('an-alt', 'Ljósmyndasýning', { gallery: [{ _key: 'p0', value: { _ref: assets[0]!.id, _kind: 'asset', alt: '' } }] });
  const info = await apiRows(editor, 'entry_list?select=id&type=eq.site-info&archived_at=is.null');
  if (info.length === 0) {
    const id = (await rpc('create_singleton_entry', { p_tenant_id: tenant!.id, p_type: 'site-info', p_schema_version: 1 })) as string;
    await rpc('save_draft', { p_entry_id: id, p_expected_version: 1, p_data: {}, p_schema_version: 1, p_title: null, p_sort_at: null, p_preview_detail: null });
  }
  await lookPeople({ events, waiting, trash: await event('rusl', 'Þurrkdagur', {}) });
});
