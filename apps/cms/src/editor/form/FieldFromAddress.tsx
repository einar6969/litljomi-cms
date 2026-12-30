'use client';

import { useEffect } from 'react';
import type { FieldDescriptor } from './descriptors';
import { fieldInAddress, placeInForm } from './field-address';
import { goToField } from './go-to-field';

/** Leads to the field the page's address names, once, as the form opens (`field-address.ts`). An address that names none of the form's does nothing. */
export function FieldFromAddress({ fields, data }: { fields: readonly FieldDescriptor[]; data: Record<string, unknown> }) {
  useEffect(() => {
    const steps = fieldInAddress(window.location.hash);
    const place = steps && placeInForm(fields, steps, data);
    if (!place) return;
    // The rich-text editors are mounted after the form's own effects have run.
    const timer = window.setTimeout(() => {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
      goToField(place);
    }, 50);
    return () => window.clearTimeout(timer);
    // Once, as the form opens.
  }, []);
  return null;
}
