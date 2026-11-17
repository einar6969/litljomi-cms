import { afterEach, describe, expect, it, vi } from 'vitest';
import { publicOrigin } from '../public-origin';

afterEach(() => vi.unstubAllEnvs());

describe('publicOrigin', () => {
  it.each([
    ['https://vefstjorn.is', 'https://vefstjorn.is/'],
    ['https://vefstjorn.is/', 'https://vefstjorn.is/'],
    ['https://vefstjorn.is/some/path?x=1', 'https://vefstjorn.is/'],
    ['http://localhost:3100', 'http://localhost:3100/'],
  ])('is the origin of CMS_PUBLIC_URL=%j', (value, origin) => {
    vi.stubEnv('CMS_PUBLIC_URL', value);
    expect(publicOrigin()?.href).toBe(origin);
  });

  it.each(['', 'vefstjorn.is', 'not a url', 'javascript:alert(1)', 'ftp://vefstjorn.is'])('is null for CMS_PUBLIC_URL=%j', (value) => {
    vi.stubEnv('CMS_PUBLIC_URL', value);
    expect(publicOrigin()).toBeNull();
  });

  it('is null when CMS_PUBLIC_URL is not set', () => {
    vi.stubEnv('CMS_PUBLIC_URL', undefined as unknown as string);
    expect(publicOrigin()).toBeNull();
  });
});
