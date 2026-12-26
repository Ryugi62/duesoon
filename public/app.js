// Duesoon app: state and rendering. Rules live in core/domain.js, outside world in adapters.js.
import * as D from './core/domain.js';
import { DEMO, realPi, demoPi, httpApi, demoApi } from './adapters.js';

const DATA = window.DUESOON_DATA || { built: null, contests: [] };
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
const LS = { state: 'duesoon-state', listings: 'duesoon-listings', signed: 'duesoon-signed' };
const readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const S = {
  user: null,
  state: { saved: {}, reminders: {}, unlimited: false },
  filter: { kind: 'all', big: false },
  listings: readLS(LS.listings, { at: 0, items: [] }),
  offline: false,
  config: { sandbox: DEMO, piReady: DEMO },
  reviews: {}, // id -> {loading, error, list}
  draft: { title: '', url: '', deadline: '', kind: '', prize: '' },
  touched: {},
  pay: null, // {view:'confirming'|'done'|'cancelled'|'failed'|'queued', listing, txid}
  incomplete: null,
  review: null, // form for current review page
  seq: 0, pending: 0,
  scroll: {},
};

const allContests = () => {
  const seen = new Set();
  const out = [];
  for (const c of [...S.listings.items, ...DATA.contests]) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); }
  return out;
};
const findContest = (id) => allContests().find((c) => c.id === id) || S.state.saved[id] || null;

// ---------- small UI parts ----------
const logo = (size = 22) => `<span class="logo" aria-hidden="true">${icon('lg', size)}</span>`;
function topBar() {
  const right = S.user
    ? `<a class="avb" href="#/about" aria-label="Account and about"><span class="av">${esc(D.initials(S.user.username))}</span></a>`
    : `<button class="lnk" data-act="signin">Sign in</button>`;
  return `<header class="top">${logo()}<b>Duesoon</b><div class="sp"></div>${right}</header>`;
}
function nav(i) {
  const items = [['cmp', 'Explore', '#/'], ['bm', 'Saved', '#/saved'], ['plus', 'Post', '#/post']];
  return `<nav class="nav" aria-label="Main">${items.map(([ic, t, h], k) => `<a href="${h}" data-nav="${k}" ${k === i ? 'aria-current="page"' : ''}>${icon(ic)}${t}</a>`).join('')}</nav>`;
}
const isSaved = (id) => !!S.state.saved[id];
const bmButton = (c) => `<button class="bm" data-act="save" data-id="${esc(c.id)}" aria-pressed="${isSaved(c.id)}" aria-label="Save ${esc(c.name)}">${icon(isSaved(c.id) ? 'bmf' : 'bm')}</button>`;
function subline(c) {
  const parts = D.sublineParts(c, now(), innerWidth < 360, tz());
  return parts.map((p) => (p.hot ? `<span class="hl">${esc(p.text)}</span>` : esc(p.text))).join(' · ');
}
function tileHtml(c) { const t = D.tile(c); return `<div class="dt" aria-hidden="true"><i>${t.mon}</i><s>${t.day}</s></div>`; }
function row(c, { bm = true } = {}) {
  return `<div class="row tap" data-go="#/c/${encodeURIComponent(c.id)}" role="link" tabindex="0">${tileHtml(c)}<div class="mid"><div class="t">${esc(c.name)}</div><div class="s">${subline(c)}</div>${c.host ? '<div class="tag">Listed by host</div>' : ''}</div>${bm ? bmButton(c) : ''}</div>`;
}

// ---------- screens ----------
const CHUNK = 60;
let feed = [], feedAt = 0;
function explore() {
  const f = S.filter;
  const chips = [['all', 'All', f.kind === 'all' && !f.big], ['hackathon', 'Hackathons', f.kind === 'hackathon'], ['grant', 'Grants', f.kind === 'grant'], ['big', 'Prize $10k+', f.big]];
  let h = topBar();
  if (S.incomplete) h += `<div class="ban" role="status"><span>A payment from earlier wasn't finished.</span><button class="lnk" data-act="finish">Finish now</button></div>`;
  if (S.offline) h += `<div class="ban" role="status"><span>Offline. Showing list from ${agoText()}.</span><button class="lnk" data-act="retry">Retry</button></div>`;
  h += `<div class="chips" role="toolbar" aria-label="Filters">${chips.map(([k, t, on]) => `<button class="chip" data-chip="${k}" aria-pressed="${on}">${t}</button>`).join('')}</div>`;
  const secs = D.buildSections(allContests(), now(), f, tz());
  if (!DATA.contests.length && !S.listings.items.length) {
    h += `<div class="ctr"><h2>Couldn't load contests</h2><p>Check your connection.</p><button class="btn ghost inl" data-act="retry">Retry</button></div>`;
  } else if (!secs.length) {
    h += `<div class="ctr"><h2>${esc(D.emptyFilterText(f))}</h2><p>New ones are added daily.</p><button class="btn ghost inl" data-act="clear">Clear filters</button></div>`;
  } else {
    feed = secs.flatMap((s) => [{ sec: s.title }, ...s.items]);
    feedAt = 0;
    h += `<div id="feed"></div><div id="more" aria-hidden="true" style="height:1px"></div>`;
  }
  h += `<div class="foot"><a href="#/about">About · Privacy</a></div>`;
  return h + nav(0);
}
function feedHtml(items) { return items.map((x) => (x.sec ? `<h2 class="sec">${esc(x.sec)}</h2>` : row(x))).join(''); }
function appendFeed() {
  const el = document.getElementById('feed');
  if (!el || feedAt >= feed.length) return;
  el.insertAdjacentHTML('beforeend', feedHtml(feed.slice(feedAt, feedAt + CHUNK)));
  feedAt += CHUNK;
}
function agoText() {
  const at = Math.max(S.listings.at || 0, Date.parse(DATA.built) || 0);
  const m = Math.max(1, Math.round((now() - at) / 60000));
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}

function detail(id) {
  const c = findContest(id);
  if (!c) return `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header><div class="ctr"><h2>This contest isn't listed anymore</h2><p>It was removed, or the link is wrong.</p><a class="btn ghost inl" href="#/">Explore contests</a></div>`;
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
  h += `<div class="bar">${bmButton(c).replace('class="bm"', 'class="ib"')}<button class="ib" data-act="remind" data-id="${esc(c.id)}" aria-pressed="${remOn}" aria-label="Deadline reminder">${icon('bell')}</button><button class="btn" data-act="open" data-url="${esc(c.url)}">Official page ${icon('ext', 18)}</button></div>`;
  return h;
}
function reviewsBlock(c) {
  const r = S.reviews[c.id];
  const closed = D.canReview(c, now());
  let h = `<div class="p" style="display:flex;justify-content:space-between;align-items:baseline;margin-top:8px"><h2>Reviews</h2><span class="note">Verified Pioneers · one each</span></div>`;
  if (!r || r.loading) return h + `<p class="p note" style="margin:8px 0">Loading reviews…</p>`;
  if (r.error) return h + `<div class="p" style="margin:8px 0"><span class="note">Couldn't load reviews.</span> <button class="lnk" data-act="reload-reviews" data-id="${esc(c.id)}">Retry</button></div>`;
  const list = r.list;
  const sum = D.reviewSummary(list);
  const mine = list.find((x) => x.mine);
  if (!sum.count) {
    h += `<p class="p bal" style="margin:8px 0 12px;color:var(--sub)">No reviews yet.${closed ? ' Joined this one? Be the first.' : ' Reviews open after it closes.'}</p>`;
  } else {
    h += `<div class="p" style="display:flex;align-items:center;gap:10px;margin:8px 0 4px"><b style="font-size:28px">${sum.avg.toFixed(1)}</b><span class="stars" aria-label="${sum.avg} out of 5">${D.starsText(sum.avg)}</span><span class="note">${sum.count} review${sum.count > 1 ? 's' : ''}</span></div>`;
    if (sum.decided) h += `<div class="p note" style="margin-bottom:8px">Prizes paid on time: <b style="color:var(--tx)">${sum.paid} of ${sum.decided}</b> who won</div>`;
    h += list.map((x) => `<div class="rv"><div class="who">${D.starsText(x.stars)} · ${x.mine ? 'you' : 'past entrant'} · ${esc(monthYear(x.at))}</div>${x.text ? `<p>${esc(x.text)}</p>` : ''}<div class="yn">${x.paid === 'yes' ? '<span>Paid on time</span>' : x.paid === 'no' ? '<span>Not paid on time</span>' : ''}${x.replied === 'yes' ? '<span>Organizers replied</span>' : x.replied === 'no' ? '<span>No reply</span>' : ''}</div></div>`).join('');
  }
  if (closed) h += `<div class="p" style="margin:12px 0 16px"><button class="btn ghost inl" data-act="write" data-id="${esc(c.id)}">${mine ? 'Edit your review' : 'Write a review'}</button></div>`;
  return h;
}
const monthYear = (ms) => new Date(ms).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

function saved() {
  let h = topBar() + `<div class="p" style="padding-top:16px"><h1>Saved</h1></div>`;
  const items = Object.values(S.state.saved);
  if (!items.length) return h + `<div class="ctr" style="padding-top:120px"><span style="color:var(--mut)">${icon('bm', 40)}</span><h2 style="margin-top:12px">Nothing saved yet</h2><p>Tap the bookmark on any contest. We'll remind you before it closes.</p><a class="btn ghost inl" href="#/">Explore contests</a></div>` + nav(1);
  const open = items.filter((c) => !D.isClosed(c, now())).sort((a, b) => D.deadlineMs(a) - D.deadlineMs(b));
  const closed = items.filter((c) => D.isClosed(c, now())).sort((a, b) => D.deadlineMs(b) - D.deadlineMs(a));
  const on = D.remindersOn(S.state, now(), tz());
  h += S.state.unlimited
    ? `<div class="ban" style="margin-top:12px"><span>Reminders on for ${on} saved</span><span class="note">Unlimited</span></div>`
    : `<div class="ban" style="margin-top:12px"><span>Reminders on for ${Math.min(on, D.FREE_REMINDERS)} of ${D.FREE_REMINDERS} free</span><button class="lnk" data-act="unlock">All for ${D.PRICE_REMINDERS} Pi</button></div>`;
  h += open.map((c) => {
    const n = D.daysLeft(c, now(), tz());
    const days = S.state.reminders[c.id] || 0;
    return `<div class="swipe" data-swipe="${esc(c.id)}"><div class="swipe-del" aria-hidden="true">Remove</div><div class="row tap" data-go="#/c/${encodeURIComponent(c.id)}" role="link" tabindex="0">${tileHtml(c)}<div class="mid"><div class="t">${esc(c.name)}</div><div class="s wrap">${esc(D.savedText(c, days, now(), tz()))}</div></div><div class="rt"><span class="cd ${D.isHot(n) ? 'hot' : ''}">${D.pillText(n)}</span>${D.canRemind(c, now(), tz()) ? `<button class="togb" data-act="remind" data-id="${esc(c.id)}" aria-label="Reminder for ${esc(c.name)}"><span class="tog" role="switch" aria-checked="${!!days}"></span></button>` : ''}</div></div></div>`;
  }).join('');
  if (closed.length) {
    h += `<h2 class="sec">Closed</h2>` + closed.map((c) => `<div class="row tap closed" data-go="#/review/${encodeURIComponent(c.id)}" role="link" tabindex="0">${tileHtml(c)}<div class="mid"><div class="t">${esc(c.name)}</div><div class="s">${esc(D.closedText(c))} · Leave a review?</div></div></div>`).join('');
  }
  return h + nav(1);
}

function reviewPage(id) {
  const c = findContest(id);
  if (!c) return detail(id);
  const f = S.review && S.review.id === id ? S.review : (S.review = initReview(id));
  if (f.blocked) return `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header><div class="ctr"><h2>Reviews are for verified Pioneers</h2><p>One real person, one review. That's what makes these ratings worth reading. Finish KYC in the Pi app, then come back.</p><button class="btn ghost inl" data-act="back">Back to contest</button></div>`;
  if (!D.canReview(c, now())) return `<header class="top"><button class="lnk" data-act="back">‹ Back</button></header><div class="ctr"><h2>Reviews open after it closes</h2><p>People can only tell if prizes were paid once a contest is over.</p><button class="btn ghost inl" data-act="back">Back to contest</button></div>`;
  const seg = (name, opts) => `<div class="seg" role="radiogroup">${opts.map(([v, t]) => `<button role="radio" data-seg="${name}" data-v="${v}" aria-pressed="${f[name] === v}" aria-checked="${f[name] === v}">${t}</button>`).join('')}</div>`;
  const ok = D.validateReview(f).ok;
  return `<header class="top"><button class="lnk" data-act="back">Cancel</button><div class="sp"></div><b style="font-size:15px">Review</b><div class="sp"></div><div style="width:52px"></div></header>
<div class="p" style="padding-top:16px"><p class="note">${esc(c.name)} · ${esc(D.closedText(c).replace('Closed', 'closed'))}</p><div class="starrow" role="radiogroup" aria-label="Stars">${[1, 2, 3, 4, 5].map((k) => `<button class="${k <= f.stars ? 'on' : ''}" data-star="${k}" role="radio" aria-checked="${k === f.stars}" aria-label="${k} star${k > 1 ? 's' : ''}">★</button>`).join('')}</div></div>
<div class="fld"><span class="lb">Were prizes paid on time?</span>${seg('paid', [['yes', 'Yes'], ['no', 'No'], ['na', "Didn't win"]])}</div>
<div class="fld"><span class="lb">Did organizers reply to questions?</span>${seg('replied', [['yes', 'Yes'], ['no', 'No'], ['na', "Didn't ask"]])}</div>
<div class="fld"><label for="rt">Anything others should know? (optional)</label><textarea id="rt" class="in" maxlength="${D.REVIEW_MAX}" placeholder="Judging, rules, timing…">${esc(f.text)}</textarea><p class="note" id="rc" style="text-align:right;margin-top:4px">${f.text.length} / ${D.REVIEW_MAX}</p></div>
<div style="height:120px"></div>
<div class="bar" style="flex-direction:column"><button class="btn" id="postrv" data-act="post-review" aria-disabled="${!ok}">${f.sending ? 'Posting…' : 'Post review'}</button><p class="note" style="text-align:center">One review per verified Pioneer. You can edit it later.</p></div>`;
}
function initReview(id) {
  const mine = S.reviews[id]?.list?.find((x) => x.mine);
  return { id, stars: mine?.stars || 0, paid: mine?.paid || '', replied: mine?.replied || '', text: mine?.text || '' };
}

function postPage() {
  const p = S.pay;
  const top = topBar();
  if (p?.view === 'confirming') return top + `<div class="ctr"><div class="spin" role="progressbar" aria-label="Confirming"></div><h2>Confirming your payment</h2><p>This takes a few seconds. Keep this screen open.</p></div>` + nav(2);
  if (p?.view === 'done') return top + `<div class="ctr">${icon('lg', 48)}<h2 style="margin-top:12px">Your contest is live</h2><p>Paid ${D.PRICE_LISTING} Pi. People who filter by ${p.listing.kind === 'grant' ? 'Grants' : p.listing.kind === 'hackathon' ? 'Hackathons' : 'deadline'} will see it now.</p><a class="btn" style="margin-bottom:10px" href="#/c/${encodeURIComponent(p.listing.id)}">View listing</a><div class="note">Receipt: tx ${esc(D.shortTx(p.txid))}</div></div>` + nav(2);
  if (p?.view === 'queued') return top + `<div class="ctr"><h2>We got your payment</h2><p>Your listing will appear within 10 minutes.</p><a class="btn ghost" href="#/">Back to Explore</a><div class="note" style="margin-top:10px">Receipt: tx ${esc(D.shortTx(p.txid))}</div></div>` + nav(2);
  if (p?.view === 'cancelled' || p?.view === 'failed') return top + `<div class="ctr"><h2>${p.view === 'cancelled' ? 'Payment cancelled' : "Payment didn't go through"}</h2><p>Nothing was charged. Your details are still here.</p><button class="btn" data-act="pay-retry">Try again</button></div>` + nav(2);
  const d = S.draft;
  const v = D.validatePost(draftForCheck(), now());
  const hint = (k) => (S.touched[k] && v.errors[k] ? `<p class="hint" id="h-${k}">${esc(v.errors[k])}</p>` : '');
  const preview = v.errors.title || v.errors.url || v.errors.deadline || v.errors.kind ? previewContest() : D.listingFromDraft(draftForCheck(), 'preview');
  return top + `<div class="p" style="padding:16px 16px 12px"><h1>Post a contest</h1><p class="note" style="margin-top:4px">Shows in the list right away, marked Listed by host.</p></div>
<div class="fld"><label for="f-title">Title</label><input id="f-title" class="in" data-f="title" value="${esc(d.title)}" maxlength="120" placeholder="Open Source Grants — Winter round" autocomplete="off">${hint('title')}</div>
<div class="fld"><label for="f-url">Official page</label><input id="f-url" class="in" data-f="url" value="${esc(d.url)}" inputmode="url" placeholder="https://example.org/grants" autocomplete="off" autocapitalize="off">${hint('url')}</div>
<div class="fld"><label for="f-deadline">Deadline (your time, ${D.tzLabel(tz())})</label><input id="f-deadline" class="in" type="datetime-local" data-f="deadline" value="${esc(d.deadline)}">${hint('deadline')}</div>
<div class="fld"><span class="lb">Kind</span><div class="seg" role="radiogroup">${[['hackathon', 'Hackathon'], ['grant', 'Grant'], ['contest', 'Other']].map(([k, t]) => `<button role="radio" data-kind="${k}" aria-pressed="${d.kind === k}" aria-checked="${d.kind === k}">${t}</button>`).join('')}</div>${hint('kind')}</div>
<div class="fld"><label for="f-prize">Prize or amount</label><input id="f-prize" class="in" data-f="prize" value="${esc(d.prize)}" maxlength="40" placeholder="Up to $10,000" autocomplete="off">${hint('prize')}</div>
<h2 class="sec" style="padding-top:4px">Preview</h2><div id="preview">${previewRow(preview)}</div>
<div style="height:96px"></div>
<div class="bar above"><button class="btn" data-act="pay" aria-disabled="${!v.ok}">Pay ${D.PRICE_LISTING} Pi and publish</button></div>` + nav(2);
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
<p>Hackathons, grants and contests from around the world, soonest deadline first. Save the ones you want and get a reminder before they close.</p>
${S.user ? `<p>Signed in as <b style="color:var(--tx)">${esc(S.user.username)}</b>. <button class="lnk" data-act="signout">Sign out</button></p>` : ''}
<h2>Where the list comes from</h2>
<p>We check public contest pages (Devpost, Unstop, Kaggle, DoraHacks and more) and list the name, deadline, top prize and link. Prizes shown in USD are converted at 1,400 KRW per USD when the source listed another currency. Always check the official page before you enter.</p>
<h2>Reviews</h2>
<p>Anyone can read reviews. Only signed-in Pioneers can write one, once per contest, after it closes. We never show who wrote a review.</p>
<h2>Payments</h2>
<p>Hosts pay ${D.PRICE_LISTING} Pi to list a contest. Unlimited reminders cost ${D.PRICE_REMINDERS} Pi once. Payments go through the Pi wallet. We never see your wallet keys.</p>
<h2 id="privacy">Privacy</h2>
<ul><li>We keep your Pi username and user id, your saved contests, reminder settings and reviews.</li><li>We do not ask for email, phone or location, and we do not sell or share data.</li><li>Saved data lives in our app storage. To delete it, remove your saved contests or write to us through the Pi app listing.</li></ul>
<p><a class="lnk" href="/privacy.html">Full privacy policy</a> · <a class="lnk" href="/terms.html">Terms</a></p>
<p style="margin-top:24px">This app works on the Pi Network.<br>Pi is a trademark of PI Community Company.</p>
</div>`;
}

// ---------- routing & render ----------
let current = '';
function parseRoute() {
  const h = location.hash.replace(/^#/, '') || '/';
  const m = /^\/(c|review)\/(.+)$/.exec(h);
  if (m) return { name: m[1] === 'c' ? 'detail' : 'review', id: decodeURIComponent(m[2]) };
  return { name: { '/': 'explore', '/saved': 'saved', '/post': 'post', '/about': 'about' }[h] || 'explore' };
}
let io = null;
function render() {
  const r = parseRoute();
  const key = r.name + (r.id || '');
  if (current && current !== key) S.scroll[current] = scrollY;
  const html = r.name === 'detail' ? detail(r.id) : r.name === 'review' ? reviewPage(r.id) : r.name === 'saved' ? saved() : r.name === 'post' ? postPage() : r.name === 'about' ? about() : explore();
  $app.className = 'app' + (['detail', 'review'].includes(r.name) ? ' has-bar' : '');
  $app.innerHTML = html;
  if (r.name === 'explore') {
    appendFeed();
    const want = S.scroll[key] || 0;
    while (want > document.body.scrollHeight - innerHeight && feedAt < feed.length) appendFeed();
    io?.disconnect();
    const more = document.getElementById('more');
    if (more) { io = new IntersectionObserver((e) => { if (e[0].isIntersecting) appendFeed(); }, { rootMargin: '800px' }); io.observe(more); }
  }
  if (r.name === 'detail' && !S.reviews[r.id]) loadReviews(r.id);
  const restore = current !== key ? (S.scroll[key] || 0) : scrollY;
  current = key;
  scrollTo(0, restore);
  document.title = r.name === 'detail' && findContest(r.id) ? `${findContest(r.id).name} · Duesoon` : 'Duesoon — never miss a deadline';
}
function rerenderKeepFocus() {
  const id = document.activeElement?.id;
  const pos = document.activeElement?.selectionStart;
  render();
  if (id) { const el = document.getElementById(id); el?.focus(); try { if (pos != null) el.setSelectionRange(pos, pos); } catch { /* not text */ } }
}
let navs = 0;
addEventListener('hashchange', () => { navs++; closeSheet(true); hideToast(); if (parseRoute().name !== 'review') S.review = null; render(); });
let lastNarrow = innerWidth < 360;
addEventListener('resize', () => { const n = innerWidth < 360; if (n !== lastNarrow) { lastNarrow = n; render(); } });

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
function toast(text, action) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.className = 'toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button class="lnk" id="toast-act">${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('#toast-act').onclick = () => { hideToast(); action.run(); };
  // Sit just above whatever is fixed at the bottom (tab bar, action bar, or both).
  const tops = [...document.querySelectorAll('.nav,.bar')].map((x) => x.getBoundingClientRect().top);
  el.style.bottom = `${(tops.length ? innerHeight - Math.min(...tops) : 0) + 12}px`;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(hideToast, action ? 5000 : 3000);
}
function hideToast() { document.getElementById('toast')?.classList.remove('show'); }

// ---------- sheet ----------
let sheetEl = null, dimEl = null, sheetReturn = null;
function openSheet(inner) {
  closeSheet(true);
  sheetReturn = document.activeElement;
  dimEl = document.createElement('div'); dimEl.className = 'dim';
  sheetEl = document.createElement('div'); sheetEl.className = 'sheet'; sheetEl.setAttribute('role', 'dialog'); sheetEl.setAttribute('aria-modal', 'true');
  sheetEl.innerHTML = `<div class="grab" aria-hidden="true"></div>${inner}`;
  document.body.append(dimEl, sheetEl);
  dimEl.onclick = () => closeSheet();
  requestAnimationFrame(() => { dimEl.classList.add('open'); sheetEl.classList.add('open'); sheetEl.querySelector('.btn')?.focus({ preventScroll: true }); });
  let y0 = null, dy = 0;
  sheetEl.addEventListener('pointerdown', (e) => { if (e.target.closest('button,a')) return; y0 = e.clientY; dy = 0; sheetEl.style.transition = 'none'; sheetEl.setPointerCapture(e.pointerId); });
  sheetEl.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); sheetEl.style.transform = `translate(-50%, ${dy}px)`; });
  const end = () => { if (y0 == null) return; y0 = null; sheetEl.style.transition = ''; sheetEl.style.transform = ''; if (dy > 80) closeSheet(); };
  sheetEl.addEventListener('pointerup', end); sheetEl.addEventListener('pointercancel', end);
  return sheetEl;
}
function closeSheet(instant) {
  if (!sheetEl) return;
  const s = sheetEl, d = dimEl;
  sheetEl = dimEl = null;
  if (instant) { s.remove(); d.remove(); return; }
  s.classList.remove('open'); d.classList.remove('open');
  setTimeout(() => { s.remove(); d.remove(); }, 230);
  sheetReturn?.focus?.({ preventScroll: true });
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheetEl) closeSheet(); });

// The page footer sits under hundreds of rows, so the sheets carry the same link.
const SHEET_ABOUT = '<a class="not" href="#/about" data-act="sheet-about">About · Privacy</a>';
const SIGNIN_TITLES = { save: 'Sign in to save this', remind: 'Sign in to get reminders', review: 'Sign in to write a review', post: 'Sign in to post a contest', saved: 'Sign in to see saved contests', signin: 'Sign in with your Pi account' };
function requireSignIn(reason, after) {
  if (S.user) return after();
  openSheet(`<h2>${SIGNIN_TITLES[reason] || SIGNIN_TITLES.signin}</h2><p class="note" style="margin:8px 0 20px">Saved contests and deadline reminders stay with your Pi account. Browsing never needs sign-in.</p><button class="btn" data-act="do-signin">Sign in with Pi</button><button class="not" data-act="close-sheet">Not now</button>${SHEET_ABOUT}`);
  pendingAfter = after;
}
let pendingAfter = null;
function outsideSheet() {
  openSheet(`<h2>Sign in works in Pi Browser</h2><p class="note" style="margin:8px 0 20px">You can browse every contest here. To save and get reminders, open Duesoon in Pi Browser on your phone.</p><button class="btn ghost" data-act="copy-link">Copy link</button>${SHEET_ABOUT}`);
}

// ---------- sign in ----------
async function signIn() {
  if (!pi.canSignIn()) { pendingAfter = null; return outsideSheet(); }
  const btn = sheetEl?.querySelector('[data-act=do-signin]');
  if (btn) { btn.textContent = 'Signing in…'; btn.setAttribute('aria-disabled', 'true'); }
  try {
    const auth = await pi.authenticate(S.config.sandbox, (p) => { S.incomplete = p; });
    api.setToken(auth.accessToken);
    const r = await api.me();
    S.user = r.user;
    S.state = { saved: r.state.saved || {}, reminders: r.state.reminders || {}, unlimited: !!r.state.unlimited };
    localStorage.setItem(LS.signed, '1');
    closeSheet(true);
    // Forms keep what the person is typing: only swap the top bar there.
    if (['post', 'review'].includes(parseRoute().name) && $app.querySelector('.top')) {
      const tmp = document.createElement('div'); tmp.innerHTML = topBar();
      if (parseRoute().name === 'post') $app.querySelector('.top').replaceWith(tmp.firstElementChild);
    } else render();
    // Reviews marked "you" depend on who is signed in.
    S.reviews = {};
    if (parseRoute().name === 'detail') loadReviews(parseRoute().id);
    const after = pendingAfter; pendingAfter = null;
    after?.();
    remindNow();
  } catch (e) {
    if (btn) { btn.textContent = 'Sign in with Pi'; btn.removeAttribute('aria-disabled'); }
    if (e.message === 'timeout' || e.message === 'no_sdk') { pendingAfter = null; outsideSheet(); return; }
    toast(e.code === 'pi_not_configured' ? 'Sign-in is not set up yet. Try again soon.' : "Couldn't sign in. Try again.");
  }
}
function signOut() {
  S.user = null; S.state = { saved: {}, reminders: {}, unlimited: false }; api.setToken('');
  localStorage.removeItem(LS.signed);
  location.hash = '#/';
  render();
}
function remindNow() {
  const due = D.dueReminders(S.state, Object.values(S.state.saved), now(), tz());
  if (!due.length) return;
  const c = due.sort((a, b) => D.deadlineMs(a) - D.deadlineMs(b))[0];
  const n = D.daysLeft(c, now(), tz());
  toast(`${c.name}: ${D.leftText(n).toLowerCase()}`, { label: 'Open', run: () => { location.hash = '#/c/' + encodeURIComponent(c.id); } });
}

// ---------- saving (screen first, save behind, revert only that change) ----------
function commit(ops, failText = "Couldn't save. Try again.") {
  const prev = S.state;
  for (const op of ops) S.state = D.applyOp(S.state, op);
  const inverses = ops.map((op, i) => D.inverseOp(ops.slice(0, i).reduce(D.applyOp, prev), op)).reverse();
  ops.forEach((op) => syncMarks(op.id));
  const seq = ++S.seq;
  S.pending++;
  api.putState(S.state, seq).then((r) => {
    S.pending--;
    if (S.pending === 0 && r.seq === S.seq) S.state = { ...S.state, unlimited: !!r.state.unlimited };
  }).catch((e) => {
    S.pending--;
    for (const inv of inverses) S.state = D.applyAny(S.state, inv);
    ops.forEach((op) => syncMarks(op.id));
    if (parseRoute().name === 'saved') render();
    toast(e.code === 'reminders_need_unlock' ? `${D.FREE_REMINDERS} free reminders used.` : failText);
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
    if (!D.canTurnOnReminder(S.state, now(), tz())) return toast(`${D.FREE_REMINDERS} free reminders used.`, { label: `All for ${D.PRICE_REMINDERS} Pi`, run: unlockReminders });
    const days = D.defaultReminderDays(D.daysLeft(c, now(), tz()));
    const ops = isSaved(c.id) ? [] : [{ type: 'save', id: c.id, snap: D.snapOf(c) }];
    ops.push({ type: 'remind', id: c.id, days });
    commit(ops);
    toast(D.reminderText(days));
  });
}

// ---------- payments ----------
function pay(metadata, amount, memo, on) {
  const cb = {
    onReadyForServerApproval: (id) => { api.approve(id).catch((e) => on.fail(e)); },
    onReadyForServerCompletion: (id, txid) => { on.confirming?.(); api.complete(id, txid).then(on.done).catch((e) => on.fail(e)); },
    onCancel: () => on.cancel(),
    onError: (e) => on.fail(e),
  };
  pi.createPayment(S.config.sandbox, { amount, memo, metadata }, cb).catch((e) => on.fail(e));
}
function publish() {
  const v = D.validatePost(draftForCheck(), now());
  if (!v.ok) { S.touched = { title: 1, url: 1, deadline: 1, kind: 1, prize: 1 }; rerenderKeepFocus(); document.querySelector('.hint')?.previousElementSibling?.focus?.(); return; }
  requireSignIn('post', () => {
    if (!pi.canSignIn()) return outsideSheet();
    const btn = $app.querySelector('[data-act=pay]');
    if (btn) { btn.setAttribute('aria-disabled', 'true'); btn.textContent = 'Opening Pi wallet…'; }
    pay({ type: 'listing', draft: draftForCheck() }, D.PRICE_LISTING, `Duesoon listing: ${S.draft.title}`.slice(0, 100), {
      confirming: () => { S.pay = { view: 'confirming' }; render(); },
      done: (r) => {
        if (r.queued) S.pay = { view: 'queued', txid: r.txid };
        else {
          S.pay = { view: 'done', listing: r.listing, txid: r.txid };
          S.listings = { at: now(), items: [r.listing, ...S.listings.items.filter((x) => x.id !== r.listing.id)] };
          localStorage.setItem(LS.listings, JSON.stringify(S.listings));
          S.draft = { title: '', url: '', deadline: '', kind: '', prize: '' }; S.touched = {};
        }
        render();
      },
      cancel: () => { S.pay = { view: 'cancelled' }; render(); },
      fail: () => { S.pay = { view: 'failed' }; render(); },
    });
  });
}
function unlockReminders() {
  requireSignIn('remind', () => {
    if (!pi.canSignIn()) return outsideSheet();
    toast('Opening Pi wallet…');
    pay({ type: 'reminders' }, D.PRICE_REMINDERS, 'Duesoon: unlimited reminders', {
      done: () => { S.state = { ...S.state, unlimited: true }; toast('Reminders unlocked for every saved contest'); render(); },
      cancel: () => toast('Payment cancelled. Nothing was charged.'),
      fail: () => toast("Payment didn't go through. Nothing was charged."),
    });
  });
}
async function finishIncomplete() {
  const p = S.incomplete;
  if (!p) return;
  try {
    const r = await api.complete(p.identifier, p.transaction?.txid);
    S.incomplete = null;
    if (r.type === 'reminders') S.state = { ...S.state, unlimited: true };
    toast(r.type === 'listing' ? 'Your listing is live.' : 'Payment finished.');
    loadListings();
    render();
  } catch { toast("Couldn't finish it yet. Try again."); }
}

// ---------- reviews ----------
async function loadReviews(id) {
  S.reviews[id] = { loading: true, list: [] };
  try {
    const r = await api.reviews(id);
    S.reviews[id] = { list: r.reviews };
  } catch { S.reviews[id] = { error: true, list: [] }; }
  if (parseRoute().id === id) {
    if (parseRoute().name === 'detail') { const y = scrollY; render(); scrollTo(0, y); }
    if (parseRoute().name === 'review' && S.review && !S.review.stars) { S.review = initReview(id); render(); }
  }
}
async function postReview() {
  const f = S.review;
  if (!f || f.sending || !D.validateReview(f).ok) return;
  f.sending = true; render();
  try {
    await api.postReview({ contestId: f.id, stars: f.stars, paid: f.paid, replied: f.replied, text: f.text });
    delete S.reviews[f.id];
    S.review = null;
    location.hash = '#/c/' + encodeURIComponent(f.id);
    toast('Review posted');
  } catch (e) {
    f.sending = false;
    if (e.code === 'not_verified') f.blocked = true;
    render();
    if (!f.blocked) toast(e.code === 'signin_required' ? 'Sign in again to post.' : "Couldn't post. Try again.");
  }
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act],[data-chip],[data-go],[data-seg],[data-star],[data-kind],[data-nav]');
  if (!t) return;
  if (t.dataset.nav) {
    const k = +t.dataset.nav;
    if (!S.user && (k === 1 || k === 2)) { e.preventDefault(); requireSignIn(k === 1 ? 'saved' : 'post', () => { location.hash = k === 1 ? '#/saved' : '#/post'; }); return; }
    if (k === 2 && ['done', 'queued'].includes(S.pay?.view)) S.pay = null;
    return;
  }
  if (t.dataset.chip) {
    const k = t.dataset.chip, f = S.filter;
    if (k === 'all') S.filter = { kind: 'all', big: false };
    else if (k === 'big') S.filter = { ...f, big: !f.big };
    else S.filter = { ...f, kind: f.kind === k ? 'all' : k };
    S.scroll[current] = 0; render(); scrollTo(0, 0); return;
  }
  if (t.dataset.star) { S.review.stars = +t.dataset.star; rerenderKeepFocus(); return; }
  if (t.dataset.seg) { S.review[t.dataset.seg] = t.dataset.v; rerenderKeepFocus(); return; }
  if (t.dataset.kind) { S.draft.kind = t.dataset.kind; S.touched.kind = 1; rerenderKeepFocus(); return; }
  const act = t.dataset.act;
  if (!act && t.dataset.go) { location.hash = t.dataset.go; return; }
  e.stopPropagation();
  const c = t.dataset.id ? findContest(t.dataset.id) : null;
  switch (act) {
    case 'save': if (c) toggleSave(c); break;
    case 'remind': if (c) toggleRemind(c); break;
    case 'signin': requireSignIn('signin', null); break;
    case 'do-signin': signIn(); break;
    case 'close-sheet': pendingAfter = null; closeSheet(); break;
    case 'sheet-about': pendingAfter = null; closeSheet(true); break; // the link itself navigates
    case 'copy-link': navigator.clipboard?.writeText(location.origin + '/').then(() => { closeSheet(); toast('Link copied'); }, () => toast(location.origin)); break;
    case 'back': if (navs > 0) history.back(); else location.hash = '#/'; break;
    case 'open': pi.openUrl(t.dataset.url); break;
    case 'write': requireSignIn('review', () => { location.hash = '#/review/' + encodeURIComponent(t.dataset.id); }); break;
    case 'post-review': postReview(); break;
    case 'reload-reviews': loadReviews(t.dataset.id); render(); break;
    case 'retry': loadListings(true); break;
    case 'clear': S.filter = { kind: 'all', big: false }; render(); break;
    case 'pay': publish(); break;
    case 'pay-retry': S.pay = null; render(); break;
    case 'unlock': unlockReminders(); break;
    case 'finish': finishIncomplete(); break;
    case 'signout': signOut(); break;
    default: break;
  }
});
// Rows must open on tap, but not when a button inside was tapped (handled above with stopPropagation-like guard).
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[data-go][role=link]')) { e.preventDefault(); location.hash = e.target.dataset.go; }
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.f) {
    S.draft[t.dataset.f] = t.value;
    const v = D.validatePost(draftForCheck(), now());
    const btn = $app.querySelector('[data-act=pay]');
    if (btn) btn.setAttribute('aria-disabled', String(!v.ok));
    const pv = document.getElementById('preview');
    if (pv) pv.innerHTML = previewRow(v.errors.title || v.errors.url || v.errors.deadline || v.errors.kind ? previewContest() : D.listingFromDraft(draftForCheck(), 'preview'));
    const hint = document.getElementById('h-' + t.dataset.f);
    if (hint && !v.errors[t.dataset.f]) hint.remove();
  }
  if (t.id === 'rt' && S.review) {
    S.review.text = t.value;
    document.getElementById('rc').textContent = `${t.value.length} / ${D.REVIEW_MAX}`;
  }
});
document.addEventListener('focusout', (e) => {
  const t = e.target;
  if (t.dataset?.f && t.value !== undefined && !S.touched[t.dataset.f]) { S.touched[t.dataset.f] = 1; const v = D.validatePost(draftForCheck(), now()); if (v.errors[t.dataset.f]) setTimeout(rerenderKeepFocus, 0); }
});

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
render();
api.config().then((c) => { S.config = { ...S.config, ...c }; }).catch(() => {});
loadListings();
if (localStorage.getItem(LS.signed) === '1' && pi.canSignIn()) signIn();
window.__duesoon = { S, D };
