import type { ReactNode } from 'react';
import { t } from '@/i18n/is';
import { Cloud, Wordmark } from './Wordmark';

/**
 * The sign-in, password, code and confirm pages (Phase C, `Innskraning`, split): the form centred in
 * the left column, the ink panel on the right with the line and the cloud as a large, faint outline.
 * Below 1024 px the panel is a short band over the form.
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
        <p className="say-sub">{t.app.title}</p>
      </aside>
    </div>
  );
}
