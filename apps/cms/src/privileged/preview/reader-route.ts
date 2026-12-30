import 'server-only';
import { createAdminClient } from '../admin-client';
import { handleSharedAnswer, handleSharedOpen, handleSharedRead, type SharedDeps } from './shared';

/**
 * The entry for the three routes of a shared preview's page, `app/api/shared-preview/{read,open,answer}`
 * (architecture §7.5). The secret-key client, made only once the request has passed its own checks: the
 * link's key is what gives access, and no session is read.
 */
const deps = (): SharedDeps => ({ admin: createAdminClient(), nowSeconds: () => Date.now() / 1000 });

export const sharedPreviewRead = (req: Request): Promise<Response> => handleSharedRead(req, deps);
export const sharedPreviewOpen = (req: Request): Promise<Response> => handleSharedOpen(req, deps);
export const sharedPreviewAnswer = (req: Request): Promise<Response> => handleSharedAnswer(req, deps);
