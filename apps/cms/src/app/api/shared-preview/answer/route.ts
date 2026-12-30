import { sharedPreviewAnswer } from '@/privileged/preview/reader-route';

// A shared preview's page (architecture §7.5): the link's key in the body is what gives access. Never cached,
// and nothing answers a GET.
export const dynamic = 'force-dynamic';

export function POST(req: Request): Promise<Response> {
  return sharedPreviewAnswer(req);
}
