# An address chosen before the first publication

**Status (2027-01-02): built on `claude/122-address`, not reviewed.** Decision 122, point 6. When the release closes, this page is deleted: what holds is in the architecture (§3.2, §4.3, §4.6, §5.2, §6.1).

## What must always hold

1. **Automatic is the default.** An entry nobody chose an address for behaves as it always has: its slug follows its title at each save until the first publication. A new entry and a copy start so.
2. **A chosen address is replaced by nothing but another choice.** No save, change of title, settled conflict, restored version, draft taken back or schema transform changes it. The last choice made wins, whoever makes it.
3. **Giving the choice up** makes the address automatic at once: from the title as it is saved, with a number if another entry has it.
4. **After the first publication nothing changes the address, and nothing can choose one,** whether it was chosen or not, whatever is later withdrawn or published again.
5. **Two live entries of one type never hold one address.** Whoever asks for a taken one is told, and nothing of the other entry changes.
6. **While a time is set for the publication, and until the request made of it is decided, the address stands still** (§6.1): it can't be chosen, changed or given up, and the automatic one doesn't move. Nor can one be chosen or given up while a publication asked for by hand is undecided: what was on the screen when „Birta“ was pressed is what is locked for good.
7. **The trash.** No address can be chosen or given up for an entry in the trash: it holds none there, so nothing could say whether the address is free. A chosen address waits with the entry and comes back with it. If another live entry has taken it meanwhile, the restored one loses it, as an entry never published always has, and is automatic again.
8. **A shared preview** of an entry never published goes on using its temporary address (§7.5).

## Who holds it

The database holds 2, 4, 5, 6 and 7: `entries.slug_chosen` says that the slug was chosen, `choose_slug` sets and gives up, and `set_slug`, which every save uses, is refused (`slug_chosen`) on a chosen one under the entry's lock. So a save that began before the choice and ends after it changes nothing either. Triggers hold 4 and 6 for every writer.

The server's code holds 1 and 3, and which types allow it: the module's `chooseAddress` (§3.2).

## What a direct call can do

The database doesn't know a client's module. An editor who calls `api.choose_slug` by themself, in a tenant whose module doesn't allow it, **can** set the slug of an unpublished entry of their own tenant, as they already could with `set_slug`, and make it stay through later saves. They **can't** reach another tenant's entry (`not_found`, RLS), one that has been published (`slug_locked`), one in the trash (`trashed`), one whose publication is set or on its way (`draft_locked`, `in_flight`), or take another entry's address (`slug_taken`). A change of the slug is audited with their account as any slug change is. A choice that keeps the slug as it was changes no address and writes no audit row.

## The test

`apps/cms/src/privileged/worker/__tests__/chosen-address.integration.test.ts` runs random orders of these events on the local stack, through the code the editor's pages use, and compares the entries with a model after each. `supabase/tests/database/159_chosen_address.test.sql` has each refusal by itself.
