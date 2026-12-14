import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { AltMissing } from '../AltMissing';

// Phase C's shared alt-text warning (the image field now; the library and the dashboard later).
describe('AltMissing', () => {
  it('says the alt text is missing in words, its icon only decoration', () => {
    const html = renderToStaticMarkup(<AltMissing />);
    expect(html).toContain(t.editor.image.altMissing);
    expect(html).toContain('aria-hidden="true"');
  });
});
