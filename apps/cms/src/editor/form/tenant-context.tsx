'use client';

import { createContext, useContext } from 'react';

/**
 * The tenant of the form's page, as the page resolved it through `api.my_tenants`. `autoReleases`:
 * whether the tenant's automatic releases are on (switch `shared_releases`, read once by the page,
 * editor/server/feature-switch.ts), so a changed file reaches the site by itself; absent is off.
 * `sendAgain`: whether the switch `send_again` is on, so the publishing controls may offer „Reyna
 * aftur“ for a delivery the system gave up on (decision 107.4); absent is off. `schedules`: whether the switch
 * `scheduled_withdrawal` is on, so „Taka af vef“ may offer a later time (decision 113.1); absent is off.
 * `sharesPreview`: whether an entry's preview can be shared (switch `shared_preview`, and a site that previews); absent is off.
 */
export type EditorTenant = { id: string; slug: string; autoReleases?: boolean; sendAgain?: boolean; schedules?: boolean; publishLater?: boolean; sharesPreview?: boolean; /** „Svona birtist færslan“ (ST-01): the switch is on and the site shows this type, on a page of its own or on one it shares. */ shareCard?: { ownPage: boolean } | null };

const EditorTenantContext = createContext<EditorTenant | null>(null);

/** Gives the form's fields their tenant (an upload's storage path starts with its id, §5.6; its read routes are under its slug). */
export const EditorTenantProvider = EditorTenantContext.Provider;

export function useEditorTenant(): EditorTenant {
  const tenant = useContext(EditorTenantContext);
  if (!tenant) throw new Error('useEditorTenant: no EditorTenantProvider');
  return tenant;
}

/** The form's tenant, or null outside a form: for a field that needs it only for one of its options. */
export const useOptionalEditorTenant = (): EditorTenant | null => useContext(EditorTenantContext);
