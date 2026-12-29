/**
 * An asset's preview as the editor shows it: what the previews route answers for one file. `caption`:
 * the file's own caption, which an image in a text is held against when it is replaced (MD-06); absent
 * where the reader did not ask for it, or the answer came from a server of before, which says nothing
 * of whether the file has one.
 */
export type AssetPreview = { url: string; thumbnail: boolean; defaultAlt: string | null; focalX: number | null; focalY: number | null; caption?: string | null };

/** The previews route signs at most this many files per request; the loader splits a longer list. */
export const MAX_PREVIEW_IDS = 50;

/** The previews route of a tenant, with the files asked for. */
export const previewsUrl = (tenantSlug: string, ids: readonly string[]): string => `/t/${encodeURIComponent(tenantSlug)}/assets/previews?ids=${ids.join(',')}`;
