// After the pictures: stage 6's site and switches of the workspace tenant off again, and stage 7's releases (content.setup.ts),
// so the specs that publish there find it as they expect.
import { arrangeLinks, lookHistory, lookPeople, lookStage6, setSwitch } from '../support/console-admin';
import { test } from '../support/test';

test('content off', async () => {
  await lookPeople('off');
  await lookHistory('off');
  await lookStage6(false);
  await setSwitch('dld', 'help_request', false);
  await setSwitch('dld', 'scheduled_withdrawal', false);
  await setSwitch('dld', 'scheduled_publishing', false);
  await arrangeLinks('dld', []);
  await setSwitch('dld', 'link_check', false);
  await setSwitch('demo', 'shared_preview', false);
  await setSwitch('demo', 'share_card', false);
  await setSwitch('demo', 'photo_request', false);
});
