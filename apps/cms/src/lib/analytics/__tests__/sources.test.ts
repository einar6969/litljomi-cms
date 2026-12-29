// ST-05: referring hosts gathered under one plain name per service, without a figure that the
// gathering made (Einar, 2026-12-29). Umami's figure for a host is its distinct visitors, so two
// hosts' figures can count one visitor twice: a group never has a sum.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { groupSources, serviceOf, SERVICE_KEYS } from '../sources';

const rows = (...pairs: [string, number][]) => pairs.map(([name, visitors]) => ({ name, visitors }));

describe('serviceOf', () => {
  it.each([
    // The several hosts and app identifiers of one service.
    ['facebook.com', 'facebook'],
    ['m.facebook.com', 'facebook'],
    ['l.facebook.com', 'facebook'],
    ['lm.facebook.com', 'facebook'],
    ['fb.me', 'facebook'],
    ['com.facebook.katana', 'facebook'],
    ['instagram.com', 'instagram'],
    ['l.instagram.com', 'instagram'],
    ['com.instagram.android', 'instagram'],
    ['google.com', 'google'],
    ['google.is', 'google'],
    ['google.co.uk', 'google'],
    ['google.com.au', 'google'],
    ['news.google.com', 'google'],
    ['com.google.android.googlequicksearchbox', 'google'],
    ['bing.com', 'bing'],
    ['cn.bing.com', 'bing'],
    ['linkedin.com', 'linkedin'],
    ['is.linkedin.com', 'linkedin'],
    ['lnkd.in', 'linkedin'],
    ['com.linkedin.android', 'linkedin'],
    ['x.com', 'x'],
    ['twitter.com', 'x'],
    ['mobile.twitter.com', 'x'],
    ['t.co', 'x'],
    ['com.twitter.android', 'x'],
    ['youtube.com', 'youtube'],
    ['m.youtube.com', 'youtube'],
    ['youtu.be', 'youtube'],
    ['duckduckgo.com', 'duckduckgo'],
    ['search.yahoo.com', 'yahoo'],
    ['yahoo.co.jp', 'yahoo'],
    ['pinterest.co.uk', 'pinterest'],
    ['com.pinterest', 'pinterest'],
    ['chatgpt.com', 'chatgpt'],
    ['chat.openai.com', 'chatgpt'],
    // A service of its own, though its host stands under another's domain.
    ['mail.google.com', 'gmail'],
    ['com.google.android.gm', 'gmail'],
    ['gemini.google.com', 'gemini'],
    ['messenger.com', 'messenger'],
    ['com.facebook.orca', 'messenger'],
    ['copilot.microsoft.com', 'copilot'],
    // As Umami can store them.
    ['WWW.Facebook.com', 'facebook'],
    ['www.google.com', 'google'],
    ['facebook.com.', 'facebook'],
  ])('%s is %s', (host, key) => expect(serviceOf(host)).toBe(key));

  it.each([
    // A name that only holds a service's name is not the service.
    'notfacebook.com',
    'facebook.com.evil.example',
    'google.example.com',
    'mygoogle.is',
    'x.com.example.org',
    'ax.com',
    'at.co',
    'bing.example',
    // A service's name under an ending that is no country's.
    'google.top',
    'pinterest.xyz',
    'google.app',
    'com.example.facebook',
    'com.google.android.apps.maps',
    'microsoft.com',
    'mbl.is',
    'example.is',
    '',
    'localhost',
  ])('%s belongs to no service', (host) => expect(serviceOf(host)).toBeNull());

  it('has a plain name in the copy for every service, and no name without a service', () => {
    expect(Object.keys(t.analytics.sources).sort()).toEqual([...SERVICE_KEYS].sort());
    for (const key of SERVICE_KEYS) expect(t.analytics.sources[key].trim()).not.toBe('');
  });
});

describe('groupSources', () => {
  const all = { limit: 10, complete: true };

  it('leaves a host of no service as it is, with its own figure', () => {
    expect(groupSources(rows(['mbl.is', 40], ['example.is', 3]), all)).toEqual([
      { service: null, hosts: [{ name: 'mbl.is', visitors: 40 }], visitors: 40 },
      { service: null, hosts: [{ name: 'example.is', visitors: 3 }], visitors: 3 },
    ]);
  });

  it("names a service's one host by the service, with that host's figure, when Umami gave every row", () => {
    expect(groupSources(rows(['google.com', 30], ['mbl.is', 12]), all)).toEqual([
      { service: 'google', hosts: [{ name: 'google.com', visitors: 30 }], visitors: 30 },
      { service: null, hosts: [{ name: 'mbl.is', visitors: 12 }], visitors: 12 },
    ]);
  });

  it('gathers the hosts of one service under it, each with its own figure, and never a total', () => {
    const [facebook] = groupSources(rows(['facebook.com', 120], ['m.facebook.com', 45], ['mbl.is', 20], ['l.facebook.com', 12], ['com.facebook.katana', 4]), all);
    expect(facebook).toEqual({
      service: 'facebook',
      hosts: rows(['facebook.com', 120], ['m.facebook.com', 45], ['l.facebook.com', 12], ['com.facebook.katana', 4]),
      visitors: null,
    });
    // Nothing anywhere is the sum, or any other number Umami did not give.
    const given = new Set([120, 45, 20, 12, 4]);
    for (const source of groupSources(rows(['facebook.com', 120], ['m.facebook.com', 45], ['mbl.is', 20], ['l.facebook.com', 12], ['com.facebook.katana', 4]), all)) {
      if (source.visitors !== null) expect(given.has(source.visitors)).toBe(true);
      for (const host of source.hosts) expect(given.has(host.visitors)).toBe(true);
    }
  });

  it("orders by each row's largest host, a group among single hosts, and keeps Umami's order between equals", () => {
    const sources = groupSources(rows(['mbl.is', 50], ['m.facebook.com', 45], ['google.com', 45], ['facebook.com', 44], ['visir.is', 45], ['l.facebook.com', 60]), all);
    expect(sources.map((s) => s.service ?? s.hosts[0]!.name)).toEqual(['facebook', 'mbl.is', 'google', 'visir.is']);
    // Inside a group, the largest host first.
    expect(sources[0]!.hosts.map((h) => h.name)).toEqual(['l.facebook.com', 'm.facebook.com', 'facebook.com']);
  });

  it('gathers before it cuts: a small host of a service is kept though ten rows stand above it', () => {
    const many = rows(['facebook.com', 100], ...Array.from({ length: 12 }, (_, i): [string, number] => [`vefur-${i}.is`, 90 - i]), ['m.facebook.com', 2]);
    const sources = groupSources(many, all);
    expect(sources).toHaveLength(10);
    expect(sources[0]).toEqual({ service: 'facebook', hosts: rows(['facebook.com', 100], ['m.facebook.com', 2]), visitors: null });
    expect(sources.slice(1).map((s) => s.hosts[0]!.name)).toEqual(Array.from({ length: 9 }, (_, i) => `vefur-${i}.is`));
  });

  it('gives a service no figure of its own when Umami may hold more of its hosts than it gave', () => {
    // As many rows as were asked for: a smaller host of the service may be among those not given.
    expect(groupSources(rows(['google.com', 30], ['mbl.is', 12]), { limit: 10, complete: false })).toEqual([
      { service: 'google', hosts: [{ name: 'google.com', visitors: 30 }], visitors: null },
      // A host of no service is itself, and its figure is its own either way.
      { service: null, hosts: [{ name: 'mbl.is', visitors: 12 }], visitors: 12 },
    ]);
  });

  it('keeps two rows of one host apart from nothing: Umami gives a host once, and a repeat is not added up', () => {
    const [source] = groupSources(rows(['facebook.com', 10], ['facebook.com', 7]), all);
    expect(source).toEqual({ service: 'facebook', hosts: rows(['facebook.com', 10], ['facebook.com', 7]), visitors: null });
  });

  it('is empty for no rows, and cuts to the limit', () => {
    expect(groupSources([], all)).toEqual([]);
    expect(groupSources(rows(['a.is', 3], ['b.is', 2], ['c.is', 1]), { limit: 2, complete: true })).toHaveLength(2);
  });
});
