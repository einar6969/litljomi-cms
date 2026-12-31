import { photoRequestArrived } from '@/privileged/inbox/sender-route';

// A photo request's page (architecture §8.1): the link's key in the body is what gives access. Never cached,
// and nothing answers a GET.
export const dynamic = 'force-dynamic';

export function POST(req: Request): Promise<Response> {
  return photoRequestArrived(req);
}
