// Duesoon app: state and rendering. Rules live in core/domain.js, outside world in adapters.js.
import * as D from './core/domain.js';
import { createPayments } from './core/payments.js';
import { isRoundId, asksPrize } from './core/rounds.js';
import { OUTSIDE } from './core/switches.js';
import { createRounds } from './rounds-app.js';
import { DEMO, DEMO_CONTEST, realPi, demoPi, httpApi, demoApi } from './adapters.js';

const DATA = { built: null, contests: OUTSIDE && DEMO ? [DEMO_CONTEST] : [] };
if (OUTSIDE) import('/data.js').catch(() => {}).then(() => {
  const d = window.DUESOON_DATA;
  if (!d) return;
  DATA.built = d.built;
  DATA.contests.unshift(...d.contests.filter((c) => !DATA.contests.some((x) => x.id === c.id))); // in place: the demo server holds the same list
  d.contests = DATA.contests;
  rerenderKeepFocus();
});
const params = new URLSearchParams(location.search);
const pi = DEMO ? demoPi() : realPi();
const api = DEMO ? demoApi(DATA.contests) : httpApi();
const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (id, size = 22) => `<svg width="${size}" height="${size}" aria-hidden="true"><use href="#${id}"/></svg>`;
const tz = () => new Date().getTimezoneOffset();
const now = () => Date.now();

// ---------- theme ----------
const theme = params.get('theme') || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
document.documentElement.classList.toggle('light', theme === 'light');
document.querySelector('meta[name=theme-color]')?.setAttribute('content', theme === 'light' ? '#ffffff' : '#000000');

// ---------- state (one place) ----------
const LS = { state: 'duesoon-state', listings: 'duesoon-listings', signed: 'duesoon-signed', paid: 'duesoon-paid' };
const readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const S = {
  user: null,
  signing: false, // finishing the sign-in from last time
  state: { saved: {}, reminders: {}, unlimited: false },
  filter: { kind: 'all', big: false },
  listings: readLS(LS.listings, { at: 0, items: [] }),
  offline: false,
  config: { sandbox: DEMO, piReady: DEMO },
  reviews: {}, // id -> {loading, error, list}
  past: { at: 0, loading: false, error: false, summaries: null, listings: [] }, // review numbers per contest + closed host listings
  q: '', // search in past contests
  unsaved: {}, // id -> snapshot, so a bookmark can be turned back on
  chipX: 0,
  draft: { title: '', url: '', deadline: '', kind: '', prize: '' },
  touched: {},
  pay: null, // this visit's payment: {view:'confirming'|'done'|'cancelled'|'failed', listing, txid}. Paid but not saved yet lives in the box: see payView
  incomplete: null,
  review: null, // form for current review page
  seq: 0, pending: 0,
  scroll: {},
};

const allContests = () => {
  const seen = new Set();
  const out = [];
  for (const c of [...S.listings.items, ...S.past.listings, ...DATA.contests]) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); }
  return out;
};
const findContest = (id) => allContests().find((c) => c.id === id) || S.state.saved[id] || S.unsaved[id] || rounds.asContest(id);

// ---------- small UI parts ----------
const logo = (size = 22) => `<span class="logo" aria-hidden="true">${icon('lg', size)}</span>`;
const account = () => (S.user
    ? `<a class="avb" href="#/about" aria-label="Account and about"><span class="av">${esc(D.initials(S.user.username))}</span></a>`
    : `<button class="lnk" data-act="signin">Sign in</button>`);
// The second place: contests on other sites. Back leads to the contests inside the app.
const topBar = () => `<header class="top"><a class="ic44" href="#/" aria-label="Back to Duesoon contests">${icon('bk')}</a><b>Contests elsewhere</b><div class="sp"></div>${account()}</header>`;
function nav(i) {
  const items = [['cmp', 'Explore', '#/elsewhere'], ['bm', 'Saved', '#/saved'], ['plus', 'Add a link', '#/post']];
  return `<nav class="nav" aria-label="Main">${items.map(([ic, t, h], k) => `<a href="${h}" data-nav="${k}" ${k === i ? 'aria-current="page"' : ''}>${icon(ic)}${t}</a>`).join('')}</nav>`;
}
const isSaved = (id) => !!S.state.saved[id];
const bmButton = (c) => `<button class="bm" data-act="save" data-id="${esc(c.id)}" aria-pressed="${isSaved(c.id)}" aria-label="Save ${esc(c.name)}">${icon(isSaved(c.id) ? 'bmf' : 'bm')}</button>`;
function subline(c) {
  const parts = D.sublineParts(c, now(), innerWidth < 360, tz());
  return parts.map((p) => (p.hot ? `<span class="hl">${esc(p.text)}</span>` : esc(p.text))).join(' · ');
}
function tileHtml(c) { const t = D.tile(c); return `<div class="dt" aria-hidden="true"><i>${t.mon}</i><s>${t.day}</s></div>`; }
function row(c, { bm = true, sub = subline(c) } = {}) {
  return `<div class="row tap" data-go="#/c/${encodeURIComponent(c.id)}" role="link" tabindex="0">${tileHtml(c)}<div class="mid"><div class="t">${esc(c.name)}</div><div class="s">${sub}</div>${c.host ? '<div class="tag">Listed by host</div>' : ''}</div>${bm ? bmButton(c) : ''}</div>`;
}

// ---------- screens ----------
const CHUNK = 60;
let feed = [], feedAt = 0;
function chipsHtml(past) {
  const f = S.filter;
  const chips = [['all', 'All', !past && f.kind === 'all' && !f.big], ['reviews', 'Reviews', past], ['hackathon', 'Hackathons', f.kind === 'hackathon'], ['grant', 'Grants', f.kind === 'grant'], ['big', 'Prize $10k+', f.big]];
  return `<div class="chips" role="toolbar" aria-label="Filters">${chips.map(([k, t, on]) => `<button class="chip" data-chip="${k}" aria-pressed="${on}">${t}</button>`).join('')}</div>`;
}
function setFeed(secs, toHtml) {
  feed = secs.flatMap((x) => [{ sec: x.title }, ...x.items]);
  feedAt = 0; feedRow = toHtml;
  return `<div id="feed"></div><div id="more" aria-hidden="true" style="height:1px"></div>`;
}
let feedRow = row;
function explore() {
  const f = S.filter;
  let h = topBar();
  if (S.incomplete) h += `<div class="ban" role="status"><span>A payment from earlier wasn't finished.</span><button class="lnk" data-act="finish">Finish now</button></div>`;
  if (S.offline) h += `<div class="ban" role="status"><span>Offline. Showing list from ${agoText(Math.max(S.listings.at || 0, Date.parse(DATA.built) || 0))}.</span><button class="lnk" data-act="retry">Retry</button></div>`;
  h += chipsHtml(false);
  const secs = D.buildSections(allContests(), now(), f, tz());
  if (!DATA.contests.length && !S.listings.items.length) {
    h += `<div class="ctr"><h2>Couldn't load contests</h2><p>Check your connection.</p><button class="btn ghost inl" data-act="retry">Retry</button></div>`;
  } else if (!secs.length) {
    h += `<div class="ctr"><h2>${esc(D.emptyFilterText(f))}</h2><button class="btn ghost inl" style="margin-top:20px" data-act="clear">Clear filters</button></div>`;
  } else {
    h += setFeed(secs, row);
  }
  h += `<div class="foot"><a href="#/about">About · Privacy</a></div>`;
  return h + nav(0);
}
function feedHtml(items) { return items.map((x) => (x.sec ? `<h2 class="sec">${esc(x.sec)}</h2>` : feedRow(x))).join(''); }
function appendFeed() {
  const el = document.getElementById('feed');
  if (!el || feedAt >= feed.length) return;
  el.insertAdjacentHTML('beforeend', feedHtml(feed.slice(feedAt, feedAt + CHUNK)));
  feedAt += CHUNK;
}
// Past contests: the way to read reviews. Only #past changes while typing, so the keyboard stays.
function reviewsPage() {
  return topBar() + chipsHtml(true) + `<div class="find"><input id="find" class="in" type="search" value="${esc(S.q)}" placeholder="Find a past contest" aria-label="Find a past contest" autocomplete="off" autocapitalize="off" enterkeyhint="search"></div><div id="past">${pastHtml()}</div>` + nav(0);
}
function pastRow(c) {
  const [first, ...rest] = D.pastParts(c, S.past.summaries?.[c.id], innerWidth < 360).map(esc);
  return row(c, { bm: false, sub: [S.past.summaries?.[c.id]?.count ? `<span class="st">${first}</span>` : first, ...rest].join(' · ') });
}
function pastHtml() {
  const P = S.past;
  feed = [];
  if (!P.summaries && !P.error) return `<p class="p note" style="margin:12px 0" role="status">Loading reviews…</p>`;
  const h = P.error ? `<div class="ban" role="status"><span>Couldn't load reviews.</span><button class="lnk" data-act="reload-past">Retry</button></div>` : '';
  const secs = D.pastSections(allContests(), now(), S.filter, S.q, P.error ? null : P.summaries);
  if (secs.length) return h + setFeed(secs, pastRow);
  if (S.q.trim()) return h + `<div class="ctr mid96"><h2>No past contests match</h2><p>Try a shorter name. Contests show here once they close.</p><button class="btn ghost inl" data-act="clear-search">Clear search</button></div>`;
  return h + `<div class="ctr mid96"><h2>${esc(D.emptyPastText(S.filter))}</h2><p>Contests show here once they close.</p><button class="btn ghost inl" data-act="clear">Clear filters</button></div>`;
}
function drawPast(keep = 0) {
  const el = document.getElementById('past');
  if (el) { el.innerHTML = pastHtml(); watchFeed(keep); if (keep) scrollTo(0, keep); }
}
// Review numbers. Kept on screen while a newer answer is on its way.
async function loadPast() {
  const who = S.user?.uid;
  S.past.loading = true;
  let next;
  try { const r = await api.past(); next = { at: now(), summaries: r.summaries || {}, listings: r.listings || [], error: false }; }
  catch { next = { error: !S.past.summaries }; }
  if (who !== S.user?.uid) return; // signed in meanwhile: that load has my own stars
  const before = JSON.stringify([S.past.summaries, S.past.listings, S.past.error]);
  S.past = { ...S.past, ...next, loading: false };
  if (before === JSON.stringify([S.past.summaries, S.past.listings, S.past.error])) return;
  const r = parseRoute();
  if (r.name === 'reviews') drawPast(scrollY);
  else if (r.name === 'saved' || (r.id && !$app.querySelector('.facts,[data-star]'))) rerenderKeepFocus();
}
const freshPast = () => { if (!S.past.loading && now() - S.past.at > 60000) loadPast(); };

function agoText(at) {
  const m = Math.max(1, Math.round((now() - at) / 60000));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

function detail(id) {
  const c = findContest(id);
  if (!c && id.startsWith('h-') && !S.past.at && !S.past.error) return `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header><p class="p note" style="margin-top:16px" role="status">Loading contest…</p>`;
  if (!c) return `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header><div class="ctr"><h2>This contest isn't listed anymore</h2><p>It was removed, or the link is wrong.</p><a class="btn ghost inl" href="#/elsewhere">Explore contests</a></div>`;
  const n = D.daysLeft(c, now(), tz());
  const dl = D.deadlineText(c, tz());
  const prize = D.prizeText(c);
  let host = c.src;
  try { host = new URL(c.url).hostname.replace(/^www\./, ''); } catch { /* keep label */ }
  const meta = [D.kindLabel(c.kind), c.host ? 'Listed by host' : c.src].filter(Boolean).join(' · ');
  let h = `<header class="top"><button class="lnk" data-act="back">‹ Back</button><div class="sp"></div></header>
<div class="p" style="padding-top:16px"><span class="cd ${D.isHot(n) ? 'hot' : ''}">${esc(D.closesInText(n))}</span><h1 style="margin-top:10px">${esc(c.name)}</h1><p class="note" style="margin-top:6px">${esc(meta)}</p></div>
<div class="facts"><div class="fx"><span>Deadline</span><span>${esc(dl.main)}<small>${esc(dl.sub)}</small></span></div>${prize ? `<div class="fx"><span>Prizes</span><span>${esc(prize)}</span></div>` : ''}<div class="fx"><span>Source</span><span>${esc(host)}</span></div></div>`;
  h += reviewsBlock(c);
  const remOn = !!S.state.reminders[c.id];
  h += `<div class="bar">${bmButton(c).replace('class="bm"', 'class="ib"')}${D.isClosed(c, now()) ? '' : `<button class="ib" data-act="remind" data-id="${esc(c.id)}" aria-pressed="${remOn}" aria-label="Deadline reminder">${icon('bell')}</button>`}<button class="btn" data-act="open" data-url="${esc(c.url)}">Official page ${icon('ext', 18)}</button></div>`;
  return h;
}
function reviewsBlock(c) {
  const r = S.reviews[c.id];
  const closed = D.canReview(c, now()), may = !c.round || !S.user || rounds.entered(c.id);
  let h = `<div class="p" style="display:flex;justify-content:space-between;align-items:baseline;margin-top:8px"><h2>Reviews</h2><span class="note">${c.round ? 'By people who entered' : 'One per Pi account'}</span></div>`;
  if (!r || r.loading) return h + `<p class="p note" style="margin:8px 0">Loading reviews…</p>`;
  if (r.error) return h + `<div class="p" style="margin:8px 0"><span class="note">Couldn't load reviews.</span> <button class="lnk" data-act="reload-reviews" data-id="${esc(c.id)}">Retry</button></div>`;
  const list = r.list;
  const sum = D.reviewSummary(list);
  const mine = list.find((x) => x.mine);
  if (!sum.count) {
    h += `<p class="p bal" style="margin:8px 0 12px;color:var(--sub)">No reviews yet.${!may ? '' : closed ? ' Joined this one? Be the first.' : ' Reviews open after it closes.'}</p>`;
    if (!closed) h += `<div class="p" style="margin-top:-12px"><a class="lnk" href="#/reviews">Read reviews of past contests</a></div>`;
  } else {
    h += `<div class="p" style="display:flex;align-items:center;gap:10px;margin:8px 0 4px"><b style="font-size:28px">${sum.avg.toFixed(1)}</b><span class="stars" aria-label="${sum.avg} out of 5">${D.starsText(sum.avg)}</span><span class="note">${sum.count} review${sum.count > 1 ? 's' : ''}</span></div>`;
    if (sum.decided) h += `<div class="p note" style="margin-bottom:8px">Prizes paid on time: <b style="color:var(--tx)">${sum.paid} of ${sum.decided}</b> who won</div>`;
    h += list.map((x) => `<div class="rv"><div class="who">${D.starsText(x.stars)} · ${x.mine ? 'you · ' : ''}${esc(monthYear(x.at))}</div>${x.text ? `<p>${esc(x.text)}</p>` : ''}<div class="yn">${x.paid === 'yes' ? '<span>Paid on time</span>' : x.paid === 'no' ? '<span>Not paid on time</span>' : ''}${x.replied === 'yes' ? '<span>Organizers replied</span>' : x.replied === 'no' ? '<span>No reply</span>' : ''}</div></div>`).join('');
  }
  if (closed && may) h += `<div class="p" style="margin:12px 0 16px"><button class="btn ghost inl" data-act="write" data-id="${esc(c.id)}">${mine ? 'Edit your review' : 'Write a review'}</button></div>`;
  return h;
}
const monthYear = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

function saved() {
  let h = topBar() + `<div class="p" style="padding-top:16px"><h1>Saved</h1></div>`;
  if (S.signing) return h + `<p class="p note" style="margin-top:12px" role="status">Loading saved contests…</p>` + nav(1);
  if (!S.user) return h + `<div class="ctr" style="padding-top:120px"><span style="color:var(--mut)">${icon('bm', 40)}</span><h2 style="margin-top:12px">${SIGNIN_TITLES.saved}</h2><p>Saved contests and deadline reminders stay with your Pi account. Browsing never needs sign-in.</p><button class="btn ghost inl" data-act="signin-saved">Sign in</button></div>` + nav(1);
  const items = Object.values(S.state.saved);
  if (!items.length) return h + `<div class="ctr" style="padding-top:120px"><span style="color:var(--mut)">${icon('bm', 40)}</span><h2 style="margin-top:12px">Nothing saved yet</h2><p>Tap the bookmark on any contest, then turn on its reminder here.</p><a class="btn ghost inl" href="#/elsewhere">Explore contests</a></div>` + nav(1);
  const open = items.filter((c) => !D.isClosed(c, now())).sort(D.bySoonest);
  const closed = items.filter((c) => D.isClosed(c, now())).sort(D.byLatest);
  const on = D.remindersOn(S.state, now(), tz());
  h += S.state.unlimited
    ? `<div class="ban" style="margin-top:12px"><span>Reminders on for ${on} saved</span><span class="note">Unlimited</span></div>`
    : `<div class="ban" style="margin-top:12px"><span>Reminders on for ${Math.min(on, D.FREE_REMINDERS)} of ${D.FREE_REMINDERS} free</span>${unlocking() ? '<span class="note nw">Unlocking…</span>' : `<button class="lnk" data-act="unlock">All for ${D.PRICE_REMINDERS} Pi</button>`}</div>`;
  h += open.map((c) => {
    const n = D.daysLeft(c, now(), tz());
    const days = S.state.reminders[c.id] || 0;
    return `<div class="swipe" data-swipe="${esc(c.id)}"><div class="swipe-del" aria-hidden="true">Remove</div><div class="row tap" data-go="#/c/${encodeURIComponent(c.id)}" role="link" tabindex="0">${tileHtml(c)}<div class="mid"><div class="t">${esc(c.name)}</div><div class="s wrap">${esc(D.savedText(c, days, now(), tz()))}</div></div><div class="rt"><span class="cd ${D.isHot(n) ? 'hot' : ''}">${D.pillText(n)}</span>${D.canRemind(c, now(), tz()) ? `<button class="togb" data-act="remind" data-id="${esc(c.id)}" aria-label="Reminder for ${esc(c.name)}"><span class="tog" role="switch" aria-checked="${!!days}"></span></button>` : ''}</div></div></div>`;
  }).join('');
  if (closed.length) {
    h += `<h2 class="sec">Closed</h2>` + closed.map((c) => {
      const stars = S.past.summaries?.[c.id]?.mine;
      return `<div class="swipe" data-swipe="${esc(c.id)}"><div class="swipe-del" aria-hidden="true">Remove</div><div class="row tap past" data-go="#/c/${encodeURIComponent(c.id)}" role="link" tabindex="0">${tileHtml(c)}<div class="mid"><div class="t">${esc(c.name)}</div><div class="s">${esc(D.closedText(c))}${stars ? ` · You rated it ★ ${stars}` : ''}</div></div>${stars ? '' : `<button class="rvh" data-act="write" data-id="${esc(c.id)}" aria-label="Review ${esc(c.name)}"><span class="rvb">Review</span></button>`}</div></div>`;
    }).join('');
  }
  return h + nav(1);
}

// Reviews of a contest held here: same block, its own page.
function roundReviews(id) {
  const c = findContest(id), top = `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header>`;
  if (!c) return top + rounds.absent(id);
  return `${top}<div class="p" style="padding-top:16px"><h1>${esc(c.name)}</h1><p class="note" style="margin-top:6px">by ${esc(c.src)} · ${esc(D.closedText(c))}</p></div><div style="height:12px"></div>${reviewsBlock(c)}`;
}
function reviewPage(id) {
  const c = findContest(id);
  if (isRoundId(id)) {
    const top = `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header>`;
    if (!c || (S.user && rounds.pending(id))) return top + rounds.absent(id);
    if (S.user && !rounds.entered(id)) return `${top}<div class="ctr"><h2>Only people who entered can review it</h2><p>Anyone can read the reviews.</p><button class="btn ghost inl" data-act="back">Back to contest</button></div>`;
  }
  if (!c) return detail(id);
  if (!D.canReview(c, now())) return `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header><div class="ctr"><h2>Reviews open after it closes</h2><p>People can only tell if prizes were paid once a contest is over.</p><button class="btn ghost inl" data-act="back">Back to contest</button></div>`;
  const top = `<header class="top"><button class="lnk" data-act="back">Cancel</button><div class="sp"></div><b style="font-size:15px">Review</b><div class="sp"></div><div style="width:52px"></div></header>
<div class="p" style="padding-top:16px"><p class="note">${esc(c.name)} · ${esc(D.closedText(c).replace('Closed', 'closed'))}</p>`;
  // Never show an empty form before we know whether this person already wrote one: posting it would replace theirs.
  if (S.review?.id !== id) {
    const r = S.reviews[id];
    if (S.signing || !r || r.loading) return top + `<p class="note" style="margin-top:16px" role="status">Loading your review…</p></div>`;
    if (r.error || !r.mineKnown) return top + `<div style="margin-top:16px"><span class="note">Couldn't load your review.</span> <button class="lnk" data-act="reload-reviews" data-id="${esc(id)}">Retry</button></div></div>`;
    S.review = initReview(id);
  }
  const f = S.review, here = !!c.round, prizeQ = here ? 'Did your prize come on time?' : 'Were prizes paid on time?';
  settleReview(f);
  const seg = (name, label, opts) => `<div class="seg" role="radiogroup" aria-label="${label}">${opts.map(([v, t]) => `<button role="radio" data-seg="${name}" data-v="${v}" aria-pressed="${f[name] === v}" aria-checked="${f[name] === v}">${t}</button>`).join('')}</div>`;
  const paid = here && !asksPrize(c.round.role, c.round.prize) ? '' : `<div class="fld" data-k="paid"><span class="lb">${prizeQ}</span>${seg('paid', prizeQ, [['yes', 'Yes'], ['no', 'No'], ...(here ? [] : [['na', "Didn't win"]])])}</div>`;
  const replied = here ? '' : `<div class="fld" data-k="replied"><span class="lb">Did organizers reply to questions?</span>${seg('replied', 'Did organizers reply to questions?', [['yes', 'Yes'], ['no', 'No'], ['na', "Didn't ask"]])}</div>`;
  return top + `<div data-k="stars"><div class="starrow" role="radiogroup" aria-label="Stars">${[1, 2, 3, 4, 5].map((k) => `<button class="${k <= f.stars ? 'on' : ''}" data-star="${k}" role="radio" aria-checked="${k === f.stars}" aria-label="${k} star${k > 1 ? 's' : ''}">★</button>`).join('')}</div></div></div>
${paid}
${replied}
<div class="fld"><label for="rt">Anything others should know? (optional)</label><textarea id="rt" class="in" maxlength="${D.REVIEW_MAX}" placeholder="${here ? 'What was it like to enter?' : 'Judging, rules, timing…'}">${esc(f.text)}</textarea><p class="note" id="rc" style="text-align:right;margin-top:4px">${f.text.length} / ${D.REVIEW_MAX}</p></div>
<div style="height:120px"></div>
<div class="bar" style="flex-direction:column"><button class="btn" id="postrv" data-act="post-review"></button><p class="note" id="rvbar" style="text-align:center" aria-live="polite"></p></div>`;
}
function initReview(id) {
  const mine = S.reviews[id]?.list?.find((x) => x.mine);
  // knownFor: whose earlier review this form already knows about. had: there is one, so posting replaces it.
  return { id, knownFor: S.user?.uid, had: !!mine, stars: mine?.stars || 0, paid: mine?.paid || '', replied: mine?.replied || '', text: mine?.text || '' };
}
// A contest held here asks about the prize only of its winner, and never about replies. What is not asked is na;
// someone picked after writing na is asked again.
function settleReview(f) {
  const r = findContest(f.id)?.round;
  if (!r) return;
  f.replied = 'na';
  if (!asksPrize(r.role, r.prize)) f.paid = 'na';
  else if (f.paid === 'na') f.paid = '';
}

function postPage() {
  const p = payView();
  const top = topBar();
  if (p?.view === 'confirming') return top + `<div class="ctr"><div class="spin" role="progressbar" aria-label="Confirming"></div><h2>Confirming your payment</h2><p>This takes a few seconds. Keep this screen open.</p></div>` + nav(2);
  if (p?.view === 'done') return top + `<div class="ctr">${icon('lg', 48)}<h2 style="margin-top:12px">Your link is live</h2><p>Paid ${D.PRICE_LISTING} Pi. People who filter by ${p.listing.kind === 'grant' ? 'Grants' : p.listing.kind === 'hackathon' ? 'Hackathons' : 'deadline'} will see it now.</p><button class="btn" style="margin-bottom:10px" data-act="view-listing">View listing</button><div class="note">Receipt: tx ${esc(D.shortTx(p.txid))}</div></div>` + nav(2);
  if (p?.view === 'queued') return top + `<div class="ctr"><h2>We got your payment</h2><p>Your listing will appear within 10 minutes.</p><a class="btn ghost" href="#/elsewhere">Back to Explore</a><div class="note" style="margin-top:10px">Receipt: tx ${esc(D.shortTx(p.txid))}</div></div>` + nav(2);
  if (p?.view === 'cancelled' || p?.view === 'failed') return top + `<div class="ctr"><h2>${p.view === 'cancelled' ? 'Payment cancelled' : "Payment didn't go through"}</h2><p>Nothing was charged. Your details are still here.</p><button class="btn" data-act="pay-retry">Try again</button></div>` + nav(2);
  const d = S.draft;
  return top + `<div class="p" style="padding:16px 16px 4px"><h1>Add a contest link</h1><p class="note" style="margin-top:4px">For a contest held on another site.</p><a class="lnk" href="#/new">Run one in Duesoon instead</a></div>
<div class="fld" data-k="title"><label for="f-title">Title</label><input id="f-title" class="in" data-f="title" value="${esc(d.title)}" maxlength="120" placeholder="Open Source Grants — Winter round" autocomplete="off"></div>
<div class="fld" data-k="url"><label for="f-url">Official page</label><input id="f-url" class="in" data-f="url" value="${esc(d.url)}" inputmode="url" placeholder="https://example.org/grants" autocomplete="off" autocapitalize="off"></div>
<div class="fld" data-k="deadline"><label for="f-deadline">Deadline (your time, ${D.tzLabel(tz())})</label><div class="dtw"><input id="f-deadline" class="in" type="datetime-local" data-f="deadline" value="${esc(d.deadline)}"><span class="ph" aria-hidden="true">Pick date and time</span></div></div>
<div class="fld" data-k="kind"><span class="lb">Kind</span><div class="seg" role="radiogroup" aria-label="Kind">${[['hackathon', 'Hackathon'], ['grant', 'Grant'], ['contest', 'Other']].map(([k, t]) => `<button role="radio" data-kind="${k}" aria-pressed="${d.kind === k}" aria-checked="${d.kind === k}">${t}</button>`).join('')}</div></div>
<div class="fld" data-k="prize"><label for="f-prize">Prize or amount</label><input id="f-prize" class="in" data-f="prize" value="${esc(d.prize)}" maxlength="40" placeholder="Up to $10,000" autocomplete="off"></div>
<h2 class="sec" style="padding-top:4px">Preview</h2><div id="preview"></div>
<div style="height:96px"></div>
<div class="bar above"><button class="btn" data-act="pay"></button></div>` + nav(2);
}
// Forms change in place. Redrawing them would swap a button out from under the finger that is pressing it.
function syncHints(errors, show) {
  for (const box of $app.querySelectorAll('[data-k]')) {
    const k = box.dataset.k, text = show(k) ? errors[k] : '';
    let el = box.querySelector('.hint');
    if (!text) { el?.remove(); continue; }
    if (!el) { el = document.createElement('p'); el.className = 'hint'; el.id = 'h-' + k; box.append(el); }
    if (el.textContent !== text) el.textContent = text;
  }
}
function setBtn(btn, text, off) { if (btn.textContent !== text) btn.textContent = text; btn.setAttribute('aria-disabled', String(off)); }
const mark = (el, on) => { el.setAttribute('aria-pressed', String(on)); el.setAttribute('aria-checked', String(on)); };
function syncPost() {
  const btn = $app.querySelector('[data-act=pay]');
  if (!btn) return;
  const d = S.draft, v = D.validatePost(draftForCheck(), now());
  for (const b of $app.querySelectorAll('[data-kind]')) mark(b, b.dataset.kind === d.kind);
  const dl = document.getElementById('f-deadline');
  dl.parentElement.classList.toggle('empty', !dl.value && !dl.validity.badInput);
  document.getElementById('preview').innerHTML = previewRow(v.errors.title || v.errors.url || v.errors.deadline || v.errors.kind ? previewContest() : D.listingFromDraft(draftForCheck(), 'preview'));
  syncHints(v.errors, (k) => S.touched[k]);
  if (flow.busy()) setBtn(btn, 'Opening Pi wallet…', true);
  else setBtn(btn, `Pay ${D.PRICE_LISTING} Pi and add link`, !v.ok);
}
function syncReview() {
  const f = S.review, btn = document.getElementById('postrv');
  if (!f || !btn) return;
  const v = D.validateReview(f);
  for (const b of $app.querySelectorAll('[data-star]')) { b.classList.toggle('on', +b.dataset.star <= f.stars); b.setAttribute('aria-checked', String(+b.dataset.star === f.stars)); }
  for (const b of $app.querySelectorAll('[data-seg]')) mark(b, f[b.dataset.seg] === b.dataset.v);
  syncHints(v.errors, () => f.tried);
  setBtn(btn, f.sending ? 'Posting…' : 'Post review', !v.ok || !!f.sending);
  const bar = document.getElementById('rvbar'), text = D.reviewBarText(f, f.replace, isRoundId(f.id) ? 'prize' : undefined);
  if (bar.textContent !== text) bar.textContent = text;
}
// Take the person to the first field that still needs something.
function goToFirstHint() {
  const box = $app.querySelector('.hint')?.closest('[data-k]');
  if (!box) return;
  box.querySelector('input,button')?.focus({ preventScroll: true });
  box.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}
function draftForCheck() {
  const d = S.draft;
  const ms = d.deadline ? new Date(d.deadline).getTime() : NaN;
  return { ...d, deadline: Number.isFinite(ms) ? new Date(ms).toISOString() : '' };
}
function previewContest() {
  const d = S.draft;
  return { id: 'preview', name: d.title || 'Your contest title', kind: d.kind || 'contest', due: new Date(now() + 30 * 864e5 + 9 * 36e5).toISOString().slice(0, 10), prizeText: d.prize, src: '', url: '', host: true };
}
function previewRow(c) { return row(c, { bm: false }).replace('row tap', 'row').replace(/data-go="[^"]*" role="link" tabindex="0"/, ''); }

function about() {
  return `<header class="top"><button class="lnk" data-act="back">‹ Back</button><div class="sp"></div></header><div class="about">
<h1>About Duesoon</h1>
<p>Someone needs a name, a caption or a slogan. They ask here and can offer a prize in Pi. You answer in one line, and they pick one.</p>
<p>A prize shows as received only after the winner says it came. The host can’t add that.</p>
${S.user ? `<p>Signed in as <b style="color:var(--tx)">${esc(S.user.username)}</b>. <button class="lnk" data-act="signout">Sign out</button></p>` : ''}
<h2>How it works</h2>
<p>Sign in with Pi to write one line in each contest. Lines stay sealed until it closes. Then the host picks one and sends the prize from their own Pi Wallet. Duesoon never holds a prize and can’t send or return it.</p>
<h2>Reviews</h2>
<p>Anyone can read reviews. Only people who entered a contest can write one, after it closes. Each Pi account gets one review per contest. We never show who wrote it.</p>
<h2>Payments</h2>
<p>Opening a contest costs 1 Pi, and it isn’t returned. You pay in the Pi wallet. We never see your wallet keys.</p>
<h2 id="privacy">Privacy</h2>
<ul><li>We keep your Pi username and user id, the contests you open, the lines you write, your reviews and the reports you send.</li><li>A contest and its lines show the Pi username of the person who wrote them. Lines stay sealed until the contest closes.</li><li>If you win and choose to share your wallet address, we keep it and show it only to the host of that contest.</li><li>We do not ask for email, phone or location, and we do not sell or share data.</li><li>Your data lives in our app storage. To delete it, write to us through the Pi app listing.</li></ul>
<p><a class="lnk" href="/privacy.html">Full privacy policy</a> · <a class="lnk" href="/terms.html">Terms</a></p>
<p style="margin-top:24px">This app works on the Pi Network.<br>Pi is a trademark of PI Community Company.</p>
</div>`;
}

// ---------- routing & render ----------
let current = '';
function parseRoute() {
  const h = location.hash.replace(/^#/, '') || '/';
  const m = /^\/(c|review)\/(.+)$/.exec(h);
  if (m) {
    let id = m[2];
    try { id = decodeURIComponent(id); } catch { /* broken link: shows the not-listed page */ }
    return { name: m[1] === 'c' ? 'detail' : 'review', id };
  }
  const sub = /^\/r\/([\w-]+)\/(all|reviews)$/.exec(h);
  if (sub) return sub[2] === 'all' ? { name: 'all', id: sub[1], poster: true } : { name: 'roundreviews', id: sub[1] };
  const p = /^\/(r|write)\/(.+)$/.exec(h);
  if (p) { let id = p[2]; try { id = decodeURIComponent(id); } catch { /* not listed */ } return { name: p[1] === 'r' ? 'round' : 'write', id, poster: true }; }
  const poster = { '/': 'home', '/new': 'new', '/new/details': 'newdetails', '/results': 'results', '/mine': 'mine' }[h];
  if (poster) return { name: poster, poster: true };
  return { name: { '/elsewhere': 'explore', '/reviews': 'reviews', '/saved': 'saved', '/post': 'post', '/about': 'about' }[h] || 'home', poster: !['/elsewhere', '/reviews', '/saved', '/post', '/about'].includes(h) };
}
let io = null, listingsAsked = false;
function render() {
  let r = parseRoute();
  if (!OUTSIDE && (['explore', 'reviews', 'saved', 'post', 'detail'].includes(r.name) || (r.name === 'review' && !isRoundId(r.id)))) { history.replaceState({ i: at }, '', '#/'); stamp(); r = parseRoute(); } // Back does not lead there either
  const key = r.name + (r.id || '');
  if (current && current !== key) S.scroll[current] = scrollY;
  const chipsWas = $app.querySelector('.chips');
  if (chipsWas) S.chipX = chipsWas.scrollLeft;
  rounds.left(r.name);
  const html = r.poster ? rounds.page(r) : r.name === 'reviews' ? reviewsPage() : r.name === 'detail' ? detail(r.id) : r.name === 'review' ? reviewPage(r.id) : r.name === 'roundreviews' ? roundReviews(r.id) : r.name === 'saved' ? saved() : r.name === 'post' ? postPage() : r.name === 'about' ? about() : explore();
  $app.className = r.poster ? 'app pg' : 'app' + (['detail', 'review'].includes(r.name) ? ' has-bar' : '');
  $app.innerHTML = (['review', 'roundreviews'].includes(r.name) && isRoundId(r.id) ? rounds.strip() : '') + html;
  if (!r.poster && !listingsAsked && !isRoundId(r.id)) { listingsAsked = true; loadListings(); } // the free store counts every read
  const chips = $app.querySelector('.chips');
  if (chips) chips.scrollLeft = S.chipX;
  syncPost(); syncReview();
  if (r.name === 'reviews' || r.name === 'saved' || r.id?.startsWith('h-')) freshPast();
  if (r.name === 'explore' || r.name === 'reviews') watchFeed(S.scroll[key] || 0);
  if (r.id && !r.poster && !S.reviews[r.id] && !S.signing && findContest(r.id)) loadReviews(r.id);
  const restore = current !== key ? (S.scroll[key] || 0) : scrollY;
  current = key;
  scrollTo(0, restore);
  rounds.drawn(r);
  document.title = r.name === 'detail' && findContest(r.id) ? `${findContest(r.id).name} · Duesoon` : 'Duesoon: one-line contests with Pi prizes';
}
function watchFeed(want = 0) {
  appendFeed();
  while (want > document.body.scrollHeight - innerHeight && feedAt < feed.length) appendFeed();
  io?.disconnect();
  const more = document.getElementById('more');
  if (more) { io = new IntersectionObserver((e) => { if (e[0].isIntersecting) appendFeed(); }, { rootMargin: '800px' }); io.observe(more); }
}
function rerenderKeepFocus() {
  const id = document.activeElement?.id;
  const pos = document.activeElement?.selectionStart;
  render();
  if (id) { const el = document.getElementById(id); el?.focus({ preventScroll: true }); try { if (pos != null) el.setSelectionRange(pos, pos); } catch { /* not text */ } }
}
// ---------- history ----------
// Every entry carries its place (i) so we know what Back leads to. An open sheet is an entry too: Back closes it.
let at = history.state?.i ?? 0;
const trail = (() => { try { return JSON.parse(sessionStorage.getItem('duesoon-trail')) || []; } catch { return []; } })();
const here = () => location.hash || '#/';
function stamp() {
  trail[at] = here(); trail.length = at + 1;
  history.replaceState({ i: at }, '');
  try { sessionStorage.setItem('duesoon-trail', JSON.stringify(trail)); } catch { /* private mode */ }
}
stamp();
let afterMove = null; // runs once the next screen is drawn
function moved() {
  closeSheet(true); hideToast();
  if (parseRoute().name !== 'review') S.review = null;
  render();
  const run = afterMove; afterMove = null; run?.();
}
addEventListener('hashchange', () => {
  if (history.state?.i != null) at = history.state.i;
  else { at++; stamp(); }
  moved();
});
function go(hash) {
  if (leaving) { queued = () => go(hash); return; }
  if (sheetEntry) { sheetEntry = false; at++; history.replaceState({ i: at }, '', hash); stamp(); moved(); return; } // the sheet's entry becomes the new screen
  location.hash = hash;
}
// Same place in history, other screen.
function swap(hash, then) {
  history.replaceState({ i: at }, '', hash); stamp(); moved(); then?.();
}
// A new entry drawn in the same tap, so a phone lets us open the keyboard.
function push(hash) {
  if (leaving || sheetEntry) return go(hash);
  at++; history.pushState({ i: at }, '', hash); stamp(); moved();
}
function back(then) {
  if (leaving) { queued = () => back(then); return; }
  if (at > 0) { afterMove = then || null; history.back(); } else if (isRoundId(parseRoute().id) && !['round', 'write'].includes(parseRoute().name)) swap('#/r/' + parseRoute().id, then); else swap(parseRoute().poster || parseRoute().name === 'about' ? '#/' : '#/elsewhere', then);
}
let lastNarrow = innerWidth < 360;
addEventListener('resize', () => { const n = innerWidth < 360; if (n !== lastNarrow) { lastNarrow = n; rerenderKeepFocus(); } });

// Update every visible mark of one contest (bookmarks, bells, switches) without re-rendering.
function syncMarks(id) {
  for (const el of $app.querySelectorAll(`[data-act=save][data-id="${CSS.escape(id)}"]`)) {
    el.setAttribute('aria-pressed', String(isSaved(id)));
    el.innerHTML = icon(isSaved(id) ? 'bmf' : 'bm');
  }
  for (const el of $app.querySelectorAll(`[data-act=remind][data-id="${CSS.escape(id)}"]`)) {
    const on = !!S.state.reminders[id];
    if (el.classList.contains('ib')) el.setAttribute('aria-pressed', String(on));
    el.querySelector('.tog')?.setAttribute('aria-checked', String(on));
    const s = el.closest('.row')?.querySelector('.s');
    if (s && S.state.saved[id] && parseRoute().name === 'saved') s.textContent = D.savedText(S.state.saved[id], S.state.reminders[id] || 0, now(), tz());
  }
  if (parseRoute().name === 'saved') {
    const ban = $app.querySelector('.ban span');
    if (ban) ban.textContent = S.state.unlimited ? `Reminders on for ${D.remindersOn(S.state, now(), tz())} saved` : `Reminders on for ${Math.min(D.remindersOn(S.state, now(), tz()), D.FREE_REMINDERS)} of ${D.FREE_REMINDERS} free`;
  }
}

// ---------- toast ----------
let toastT;
function toast(text, action, ms) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="lnk" id="toast-act">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('#toast-act').onclick = () => { hideToast(); action.run(); };
  // Sit just above whatever is fixed at the bottom (tab bar, action bar, or both).
  const tops = [...document.querySelectorAll('.nav,.bar,.hfoot,.npb,.npp')].map((x) => x.getBoundingClientRect().top);
  // No bar: on a contest's own page, sit in the poster above the step, clear of its buttons and the advice below.
  const step = tops.length ? null : document.querySelector('.solo .ask,.solo .stp')?.getBoundingClientRect().top;
  const edge = tops.length ? Math.min(...tops) : step > el.offsetHeight + 72 && step < innerHeight ? step : innerHeight;
  el.style.bottom = `${innerHeight - edge + 12}px`;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(hideToast, ms || (action ? 5000 : 3000));
}
function hideToast() { document.getElementById('toast')?.classList.remove('show'); }

// ---------- sheet ----------
let sheetEl = null, dimEl = null, sheetReturn = null;
let sheetEntry = false, leaving = false, queued = null;
function pushSheetEntry() { history.pushState({ i: at, sheet: true }, ''); sheetEntry = true; }
addEventListener('popstate', (e) => {
  if (leaving) { leaving = false; if (sheetEl) pushSheetEntry(); const run = queued; queued = null; run?.(); return; }
  if (sheetEntry && !e.state?.sheet) { sheetEntry = false; pendingAfter = null; closeSheet(); }
});
function openSheet(inner) {
  if (sheetEl) { sheetEl.remove(); dimEl.remove(); } else {
    sheetReturn = document.activeElement;
    if (!leaving) pushSheetEntry();
  }
  $app.inert = true;
  dimEl = document.createElement('div'); dimEl.className = 'dim';
  sheetEl = document.createElement('div'); sheetEl.className = 'sheet'; sheetEl.setAttribute('role', 'dialog'); sheetEl.setAttribute('aria-modal', 'true');
  sheetEl.innerHTML = `<div class="grab" aria-hidden="true"></div>${inner}`;
  document.body.append(dimEl, sheetEl);
  dimEl.onclick = () => { pendingAfter = null; closeSheet(); };
  requestAnimationFrame(() => { dimEl.classList.add('open'); sheetEl.classList.add('open'); sheetEl.querySelector('.btn')?.focus({ preventScroll: true }); });
  let y0 = null, dy = 0;
  sheetEl.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a,input,.scrolls')) return; y0 = e.clientY; dy = 0; sheetEl.style.transition = 'none'; sheetEl.setPointerCapture(e.pointerId); });
  sheetEl.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sheetEl.style.transform = `translate(-50%, ${dy}px)`; });
  const end = () => { if (y0 == null) return; y0 = null; sheetEl.style.transition = ''; sheetEl.style.transform = ''; if (dy > 80) closeSheet(); };
  sheetEl.addEventListener('pointerup', end); sheetEl.addEventListener('pointercancel', end);
  return sheetEl;
}
function closeSheet(instant) {
  if (!sheetEl) return;
  const s = sheetEl, d = dimEl;
  sheetEl = dimEl = null;
  $app.inert = false;
  if (sheetEntry) { sheetEntry = false; leaving = true; history.back(); }
  if (instant) { s.remove(); d.remove(); return; }
  s.classList.remove('open'); d.classList.remove('open');
  setTimeout(() => { s.remove(); d.remove(); }, 230);
  sheetReturn?.focus?.({ preventScroll: true });
}
addEventListener('keydown', (e) => {
  if (!sheetEl) return;
  if (e.key === 'Escape') { pendingAfter = null; closeSheet(); }
  if (e.key === 'Tab') { // stay inside the sheet
    const all = [...sheetEl.querySelectorAll('button,a,input')], k = all.indexOf(document.activeElement);
    e.preventDefault();
    all[(k + (e.shiftKey ? -1 : 1) + all.length) % all.length].focus();
  }
});

// The page footer sits under hundreds of rows, so the sheets carry the same link.
const SHEET_ABOUT = '<a class="not" href="#/about" data-act="sheet-about">About · Privacy</a>';
const SIGNIN_TITLES = { save: 'Sign in to save this', remind: 'Sign in to get reminders', review: 'Sign in to write a review', post: 'Sign in to add a contest link', saved: 'Sign in to see saved contests', signin: 'Sign in with your Pi account', entry: 'Sign in to submit your line', open: 'Sign in to open a contest', report: 'Sign in to report this' };
const SIGNIN_NOTES = { entry: 'One line per Pi account. Browsing never needs sign-in.', open: 'Your contest carries your Pi username. Browsing never needs sign-in.', review: 'One review per Pi account. Your name isn’t shown. Browsing never needs sign-in.', report: 'One report per Pi account. Browsing never needs sign-in.' };
function requireSignIn(reason, after) {
  if (S.user) return after();
  openSheet(`<h2>${SIGNIN_TITLES[reason] || SIGNIN_TITLES.signin}</h2><p class="note" style="margin:8px 0 20px">${SIGNIN_NOTES[reason] || 'Write a line, open a contest, or say your prize came. Browsing never needs sign-in.'}</p><button class="btn" data-act="do-signin">Sign in with Pi</button><button class="not" data-act="close-sheet">Not now</button>${SHEET_ABOUT}`);
  pendingAfter = after;
}
let pendingAfter = null;
function outsideSheet() {
  openSheet(`<h2>Sign in works in Pi Browser</h2><p class="note" style="margin:8px 0 20px">You can read contests and results here. To write a line or open a contest, use Pi Browser on your phone.</p><button class="btn ghost" data-act="copy-link">Copy link</button>${SHEET_ABOUT}`);
}

// ---------- sign in ----------
// While last time's sign-in finishes, the top Sign in hides but keeps its place (CSS .signing).
function markSigning() { document.documentElement.classList.toggle('signing', S.signing); }
async function signIn() {
  if (!pi.canSignIn()) { pendingAfter = null; return outsideSheet(); }
  const btn = (sheetEl || $app).querySelector('[data-act=do-signin]');
  if (btn) { btn.textContent = 'Signing in…'; btn.setAttribute('aria-disabled', 'true'); }
  try {
    const auth = await pi.authenticate(S.config.sandbox, (p) => { S.incomplete = p; });
    api.setToken(auth.accessToken);
    const r = await api.me();
    S.user = r.user;
    S.state = { saved: r.state.saved || {}, reminders: r.state.reminders || {}, unlimited: !!r.state.unlimited };
    localStorage.setItem(LS.signed, S.user.uid);
    S.signing = false; markSigning();
    // Reviews marked "you" and my stars depend on who is signed in.
    S.reviews = {}; S.past.at = 0; S.past.loading = false;
    if (S.review && !S.review.dirty) S.review = null;
    if (flow.adopt(S.incomplete, S.user.uid)) S.incomplete = null; // sent, but this device forgot it: resume finishes it
    rerenderKeepFocus(); // forms draw from state, so nothing typed is lost
    rounds.signedIn();
    const after = pendingAfter, was = sheetEl; pendingAfter = null;
    after?.(); // may move to another screen, which takes the sheet with it
    if (sheetEl === was) closeSheet(true); // not a sheet it just opened
    remindNow();
    flow.resume(S.user.uid, onPaid);
  } catch (e) {
    const paid = S.signing && paidEarlier(payer()); // money news comes before a failed sign-in
    if (S.signing) { S.signing = false; markSigning(); if (['saved', 'review'].includes(parseRoute().name)) rerenderKeepFocus(); }
    if (btn) { btn.textContent = 'Sign in with Pi'; btn.removeAttribute('aria-disabled'); }
    if (!paid && flow.waiting('contest', payer())) { rounds.paid.queued({ uid: payer() }); return; }
    if (paid) { if (parseRoute().name !== 'post') toast(LISTING_PAID, null, MONEY_MS); return; }
    if (e.message === 'timeout' || e.message === 'no_sdk') { pendingAfter = null; outsideSheet(); return; }
    toast(e.code === 'pi_not_configured' ? 'Sign-in is not set up yet. Try again soon.' : "Couldn't sign in. Try again.");
  }
}
function signOut() {
  S.user = null; S.pay = null; S.state = { saved: {}, reminders: {}, unlimited: false }; api.setToken('');
  localStorage.removeItem(LS.signed);
  S.reviews = {}; S.past.at = 0; S.past.loading = false; S.past.summaries = null; S.unsaved = {};
  rounds.signedOut();
  go('#/');
}
function remindNow() {
  if (!OUTSIDE) return;
  const due = D.dueReminders(S.state, Object.values(S.state.saved), now(), tz());
  if (!due.length) return;
  const c = due.sort((a, b) => D.deadlineMs(a) - D.deadlineMs(b))[0];
  const n = D.daysLeft(c, now(), tz());
  toast(`${c.name}: ${D.leftText(n).toLowerCase()}`, { label: 'Open', run: () => go('#/c/' + encodeURIComponent(c.id)) });
}

// ---------- saving (screen first, save behind, revert only that change) ----------
function commit(ops, failText = "Couldn't save. Try again.") {
  const prev = S.state;
  for (const op of ops) if (op.type === 'unsave' && prev.saved[op.id]) S.unsaved[op.id] = prev.saved[op.id];
  for (const op of ops) S.state = D.applyOp(S.state, op);
  const inverses = ops.map((op, i) => D.inverseOp(ops.slice(0, i).reduce(D.applyOp, prev), op)).reverse();
  ops.forEach((op) => syncMarks(op.id));
  const seq = ++S.seq;
  S.pending++;
  api.putState(S.state, seq).then((r) => {
    S.pending--;
    if (S.pending === 0 && r.seq === S.seq) S.state = { ...S.state, unlimited: S.state.unlimited || !!r.state.unlimited }; // an answer from before the unlock never takes it back
  }).catch((e) => {
    S.pending--;
    for (const inv of inverses) S.state = D.applyAny(S.state, inv);
    ops.forEach((op) => syncMarks(op.id));
    if (parseRoute().name === 'saved') render();
    toast(e.code === 'reminders_need_unlock' ? usedUpText() : failText);
    if (S.pending === 0) api.putState(S.state, ++S.seq).catch(() => {});
  });
}
function toggleSave(c) {
  requireSignIn('save', () => {
    if (isSaved(c.id)) {
      commit([{ type: 'unsave', id: c.id }]);
      if (parseRoute().name === 'saved') render();
    } else commit([{ type: 'save', id: c.id, snap: D.snapOf(c) }]);
  });
}
function toggleRemind(c) {
  if (!S.state.reminders[c.id] && !D.canRemind(c, now(), tz())) return toast(D.isClosed(c, now()) ? 'This one is closed.' : D.TOO_LATE_TEXT);
  requireSignIn('remind', () => {
    if (S.state.reminders[c.id]) return commit([{ type: 'remind', id: c.id, days: 0 }]);
    if (!D.canTurnOnReminder(S.state, now(), tz())) return toast(usedUpText(), !unlocking() && { label: `All for ${D.PRICE_REMINDERS} Pi`, run: unlockReminders });
    const days = D.defaultReminderDays(D.daysLeft(c, now(), tz()));
    const ops = isSaved(c.id) ? [] : [{ type: 'save', id: c.id, snap: D.snapOf(c) }];
    ops.push({ type: 'remind', id: c.id, days });
    commit(ops);
    toast(D.reminderText(days));
  });
}

// ---------- payments ----------
const flow = createPayments({
  create: (data, cb) => pi.createPayment(S.config.sandbox, data, cb),
  approve: (id) => api.approve(id),
  complete: (id, txid) => api.complete(id, txid),
  box: { read: () => readLS(LS.paid, []), write: (v) => localStorage.setItem(LS.paid, JSON.stringify(v)) },
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  now,
});
const MONEY_MS = 5000; // money news stays longer than the usual 3 s
const LISTING_PAID = 'We got your payment. Your listing will appear within 10 minutes.';
const STILL_UNLOCKING = 'Your payment is in. Reminders are still unlocking.';
const usedUpText = () => (unlocking() ? STILL_UNLOCKING : `${D.FREE_REMINDERS} free reminders used.`);
const unlocking = () => !!S.user && !S.state.unlimited && flow.pending('reminders', S.user.uid);
const paidEarlier = (uid) => {
  const p = flow.waiting('listing', uid);
  return p && { view: 'queued', id: p.id, txid: p.txid };
};
// Whose money this screen talks about: also while last time's sign-in is finishing or has failed.
const payer = () => S.user?.uid || localStorage.getItem(LS.signed);
// A listing paid for and not saved by the server yet comes before any form. No tap or reload can clear it, only the server's answer.
const payView = () => (['confirming', 'done'].includes(S.pay?.view) ? S.pay : paidEarlier(payer()) || S.pay);
const showPay = (view) => { S.pay = view; if (parseRoute().name === 'post') render(); };
// From the moment the Pi is sent: also used for payments finished on a later visit.
const onPaid = {
  confirming(p) {
    if (p.type === 'contest') return rounds.paid.confirming(p);
    if (p.type !== 'listing') return;
    S.draft = { title: '', url: '', deadline: '', kind: '', prize: '' }; S.touched = {}; // the details travel with the payment
    showPay({ view: 'confirming', id: p.id });
  },
  queued(p) {
    if (p.type === 'contest') return rounds.paid.queued(p);
    if (p.uid !== payer()) return; // signed out meanwhile
    if (p.type === 'listing') {
      showPay(null); // payView tells it from the box
      if (parseRoute().name !== 'post') toast(LISTING_PAID, null, MONEY_MS);
      return;
    }
    toast('We got your payment. Reminders will unlock within 10 minutes.', null, MONEY_MS);
    if (parseRoute().name === 'saved') render();
  },
  done(r, p) {
    if (S.incomplete?.identifier === p.id) S.incomplete = null;
    if (p.type === 'contest') return rounds.paid.done(r, p);
    const mine = p.uid === payer();
    if (p.type === 'reminders') {
      if (!mine) return;
      S.state = { ...S.state, unlimited: true };
      toast('Reminders unlocked for every saved contest');
      if (['saved', 'explore'].includes(parseRoute().name)) render();
      return;
    }
    S.listings = { at: now(), items: [r.listing, ...S.listings.items.filter((x) => x.id !== r.listing.id)] };
    localStorage.setItem(LS.listings, JSON.stringify(S.listings));
    if (!mine) return;
    showPay({ view: 'done', id: p.id, listing: r.listing, txid: r.txid });
    if (parseRoute().name !== 'post') toast('Your listing is live.', { label: 'Open', run: () => go('#/c/' + encodeURIComponent(r.listing.id)) });
  },
};
function publish() {
  if (flow.busy()) return;
  const v = D.validatePost(draftForCheck(), now());
  if (!v.ok) { S.touched = { title: 1, url: 1, deadline: 1, kind: 1, prize: 1 }; syncPost(); goToFirstHint(); return; }
  requireSignIn('post', () => {
    if (!pi.canSignIn()) return outsideSheet();
    const started = flow.start({ type: 'listing', uid: S.user.uid, data: { amount: D.PRICE_LISTING, memo: `Duesoon listing: ${S.draft.title}`.slice(0, 100), metadata: { type: 'listing', draft: draftForCheck() } } }, {
      ...onPaid,
      cancel: () => showPay({ view: 'cancelled' }),
      fail: () => showPay({ view: 'failed' }),
    });
    if (started) syncPost(); else render(); // not started: the page tells the listing already paid for
  });
}
function unlockReminders() {
  requireSignIn('remind', () => {
    if (!pi.canSignIn()) return outsideSheet();
    if (S.state.unlimited) return toast('Reminders unlocked for every saved contest');
    if (unlocking()) return toast(STILL_UNLOCKING);
    const started = flow.start({ type: 'reminders', uid: S.user.uid, data: { amount: D.PRICE_REMINDERS, memo: 'Duesoon: unlimited reminders', metadata: { type: 'reminders' } } }, {
      ...onPaid,
      cancel: () => toast('Payment cancelled. Nothing was charged.'),
      fail: () => toast("Payment didn't go through. Nothing was charged."),
    });
    if (started) toast('Opening Pi wallet…');
  });
}
async function finishIncomplete() {
  const p = S.incomplete;
  if (!p) return;
  try {
    const r = await api.complete(p.identifier, p.transaction?.txid);
    S.incomplete = null;
    if (r.type === 'reminders') S.state = { ...S.state, unlimited: true };
    if (r.type === 'contest') { rounds.paid.done(r, { uid: S.user?.uid }); return; }
    toast(r.type === 'listing' ? 'Your listing is live.' : 'Payment finished.');
    loadListings();
    render();
  } catch { toast("Couldn't finish it yet. Try again."); }
}

// ---------- reviews ----------
function loadReviews(id) {
  const who = S.user?.uid;
  const ready = api.reviews(id).then((r) => ({ list: r.reviews, mineKnown: r.mineKnown }), () => ({ error: true, list: [] })).then((next) => {
    if (who !== S.user?.uid) return; // signed in meanwhile: a newer load knows which one is mine
    S.reviews[id] = next;
    if (parseRoute().id === id) rerenderKeepFocus();
  });
  S.reviews[id] = { loading: true, list: [], ready };
}
async function postReview() {
  const f = S.review;
  if (!f || f.sending || f.checking) return;
  settleReview(f);
  if (!D.validateReview(f).ok) { f.tried = true; syncReview(); goToFirstHint(); return; }
  if (!S.user) return requireSignIn('review', postReview);
  if (f.knownFor !== S.user.uid) return checkMineThenPost(f); // however they got signed in
  f.sending = true; syncReview();
  try {
    await api.postReview({ contestId: f.id, stars: f.stars, paid: f.paid, replied: f.replied, text: f.text, replace: f.had });
    delete S.reviews[f.id];
    if (isRoundId(f.id)) rounds.reviewed(f.id);
    if (S.past.summaries) S.past.summaries[f.id] = { ...S.past.summaries[f.id], mine: f.stars };
    S.past.at = 0;
    if (S.review !== f) { toast('Review posted'); return; } // already went somewhere else
    // Leave the form out of history: Back from the contest leads to where the person came from.
    const to = isRoundId(f.id) ? `#/r/${f.id}/reviews` : '#/c/' + encodeURIComponent(f.id);
    if (at > 0 && trail[at - 1] === to) { afterMove = () => toast('Review posted'); history.back(); } else swap(to, () => toast('Review posted'));
  } catch (e) {
    f.sending = false;
    if (e.code === 'already_reviewed') return warnReplace(f); // written elsewhere since this form opened
    if (S.review === f) syncReview();
    toast(e.code === 'signin_required' ? 'Sign in again to post.' : e.code === 'entrants_only' ? 'Only people who entered can review it.' : "Couldn't post. Try again.");
  }
}

// Wrote it signed out, then signed in: find out first whether this replaces an earlier review.
async function checkMineThenPost(f) {
  const who = S.user.uid, r = S.reviews[f.id];
  if (!r || r.error || r.mineKnown === false) loadReviews(f.id);
  f.checking = true;
  const [, known] = await Promise.all([S.reviews[f.id].ready, !isRoundId(f.id) || rounds.askRole(f.id)]);
  f.checking = false;
  if (S.review !== f || S.user?.uid !== who) return;
  const got = S.reviews[f.id];
  if (!known || !got || got.error || !got.mineKnown) { toast("Couldn't check your earlier review. Try again."); return; } // unknown is never "none"
  f.knownFor = who; f.had = false; f.replace = false;
  if (got.list.some((x) => x.mine)) return warnReplace(f);
  postReview();
}
function warnReplace(f) {
  f.had = f.replace = true;
  if (S.review === f) syncReview();
  toast('Not posted yet');
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act],[data-chip],[data-go],[data-seg],[data-star],[data-kind],[data-nav]');
  if (!t) return;
  if (t.dataset.nav) {
    const k = +t.dataset.nav;
    if (!S.user && (k === 1 || k === 2)) { e.preventDefault(); requireSignIn(k === 1 ? 'saved' : 'post', () => go(k === 1 ? '#/saved' : '#/post')); return; }
    if (k === 0 && parseRoute().name === 'reviews') { e.preventDefault(); S.q = ''; S.scroll.explore = 0; swap('#/elsewhere'); return; }
    if (k === 2 && S.pay?.view === 'done') { S.pay = null; if (parseRoute().name === 'post') render(); }
    return;
  }
  if (t.dataset.chip) {
    const k = t.dataset.chip, f = S.filter;
    const past = parseRoute().name === 'reviews';
    let to = past;
    if (k === 'all') { S.filter = { kind: 'all', big: false }; to = false; }
    else if (k === 'reviews') to = !past;
    else if (k === 'big') S.filter = { ...f, big: !f.big };
    else S.filter = { ...f, kind: f.kind === k ? 'all' : k };
    if (!to) S.q = '';
    S.chipX = t.parentElement.scrollLeft;
    S.scroll[to ? 'reviews' : 'explore'] = 0;
    if (to !== past) swap(to ? '#/reviews' : '#/elsewhere'); else render();
    scrollTo(0, 0);
    showChip(k);
    return;
  }
  if (t.dataset.star) { S.review.stars = +t.dataset.star; S.review.dirty = true; syncReview(); return; }
  if (t.dataset.seg) { S.review[t.dataset.seg] = t.dataset.v; S.review.dirty = true; syncReview(); return; }
  if (t.dataset.kind) { S.draft.kind = t.dataset.kind; S.touched.kind = 1; syncPost(); return; }
  const act = t.dataset.act;
  if (!act && t.dataset.go) { go(t.dataset.go); return; }
  e.stopPropagation();
  const c = t.dataset.id ? findContest(t.dataset.id) : null;
  switch (act) {
    case 'save': if (c) toggleSave(c); break;
    case 'remind': if (c) toggleRemind(c); break;
    case 'signin': requireSignIn('signin', null); break;
    case 'signin-saved': requireSignIn('saved', null); break;
    case 'do-signin': signIn(); break;
    case 'close-sheet': pendingAfter = null; closeSheet(); break;
    case 'sheet-about': e.preventDefault(); pendingAfter = null; go('#/about'); break;
    case 'copy-link': navigator.clipboard?.writeText(location.origin + '/').then(() => { closeSheet(); toast('Link copied'); }, () => toast(location.origin)); break;
    case 'back': back(); break;
    case 'view-listing': { const id = S.pay.listing.id; S.pay = null; swap('#/c/' + encodeURIComponent(id)); break; } // Back skips the receipt
    case 'open': pi.openUrl(t.dataset.url); break;
    case 'write': requireSignIn('review', () => go('#/review/' + encodeURIComponent(t.dataset.id))); break;
    case 'post-review': postReview(); break;
    case 'reload-reviews': loadReviews(t.dataset.id); render(); break;
    case 'reload-past': S.past.error = false; loadPast(); drawPast(); break;
    case 'clear-search': { S.q = ''; const el = document.getElementById('find'); el.value = ''; drawPast(); el.focus(); break; }
    case 'retry': loadListings(true); break;
    case 'clear': S.filter = { kind: 'all', big: false }; render(); break;
    case 'pay': publish(); break;
    case 'pay-retry': S.pay = null; render(); break;
    case 'unlock': unlockReminders(); break;
    case 'finish': finishIncomplete(); break;
    case 'signout': signOut(); break;
    default: rounds.act(act, t); break;
  }
});
// Rows must open on tap, but not when a button inside was tapped (handled above with stopPropagation-like guard).
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-go][role=link]')) { e.preventDefault(); go(e.target.dataset.go); }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.f) {
    S.draft[t.dataset.f] = t.value;
    syncPost();
  }
  if (t.id === 'find') { S.q = t.value; S.scroll.reviews = 0; drawPast(); }
  if (t.id === 'rt' && S.review) {
    S.review.text = t.value; S.review.dirty = true;
    document.getElementById('rc').textContent = `${t.value.length} / ${D.REVIEW_MAX}`;
  }
});
// A hint pushes the fields below it down, so it waits until the finger or mouse button is up and the click has landed.
let pressing = false, hintsDue = false;
const showDueHints = () => { if (hintsDue && !pressing) { hintsDue = false; syncPost(); } };
addEventListener('pointerdown', () => { pressing = true; }, true);
for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => { pressing = false; setTimeout(showDueHints, 50); }, true);
document.addEventListener('focusout', (e) => {
  const k = e.target.dataset?.f;
  if (!k) return;
  S.touched[k] = 1; hintsDue = true;
  setTimeout(showDueHints, 50);
});
// Bring a chip fully into view after it was tapped at the edge.
function showChip(k) {
  const box = $app.querySelector('.chips'), el = box?.querySelector(`[data-chip="${k}"]`);
  if (!el) return;
  const b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (r.right > b.right - 16) box.scrollLeft += r.right - b.right + 16;
  else if (r.left < b.left + 16) box.scrollLeft -= b.left + 16 - r.left;
}

// Swipe left on a saved row to remove (with Undo).
let sw = null;
document.addEventListener('pointerdown', (e) => {
  const w = e.target.closest('[data-swipe]');
  if (!w || e.target.closest('button') || e.pointerType === 'mouse') return;
  sw = { w, row: w.querySelector('.row'), x0: e.clientX, y0: e.clientY, dx: 0, on: false };
});
document.addEventListener('pointermove', (e) => {
  if (!sw) return;
  const dx = e.clientX - sw.x0, dy = e.clientY - sw.y0;
  if (!sw.on && Math.abs(dy) > 10) { sw = null; return; }
  if (!sw.on && dx < -10) sw.on = true;
  if (sw.on) { sw.dx = Math.min(0, dx); sw.row.style.transform = `translateX(${sw.dx}px)`; }
});
const swEnd = () => {
  if (!sw) return;
  const { w, row: r, dx, on } = sw; sw = null;
  r.style.transition = 'transform .18s'; r.style.transform = '';
  setTimeout(() => { r.style.transition = ''; }, 200);
  if (on && dx < -80) {
    const c = findContest(w.dataset.swipe);
    if (!c) return;
    const prev = { snap: S.state.saved[c.id], days: S.state.reminders[c.id] };
    commit([{ type: 'unsave', id: c.id }]);
    render();
    toast('Removed', { label: 'Undo', run: () => { const ops = [{ type: 'save', id: c.id, snap: prev.snap }]; if (prev.days) ops.push({ type: 'remind', id: c.id, days: prev.days }); commit(ops); render(); } });
  }
  if (on) { const block = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; document.addEventListener('click', block, { capture: true, once: true }); setTimeout(() => document.removeEventListener('click', block, { capture: true }), 50); }
};
document.addEventListener('pointerup', swEnd);
document.addEventListener('pointercancel', swEnd);

// ---------- start ----------
async function loadListings(manual) {
  if (!OUTSIDE) return;
  try {
    const r = await api.listings();
    S.listings = { at: now(), items: r.listings || [] };
    localStorage.setItem(LS.listings, JSON.stringify(S.listings));
    const was = S.offline; S.offline = false;
    if (was || r.listings?.length || manual) { if (['explore', 'detail'].includes(parseRoute().name)) { const y = scrollY; render(); scrollTo(0, y); } }
    if (manual) toast('Up to date');
  } catch {
    S.offline = true;
    if (parseRoute().name === 'explore') { const y = scrollY; render(); scrollTo(0, y); }
    if (manual) toast('Still offline');
  }
}
const rounds = createRounds({
  S, DEMO, api, pi, flow, esc, icon, logo, account, payer, now, $app, toast, openSheet, closeSheet, requireSignIn, outsideSheet, push, swap, back, onPaid, ago: agoText,
  route: parseRoute, redraw: rerenderKeepFocus, sheetOpen: () => !!sheetEl,
});
S.signing = !!localStorage.getItem(LS.signed) && pi.canSignIn();
markSigning();
render();
api.config().then((c) => { S.config = { ...S.config, ...c }; }).catch(() => {});
rounds.load();
if (S.signing) signIn();
window.__duesoon = { S, D, ...(DEMO ? { api } : {}) };
