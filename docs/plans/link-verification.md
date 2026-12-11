# Emailed links count against the visitor, not the server (S34)

**Status: a design for Einar's approval. Nothing is built.** It would change decision 41.1 (the server verifies the link). Not before DLD's launch. Best before a LABAK editor is invited.

## The problem, as measured

The confirm page's button posts the link's token hash to the CMS, whose server asks Auth to verify it ([actions.ts](../../apps/cms/src/app/auth/confirm/actions.ts)). Auth counts verifications per address: 30 at once, then one more every 10 seconds (Auth v2.197.0; Supabase documents the same and doesn't let it be changed). So an outsider's posts and an invited editor's click count against the same server.

**Where that was measured: on this Mac only.** A throwaway Auth server (the version of the local stack, with its address limit switched on) and a throwaway copy of the CMS, both removed afterwards. Nothing was sent to production. There, 35 anonymous posts to the confirm page made a valid invitation fail; the link was not used up, and worked 25 seconds later. From another address it worked at once.

**What was read from production's logs, without testing anything:** the CMS reached Auth from 88 addresses in 24 hours, 2 to 10 within any five minutes. So an attack there would make links fail some of the time, not always. Nobody has an invitation or reset waiting.

**Who is affected:** people opening an invitation, a reset or an email change. Sign-in, sessions, content and tenants are not. The console's TOTP code is also checked by the server, but only a signed-in platform admin reaches it.

**A test on the normal local stack would find nothing:** it gives Auth no caller address, so no such limit applies.

## The design

The button's press verifies the link **from the browser**, straight to Auth with the publishable key, as sign-in, the reset request and the authenticator code already do (decision 72.4). Only the resulting session goes to the CMS server, which handles it as it does today.

1. The page is as now: opening it verifies nothing, one button, the token hash leaves the address bar at once.
2. On the press, a client made for this one call, which reads and writes no cookie and no storage, posts the token hash and type to Auth.
3. The browser posts the session to a server action of ours. The server **takes nothing on trust**: it asks Auth who the access token belongs to, and requires a session that began with an emailed link (`otp`) in the last few minutes. Then today's code runs unchanged: no session yet, adopt it; the same account, replace it and revoke the old one; another account, hold it aside in the HTTP-only cookie and ask.
4. The server's own verification is removed, not kept as a fallback: a fallback would be the same hole. A test forbids `verifyOtp` in server code.

| Question | Answer |
|---|---|
| Invitation and reset | As today: the set-password step is written before anything else, and if it can't be, the session is ended |
| Email change | As today. The first of the two links gives no session, so the browser goes to „waiting“ without calling the server; the second gives one |
| Can a caller skip the password step by naming another type? | Auth refuses a hash under the wrong type. Someone already holding a session could skip the step, for their own account only. That is so today, and the step isn't a security boundary |
| Token leakage | The session is in the page's memory and in one POST to our own origin, never in an address, storage or a log. The page's scripts can read the session cookies today, and the content security policy protects both alike |
| Replay | A link works once, and Auth enforces it. A session posted again is the same session for the same person |
| Planting someone else's session | As today: it takes a press of the button on our page. Next.js refuses a post from another origin, and a signed-in visitor is asked before an account changes |
| Tenants and authorization | Untouched. Membership is read from the database on every request; the hook already allows `otp` |
| If the connection drops after the link is used | Better than today: the page still has the session and offers to try again. Closing the page at that moment uses up the link, as a lost answer does today |
| A browser without JavaScript | No longer works. Sign-in and setting a password already need it |
| Mail scanners | As today: opening the page does nothing |

**Messages.** Today every failure says the link is invalid, also when it isn't. Three cases instead; the wording is for Einar's approval with the rest of the copy:

| Case | Message |
|---|---|
| Too many attempts (429) | The existing „Of margar tilraunir í bili. Reyndu aftur eftir nokkrar mínútur.“, on the page, with the link still usable |
| Auth can't be reached, or errs | New: that it didn't work just now, and to try again. The link still usable |
| Refused by Auth | Today's „Hlekkurinn er ógildur eða útrunninn. …“ |

## What it doesn't fix

- **Someone who knows an editor's address** can ask for resets for it: each new email replaces the last link, and all tenants share 100 emails an hour. Only a CAPTCHA would stop that, and Einar has declined one (72, confirmed 2026-12-11).
- **Vercel's Static IPs, if ever bought, would make today's weakness worse:** every verification would come from two addresses.

## Rejected

| Alternative | Why |
|---|---|
| Passing the visitor's address to Auth (`Sb-Forwarded-For`) | Needs the secret key in an editor route: a Guarantee forbids it (§4.5) |
| Limiting the confirm page (Vercel's firewall or our own) | The attack needs about six posts a minute per server address; a limit that stops it also stops an office, and a handful of addresses get round it |
| Raising Auth's limit | Not offered for this endpoint, and it bounds guessing |

## Testing

1. Unit: the page's outcomes (session, waiting, 429, refusal, no answer, a double press); the action refuses a token Auth doesn't know, an old one, and one from a password sign-in.
2. The repeatable form of the experiment: a disposable Auth with its address header on. Exhaust the server's address; a visitor's invitation still works. Then the visitor's own limit shows the right message and leaves the link usable.
3. The browser suite's link, reset, email-change and replacement tests, unchanged in what they expect.
4. An independent security review. After the deploy, section 4 of [environment.md](../environment.md) with the test account. **No limit is ever exhausted on production.**

One pull request, no migration, no change to Auth's settings. Rolling back is redeploying the old code; links already sent work with either.
