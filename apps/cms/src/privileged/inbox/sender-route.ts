import 'server-only';
import { createAdminClient } from '../admin-client';
import { handleRequestArrived, handleRequestOpen, handleRequestPlace, type SenderDeps } from './sender';

/**
 * The entry for the three routes of a photo request's page, `app/api/photo-request/{open,place,arrived}`
 * (architecture §8.1). The secret-key client, made only once the request has passed its own checks: the
 * link's key is what gives access, and no session is read.
 */
const deps = (): SenderDeps => ({ admin: createAdminClient() });

export const photoRequestOpen = (req: Request): Promise<Response> => handleRequestOpen(req, deps);
export const photoRequestPlace = (req: Request): Promise<Response> => handleRequestPlace(req, deps);
export const photoRequestArrived = (req: Request): Promise<Response> => handleRequestArrived(req, deps);
