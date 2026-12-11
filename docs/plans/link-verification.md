# Emailed links count against the visitor, not the server (S34)

**Status: a design for Einar's approval. Nothing is built.** Not before DLD's launch. Best before a LABAK editor is invited.

**What approving it changes:** decision 41.1 (the server verifies the link), and §4.4 of the [architecture](../architecture.md): the Guarantee that sign-in, the reset request and session refresh count against the visitor's own address would take in emailed links, and the "known weakness" paragraph would keep only the console's code. The Guarantee that a link is verified only by the button's press stands.

## The problem, as measured

The confirm page's button posts the link's token hash to the CMS, whose server asks Auth to verify it ([actions.ts](../../apps/cms/src/app/auth/confirm/actions.ts)). Auth counts verifications per address: 30 at once, then one more every 10 seconds (Auth v2.197.0). The rate is a setting, 30 per 5 minutes in [environment.md](../environment.md) section 2; the hosted value wasn't read again for this. So an outsider's posts and an invited editor's click count against the same server.

**Where that was measured: on this Mac only.** A throwaway Auth server (the version of the local stack, with its address limit switched on) and a throwaway copy of the CMS, both removed afterwards. Nothing was sent to production. There, 35 anonymous posts to the confirm page made a valid invitation fail; the link was not used up, and worked 25 seconds later. From another address it worked at once.

**What was read from production's logs, without testing anything:** the CMS reached Auth from 88 addresses in 24 hours, 2 to 10 within any five minutes. So an attack there would make links fail some of the time, not always. Nobody has an invitation or reset waiting.

**Who is affected:** people opening an invitation, a reset or an email change. Sign-in, sessions, content and tenants are not. The console's TOTP code is also checked by the server, but only a signed-in platform admin reaches it.

**A test on the normal local stack would find nothing:** it gives Auth no caller address, so no such limit applies.

## The design

The button's press verifies the link **from the browser**, straight to Auth with the publishable key, as sign-in, the reset request and the authenticator code already do (decision 72.4). Only the resulting session goes to the CMS server, which handles it as it does today.

1. The page is as now: opening it verifies nothing, one button, the token hash leaves the address bar at once.
2. On the press, a client made for this one call posts the token hash and type to Auth. It is a plain client with `persistSession`, `autoRefreshToken` and `detectSessionInUrl` off, so it touches no cookie and no storage; never `createBrowserEditorClient`, which would write the visitor's cookies.
3. The browser posts the session, and the link's type, to a server action of ours, which checks before it acts:
   - the type is one of today's three (`invite`, `recovery`, `email_change`);
   - Auth accepts the access token (`getUser`: its signature, and that the session still exists);
   - the same token's `amr` claim holds `otp`, no `password`, with a time at most 10 minutes ago;
   - a session it refuses is revoked.

   Then today's code runs: no session yet, adopt it; the same account, replace it and revoke the old one; another account, hold it aside in the HTTP-only cookie and ask. The set-password step is written for every type but `email_change`, under the `session_id` of the token just checked.
4. The server's own verification is removed, not kept as a fallback: a fallback would be the same hole. A test forbids `verifyOtp` in server code.

| Question | Answer |
|---|---|
| Invitation and reset | As today: the set-password step is written before anything else, and if it can't be, the session is ended |
| Email change | As today. The first of the two links gives no session, so the browser goes to „waiting“ without calling the server; the second gives one |
| Can a caller skip the password step by naming another type? | Yes, but only whoever holds the link, and only for their own account: the server hears the type from the browser, and the token says `otp` for every kind. They have a full session either way, and the step isn't a security boundary |
| What the server can't check | The refresh token: using it is the only test, and the server never refreshes. Someone holding two sessions could post a mismatched pair, in their own browser, whose cookies they can write anyway |
| Token leakage | The session is in the page's memory and in one POST to our own origin, never in an address, storage or a log. The page's scripts can read the session cookies today, and the content security policy protects both alike |
| Replay | A link works once, and Auth enforces it. A session posted again is the same session for the same person |
| Planting someone else's session | As today: it takes a press of the button on our page. Next.js refuses a post from another origin, and a signed-in visitor is asked before an account changes, with the gap S31 records |
| Tenants and authorization | Untouched. Membership is read from the database on every request; the hook already allows `otp` |
| If the connection to our server drops after the link is used | Better than today: the page still has the session and offers to try again, for the 10 minutes the server accepts it; after that it says the link must be requested again |
| A session nobody takes up | New: the browser has a session before our server knows of it. The server revokes one it refuses, and the page signs it out when it gives up. If the page is closed in between, the link is used up and the session stays alive at Auth, with its tokens nowhere |
| A browser without JavaScript | No longer works. Sign-in and setting a password already need it |
| Mail scanners | As today: opening the page does nothing |

**Messages.** Today every failure says the link is invalid, also when it isn't. Three cases instead; the wording is for Einar's approval with the rest of the copy:

| Case | Message |
|---|---|
| Too many attempts (429) | The existing „Of margar tilraunir í bili. Reyndu aftur eftir nokkrar mínútur.“, on the page, with the link still usable |
| Auth can't be reached, or errs | New: that it didn't work just now, and to try again. Usually the link is still usable; if only Auth's answer was lost, the next try says it is invalid |
| Refused by Auth | Today's „Hlekkurinn er ógildur eða útrunninn. …“ |

## What it doesn't fix

- **S21, S30 and S31** ([status.md](../status.md)) are in the code around this and carry over: a held-aside session outlives a sign-out, an oversized `next` drops the password step's cookie, and a visitor whose access has just expired isn't asked. The same pull request is the cheap moment to close S30 (cap `next`) and S21 (revoke on sign-out); S31 needs thought of its own.
- **Someone who knows an editor's address** can ask for resets for it: each new email replaces the last link, and all tenants share 100 emails an hour. Only a CAPTCHA would stop that, and Einar has declined one (72, confirmed 2026-12-11).
- **Vercel's Static IPs, if ever bought, would make today's weakness worse:** every verification would come from two addresses.

## Rejected

| Alternative | Why |
|---|---|
| Passing the visitor's address to Auth (`Sb-Forwarded-For`) | Needs the secret key in an editor route: a Guarantee forbids it (§4.5) |
| Limiting the confirm page (Vercel's firewall or our own) | The attack needs about six posts a minute per server address; a limit that stops it also stops an office, and a handful of addresses get round it |
| Raising Auth's limit | Possible, and the only change without code. But the limit is what bounds the guessing of codes and links (decision 72.3), the burst stays at 30, and an attacker only has to post more often |

## Testing

1. Unit: the page's outcomes (session, waiting, 429, refusal, no answer, a double press); the action refuses, and revokes, a token Auth doesn't know, an old one and one from a password sign-in, and any other link type; the page signs out when it gives up.
2. The repeatable form of the experiment: a disposable Auth with its address header on. Exhaust the server's address; a visitor's invitation still works. Then the visitor's own limit shows the right message and leaves the link usable.
3. The browser suite's link, reset, email-change and replacement tests, unchanged in what they expect.
4. An independent security review. After the deploy, section 4 of [environment.md](../environment.md) with the test account. **No limit is ever exhausted on production.**

One pull request, no migration, no change to Auth's settings. Rolling back is redeploying the old code; links already sent work with either.
