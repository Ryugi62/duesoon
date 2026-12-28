# Duesoon

Never miss a deadline. Open hackathons and contests, soonest deadline first. Built for Pi Browser.

**Live:** https://duesoon-radar.vercel.app · **Try every flow without a Pi wallet:** https://duesoon-radar.vercel.app/?demo=1

![Duesoon](public/preview-1.png)

## What it does
- **Open a one-line contest for 1 Pi**: ask for a name, a caption or a slogan, set a prize in Pi and a closing time. Anyone signed in writes one line; lines stay sealed until it closes.
- **Pick, send, confirm**: after it closes the host picks one line and sends the prize from their own Pi Wallet. It counts as *received* only when the winner says it came, and **Results** shows that to everyone. Duesoon never holds or sends the prize.
- **Report and hide**: a report hides a line for you at once and for everyone after three accounts; its writer can ask for another look.
- **Explore** 446 open hackathons and contests on December 28, 2026 (Devpost, Unstop, Kaggle, DoraHacks, HeroX, Zindi and more), grouped into *Built for Pi apps*, *Closing this week*, *This month* and *Later*. Filters: Hackathons, Grants, Prize $10k+.
- **Save and get reminded** — sign in with Pi, bookmark a contest, turn on a reminder (3 free, unlimited for **1 Pi**).
- **Reviews, one per Pi account** — after a contest closes: stars, *were prizes paid on time?*, *did organizers reply?* Reviewers stay anonymous. The **Reviews** chip lists past contests, searchable, no sign-in needed.
- **Add a contest link for 1 Pi** — for a contest held on another site. It appears in the list right away, marked *Listed by host*.

## Where Pi is used
| Feature | Pi SDK |
|---|---|
| Sign in | `Pi.authenticate(['username','payments'])`, token checked on the server with `GET /v2/me` |
| Open a contest in the app | `Pi.createPayment` (user → app, 1 Pi) → server `approve` → server `complete` → contest published |
| Get a prize to the winner | `wallet_address`, asked only when a winner taps *Share my wallet address*; only the host sees it. The prize goes wallet to wallet, outside the app |
| Add a contest link | `Pi.createPayment` (user → app, 1 Pi) → server `approve` → server `complete` → listing published from payment metadata |
| Unlimited reminders | same flow, 1 Pi, unlocks on the server (the client can't unlock itself) |
| Unfinished payments | `onIncompletePaymentFound` shows "Finish now" and completes it. If our server misses an answer after the Pi was sent, the app says so and keeps retrying; one tap is never two payments |

Only user-to-app payments go through the app, so the server needs the app's API key but never a wallet seed.

## Run it
```bash
npm install
npm test                                   # rules + server use cases (node:test)
python3 -m http.server 8817 -d public      # open http://localhost:8817/?demo=1
python3 tests/ui_test.py http://localhost:8817/   # 14 screens × 3 widths × 2 themes × 2 engines (Playwright)
python3 tests/flow_test.py http://localhost:8817/ # double taps, lost answers, Back, search, forms
python3 tests/posters_test.py http://localhost:8817/ # open and enter a contest
python3 tests/after_test.py http://localhost:8817/   # pick, send, confirm, results, reports
```
Deploy on Vercel with a private Blob store (`BLOB_READ_WRITE_TOKEN`), `PI_API_KEY` from the Pi Developer Portal, and `PI_SANDBOX=1` while testing on the Pi Testnet.

### Demo switches (`?demo=1&…`)
The demo runs the **same server rules in the browser** with a fake Pi wallet and local storage. Made-up people answer you there, and *Skip to when yours closes* saves the wait.
`pay=cancel` / `pay=fail` · `fail=save` (saving fails, the change rolls back) · `fail=reviews` · `offline=1` · `outside=1` (not in Pi Browser) · `user=name` (second reviewer) · `theme=light`.

## Layout
```
public/core/domain.js    pure rules (deadlines, sections, quotas, validation)
public/core/rounds.js    pure rules of contests held in the app
public/core/round-text.js  every word and order on their screens
public/core/round-handlers.js  their server use cases
public/core/payments.js  one payment at a time, retries after the Pi was sent
public/core/handlers.js  server use cases (state, reviews, payments) — injected Pi API + store
public/core/router.js    HTTP routes, shared by the Vercel function and the demo
public/app.js            screens and state (one place), optimistic saves with rollback
public/rounds-app.js     screens of contests held in the app
public/adapters.js       Pi SDK (real / demo) and API (HTTP / in-browser demo)
api/index.js             Vercel function
lib/pi.js, lib/store.js  Pi Platform API, Vercel Blob (private)
scripts/build_data.py    builds public/data.js from our contest ledger (public fields only)
```

## Data
The list is bundled with the page, so the first screen never waits on the network. Only public fields leave our ledger: name, kind, deadline, top prize, link and source. Prizes listed in other currencies are converted at 1,400 KRW per USD. Deadlines without a time are shown as a date with "Time not listed".

## Trademark
This app works on the Pi Network. Pi is a trademark of PI Community Company. Duesoon is not affiliated with or endorsed by the Pi Core Team.

## License
MIT
