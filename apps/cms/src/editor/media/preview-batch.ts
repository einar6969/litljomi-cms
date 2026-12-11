/** An asset's preview as the editor shows it: what the previews route answers for one file. */
export type AssetPreview = { url: string; thumbnail: boolean; defaultAlt: string | null; focalX: number | null; focalY: number | null };

/** The previews route signs at most this many files per request; the loader splits a longer list. */
export const MAX_PREVIEW_IDS = 50;

/** The previews route of a tenant, with the files asked for. */
export const previewsUrl = (tenantSlug: string, ids: readonly string[]): string => `/t/${encodeURIComponent(tenantSlug)}/assets/previews?ids=${ids.join(',')}`;
