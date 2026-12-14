import type { ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Cloud, Wordmark } from './Wordmark';

/**
 * The sign-in, password, code and confirm pages: the form centred in the left column (Phase C), the
 * ink panel on the right with Skýið and the line as they were before Phase C (Einar, 2026-12-14:
 * the cloud is part of Litljómi's identity). Below 1024 px the panel is a short band over the form.
 */
export function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <main className="auth-l">
        <Wordmark />
        <div className="auth-f">{children}</div>
      </main>
      <aside className="auth-r" aria-hidden="true">
        <Cloud className="cloud big" />
        <Wordmark />
        <p className="say">
          {t.login.panelLead}
          <em>{t.login.panelRest}</em>
        </p>
      </aside>
    </div>
  );
}
