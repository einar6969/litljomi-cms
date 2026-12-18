import { readdirSync, readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { t } from '@/i18n/is';
import { TopBar } from '../TopBar';

// The stylesheet: every file under app/styles, which globals.css imports.
const STYLES = new URL('../../app/styles/', import.meta.url);
const CSS = readdirSync(STYLES).filter((f) => f.endsWith('.css')).map((f) => readFileSync(new URL(f, STYLES), 'utf8')).join('\n');

describe('the bar over a page below 1024 px', () => {
  it('opens the menu and names the tenant', () => {
    const html = renderToStaticMarkup(<TopBar title="Acme" />);
    expect(html).toContain(`aria-label="${t.app.menu}"`);
    expect(html).toContain('<span class="top-name">Acme</span>');
  });
});

// A10 (probe: "save status and Birta scroll out of view" at 1440): on an entry page the publishing
// controls stay in view at every width (EditorBar), in the column beside the form too. Where they
// stand is the browser specs' (e2e/editor-layout.spec.ts).
describe('the publishing controls stay in view', () => {
  it('as a bar, and as a column', () => {
    expect(/\n\s*\.bar \{([^}]*)\}/.exec(CSS)?.[1]).toMatch(/position:\s*sticky/);
    expect(/\n\s*\.page-entry \.bar-side \{([^}]*)\}/.exec(CSS)?.[1]).toMatch(/position:\s*sticky/);
  });
});
