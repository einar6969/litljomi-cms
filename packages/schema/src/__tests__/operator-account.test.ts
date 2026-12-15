import { expect, it } from 'vitest';
import { isOperatorAccount } from '../operator-account.ts';

it('counts an account as Litljómi\'s only when the mark is exactly true', () => {
  expect(isOperatorAccount({ provider: 'email', litljomi_account: true })).toBe(true);
  for (const metadata of [undefined, null, 'litljomi_account', {}, { litljomi_account: false }, { litljomi_account: 'true' }, { litljomi_account: 1 }]) expect(isOperatorAccount(metadata)).toBe(false);
});
