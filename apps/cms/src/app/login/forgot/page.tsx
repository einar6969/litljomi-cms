import type { Metadata } from 'next';
import { t } from '@/i18n/is';
import { pageTitle } from '@/lib/page-title';
import { AuthFrame } from '@/ui/AuthFrame';
import { ForgotPasswordForm } from './ForgotPasswordForm';

export const metadata: Metadata = { title: pageTitle(t.forgot.title) };

/** "Gleymt lykilorð?" (PW-03): reachable without a session (lib/auth/routing.ts). */
export default function ForgotPasswordPage() {
  return (
    <AuthFrame>
      <h1>{t.forgot.title}</h1>
      <p className="lede">{t.forgot.intro}</p>
      <ForgotPasswordForm />
      <p>
        <a href="/login">{t.forgot.back}</a>
      </p>
    </AuthFrame>
  );
}
