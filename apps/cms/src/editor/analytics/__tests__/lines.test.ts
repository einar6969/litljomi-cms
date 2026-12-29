// ST-05: what „Tölfræði“'s two lists say for each row, in plain words where there are any.
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { pageLines, sourceLines } from '../lines';

describe('pageLines', () => {
  it("names a page by its published entry's title, with its address as the whole of it", () => {
    expect(pageLines([{ name: '/verk/2024/hus', visitors: 40, title: 'Hús við sjóinn' }])).toEqual([
      { key: '/verk/2024/hus', name: 'Hús við sjóinn', mono: false, tip: '/verk/2024/hus', visitors: 40, level: 'row' },
    ]);
  });

  it("leaves an address that is no entry's as it is, and calls the root the site's front page", () => {
    expect(pageLines([{ name: '/', visitors: 90 }, { name: '/um-okkur', visitors: 12 }])).toEqual([
      { key: '/', name: t.home.frontPage, mono: false, tip: '/', visitors: 90, level: 'row' },
      { key: '/um-okkur', name: '/um-okkur', mono: true, tip: '/um-okkur', visitors: 12, level: 'row' },
    ]);
  });

  it("names the root by its entry's title where the front page is an entry", () => {
    expect(pageLines([{ name: '/', visitors: 90, title: 'Forsíða' }])[0]).toMatchObject({ name: 'Forsíða', tip: '/' });
  });

  it("keeps one row for each address, in Umami's order, though two have one title", () => {
    const lines = pageLines([
      { name: '/frettir/a', visitors: 9, title: 'Frétt' },
      { name: '/frettir/a/', visitors: 4, title: 'Frétt' },
    ]);
    expect(lines.map((l) => [l.key, l.name, l.tip, l.visitors])).toEqual([
      ['/frettir/a', 'Frétt', '/frettir/a', 9],
      ['/frettir/a/', 'Frétt', '/frettir/a/', 4],
    ]);
  });
});

describe('sourceLines', () => {
  it('shows a host of no service as it is', () => {
    expect(sourceLines([{ service: null, hosts: [{ name: 'mbl.is', visitors: 40 }], visitors: 40 }])).toEqual([{ key: 'mbl.is', name: 'mbl.is', mono: true, tip: 'mbl.is', visitors: 40, level: 'row' }]);
  });

  it("shows a service with one host under its plain name, with that host's figure and the host as the whole of it", () => {
    expect(sourceLines([{ service: 'google', hosts: [{ name: 'google.com', visitors: 30 }], visitors: 30 }])).toEqual([{ key: 'google', name: 'Google', mono: false, tip: 'google.com', visitors: 30, level: 'row' }]);
  });

  it("shows a service with several hosts as its name without a figure, and each host with its own beneath", () => {
    const lines = sourceLines([
      {
        service: 'facebook',
        hosts: [
          { name: 'facebook.com', visitors: 120 },
          { name: 'm.facebook.com', visitors: 45 },
          { name: 'com.facebook.katana', visitors: 4 },
        ],
        visitors: null,
      },
    ]);
    expect(lines).toEqual([
      { key: 'facebook', name: 'Facebook', mono: false, tip: 'Facebook', visitors: null, level: 'group' },
      { key: 'facebook:facebook.com', name: 'facebook.com', mono: true, tip: 'facebook.com', visitors: 120, level: 'host', of: 'Facebook' },
      { key: 'facebook:m.facebook.com', name: 'm.facebook.com', mono: true, tip: 'm.facebook.com', visitors: 45, level: 'host', of: 'Facebook' },
      { key: 'facebook:com.facebook.katana', name: 'com.facebook.katana', mono: true, tip: 'com.facebook.katana', visitors: 4, level: 'host', of: 'Facebook' },
    ]);
    // No line carries a number that is not a host's own: never 169.
    expect(lines.map((l) => l.visitors)).toEqual([null, 120, 45, 4]);
  });

  it("keeps a service's one host under its name without a figure of the service's, where Umami may hold more", () => {
    expect(sourceLines([{ service: 'google', hosts: [{ name: 'google.com', visitors: 500 }], visitors: null }]).map((l) => [l.name, l.visitors, l.level])).toEqual([
      ['Google', null, 'group'],
      ['google.com', 500, 'host'],
    ]);
  });

  it('shows the hosts as they are for a service this page has no name for', () => {
    // A newer server may know a service that an open page's copy does not.
    expect(sourceLines([{ service: 'nytt', hosts: [{ name: 'nytt.example', visitors: 5 }, { name: 'm.nytt.example', visitors: 2 }], visitors: null }])).toEqual([
      { key: 'nytt.example', name: 'nytt.example', mono: true, tip: 'nytt.example', visitors: 5, level: 'row' },
      { key: 'm.nytt.example', name: 'm.nytt.example', mono: true, tip: 'm.nytt.example', visitors: 2, level: 'row' },
    ]);
    // Not a property of every object.
    expect(sourceLines([{ service: 'toString', hosts: [{ name: 'a.example', visitors: 1 }], visitors: 1 }])[0]).toMatchObject({ name: 'a.example', mono: true });
  });

  it('keeps the order given', () => {
    const sources = [
      { service: 'facebook', hosts: [{ name: 'facebook.com', visitors: 120 }, { name: 'm.facebook.com', visitors: 45 }], visitors: null },
      { service: null, hosts: [{ name: 'mbl.is', visitors: 80 }], visitors: 80 },
      { service: 'google', hosts: [{ name: 'google.com', visitors: 30 }], visitors: 30 },
    ];
    expect(sourceLines(sources).map((l) => l.name)).toEqual(['Facebook', 'facebook.com', 'm.facebook.com', 'mbl.is', 'Google']);
  });
});
