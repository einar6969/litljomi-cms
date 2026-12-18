// @vitest-environment jsdom
// The list's summary wording (EntryCells.entrySummary) and a row's picture (EntryThumb).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const previews = vi.hoisted(() => ({ answers: new Map<string, (v: unknown) => void>() }));
vi.mock('../media/preview-loader', () => ({
  loadAssetPreview: (_tenant: string, id: string) => new Promise((resolve) => previews.answers.set(id, resolve)),
}));

const { entrySummary } = await import('../EntryCells');
const { EntryThumb } = await import('../EntryThumb');

describe('entrySummary', () => {
  it('takes the singular for 1, 21, 101 and 121, the plural for 11 and 111', () => {
    expect([1, 21, 101, 121].map((n) => entrySummary(n, n, 200))).toEqual(['1 færsla', '21 færsla', '101 færsla', '121 færsla']);
    expect([0, 2, 11, 111].map((n) => entrySummary(n, n, 200))).toEqual(['0 færslur', '2 færslur', '11 færslur', '111 færslur']);
  });

  it('says the list is cut only when it shows its limit and there are more', () => {
    expect(entrySummary(200, 200, 200)).toBe('200 færslur');
    expect(entrySummary(200, 243, 200)).toBe('Sýni 200 af 243 færslum');
    expect(entrySummary(200, 221, 200)).toBe('Sýni 200 af 221 færslu');
    expect(entrySummary(5, 6, 200)).toBe('6 færslur');
  });
});

describe('EntryThumb', () => {
  let box: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    previews.answers.clear();
    box = document.createElement('div');
    root = createRoot(box);
  });
  afterEach(() => act(() => root.unmount()));

  it('keeps its box empty until the thumbnail comes, then shows it at the focal point', async () => {
    await act(async () => root.render(<EntryThumb tenantSlug="acme" assetId="a1" />));
    expect(box.querySelector('.row-thumb')!.innerHTML).toBe('');
    await act(async () => previews.answers.get('a1')!({ ok: true, url: 'https://x/t.webp', thumbnail: true, defaultAlt: null, focalX: 0.25, focalY: null }));
    const img = box.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('https://x/t.webp');
    expect(img.getAttribute('alt')).toBe('');
    expect(img.style.objectPosition).toBe('25% 50%');
  });

  it('stays empty without a file, when the thumbnail cannot be had, and for an answer that comes after the file changed', async () => {
    await act(async () => root.render(<EntryThumb tenantSlug="acme" assetId={null} />));
    expect(previews.answers.size).toBe(0);
    await act(async () => root.render(<EntryThumb tenantSlug="acme" assetId="a2" />));
    await act(async () => previews.answers.get('a2')!({ ok: false, code: 'error' }));
    expect(box.querySelector('img')).toBeNull();
    await act(async () => root.render(<EntryThumb tenantSlug="acme" assetId="a3" />));
    await act(async () => root.render(<EntryThumb tenantSlug="acme" assetId="a4" />));
    await act(async () => previews.answers.get('a3')!({ ok: true, url: 'https://x/old.webp', thumbnail: true, defaultAlt: null, focalX: null, focalY: null }));
    expect(box.querySelector('img')).toBeNull();
  });

  it('never shows a file that has no thumbnail in its full size', async () => {
    await act(async () => root.render(<EntryThumb tenantSlug="acme" assetId="a5" />));
    await act(async () => previews.answers.get('a5')!({ ok: true, url: 'https://x/original.jpg', thumbnail: false, defaultAlt: null, focalX: null, focalY: null }));
    expect(box.querySelector('img')).toBeNull();
  });

  it('asks once more when a picture’s address has expired, and not when a fresh one fails', async () => {
    vi.useFakeTimers();
    try {
      const answer = (url: string) => act(async () => previews.answers.get('a6')!({ ok: true, url, thumbnail: true, defaultAlt: null, focalX: null, focalY: null }));
      const fail = () => act(async () => void box.querySelector('img')!.dispatchEvent(new Event('error')));
      await act(async () => root.render(<EntryThumb tenantSlug="acme" assetId="a6" />));
      await answer('https://x/1.webp');
      vi.advanceTimersByTime(11 * 60_000);
      previews.answers.clear();
      await fail();
      expect([...previews.answers.keys()]).toEqual(['a6']);
      await answer('https://x/2.webp');
      expect(box.querySelector('img')!.getAttribute('src')).toBe('https://x/2.webp');
      previews.answers.clear();
      await fail();
      expect(previews.answers.size).toBe(0);
      expect(box.querySelector('img')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
