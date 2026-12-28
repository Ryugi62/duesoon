# Duesoon

![One line can win. One-line contests with Pi prizes.](public/preview-1.png)

One-line contests with Pi prizes. Someone asks for a name, a caption or a slogan. You answer in one line. A prize shows as received only after the winner says it came.

Built for Pi Browser.

**Live:** https://duesoon-radar.vercel.app · **Try every flow without a Pi wallet:** https://duesoon-radar.vercel.app/?demo=1

## What it does
- **Open a one-line contest for 1 Pi**: ask for a name, a caption or a slogan, set a prize in Pi and a closing time. Anyone signed in writes one line; lines stay sealed until it closes.
- **Pick, send, confirm**: after it closes the host picks one line and sends the prize from their own Pi Wallet. It counts as *received* only when the winner says it came, and **Results** shows that to everyone. Duesoon never holds or sends the prize.
- **Report and hide**: a report hides a line for you at once and for everyone after three accounts; its writer can ask for another look.
- **Reviews, one per Pi account**: after a contest closes, people who entered it give stars and a few words, and the winner says whether the prize came on time. Reviewers stay anonymous. Anyone can read them.

The code also holds a list of contests on other sites. It is switched off.

## Where Pi is used
| Feature | Pi SDK |
|---|---|
| Sign in | `Pi.authenticate(['username','payments'])`, token checked on the server with `GET /v2/me` |
| Open a contest in the app | `Pi.createPayment` (user → app, 1 Pi) → server `approve` → server `complete` → contest published |
| Get a prize to the winner | `wallet_address`, asked only when a winner taps *Share my wallet address*; only the host sees it. The prize goes wallet to wallet, outside the app |
| Unfinished payments | A payment whose Pi was already sent (`onIncompletePaymentFound`) is completed at the next sign-in. If our server misses an answer after the Pi was sent, the app says so and keeps retrying; one tap is never two payments |

Only user-to-app payments go through the app, so the server needs the app's API key but never a wallet seed.

## Run it
```bash
npm install
npm test                                   # rules + server use cases (node:test)
python3 -m http.server 8817 -d public      # open http://localhost:8817/?demo=1
python3 tests/posters_test.py http://localhost:8817/ # open and enter a contest
python3 tests/after_test.py http://localhost:8817/   # pick, send, confirm, results, reports
python3 tests/front_test.py http://localhost:8817/   # first screen, words, nothing leads outside
python3 tests/ui_test.py http://localhost:8817/   # the switched-off list, on this computer only
python3 tests/flow_test.py http://localhost:8817/ # the same, its flows
```
Deploy on Vercel with a private Blob store (`BLOB_READ_WRITE_TOKEN`), `PI_API_KEY` from the Pi Developer Portal, and `PI_SANDBOX=1` while testing on the Pi Testnet.

### Demo switches (`?demo=1&…`)
The demo runs the **same server rules in the browser** with a fake Pi wallet and local storage. Made-up people answer you there, and *Skip to when yours closes* saves the wait.
`pay=cancel` / `pay=fail` · `fail=reviews` · `offline=1` · `outside=1` (not in Pi Browser) · `user=name` (second reviewer) · `theme=light`.

## Layout
```
public/core/domain.js    pure rules (reviews, dates, and the switched-off list)
public/core/rounds.js    pure rules of contests held in the app
public/core/round-text.js  every word and order on their screens
public/core/round-handlers.js  their server use cases
public/core/payments.js  one payment at a time, retries after the Pi was sent
public/core/handlers.js  server use cases (state, reviews, payments) — injected Pi API + store
public/core/switches.js  what is switched off, in one place
public/core/router.js    HTTP routes, shared by the Vercel function and the demo
public/app.js            screens and state (one place), optimistic saves with rollback
public/rounds-app.js     screens of contests held in the app
public/adapters.js       Pi SDK (real / demo) and API (HTTP / in-browser demo)
api/index.js             Vercel function
lib/pi.js, lib/store.js  Pi Platform API, Vercel Blob (private)
scripts/build_data.py    builds public/data.js from our contest ledger (public fields only)
```

## Trademark
This app works on the Pi Network. Pi is a trademark of PI Community Company. Duesoon is not affiliated with or endorsed by the Pi Core Team.

## License
MIT
