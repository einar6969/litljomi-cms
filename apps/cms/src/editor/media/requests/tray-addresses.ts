import type { AddressesResult } from '@/app/(editor)/t/[tenant]/photo-actions';
import { PLACES_MAX } from '@/lib/photo-request';

/** Pictures that come into view within this many milliseconds are asked for together. */
const WINDOW_MS = 30;

export type AddressFailure = Extract<AddressesResult, { ok: false }>['code'];
/** `nth`: of which answer it is. Signed twice within a second, an address is the same text, and still another try. */
export type Address = { readonly url: string; readonly nth: number };
export type TrayView = {
  /** An address for each picture that has one, good for five minutes from when it was asked for. */
  readonly addresses: ReadonlyMap<string, Address>;
  /** Asked for, and not given one: it doesn't wait any more, or it couldn't be signed. */
  readonly without: ReadonlySet<string>;
  /** The last question was not answered. */
  readonly failure: AddressFailure | null;
};
export const NO_ADDRESSES: TrayView = { addresses: new Map(), without: new Set(), failure: null };

/**
 * The addresses of a tray's pictures, signed as the pictures come into view (`photoAddressesAction`). They live five
 * minutes, so none is asked for before its picture is wanted, and a picture that could not be loaded asks for another.
 */
export class TrayAddresses {
  private readonly waiting = new Set<string>();
  private readonly unanswered = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private answers = 0;
  private view: TrayView = NO_ADDRESSES;

  constructor(
    private readonly sign: (placeIds: string[]) => Promise<AddressesResult>,
    private readonly onChange: (view: TrayView) => void,
  ) {}

  /** An address, new each time it is asked for. */
  ask(id: string): void {
    this.waiting.add(id);
    this.timer ??= setTimeout(() => this.flush(), WINDOW_MS);
  }

  /** What was asked for in vain, once more. */
  again(): void {
    this.change({ failure: null });
    for (const id of this.unanswered) this.ask(id);
    this.unanswered.clear();
  }

  private flush(): void {
    this.timer = null;
    const ids = [...this.waiting];
    this.waiting.clear();
    for (let i = 0; i < ids.length; i += PLACES_MAX) void this.fetch(ids.slice(i, i + PLACES_MAX));
  }

  private async fetch(ids: string[]): Promise<void> {
    const answer = await this.sign(ids).catch((): AddressesResult => ({ ok: false, code: 'error' }));
    if (!answer.ok) {
      for (const id of ids) this.unanswered.add(id);
      return this.change({ failure: answer.code });
    }
    const nth = (this.answers += 1);
    const addresses = new Map(this.view.addresses);
    const without = new Set(this.view.without);
    for (const id of ids) {
      const url = Object.hasOwn(answer.urls, id) ? answer.urls[id] : undefined;
      if (url === undefined) {
        addresses.delete(id);
        without.add(id);
      } else {
        addresses.set(id, { url, nth });
        without.delete(id);
      }
    }
    this.change({ addresses, without });
  }

  private change(next: Partial<TrayView>): void {
    this.view = { ...this.view, ...next };
    this.onChange(this.view);
  }
}
