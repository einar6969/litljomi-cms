'use client';

import { t } from '@/i18n/is';
import { Icon } from './Icon';
import { useShell } from './Shell';

/**
 * The bar over a page below 1024 px: the button that opens the sidebar, and the tenant's name. Beside
 * the sidebar, from 1024 px up, there is no bar: the page's own header names it (ui/PageHeader).
 */
export function TopBar({ title }: { title: string }) {
  const { open, menuButton } = useShell();
  return (
    <header className="top">
      <button ref={menuButton} type="button" className="icbtn top-menu" aria-label={t.app.menu} onClick={open}>
        <Icon name="menu" size={20} />
      </button>
      <span className="top-name">{title}</span>
    </header>
  );
}
