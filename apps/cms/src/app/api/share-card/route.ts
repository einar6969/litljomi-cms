import { shareCardPost } from '@/privileged/preview/share-card-route';

// „Svona birtist færslan“ (ST-01; spec §7.5). Its logic is in privileged/, as the preview token route's is: it makes the
// editor's own preview token and reads the site's preview page with it. Never cached.
export const dynamic = 'force-dynamic';

export function POST(req: Request): Promise<Response> {
  return shareCardPost(req);
}
