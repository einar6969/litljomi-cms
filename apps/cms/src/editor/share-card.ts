// „Svona birtist færslan“ (ST-01): what POST /api/share-card answers, read by the server from the site's own preview
// page (privileged/preview/share-card-read.ts) and drawn by the dialog (form/ShareCardDialog.tsx). Types and sizes only.

/** The picture a shared link would carry: none named, one that could not be read, or one drawn small for the dialog. */
export type ShareCardPicture = { state: 'none' } | { state: 'unread' } | { state: 'ok'; width: number; height: number; src: string };

export type ShareCard = {
  /** The shared link. */
  siteName: string;
  title: string | null;
  description: string | null;
  picture: ShareCardPicture;
  /** The search result. */
  search: { title: string | null; description: string | null; address: string };
};

/** What a large card needs (Meta's guidance for a shared link's picture). */
export const LARGE_CARD = { width: 1200, height: 630 } as const;
