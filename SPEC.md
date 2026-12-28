# Duesoon — SPEC

## 0. Purpose
One-line contests with Pi prizes, for Pi users. Built for the Pi Next hackathon. Someone asks for a name, a caption or a slogan; people answer in one line; a prize shows as received only after the winner says it came.
Opening a contest costs 1 Pi. People who entered can review it after it closes, one review per account.
The list of contests on other sites (A items below) is kept in the code and switched off: see C1-C3. Where a C item differs from an A or B item, C holds.

## 1. Success (numbers)
- First paint never blank: the list renders from bundled data before any network call (0 requests needed).
- Tap on save / reminder changes the screen within 100 ms; failed save reverts only that change and shows one toast.
- 14 design screens match `정한모양/시안.html` at 390, 320 and 520 wide, dark and light.
- No private ledger field (note, why, gate, …) in the bundle: only id, name, kind, due, prize, url, source label.

## 2. Non-goals
- The app never holds a prize. The host sends it from their own wallet; the app only keeps who said what.
- No app-to-user payments (no app wallet seed). Only user-to-app (1 Pi listing, 1 Pi unlimited reminders).
- No push notifications outside the app in v1; reminders show when the app opens.
- No two-column desktop layout (PiNet gives us 520 px).

## 3. Glossary (domain words = code names)
| word | meaning | code |
|---|---|---|
| contest | one hackathon/grant/contest | `Contest {id,name,kind,due,timeKnown,prizeUsd,prizeText,src,url,pi,host}` |
| deadline | instant the contest closes; date-only = 23:59 GMT+9 | `deadlineMs(c)` |
| days left | local calendar days from today to deadline | `daysLeft(c, now)` |
| hot | 0–3 days left | `isHot` |
| section | pi / week (≤7) / month (≤30) / later | `sectionOf` |
| saved | contests a user bookmarked (snapshot kept) | `state.saved` |
| reminder | days before deadline to remind (1 or 3) | `state.reminders[id]` |
| free reminders | 3, unlimited after paying 1 Pi | `FREE_REMINDERS`, `state.unlimited` |
| listing | contest posted by a host after payment | `host: true` |
| round | a contest opened, entered, picked and finished inside the app (the screens just say contest) | `Round`, `core/rounds.js`, id `r-<payment id>` |
| entry | one line, up to 140 characters, one per account per round | `entries[uid]` |
| pick | the entry the host chose, once | `pick` |
| stage | open, picking, empty, address, sending, sent, notyet, received, done (no prize), hidden. Outsiders get `unconfirmed` for the four in the middle | `stageOf`, `publicStage` |
| received | the winner said the prize arrived; nobody else can make it so | `received` |
| review | stars 1–5, paid yes/no/na, replied yes/no/na, text ≤500 | `Review` |

## 4. Acceptance (Given/When/Then)
- A1 Given bundled data, when the app opens offline, then the list shows sections Built for Pi apps (≤2), Closing this week, This month, Later, closed ones hidden.
- A2 Given 0–3 days left, then the left text uses hot color; 0 → "Closes today", 1 → "1 day left".
- A3 Given no prize, the subline has no prize part. Given width < 360, the subline drops the source.
- A4 Given signed out, when tapping save/reminder/review/post, then the sign-in sheet opens; after sign-in the tapped save turns on.
- A5 Given outside Pi Browser (and not sandbox iframe), when tapping Sign in, then "Sign in works in Pi Browser" sheet with Copy link.
- A6 Given 3 reminders on and not unlimited, when turning on a 4th, then the "All for 1 Pi" payment is offered and nothing turns on.
- A13 Given 0 days left, a reminder cannot be turned on (the bell says "Closes today, too late for a reminder", Saved hides the switch), and a reminder whose day has come no longer counts toward the 3 free ones. The server counts in the viewer's timezone (`tz` in PUT me).
- A14 About · Privacy is reachable from the sign-in sheet and the outside sheet; tapping it closes the sheet.
- A15 Made-up reviews appear only on the made-up contest Sample Hack Day, which exists only with `?demo=1`, never on a real contest or the real list.
- A7 Given an open contest, the Write a review button is hidden. Given closed, signed in, it shows; Post review is disabled until stars are chosen.
- A8 Given one review by a user for a contest, posting again replaces it (one per account).
- A9 Given the post form with an empty field, the pay button is disabled and that field shows one hint line.
- A10 Payment: approve only if amount and user match; complete publishes the listing from payment metadata; cancel keeps the form.
- A11 Given contests API fails, then the list stays and a top banner "Offline. Showing list from …" with Retry.
- A12 Given a filter with no result, then "No grants over $10k right now" and Clear filters.

- A16 Given a payment is open, tapping pay or unlock again starts nothing: one payment per intent.
- A17 Given the wallet has sent the Pi (there is a txid), the app never says "Nothing was charged" and never offers to pay again. It says "We got your payment", keeps telling the server while the app is open and again on the next visit, and shows the result when it lands.
- A18 `#/reviews` (Reviews chip) lists past contests without sign-in: Reviewed (newest review first), then No reviews yet; search keeps focus; Back returns to the same search and place. If review numbers can't be read, one Closed section and Retry.
- A19 Before stars, prizes and replies are all chosen, the line under Post review says what is missing; tapping the dimmed button goes to the first missing one. Same for the post form.
- A20 My earlier review is filled in however I reach the form. Until it is known, there is no form and no posting.
- A21 Back closes an open sheet first. After posting a review or viewing a new listing, Back skips the form and the receipt.
- A22 A listing paid on an earlier visit and not yet saved: after reload Add a link shows We got your payment (no pay button) from the first paint, while sign-in is still finishing and also when it fails, and Explore says so in a toast; another person signed in on the same device never sees it; once saved, Add a link shows Your link is live. If my earlier review can't be read after signing in, nothing is posted (Couldn't check your earlier review. Try again.); if it exists, the line under Post review says posting replaces it and the first press only warns.
- A25 Words match what we can check. No claim about identity, about having taken part, about daily updates or about grants we do not have. Pi gives no identity flag to apps, so reviews are "one per Pi account" and nothing refuses a signed-in reviewer. `tests/copy.test.js` looks for the old claims in every file.
- A24 Paid and not saved yet is kept in one place, the box on the device, and Add a link draws from it: its tab, Back, Back to Explore, reload, signing out and in, and a sign-in that fails or never answers all still show We got your payment. `start` in payments.js is the only place a payment begins, and it refuses the same thing (listing or reminders) while one is waiting. A sent payment only the wallet remembers goes into the same box. The server refuses a second reminders unlock. Another person on the device is not told and not locked.
- A23 An earlier review is never replaced without the writer knowing: the form asks each time whose review it knows about (closing the sign-in sheet while signing in changes nothing), the server refuses with `already_reviewed` unless the request says `replace`, and a stored file that can't be read is an error, never an empty answer. The same rule keeps saved contests and a paid unlock from being wiped.

### Contests inside the app (server rules; `tests/rounds.test.js`)
- B1 A round opens only when its 1 Pi payment completes, once per payment. Prompt ≤80, details ≤300, whole-number prize (0 = for fun), one of six colors, closing 1 hour to 30 days ahead. Paid but saved late: it stays open at least one more hour.
- B2 Signed in, one entry per account, editable until it closes (`already_entered` unless `replace`), never after. The host can't enter. Until it closes others, the host too, get only the count.
- B3 Only the host picks, only after it closes, once. A hidden entry can't be picked.
- B4 Only the winner shares an address (host and winner see it), only the host marks sent, only the winner says received, with or without the host's mark. Received can't be undone. No prize: none of these steps.
- B5 Only people who entered review a round, after it closes, one each.
- B6 Reporting hides it for the reporter at once and for everyone after three accounts. No reports on your own things or on sealed entries. A picked entry, and a round with a pick, stay until we look: accounts in `DUESOON_ADMINS` can hide or bring back.
- B7 Who you are comes from Pi, never from the request. There is no call that edits or deletes a round or someone else's entry.
- B8 `mine` counts only the four things to do (address, answer, pick, send). `results` needs no sign-in, 20 at a time: received, unconfirmed, picking, done.
- B9 Signed-out lists may be kept a minute by the front server. The free store allows 2,000 lists and writes a month and locks for 30 days past that.

### Poster screens (`tests/round-text.test.js`, `tests/posters_test.py`)
- B10 The first screen shows open contests as posters, one at a time, soonest closing first, mine last; the one I just opened comes first. Words, sizes and order live in `core/round-text.js`. A late answer never moves the poster someone is looking at.
- B11 Contests on other sites live at `#/elsewhere`; their list is read only when that place is opened.
- B12 Opening: a draft survives reload, cancel and failure, and is cleared only when its contest is open. Paid and not saved yet: no pay button, also after reload.
- B13 Writing: the poster fills the screen and the cursor is in it within 100 ms. Words are kept until sent (reload, failure, closed meanwhile). An earlier line is replaced only after saying so. Under a phone keyboard only the text box gives way; what is being typed stops shrinking at 28.
- B14 Text never leaves a poster and no button leaves it, at 390, 320 and 520 wide and down to 540 high, English, Korean and one long word.
- A26 The third tab at `#/elsewhere` says Add a link, its page Add a contest link: for contests held on another site. Run one in Duesoon instead leads to `#/new`.
- B16 With two or more open contests nothing follows the last poster and it fills the list from edge to edge. With one, the dashed Open your own box stays under it and Open one is hidden.
- B15 The poster waiting below shows its prompt small (44 down to 24) in whole lines inside the strip that shows; the big words fade in as it comes up. When opening a contest, the pay button stays above the phone keyboard.

### After it closes (`tests/round-text.test.js`, `tests/after_test.py`)
- B17 A closed contest shows one next step to the one person whose turn it is: pick, share my address, send, say it came. On the first screen only the winner's prize card appears, on top: said sent first, then where to send, then waiting; for fun never.
- B18 The mark says received only after the winner confirmed. Everything before that is "not confirmed", also when the host marked it sent. Duesoon never holds, sends or promises the prize, and no screen says it does.
- B19 `#/mine`: my turn first (as winner before as host), then waiting, open, done. `#/results`: received and not received apart, no sign-in. `#/r/ID/all` lists every line, `#/r/ID/reviews` the reviews by people who entered.
- B20 A line or contest hidden after reports tells its owner why, and the owner can ask for another look once (`POST appeals`). `scripts/flagged.mjs` lists what we have to look at.
- B21 Picking, marking sent and saying received each ask once more, because none can be undone. A failed save says so and leaves the step as it was. The wallet address is asked for only when a winner taps to share it.
- B23 A date, a time or an amount of Pi never breaks across two lines.
- B24 A review of a contest held here asks for stars and words. Only the winner of a prize is also asked Did your prize come on time? (Yes or No). Nobody is asked about replies. What is not asked is stored as `na`, by the server too; someone picked after writing a review is asked about the prize when editing it.
- B25 The Reviews row shows once a line is picked, or 7 days after closing without a pick. Where Entries and Reviews rows are under the poster, the ··· menu leaves both out; while host and winner have a step there, the menu has them.
- B26 `#/results` calls contests without a pick Not picked yet, and 7 days after closing their row says Waiting for the host to pick, like the contest itself. The owner of something hidden taps Ask us to check again.
- B27 After my review of a contest is posted, or was read on its reviews page, the Reviews row says Read, not Write one. Opening the app anew keeps it: `GET round` tells someone who entered a closed contest whether they reviewed it (`reviewed`, one file read, left out if that read fails).
- B28 The question at the top of a card (prize I wait for, result, pick, Mine, hidden, nobody wrote) opens in full, as The whole question, by a tap (44 high) or Enter or Space, only while it is cut there. One that fits stays plain words. The ··· and Details sheets show their title whole.
- B29 A long question on an open or just closed contest shrinks as in the rules above to 28, then to 22, then to whole lines and …; the button stays on the poster at any width from 320 and any height from 540, in any script, spaces or not. Cut, it opens in full, as The whole question, by a tap, Enter or Space, and is still a heading; a cut picked line opens the same way.
- B22 Lines shrink to 22, then the step under them to 20, then whole lines end in …. Buttons and the mark stay inside the poster, down to 320x540.
- The demo plays the other side (`madeUpPeople`) and can skip ahead to when my contest closes. The real app does neither.

### Contests on other sites are off (`tests/copy.test.js`, `tests/server.test.js`, `tests/front_test.py`)
- C1 One switch, `core/switches.js`. Off: no link leads outside, `#/elsewhere`, `#/saved`, `#/post`, `#/reviews`, `#/c/…` and `#/review/…` of an outside contest become the first screen and Back never returns to them, the list file is not read, no reminder pops up. Nothing in an address turns it on at the real site; `?elsewhere=1` works on localhost for the old tests.
- C2 Off: the server approves no new payment for a link or reminders (410 `switched_off`). Pi already sent is still completed. Opening a contest is unchanged.
- C3 Title, descriptions, sign-in sheets, About, privacy, terms and README speak of one-line contests only.
- C4 No contest open: the first screen says what the app is, with How it works. Signed out with contests: one line above the poster, none when signed in, signing in, or under 580 high.
- C5 After submitting, the toast says the result will be in Mine and has a Mine button for 6 s. In the demo, made-up lines fit the prompt, and the review pages carry the demo line too.
- C6 The empty first screen never ends a paragraph on a lone word, at 320 to 1280 wide.
- C7 On a contest's own page a message sits in the poster just above the step, so it never covers the step, its buttons or the advice under it. Pages with a fixed bottom bar keep it above that bar.

## 5. UI acceptance
Follows `projects/pi-next-2027/정한모양.md` (colors, type ≥12px, 48px buttons, 44px bookmarks, sheet 220 ms closes on outside tap / drag down / Esc, no Pi logo/purple/gold, π symbol never used).

## 6. Layers
`public/core/domain.js`, `public/core/rounds.js`, `public/core/round-text.js`, `public/core/payments.js` (pure) ← `public/app.js`, `public/rounds-app.js` (state, render) ← `public/adapters.js` (Pi SDK real/fake, API http/local) ; server `public/core/router.js` → `handlers.js`, `round-handlers.js` → `auth.js` (pure with deps, also run in the browser demo) ← `api/*` (Vercel) ← `lib/store.js`, `lib/pi.js`.
