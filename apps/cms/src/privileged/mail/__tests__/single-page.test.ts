// The mails about an entry name a page there is one of by its label, as the lists do: the first text in it, an
// address say, does not tell the reader which page the mail is about.
import { isSingleton } from '@litljomi/cms-schema';
import { expect, it, vi } from 'vitest';
import { modules } from '@/modules/registry';

vi.mock('server-only', () => ({}));
const { answerMail } = await import('../answer-mail');
const { publicationMail } = await import('../publication-mail');
const { publishMail } = await import('../publish-mail');
const { withdrawalMail } = await import('../withdrawal-mail');

// The module and its types come from the registry: no client's name in core.
const manifest = modules.find((m) => m.types.some((type) => isSingleton(m, type.name)) && m.types.some((type) => !isSingleton(m, type.name)))!;
const single = manifest.types.find((type) => isSingleton(manifest, type.name))!;
const listed = manifest.types.find((type) => !isSingleton(manifest, type.name))!;
const ORIGIN = new URL('https://cms.example.is');
const claim = (type: string) => ({ tenantSlug: manifest.tenant, tenantName: 'Vefur', entry: { id: '00000000-0000-4000-8000-0000000000c1', type, title: 'a@b.example' } });

it.each([
  ['a publish not confirmed', (type: string) => publishMail('publish_unconfirmed', 'trying', claim(type), ORIGIN)],
  ['a publish confirmed', (type: string) => publishMail('publish_resolved', 'confirmed', claim(type), ORIGIN)],
  ['a publication that failed', (type: string) => publicationMail(claim(type), ORIGIN)],
  ['a withdrawal that failed', (type: string) => withdrawalMail('failed', claim(type), ORIGIN)],
  ['a withdrawal not confirmed', (type: string) => withdrawalMail('unconfirmed', claim(type), ORIGIN)],
  ['an answer to a preview', (type: string) => answerMail(claim(type), ORIGIN)],
])('%s', (_name, mail) => {
  const { subject, text, html } = mail(single.name);
  const said = [subject, text, html].join('\n');
  expect(said).toContain(single.label);
  expect(said).not.toContain('a@b.example');
  expect(mail(listed.name).text).toContain('a@b.example');
});
