import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ get: vi.fn(), set: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => store }));

const { PENDING_COOKIE, readPending } = await import('../pending');

const HELD = { accessToken: 'a.b.c', refreshToken: 'r', next: '/t/acme', setPassword: true };
const holding = (value: object) => store.get.mockReturnValue({ name: PENDING_COOKIE, value: JSON.stringify(value) });

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the held link's cookie (M3-14)", () => {
  it("keeps an invitation's mark", async () => {
    holding({ ...HELD, invite: true });
    await expect(readPending()).resolves.toEqual({ ...HELD, invite: true });
  });

  it('reads a cookie written before the mark existed as no invitation, and still holds it', async () => {
    holding(HELD);
    await expect(readPending()).resolves.toEqual({ ...HELD, invite: false });
  });

  it('reads anything but true as no invitation', async () => {
    holding({ ...HELD, invite: 'true' });
    await expect(readPending()).resolves.toEqual({ ...HELD, invite: false });
  });

  it('still refuses a cookie this code did not write', async () => {
    holding({ ...HELD, setPassword: 'yes', invite: true });
    await expect(readPending()).resolves.toBeNull();
  });
});
