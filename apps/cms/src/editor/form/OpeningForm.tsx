'use client';

import { useEffect, useState } from 'react';
import { t } from '@/i18n/is';
import { Button } from '@/ui/Button';

/** How long the page may take to be read again before the editor is offered to load it anew. */
const PATIENCE_MS = 6000;

/** In place of a form whose page is read again before it is shown. A read that fails answers nothing: the way on is then a plain reload. */
export function OpeningForm({ inline = false }: { inline?: boolean }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), PATIENCE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className={inline ? 'intro intro-none' : 'card empty m-12'}>
      <span className="spin" />
      <p role="status" className="text-muted">
        {t.singleton.opening}
      </p>
      {late ? (
        <Button size="sm" onClick={() => window.location.reload()}>
          {t.editor.reload}
        </Button>
      ) : null}
    </div>
  );
}
