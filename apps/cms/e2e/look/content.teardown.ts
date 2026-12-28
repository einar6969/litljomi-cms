// After the pictures: stage 6's site and switches of the workspace tenant off again (content.setup.ts),
// so the specs that publish there find it as they expect.
import { lookStage6 } from '../support/console-admin';
import { test } from '../support/test';

test('content off', async () => {
  await lookStage6(false);
});
