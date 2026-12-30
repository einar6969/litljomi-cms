// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePreviewPages } from '../publish/use-preview-pages';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// The pages offered beside „Forskoða“ follow the saved draft: a new date moves an entry to other pages.
let root: Root;
let shown: ReturnType<typeof usePreviewPages>;
const Probe = (props: Parameters<typeof usePreviewPages>[0]) => {
  shown = usePreviewPages(props);
  return null;
};
beforeEach(() => {
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
});
const render = (props: Partial<Parameters<typeof usePreviewPages>[0]>) => act(async () => root.render(<Probe entryId="e" initial={['/a']} place="2026-01-01" publishedVersion={null} load={undefined} {...props} />));

it('reads them again when the saved date or the published version is another, and at no other time', async () => {
  const load = vi.fn(async (): Promise<string[] | null> => ['/b']);
  await render({ load });
  await render({ load });
  expect([load.mock.calls.length, shown.pages]).toEqual([0, ['/a']]);
  await render({ load, place: '2025-01-01' });
  expect([load.mock.calls, shown.pages]).toEqual([[['e']], ['/b']]);
  await render({ load, place: '2025-01-01', publishedVersion: 3 });
  expect(load).toHaveBeenCalledTimes(2);
});

it('a new entry: once it is made, if it has a date by then', async () => {
  const load = vi.fn(async () => ['/b']);
  await render({ load, entryId: null, place: undefined });
  await render({ load, entryId: null, place: '2026-02-01' });
  expect(load).not.toHaveBeenCalled();
  await render({ load, place: '2026-02-01' });
  expect(shown.pages).toEqual(['/b']);
});

it('the newest answer wins, a failed one keeps what is shown, and so does a refusal’s own pages', async () => {
  const answers: ((pages: string[] | null) => void)[] = [];
  const load = vi.fn(() => new Promise<string[] | null>((r) => answers.push(r)));
  await render({ load });
  await render({ load, place: '1' });
  await render({ load, place: '2' });
  await act(async () => answers[1]!(['/new']));
  await act(async () => answers[0]!(['/old']));
  expect(shown.pages).toEqual(['/new']);
  await render({ load, place: '3' });
  await act(async () => answers[2]!(null));
  expect(shown.pages).toEqual(['/new']);
  await render({ load, place: '4' });
  await act(async () => shown.set(['/refusal']));
  await act(async () => answers[3]!(['/late']));
  expect(shown.pages).toEqual(['/refusal']);
});
