import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { is } from '@/i18n/is';
import { modules } from '@/modules/registry';
import { buildHelp } from '../build';
import { HelpView } from '../HelpView';

// SV-02: the page as it is rendered. A screen's link lands on a task by its anchor, so every task is
// an element with its topic as its id, open as it stands (nothing to press before it can be read).

const html = (tenant: string) => renderToStaticMarkup(<HelpView page={buildHelp(modules.find((m) => m.tenant === tenant), { autoReleases: true })} />);
const idsIn = (markup: string) => [...markup.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]!);
const anchorsIn = (markup: string) => [...markup.matchAll(/ href="#([^"]+)"/g)].map((match) => match[1]!);

describe('the help page', () => {
  it('has one heading, „Hjálp“, and its parts in their order', () => {
    const markup = html('dld');
    expect(markup.match(/<h1/g)).toHaveLength(1);
    expect(markup).toContain(`<h1>${is.app.help}</h1>`);
    const order = [is.help.tasks, is.help.site, is.help.contact, is.help.included].map((heading) => markup.indexOf(`class="help-h">${heading}</h2>`));
    expect(order.every((at) => at !== -1)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it.each(modules.map((m) => m.tenant))('%s: every task is an element under its topic, and every link on the page lands on one', (tenant) => {
    const page = buildHelp(modules.find((m) => m.tenant === tenant), { autoReleases: true });
    const markup = html(tenant);
    const ids = idsIn(markup);
    expect(new Set(ids).size).toBe(ids.length);
    for (const task of page.tasks) expect(markup).toContain(`<section id="${task.id}" class="help-task"`);
    const anchors = anchorsIn(markup);
    expect(anchors).toEqual([...page.tasks.map((task) => task.id), ...(page.notes.length > 0 ? ['site'] : []), 'contact', 'included']);
    for (const anchor of anchors) expect(ids).toContain(anchor);
  });

  it('shows a task\'s lines as they stand, with nothing closed', () => {
    const markup = html('demo');
    expect(markup).not.toMatch(/<details|hidden|aria-expanded/);
    expect(markup).toContain('<li>Veldu „Birta“ þegar færslan er tilbúin.');
  });

  it('puts a module\'s note beside its task under „Á þessum vef“, and the others under „Um þennan vef“', () => {
    const markup = html('demo');
    const ordering = markup.slice(markup.indexOf('<section id="ordering"'), markup.indexOf('<section id="trash"'));
    expect(ordering).toContain(`${is.help.here}</h4><p class="help-note">Röðin í „Partners“ er röðin á síðunni /partners á prufuvefnum.</p>`);
    const site = markup.slice(markup.indexOf('<section id="site"'), markup.indexOf('<section id="contact"'));
    expect(site).toContain('<strong>Prufuvefur. </strong>Þetta er prufuvefur Litljóma.');
  });

  it('has no part for a site\'s own notes where the module has none outside a task', () => {
    const markup = renderToStaticMarkup(<HelpView page={buildHelp(undefined, { autoReleases: true })} />);
    expect(markup).not.toContain('id="site"');
    expect(markup).not.toContain('help-here');
    expect(markup).not.toContain('id="analytics"');
    expect(markup).not.toContain('id="ordering"');
  });

  it('gives the help address as a link that writes to it, and names no form', () => {
    const markup = html('labak');
    const contact = markup.slice(markup.indexOf('<section id="contact"'), markup.indexOf('<section id="included"'));
    expect(contact).toContain(`<a class="help-mail" href="mailto:${is.app.helpEmail}">${is.app.helpEmail}</a>`);
    expect(contact).not.toMatch(/<form|<button|<input|<textarea/);
  });
});
