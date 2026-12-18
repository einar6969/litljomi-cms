// @vitest-environment jsdom
// The form's parts as surfaces, and the way around a long entry (form/FormParts.tsx).
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FormSection } from '../form/descriptors';
import { FormPart, SectionNav } from '../form/FormParts';
import { inOneColumn } from '../drag-order';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const part = (label: string | null, over: Partial<FormSection> = {}): FormSection => ({ label, keys: [], ...over });

let box: HTMLDivElement;
let root: Root;
beforeEach(() => {
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
});

describe('a part of the form', () => {
  it('is a region named by its heading, with its help beside it', async () => {
    await act(async () => root.render(<FormPart part={part('Netfang og sími', { help: 'Í fæti vefsins.', columns: 2 })} index={0} lists={false}><i /></FormPart>));
    const section = box.querySelector('section')!;
    expect(document.getElementById(section.getAttribute('aria-labelledby')!)!.textContent).toBe('Netfang og sími');
    expect(section.querySelector('.help')!.textContent).toBe('Í fæti vefsins.');
    expect(section.querySelector('.ed-sec-2 > i')).not.toBeNull();
  });

  it('that is one list of the same name leaves the heading to the list, and is still named', async () => {
    await act(async () => root.render(<FormPart part={part('Verk á forsíðu')} index={1} lists><i /></FormPart>));
    expect(box.querySelector('h2')).toBeNull();
    expect(box.querySelector('section')!.getAttribute('aria-label')).toBe('Verk á forsíðu');
  });

  it('without a name is a surface alone', async () => {
    await act(async () => root.render(<FormPart part={part(null)} index={0} lists={false}><i /></FormPart>));
    expect(box.querySelector('section, h2')).toBeNull();
    expect(box.querySelector('.ed-sec > i')).not.toBeNull();
  });
});

describe('the way around the parts', () => {
  const long = [part('Grunnur'), part(null), part('Myndir'), part('Texti')];

  it('is there from three named parts', async () => {
    await act(async () => root.render(<SectionNav sections={long.slice(0, 3)} />));
    expect(box.querySelector('nav')).toBeNull();
    await act(async () => root.render(<SectionNav sections={long} />));
    expect([...box.querySelectorAll('nav a')].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([['Grunnur', '#sec-0'], ['Myndir', '#sec-2'], ['Texti', '#sec-3']]);
  });

  it('takes the page and the focus to the part, and leaves the address as it was', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    await act(async () =>
      root.render(
        <>
          <SectionNav sections={long} />
          {long.map((p, i) => (
            <FormPart key={i} part={p} index={i} lists={false}>
              <i />
            </FormPart>
          ))}
        </>,
      ),
    );
    await act(async () => box.querySelector<HTMLAnchorElement>('nav a[href="#sec-3"]')!.click());
    expect(scrolled).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(document.getElementById('sec-3'));
    expect(window.location.hash).toBe('');
  });
});

describe('inOneColumn', () => {
  it('says whether cards stand one under another, so a drop is above or below and not beside', () => {
    expect(inOneColumn([{ left: 12 }, { left: 12.4 }, { left: 12 }])).toBe(true);
    expect(inOneColumn([{ left: 12 }, { left: 190 }])).toBe(false);
    expect(inOneColumn([])).toBe(true);
  });
});
