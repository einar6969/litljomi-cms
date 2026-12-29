import { readJson } from '../read-fetch';
import { assetIdShape } from './asset-metadata';
import { MAX_PREVIEW_IDS, previewsUrl, type AssetPreview } from './preview-batch';

/** One file's preview, or why there is none: the shape `assetPreviewAction` answers with. */
export type PreviewResult = ({ ok: true } & AssetPreview) | { ok: false; code: 'invalid' | 'auth' | 'error' };

/** Files asked for within this many milliseconds go in one request. */
const WINDOW_MS = 10;

type Settle = (result: PreviewResult) => void;

// Per tenant, the files waiting for the next request and who asked for each.
const waiting = new Map<string, Map<string, Settle[]>>();
let timer: ReturnType<typeof setTimeout> | null = null;

const nullable = <T extends 'string' | 'number'>(value: unknown, type: T): boolean => value === null || typeof value === type;

/** The route's answer for one file, if it is one; anything else is no preview. */
function previewOf(value: unknown): AssetPreview | null {
  if (typeof value !== 'object' || value === null) return null;
  const { url, thumbnail, defaultAlt, focalX, focalY, caption, width, height } = value as Partial<AssetPreview>;
  if (typeof url !== 'string' || typeof thumbnail !== 'boolean' || !nullable(defaultAlt, 'string') || !nullable(focalX, 'number') || !nullable(focalY, 'number')) return null;
  // The caption only where the answer has one, or says there is none: an answer without it (a server of before) is still a preview.
  const known = caption === null || typeof caption === 'string' ? { caption } : {};
  // The file's size only where the answer has both as pixels: anything else is no size, and the preview stands without it.
  const pixels = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
  const size = pixels(width) && pixels(height) ? { width, height } : {};
  return { url, thumbnail, defaultAlt: defaultAlt ?? null, focalX: focalX ?? null, focalY: focalY ?? null, ...known, ...size };
}

async function send(tenantSlug: string, asked: readonly [string, Settle[]][]): Promise<void> {
  const answer = await readJson(previewsUrl(tenantSlug, asked.map(([id]) => id)));
  const previews = answer.ok && typeof answer.body === 'object' && answer.body !== null ? (answer.body as Record<string, unknown>) : null;
  for (const [id, settles] of asked) {
    const preview = previews && Object.hasOwn(previews, id) ? previewOf(previews[id]) : null;
    // A file the answer leaves out is one the editor cannot see, or one that could not be signed.
    const result: PreviewResult = preview ? { ok: true, ...preview } : { ok: false, code: answer.ok ? 'error' : answer.code };
    for (const settle of settles) settle(result);
  }
}

function flush(): void {
  timer = null;
  const batches = [...waiting];
  waiting.clear();
  for (const [tenantSlug, files] of batches) {
    const asked = [...files];
    for (let i = 0; i < asked.length; i += MAX_PREVIEW_IDS) void send(tenantSlug, asked.slice(i, i + MAX_PREVIEW_IDS));
  }
}

/**
 * The editor's preview of a file (§5.6), from the tenant's previews route. Every file asked for
 * within `WINDOW_MS` (a form mounting its image fields and the images in its text) goes in one
 * request, at most `MAX_PREVIEW_IDS` files each, so previews neither wait for one another nor hold
 * up a save in the server actions' queue. Nothing is kept: each ask after a request has left is
 * signed anew, which is what a field needs when its address has expired. Never rejects.
 */
export function loadAssetPreview(tenantSlug: string, id: string): Promise<PreviewResult> {
  if (!assetIdShape.safeParse(id).success) return Promise.resolve({ ok: false, code: 'invalid' });
  return new Promise((resolve) => {
    let files = waiting.get(tenantSlug);
    if (!files) waiting.set(tenantSlug, (files = new Map()));
    const settles = files.get(id);
    if (settles) settles.push(resolve);
    else files.set(id, [resolve]);
    timer ??= setTimeout(flush, WINDOW_MS);
  });
}
