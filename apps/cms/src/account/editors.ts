// Who edits a tenant, as its account page shows it (EditorsRow.tsx) and privileged/editors reads it.

/** An editor of the tenant. The name is the account's own writing, so it is always shown with the address. */
export type Editor = { id: string; email: string; name: string | null };

/** How an open invitation stands. `expired` wins over how the sending went: it has to be sent again either way. */
export type InvitationState = 'sending' | 'sent' | 'failed' | 'expired';
export type Invitation = { id: string; email: string; requestedAt: string; state: InvitationState };
export type EditorList = { editors: Editor[]; invitations: Invitation[] };
