# An address chosen before the first publication

**Status (2027-01-02): built on `claude/122-address`; the security review passed `72c04ba5`, the spec review failed it, and the fixes for both wait for their second look.** Decision 122, point 6. When the release closes, this page is deleted: what holds is in the architecture (§3.2, §4.3, §4.6, §5.2, §6.1).

## What must always hold

1. **Automatic is the default.** An entry nobody chose an address for behaves as it always has: its slug follows its title at each save until the first publication. A new entry and a copy start so.
2. **A chosen address is replaced by nothing but another choice.** No save, change of title, settled conflict, restored version, draft taken back or schema transform changes it. The last choice made wins, whoever makes it.
3. **Giving the choice up** makes the address automatic at once: from the title as it is saved, with a number if another entry has it.
4. **After the first publication nothing changes the address, and nothing can choose one,** whether it was chosen or not, whatever is later withdrawn or published again.
5. **Two live entries of one type never hold one address.** Whoever asks for a taken one is told, and nothing of the other entry changes.
6. **While a time is set for the publication, and until the request made of it is decided, the address stands still** (§6.1): it can't be chosen, changed or given up, and the automatic one doesn't move. Nor can one be chosen or given up while a publication asked for by hand is undecided.
7. **What is published is the address the page showed.** „Birta“ and a time for it carry the address the entry's page showed as they were pressed, and the server reads the entry's own again as the last thing before it asks the database. If another has been chosen, or the choice given up, nothing is requested or set, the editor is told, and the page shows the current one. Where this page saved a new title whose address it hasn't shown yet, by the press or just before it, or the press made the entry, the page reads the address and shows it before the request goes: one that moved with that title is the one carried. After every refusal, of a choice or of a publication, and after an answer that never came, the page reads the address again. **It doesn't hold for the moment between that read and the request,** one call to the database: a choice made in it is published without being shown. Nor for a publish from a list, which shows no address, or for a page that said it could not read it.
8. **The trash.** No address can be chosen or given up for an entry in the trash: it holds none there, so nothing could say whether the address is free, and the editor is told that it is in the trash. A chosen address waits with the entry and comes back with it. If another live entry has taken it meanwhile, the restored one loses it, as an entry never published always has, and is automatic again: the server makes the title's address as it restores the entry.
9. **The option turned off.** No address can be chosen any more, and every entry whose address is automatic is as if there had never been an option. One whose address was chosen keeps it until its editor gives it up, which its page then offers alone.
10. **A shared preview** of an entry never published goes on using its temporary address (§7.5).

## Who holds it

The database holds 2, 4, 5, 6 and 8: `entries.slug_chosen` says that the slug was chosen, `choose_slug` sets and gives up, and `set_slug`, which every save uses, is refused (`slug_chosen`) on a chosen one under the entry's lock. So a save that began before the choice and ends after it changes nothing either. Triggers hold 4 and 6 for every writer.

The server's code holds 1, 3, 7 and 9 (`addressMoved`), and which types allow it: the module's `chooseAddress` (§3.2).

## A known narrow order

A save writes the draft and then the slug, in two calls. A page that has already read the new version can set a time for it between the two. The slug's call is then refused (`draft_locked`), and the log has `auto slug left behind: draft_locked, entry <id>`. The entry stays at the address its older title gave, which is the one its editors see and the one published. If it had none yet, the publication is refused when its time comes (`slug_required`), and the entry says so. Cancelling the time and saving the title again puts it right. This is so in every tenant. Before, the address followed the title there, after the time was set.

## What a direct call can do

The database doesn't know a client's module. An editor who calls `api.choose_slug` by themself, in a tenant whose module doesn't allow it, **can** set the slug of an unpublished entry of their own tenant, as they already could with `set_slug`, and make it stay through later saves. They **can't** reach another tenant's entry (`not_found`, RLS), one that has been published (`slug_locked`), one in the trash (`trashed`), one whose publication is set or on its way (`draft_locked`, `in_flight`), or take another entry's address (`slug_taken`). Each change of the slug is audited with their account as any slug change is, and so is each choice and giving up, also where the slug stays the same (`entry.slug_chosen`, `entry.slug_given_up`).

## The test

`apps/cms/src/privileged/worker/__tests__/chosen-address.integration.test.ts` runs these events on the local stack, through the code the editor's pages use, and compares the entries with a model after each: the orders the rule speaks of, each once as written, and then random ones, in search of what nobody wrote down. `supabase/tests/database/159_chosen_address.test.sql` has each refusal by itself.
