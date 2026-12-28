// Poster screens: contests opened and entered inside the app. State lives in S.rd, rules in core/rounds.js, words in core/round-text.js.
import * as R from './core/rounds.js';
import * as T from './core/round-text.js';
import { OUTSIDE } from './core/switches.js';

const LS = { rounds: 'duesoon-rounds', draft: 'duesoon-round-draft', lines: 'duesoon-lines', mine: 'duesoon-mine' };
const COLOR_NAMES = ['Coral', 'Sky', 'Lime', 'Pink', 'Green', 'Bone'];
const REASONS = { hate: 'Hateful or threatening', sexual: 'Sexual content', private: 'Someone’s private info', spam: 'Spam or an ad', other: 'Something else' };
const QUEUED = 'We got your payment. Your contest will appear within 10 minutes.';
const HANGUL = /[\uac00-\ud7a3]/;
// Korean breaks between words, not inside them.
const kr = (text) => (HANGUL.test(text) ? ' kr' : '');
// A date or an amount never breaks across two lines.
const tie = (text) => String(text ?? '').replace(/\b([A-Z][a-z]{2}) (?=\d{1,2}\b)/g, '$1\u00a0').replace(/(\d) (?=Pi\b)/g, '$1\u00a0').replace(/, (?=\d{2}:\d{2})/g, ',\u00a0');
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or private mode: stays in memory */ } };

export function createRounds(x) {
  const { S, DEMO, api, pi, flow, esc, icon, logo, account, payer, now, $app } = x;
  const cached = read(LS.rounds, { at: 0, items: [] });
  const rd = S.rd = {
    at: cached.at, items: cached.items || [], fresh: false, error: false, order: [], first: null, deckY: 0,
    one: {}, // contests opened by link: id -> {round} | {missing} | {error} | {}
    draft: null, pay: null, // pay: null | 'opening' | 'confirming' | 'cancelled' | 'failed'
    lines: read(LS.lines, {}), // what is typed, per contest, until it is sent
    entry: null, // the write screen: {id, state: null|'sending'|'failed'|'closed'|'replace'}
  };
  // Contests I am in, from last time until the server answers. Only for the person who is (still) signed in.
  const kept = read(LS.mine, null);
  rd.mine = { items: kept?.uid && kept.uid === payer() ? kept.items : [], fresh: false, error: false };
  rd.results = { items: [], counts: null, next: null, error: false, busy: false };
  rd.front = T.frontRound(rd.mine.items)?.id || null; // the prize I wait for: chosen when the first screen opens, never while someone looks at it
  Object.assign(rd, { was: null, doing: null, sel: {}, y: {}, shown: {}, skipId: null });
  const slim = ({ entries, wallet, ...r }) => r; // what stays on the device
  const keepList = () => { write(LS.rounds, { at: rd.at, items: rd.items.map(slim) }); if (S.user) write(LS.mine, { uid: S.user.uid, items: rd.mine.items.map(slim) }); };
  const find = (id) => rd.one[id]?.round || [rd.items, rd.mine.items, rd.results.items].map((l) => l.find((r) => r.id === id)).find(Boolean) || null;
  // Only a contest asked for by itself says whether I reviewed it. Other answers leave that as it was.
  const keepReviewed = (r) => { const was = find(r.id)?.reviewed; return r.reviewed === undefined && was !== undefined ? { ...r, reviewed: was } : r; };
  // One fresh answer updates every place that shows this contest.
  function upsert(fresh) {
    const r = keepReviewed(fresh);
    const put = (l) => l.map((o) => (o.id === r.id ? r : o));
    rd.items = r.stage !== 'open' || rd.items.some((o) => o.id === r.id) ? put(rd.items) : [...rd.items, r];
    rd.mine.items = !r.role || rd.mine.items.some((o) => o.id === r.id) ? put(rd.mine.items) : [r, ...rd.mine.items];
    rd.results.items = put(rd.results.items);
    rd.one[r.id] = { round: r, at: now() };
    keepList();
  }
  const deck = () => { const list = T.homeOrder(rd.items, now(), { keep: rd.order, first: rd.first }); rd.order = list.map((r) => r.id); return list; };
  const draft = () => (rd.draft ||= T.reviveDraft(read(LS.draft, null), now(), T.homeOrder(rd.items, now())));
  const keepDraft = () => write(LS.draft, rd.draft);
  const cache = () => write(LS.lines, rd.lines);
  const paidEarlier = () => !!flow.waiting('contest', payer());

  // ---------- parts ----------
  // The question at the top of a card. Cut there, it opens in full (markCut); one that fits is plain words.
  const question = (r, cls = '') => `<span class="pq" data-id="${esc(r.id)}"><span class="${cls}">${esc(r.prompt)}</span></span>`;
  // Big words. Only when cut do they turn into a button inside the heading (pressable).
  const words = (t) => `<span class="qt">${esc(t)}</span>`;
  const DEMO_WORDS = 'Demo wallet and sample contests. No real Pi.';
  // Demo only: a way past the closing day for a contest you opened or wrote in.
  function skippable(id) {
    const mine = rd.mine.items.filter((r) => r.stage === 'open' && now() < r.closes);
    return mine.find((r) => r.id === (id || rd.skipId)) || (id ? null : mine[0]) || null;
  }
  function strip(id) {
    if (!DEMO) return '';
    const r = S.user && ['home', 'round', 'mine'].includes(x.route().name) && skippable(id);
    return r ? `<p class="demo">Demo, no real Pi. <button data-act="d-skip" data-id="${esc(r.id)}">Skip to when yours closes</button></p>` : `<p class="demo">${DEMO_WORDS}</p>`;
  }
  const todos = () => (S.user ? rd.mine.items.filter((r) => r.todo).length : 0);
  const x44 = (act, label, ic, extra = '') => `<button class="ic44" data-act="${act}" aria-label="${label}" ${extra}>${icon(ic)}</button>`;
  const tabs = (n) => `<header class="top bare">${logo()}<nav class="two" aria-label="Contests"><a href="#/" ${n ? '' : 'aria-current="page"'}>Open now</a><a href="#/results" ${n ? 'aria-current="page"' : ''}>Results</a></nav><div class="sp"></div>${account()}</header>`;
  const foot = (open = true) => `<footer class="hfoot">${OUTSIDE ? '<a href="#/elsewhere">Contests elsewhere</a>' : ''}<a href="#/mine">Mine${todos() ? `<i class="n" aria-label="${todos()} to do">${todos()}</i>` : ''}</a>${open ? '<a class="ac" href="#/new">Open one</a>' : ''}</footer>`;
  const dashed = (title, text, btn) => `<section class="po dash"><div class="sp"></div><h1 class="q" data-size="58">${title}</h1>${text ? `<p class="sub">${text}</p>` : ''}<div class="sp"></div>${btn}</section>`;
  const inv = (act, t) => `<button class="btn inv" data-act="${act}">${t}</button>`;
  function poster(r, stacked = false) {
    const left = T.leftOf(r, now()), over = now() >= r.closes, host = r.role === 'host', id = esc(r.id);
    const who = host ? 'You’re the host' : `by ${esc(r.host || 'a Pi account')}`;
    return `<article class="po" style="background:${esc(r.color)}" data-round="${id}">
<div class="sm"><span class="${left.hot ? 'soon' : ''}">${esc(left.text)}</span>${x44('r-more', 'More about this contest', 'dots', `data-id="${id}"`)}</div>
<h2 class="q" data-size="${T.promptSize(r.prompt)}">${words(r.prompt)}</h2>
${stacked ? `<p class="pk" aria-hidden="true">${esc(r.prompt)}</p>` : ''}
${r.details ? `<button class="pdt" data-act="r-details" data-id="${id}" aria-label="Details"><span>${esc(r.details)}</span></button>` : ''}
<div class="sp"></div>
<div class="big">${T.prizeLine(r.prize)}</div>
<div class="sm by"><span>${who} · ${T.entriesText(r.count)}</span>${r.details ? `<button class="dl" data-act="r-details" data-id="${id}">Details</button>` : ''}</div>
${over ? '' : host ? `<button class="btn o" data-act="r-share" data-id="${id}">Share it</button>` : `<button class="btn" data-act="r-write" data-id="${id}">${r.mine ? 'Edit yours' : 'Write yours'}</button>`}
</article>`;
  }

  // ---------- screens ----------
  function home() {
    const list = deck(), w = S.user || S.signing ? rd.mine.items.find((r) => r.id === rd.front) : null, front = w && T.isWaiting(w) ? frontCard(w) : '';
    const offline = rd.error && (list.length || front) ? `<div class="ban" role="status"><span>Offline. Showing contests from ${x.ago(rd.at)}.</span><button class="lnk" data-act="r-retry">Retry</button></div>` : '';
    const own = '<a class="po own" href="#/new">Open your own for 1 Pi</a>';
    let body, one = false;
    if (front && list.length) body = `<div class="deck" id="deck">${front}${list.map((r) => poster(r, true)).join('')}</div>`;
    else if (front) { one = true; body = `<div class="solo">${front}${own}</div>`; }
    else if (list.length === 1) { one = true; body = `<div class="solo">${poster(list[0])}${own}</div>`; }
    else if (list.length) body = `<div class="deck" id="deck">${list.map((r) => poster(r, true)).join('')}</div>`;
    else if (rd.error) body = `<div class="solo">${dashed('Couldn’t load contests', '', inv('r-retry', 'Retry'))}</div>`;
    else if (!rd.fresh) body = '<div class="solo"><section class="po wait" role="status"><div class="sm"><span>Loading contests…</span></div></section></div>';
    else body = ((one = true), `<div class="solo"><section class="po dash hi"><div class="sm"><span>No contests open</span><a class="how" href="#/about">How it works</a></div><div class="sp"></div><h1 class="q" data-size="62">One line can win a prize in Pi</h1><p class="sub">Someone asks for a name, a caption or a slogan. You answer in one&nbsp;line.</p><p class="sub">A prize shows as received only after the winner says it came.</p><div class="sp"></div><a class="btn inv" href="#/new">Open the first one for 1 Pi</a></section></div>`);
    const intro = !S.user && !S.signing && (list.length || front) ? '<p class="intro"><span>One-line contests with Pi prizes</span><a href="#/about">How it works</a></p>' : '';
    return strip() + tabs(0) + intro + offline + body + foot(!one);
  }

  // ---------- after it closes ----------
  const nl = (t) => `${t}\n`;
  const topBar = (title = '', right = '') => `${strip()}<header class="top bare">${x44('back', 'Back', 'bk')}${title ? `<b>${title}</b>` : ''}<div class="sp"></div>${right}</header>`;
  const dots = (r) => x44('r-menu', 'More', 'dots', `data-id="${esc(r.id)}"`);
  const won = (text, size, cls = '') => `<h2 class="q won ${cls}" data-size="${size}">${words(text ?? 'Hidden after reports')}</h2>`;
  const BUSY = { 'r-wallet': 'Asking your wallet…', 'r-got': 'Saving…', 'r-notyet': 'Saving…', 'r-sent': 'Saving…', pick: 'Picking', appeal: 'Asking…' };
  const isBusy = (r, act) => rd.doing?.id === r.id && rd.doing.act === act;
  const press = (r, [act, text], cls = '') => `<button class="btn ${cls}" data-act="${act}" data-id="${esc(r.id)}" aria-disabled="${!!rd.doing}">${isBusy(r, act) ? BUSY[act] : esc(text)}</button>`;
  function askBlock(r, a) {
    const btns = [a.first && press(r, a.first), a.more && press(r, a.more, 'o'), a.line && press(r, a.line, 'o')].filter(Boolean);
    return nl(`<div class="ask">${esc(tie(a.ask))}</div>`) + (a.sub ? `<div class="sm ln w5">${esc(tie(a.sub))}</div>` : '')
      + (a.address ? `<div class="sm ln"><span>${r.wallet ? esc(T.shortAddress(r.wallet)) : 'Loading the address…'}</span><button class="tx" data-act="r-copy" data-id="${esc(r.id)}">Copy address</button></div>` : '')
      + (btns.length ? `<div class="acts">${btns.join('')}</div>` : '');
  }
  const frontCard = (r) => `<article class="po front" style="background:${esc(r.color)}" data-round="${esc(r.id)}"><div class="sm">${question(r)}<span class="nw">Your line won</span></div>${won(r.picked.text, 72)}<div class="sp"></div>${askBlock(r, T.winnerAsk(r, now()))}</article>`;
  const stamp = (r, short) => { const t = T.stampOf(r, short); return t ? `<div class="stp ${t.ok ? '' : 'w'} ${short ? 'st' : ''}"><b>${esc(tie(t.title))}</b>${esc(tie(t.text))}</div>` : ''; };
  // Under a result: the other lines and what people said about the contest.
  function under(r) {
    const all = r.entries, rest = (all || []).filter((e) => e.id !== r.picked?.entryId), n = r.count - (r.picked && !r.picked.hidden ? 1 : 0), id = esc(r.id);
    const words = r.picked ? 'Other entries' : 'Entries';
    return `<div class="und">${n > 0 ? `<a href="#/r/${id}/all"><b>${words}</b><span>${n.toLocaleString('en-US')} ›</span></a><p aria-hidden="true">${rest.filter((e) => !e.hidden).slice(0, 2).map((e) => `<span>${esc(e.text)}</span>`).join('')}</p>` : ''}${T.reviewsShown(r, now()) ? `<a href="#/r/${id}/reviews"><b>Reviews</b><span>${entered(r.id) && !r.reviewed && !S.reviews[id]?.list?.some((v) => v.mine) ? 'Write one' : 'Read'} ›</span></a>` : ''}</div>`;
  }
  // The step between host and winner. While there is one, it takes the place of the rows under the poster.
  const askOf = (r) => (!r.picked || !r.prize ? null : r.role === 'host' ? T.hostAsk(r, now()) : r.role === 'winner' ? T.winnerAsk(r, now()) : null);
  function result(r) {
    const host = r.role === 'host', winner = r.role === 'winner', a = askOf(r);
    const who = r.picked.username ? esc(r.picked.username) : 'The winner';
    const by = winner ? 'Your line won' : !r.prize ? who : host ? `${who} won` : `${who}, picked by ${esc(r.host || 'the host')}`;
    const right = !r.prize ? '' : `<span class="nw">${a ? `Picked from ${r.count.toLocaleString('en-US')}` : esc(tie(T.closedText(r, now())))}</span>`;
    const end = a ? askBlock(r, a) : r.prize ? stamp(r) : `<div class="ask">Picked by ${esc(r.host || 'the host')}</div><div class="sm ln w5">For fun, no prize</div>`;
    return topBar('', dots(r)) + `<div class="solo"><article class="po" style="background:${esc(r.color)}" data-round="${esc(r.id)}"><div class="sm ${r.prize ? '' : 'two2'}">${question(r)}${right}</div>${won(r.picked.text, r.prize ? 84 : 72)}<div class="sm ln mt">${by}</div><div class="sp"></div>${end}</article></div>${a ? `<p class="note ft">${esc(tie(a.foot))}</p>` : under(r)}`;
  }
  function waitingPick(r) {
    return topBar('', dots(r)) + `<div class="solo"><article class="po" style="background:${esc(r.color)}" data-round="${esc(r.id)}"><div class="sm"><span>${esc(tie(T.closedText(r, now())))}</span></div><h2 class="q" data-size="${T.promptSize(r.prompt)}">${words(r.prompt)}</h2><div class="sp"></div><div class="ask">${tie(T.pickingText(r, now()))}</div><div class="sm ln w5">${tie(T.prizeShort(r.prize))} · by ${esc(r.host || 'a Pi account')}</div></article></div>${under(r)}`;
  }
  function nobody(r) {
    if (r.role !== 'host') return topBar() + `<div class="solo last">${dashed('Nobody wrote in', esc(r.prompt), '<a class="btn inv" href="#/">See what’s open</a>')}</div>`;
    return topBar('Pick a winner') + `<div class="solo"><section class="po" style="background:${esc(r.color)}"><div class="sm">${question(r)}<span class="nw">${esc(tie(T.closedText(r, now())))}</span></div><div class="sp"></div><h2 class="q" data-size="62">Nobody wrote in</h2><p class="pt">${r.prize ? 'You owe no prize. ' : ''}The 1 Pi for opening isn’t returned.</p><div class="sp"></div><a class="btn" href="#/new">Open another one</a></section></div><p class="note ft">Share a contest’s link so people find it before it closes.</p>`;
  }
  // My line, or my contest, was hidden. Only I see this.
  function hiddenPage(r) {
    const whole = r.stage === 'hidden';
    if (whole && r.role !== 'host') return topBar() + `<div class="solo last">${dashed('Hidden after reports', 'This contest isn’t shown to anyone now.', '<a class="btn inv" href="#/">See what’s open</a>')}</div>`;
    const it = whole ? r : r.mine, busy = isBusy(r, 'appeal');
    return topBar(whole ? 'My contest' : 'My entry') + `<div class="solo ${whole ? 'last' : ''}"><section class="po dash hid"><div class="sm">${whole ? `<span>${esc(tie(T.prizeShort(r.prize)))}</span>` : question(r)}<span class="nw">Hidden</span></div>${won(whole ? r.prompt : r.mine.text, 58, 'dimq')}<div class="sp"></div><div class="ask">Only you can see this</div><p class="note">${T.whyText(it.why)} ${whole ? 'A hidden contest takes no lines.' : 'A hidden entry can’t win.'}</p><button class="btn ghost" data-act="r-appeal" data-id="${esc(r.id)}" aria-disabled="${!!it.asked || busy}">${busy ? BUSY.appeal : it.asked ? 'We’ll take another look' : 'Ask us to check again'}</button></section></div>${whole ? '' : under(r)}`;
  }

  // ---------- picking ----------
  const pickable = (r) => (r.entries || []).filter((e) => !e.hidden);
  const selected = (r) => { const l = pickable(r); return l.find((e) => e.id === rd.sel[r.id]) || l[0]; };
  function pickPage(r) {
    const list = pickable(r), at = list.indexOf(selected(r)), many = list.length >= 7, id = esc(r.id);
    const bars = list.length <= 20 ? list.map((_, i) => `<i class="${i === at ? 'on' : i < at ? 'was' : ''}"></i>`).join('') : `<i class="was" id="pk-bar"></i><i style="flex:1"></i>`;
    return topBar('Pick a winner', `<span class="note" id="pk-n"></span>${many ? `<a class="lnk" href="#/r/${id}/all">See all</a>` : ''}`)
      + `<div class="bars" aria-hidden="true">${bars}</div><div class="px" id="px" tabindex="-1" role="group" aria-label="Lines">${list.map((e, i) => `<article class="po" style="background:${esc(r.color)}" data-entry="${esc(e.id)}"><div class="sm">${question(r)}${x44('r-report', 'Report this entry', 'dots', `data-id="${id}" data-e="${esc(e.id)}"`)}</div><div class="sp"></div>${won(e.text, 84)}<div class="sp"></div><div class="sm ln"><span>${esc(e.username || 'A Pi account')}</span>${i < list.length - 1 ? `<button class="tx nw" data-act="p-next">${innerWidth < 360 ? 'Swipe' : 'Swipe for the next'}</button>` : ''}</div></article>`).join('')}</div>
<div class="npp"><button class="btn" data-act="p-ask" data-id="${id}" aria-disabled="${!!rd.doing}">${isBusy(r, 'pick') ? BUSY.pick : 'Pick this one'}</button><p class="note">You’ll confirm once. A pick can’t be changed.</p></div>`;
  }
  function pickList(r) {
    const e = selected(r);
    return topBar('Pick a winner') + `<div class="ph2"><h2 class="${kr(r.prompt)}">${question(r, 'c2')}</h2><p class="note">${esc(tie(T.closedText(r, now())))} · ${T.entriesText(r.count)} · ${tie(T.prizeShort(r.prize))}</p></div><div class="scr" id="scr" role="radiogroup" aria-label="Lines">${chunk(r)}</div>
<div class="npp ln1"><button class="btn" data-act="p-ask" data-id="${esc(r.id)}" aria-disabled="${!!rd.doing}"><span id="pl-btn">${isBusy(r, 'pick') ? BUSY.pick : `Pick “${esc(e.text)}”`}</span></button></div>`;
  }
  const CHUNK = 30;
  const picking = (r) => r.role === 'host' && r.stage === 'picking';
  function rowsOf(r) {
    if (picking(r)) return pickable(r);
    const first = r.entries.filter((e) => e.id === r.picked?.entryId);
    return [...first, ...r.entries.filter((e) => e.id !== r.picked?.entryId)];
  }
  function chunk(r, from = 0) {
    const to = from ? from + CHUNK : (rd.shown[r.id] ||= CHUNK), id = esc(r.id);
    return rowsOf(r).slice(from, to).map((e) => {
      if (picking(r)) return `<div class="pr"><button class="opt2" role="radio" aria-checked="${e === selected(r)}" data-pick="${esc(e.id)}"><i class="rd"></i><span><b class="${kr(e.text)}">${esc(e.text)}</b><small>${esc(e.username || 'A Pi account')}</small></span></button>${x44('r-report', 'Report this entry', 'dots', `data-id="${id}" data-e="${esc(e.id)}"`)}</div>`;
      if (e.hidden) return '<section class="po dash hd1">Hidden after reports</section>';
      const top = e.id === r.picked?.entryId;
      return `<article class="po en" style="background:${top ? esc(r.color) : R.COLORS[5]}" data-entry="${esc(e.id)}">${won(e.text, 34, 'lst')}<div class="sm ln"><span>${esc(e.username || 'A Pi account')}${top ? ' · Picked' : ''}${e.mine ? ' · You' : ''}</span>${e.mine ? '' : x44('r-report', 'Report this entry', 'dots', `data-id="${id}" data-e="${esc(e.id)}"`)}</div></article>`;
    }).join('');
  }
  function allPage(id) {
    const r = find(id);
    if (!r?.entries || r.stage === 'open') return one(id, true);
    if (picking(r)) return pickable(r).length ? pickList(r) : nobody(r);
    return topBar('All entries') + `<div class="scr" id="scr">${chunk(r)}</div>`;
  }

  // ---------- Results ----------
  const GROUPS = [['received', 'Prize received'], ['unconfirmed', 'Not received yet'], ['picking', 'Not picked yet'], ['done', 'For fun']];
  const hd = (t, n = '') => `<h2 class="hd"><span>${t}</span><span>${n}</span></h2>`;
  const mr = (r, title, sub) => { const [z, u] = T.tileText(r.prize); return `<a class="mr${kr(title + sub)}" href="#/r/${esc(r.id)}"><span class="tl" style="background:${esc(r.color)};${z.length > 4 ? 'font-size:14px' : ''}" aria-hidden="true">${z}<small>${u}</small></span><span class="mid"><span class="t">${esc(title)}</span><span class="s">${esc(sub)}</span></span></a>`; };
  function resultCard(r) {
    const s = R.publicStage(r.stage);
    if (s === 'picking') return mr(r, r.prompt, tie(T.unpickedText(r, now())));
    if (s === 'done') return mr(r, r.picked?.text || 'Hidden after reports', `Picked ${tie(T.dayText(r.picked.at))} · ${r.prompt}`);
    return `<a class="po rs" href="#/r/${esc(r.id)}" style="background:${esc(r.color)}"><div class="sm two2"><span>${esc(r.prompt)}</span></div>${won(r.picked?.text, 44, 'lst')}<div class="sm ln">${esc(r.picked?.username || 'A Pi account')}</div>${stamp(r, true)}</a>`;
  }
  const NONE = ['No prize received yet', 'A prize shows up here only after the winner says it came. The host can’t add it.'];
  function results() {
    const q = rd.results, top = strip() + tabs(1);
    if (!q.counts) return top + `<div class="solo">${q.error ? dashed('Couldn’t load results', '', inv('s-retry', 'Retry')) : '<section class="po wait" role="status"><div class="sm"><span>Loading results…</span></div></section>'}</div>` + foot();
    const off = q.error ? '<div class="ban" role="status"><span>Offline. Showing earlier results.</span><button class="lnk" data-act="s-retry">Retry</button></div>' : '';
    if (!q.items.length) return top + off + `<div class="solo">${dashed(...NONE, '<a class="btn inv" href="#/">See what’s open</a>')}</div>` + foot();
    let h = q.counts.received ? '' : `<section class="po dash non"><b>${NONE[0]}</b><p>${NONE[1]}</p></section>`;
    for (const [k, t] of GROUPS) { const l = q.items.filter((r) => R.publicStage(r.stage) === k); if (l.length) h += hd(t, q.counts[k].toLocaleString('en-US')) + l.map(resultCard).join(''); }
    return top + off + `<div class="scr" id="scr">${h}</div>` + foot();
  }
  async function loadResults(more) {
    const q = rd.results, who = S.user?.uid;
    if (q.busy) return;
    q.busy = true;
    try {
      const a = await api.results(more ? q.next : 0);
      if (who !== S.user?.uid) return;
      const keep = more ? q.items.filter((r) => !a.items.some((o) => o.id === r.id)) : [];
      Object.assign(q, { items: [...keep, ...a.items], counts: a.counts, next: a.next, error: false, at: now() });
    } catch { q.error = true; } finally { q.busy = false; if (x.route().name === 'results') x.redraw(); }
  }

  // ---------- Mine ----------
  function mine() {
    const top = topBar('Mine'), foot1 = '<footer class="hfoot mid1"><a class="ac" href="#/new">Open one for 1 Pi</a></footer>', all = rd.mine.items;
    const box = (...a) => `${top}<div class="solo">${dashed(...a)}</div>${foot1}`;
    if (!S.user && !S.signing) return box('Sign in to see yours', 'Lines you write and contests you open will show up here.', inv('do-signin', 'Sign in with Pi'));
    if (!all.length && rd.mine.error) return box('Couldn’t load yours', '', inv('r-retry', 'Retry'));
    if (!all.length && !rd.mine.fresh) return `${top}<div class="solo"><section class="po wait" role="status"><div class="sm"><span>Loading yours…</span></div></section></div>${foot1}`;
    if (!all.length) return box('Nothing here yet', 'Lines you write and contests you open will show up here.', '<a class="btn inv" href="#/">Find one to write for</a>');
    const g = T.mineGroups(all, now());
    const off = rd.mine.error ? `<div class="ban" role="status"><span>Offline. Showing yours from ${x.ago(rd.at)}.</span><button class="lnk" data-act="r-retry">Retry</button></div>` : '';
    const cards = g.todo.map((r) => { const c = T.todoCard(r); return `<section class="po td" style="background:${esc(r.color)}" data-round="${esc(r.id)}"><div class="sm">${question(r)}<span class="nw">${r.role === 'host' ? 'You’re the host' : 'You won'}</span></div><div class="h ask">${esc(tie(c.h))}</div><a class="btn" href="#/r/${esc(r.id)}">${c.btn}</a></section>`; }).join('');
    const part = (t, l) => (l.length ? hd(t) + l.map((r) => { const w = T.mineRow(r, now()); return mr(r, w.title, tie(w.sub)); }).join('') : '');
    return `${top}${off}<div class="scr" id="scr">${cards || '<h1 class="ntd">Nothing to do</h1>'}${part('Waiting', g.waiting)}${part('Open', g.open)}${part('Done', g.done)}</div>`;
  }

  // One address for a contest, whatever it is waiting for.
  function one(id, loadingOnly) {
    const r = find(id), o = rd.one[id], top = topBar('', account());
    if (r && !loadingOnly) {
      if (r.stage === 'hidden' || (r.role === 'entrant' && r.mine?.hidden)) return hiddenPage(r);
      if (r.stage === 'open') return `${strip(id)}<header class="top bare">${x44('back', 'Back', 'bk')}<div class="sp"></div>${account()}</header><div class="solo last">${poster(r)}</div>`;
      if (r.stage === 'empty') return nobody(r);
      if (r.picked) return result(r);
      if (!picking(r)) return waitingPick(r);
      if (r.entries) return pickPage(r);
    }
    if (o?.missing) return top + `<div class="solo last">${dashed('This contest isn’t listed anymore', 'It was removed, or the link is wrong.', '<a class="btn inv" href="#/">See what’s open</a>')}</div>`;
    if (o?.error) return top + `<div class="solo last">${dashed('Couldn’t load this contest', '', inv('r-reload', 'Retry'))}</div>`;
    return top + '<div class="solo last"><section class="po wait" role="status"><div class="sm"><span>Loading contest…</span></div></section></div>';
  }
  const entered = (id) => ['entrant', 'winner'].includes(find(id)?.role);
  const pending = (id) => { const o = rd.one[id]; return !o || (!!o.loading && !o.round); };
  // The same contest in the words of the review pages.
  function asContest(id) {
    const r = R.isRoundId(id) ? find(id) : null;
    return r && { id, name: r.prompt, kind: 'contest', due: new Date(r.closes + 9 * 3600000).toISOString().slice(0, 16), timeKnown: true, prizeUsd: 0, src: r.host || 'the host', url: '', round: r };
  }
  // Ask again who this person is to the contest. False when we could not tell.
  const askRole = async (id) => { await load1(id, true); return !pending(id) && !rd.one[id]?.error; };
  const absent = (id) => (rd.one[id]?.missing ? '<div class="ctr"><h2>This contest isn’t listed anymore</h2><p>It was removed, or the link is wrong.</p><a class="btn ghost inl" href="#/">See what’s open</a></div>' : rd.one[id]?.error ? '<div class="ctr"><h2>Couldn’t load this contest</h2><button class="btn ghost inl" style="margin-top:20px" data-act="r-reload">Retry</button></div>' : '<p class="p note" style="margin-top:16px" role="status">Loading contest…</p>');

  function newPage() {
    const d = draft(), top = `${strip()}<header class="top bare">${x44('back', 'Close', 'x')}<div class="sp"></div><span class="note">Your contest</span></header>`;
    if (rd.pay !== 'confirming' && paidEarlier()) return top + `<div class="solo last">${dashed('We got your payment', 'Your contest will appear within 10 minutes.', '<a class="btn inv" href="#/">See what’s open</a>')}</div>`;
    const lock = rd.pay === 'confirming' ? 'disabled' : '';
    return top + `<div class="np"><section class="po" id="np" style="background:${d.color}">
<div class="sm"><span id="np-when">Closes ${T.whenText(d.closes)}</span><button class="tx" data-act="n-when" ${lock}>Change</button></div>
<div class="wf"><textarea id="np-prompt" class="q" maxlength="${R.PROMPT_MAX}" rows="1" aria-label="What do you want people to write?" placeholder="What do you want people to write?" enterkeyhint="done" ${lock}>${esc(d.prompt)}</textarea></div>
<div class="sp"></div>
<div class="sm"><span id="np-n"></span><button class="tx" data-act="n-details" ${lock}>${d.details ? 'Edit details' : 'Add details'}</button></div>
<div class="prz"><span class="big" id="np-prize" aria-live="polite"></span><button class="btn o" data-step="-1" aria-label="Lower the prize" ${lock}>−</button><button class="btn o" data-step="1" aria-label="Raise the prize" ${lock}>+</button></div></section>
<div class="npb"><div class="sws" role="radiogroup" aria-label="Color">${R.COLORS.map((c, i) => `<button class="sw" role="radio" data-color="${c}" aria-label="${COLOR_NAMES[i]}" ${lock}><i style="background:${c}"></i></button>`).join('')}</div>
<div id="np-msg" class="note" aria-live="polite"></div></div><div class="npp"><button class="btn" id="np-pay" data-act="n-pay"></button></div></div>`;
  }
  function syncNew() {
    const btn = document.getElementById('np-pay');
    if (!btn) return;
    const d = draft(), v = R.validateRound(d, now());
    document.getElementById('np').style.background = d.color;
    document.getElementById('np-n').textContent = `${d.prompt.length} of ${R.PROMPT_MAX}`;
    document.getElementById('np-when').textContent = `Closes ${T.whenText(d.closes)}`;
    const pz = document.getElementById('np-prize');
    if (pz.textContent !== T.prizeLine(d.prize)) pz.textContent = T.prizeLine(d.prize);
    pz.style.fontSize = ''; for (let f = 32; f > 20 && pz.scrollWidth > pz.clientWidth; f -= 2) pz.style.fontSize = `${f - 2}px`;
    $app.querySelector('[data-step="-1"]').setAttribute('aria-disabled', String(d.prize === 0));
    for (const b of $app.querySelectorAll('[data-color]')) b.setAttribute('aria-checked', String(b.dataset.color === d.color));
    const news = { cancelled: ['Payment cancelled', 'Nothing was charged. Your contest is still here.'], failed: ['Payment didn’t go through', 'Nothing was charged. Your contest is still here.'], confirming: ['Confirming your payment', 'Keep this screen open.'] }[rd.pay];
    const msg = news ? `<b>${news[0]}</b>${news[1]}` : `You send the prize to the winner yourself. Duesoon never holds it. Opening costs ${R.PRICE_ROUND} Pi, which keeps spam out.`;
    const box = document.getElementById('np-msg');
    if (box.dataset.m !== msg) { box.innerHTML = msg; box.dataset.m = msg; }
    const text = rd.pay === 'confirming' ? '<span class="spin s" role="progressbar" aria-label="Confirming"></span>' : rd.pay === 'opening' ? 'Opening Pi wallet…' : v.errors.prompt ? 'Write a prompt first' : v.errors.closes ? 'Pick a later closing time' : news ? `Try again for ${R.PRICE_ROUND} Pi` : `Pay ${R.PRICE_ROUND} Pi and open`;
    if (btn.innerHTML !== text) btn.innerHTML = text;
    btn.setAttribute('aria-disabled', String(!v.ok || rd.pay === 'opening' || rd.pay === 'confirming'));
    fitField(document.getElementById('np-prompt'), T.promptSize(d.prompt));
  }
  function detailsPage() {
    const d = draft();
    return `${strip()}<header class="top bare">${x44('back', 'Back', 'bk')}<b>Details</b><div class="sp"></div><button class="tx done" data-act="back">Done</button></header>
<div class="solo last"><section class="po" style="background:${d.color}"><h2 class="dq">${esc(d.prompt || 'Your contest')}</h2><div class="wf grow"><textarea id="np-details" class="body" maxlength="${R.DETAILS_MAX}" aria-label="Details">${esc(d.details)}</textarea></div><div class="sm"><span>Everyone can read this</span><span id="np-dn">${d.details.length}/${R.DETAILS_MAX}</span></div></section></div>`;
  }

  function writePage(id) {
    const r = find(id);
    if (!r || r.role === 'host') return one(id);
    if (rd.entry?.id !== id) rd.entry = { id, state: now() >= r.closes ? 'closed' : null };
    const text = lineOf(r);
    return `<section class="po full" style="background:${esc(r.color)}">${strip()}
<div class="sm">${x44('back', 'Close', 'x')}<span>${esc(tie(T.leftOf(r, now()).text))} · ${tie(T.prizeShort(r.prize))}</span></div>
<h1 class="qh">${esc(r.prompt)}</h1>
${r.details ? `<button class="wd" data-act="r-details" data-id="${esc(id)}"><span>${esc(r.details)}</span><u>Details</u></button>` : ''}
<div class="wf"><textarea id="line" class="q" maxlength="${R.ENTRY_MAX}" rows="1" aria-label="Your line" enterkeyhint="done" autocomplete="off">${esc(text)}</textarea></div>
<div class="sp"></div>
<div class="sm stt" aria-live="polite"><span id="ln-msg"></span><span id="ln-n"></span></div>
<button class="btn" id="ln-go" data-act="r-submit"></button></section>`;
  }
  const lineOf = (r) => rd.lines[r.id] ?? r.mine?.text ?? '';
  function syncLine() {
    const btn = document.getElementById('ln-go');
    if (!btn) return;
    const e = rd.entry, r = find(e.id), text = lineOf(r), same = r.mine?.text === R.cleanLine(text);
    const ta = document.getElementById('line');
    const msg = { failed: 'Not sent. Your line is still here.', closed: 'This contest just closed.', replace: 'You already wrote one. This replaces it.' }[e.state] || (innerWidth < 360 ? 'Sealed until it closes' : 'Sealed until it closes. Edit any time.');
    const m = document.getElementById('ln-msg');
    if (m.textContent !== msg) m.textContent = msg;
    m.className = e.state === 'failed' || e.state === 'closed' || e.state === 'replace' ? 'loud' : '';
    document.getElementById('ln-n').textContent = `${text.length}/${R.ENTRY_MAX}`;
    ta.readOnly = e.state === 'closed' || e.state === 'sending';
    const label = { sending: 'Submitting', failed: 'Try again', closed: 'Copy my line', replace: 'Replace my entry' }[e.state] || (r.mine ? 'Save changes' : 'Submit entry');
    if (btn.textContent !== label) btn.textContent = label;
    btn.setAttribute('aria-disabled', String(e.state === 'sending' || !R.validLine(text) || (same && e.state !== 'closed')));
    fitField(ta, 64);
  }

  // ---------- fitting: the rules at the end of the design notes, section 12 "4" ----------
  function ruler(ta) {
    let m = ta.nextElementSibling;
    if (!m) { m = document.createElement('div'); m.className = `${ta.className} ruler`; m.setAttribute('aria-hidden', 'true'); ta.after(m); }
    return m;
  }
  // Shrink by 2 down to 28. Still too tall: only the text box scrolls; the rest of the poster stays put.
  function fitField(ta, start) {
    const wf = ta.parentElement, po = ta.closest('.po'), m = ruler(ta), cs = getComputedStyle(po);
    let room = po.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - 16 - parseFloat(getComputedStyle(wf).marginTop);
    for (const el of po.children) if (el !== wf && !el.classList.contains('sp')) { const c = getComputedStyle(el); room -= el.offsetHeight + parseFloat(c.marginTop) + parseFloat(c.marginBottom); }
    const text = ta.value || ta.placeholder;
    m.textContent = `${text}\u200b`;
    const put = (k, v) => { ta.style[k] = v; m.style[k] = v; };
    put('wordBreak', HANGUL.test(text) ? 'keep-all' : ''); put('overflowWrap', 'normal');
    let f = start + 2;
    do { f -= 2; put('fontSize', `${f}px`); put('lineHeight', f <= 34 ? '1.06' : ''); put('letterSpacing', f <= 34 ? '-.02em' : ''); } while (f > 28 && (m.scrollWidth > m.clientWidth || m.offsetHeight > room));
    if (m.scrollWidth > m.clientWidth) put('overflowWrap', 'anywhere');
    const cut = m.offsetHeight > room + 1;
    ta.style.height = `${Math.max(40, Math.min(m.offsetHeight, room))}px`;
    ta.style.overflowY = cut ? 'auto' : 'hidden';
    if (cut && document.activeElement === ta && ta.selectionEnd === ta.value.length) ta.scrollTop = ta.scrollHeight;
    fade(ta);
  }
  const fade = (ta) => ta.classList.toggle('faded', ta.scrollTop > 2);
  // Prompt on a poster: 36 → details on one line → 28 → details become a word next to the host → 22 → whole lines and ….
  function fitPoster(po) {
    fitNames(po);
    if (po.querySelector('.won')) return fitWon(po);
    const q = po.querySelector('.q'), d = po.querySelector('.pdt');
    if (!q || q.tagName === 'TEXTAREA') return;
    uncut(q); d?.classList.remove('one', 'no');
    for (const e of [q, d]) if (e && HANGUL.test(e.textContent)) e.style.wordBreak = 'keep-all';
    const pad = parseFloat(getComputedStyle(po).paddingBottom);
    const over = () => q.scrollWidth > q.clientWidth || tall();
    const tall = () => po.lastElementChild.getBoundingClientRect().bottom > po.getBoundingClientRect().bottom - pad + 0.5;
    let f = +q.dataset.size;
    const down = (to) => { q.style.fontSize = `${f}px`; while (f > to && over()) { f -= 2; q.style.fontSize = `${f}px`; } };
    down(d ? 36 : 28);
    if (d && tall()) { d.classList.add('one'); down(28); if (tall()) d.classList.add('no'); }
    if (d && f > 28) down(28); // a wide word, not height
    if (q.scrollWidth > q.clientWidth) q.style.overflowWrap = 'anywhere';
    // Breaking a wide word adds lines, so the height is measured again from here on.
    if (d && tall()) d.classList.add('one');
    if (d && tall()) d.classList.add('no');
    if (!tall()) return;
    q.style.lineHeight = '1.08'; q.style.letterSpacing = '-.02em';
    while (f > 22 && tall()) { f -= 2; q.style.fontSize = `${f}px`; }
    if (tall()) cutTo(q, f, tall, 'r-question');
  }
  // The end of every fit: whole lines and …, and all of it by a tap or the keyboard.
  function uncut(q) {
    q.style.cssText = ''; q.classList.remove('cut');
    const t = q.querySelector('.qt');
    if (t) { t.style.cssText = ''; pressable(t, false); }
  }
  function cutTo(q, f, tall, act, lines = 0) {
    const t = q.querySelector('.qt');
    if (!t) return;
    q.style.lineHeight = '1.16'; q.classList.add('cut');
    let n = lines || Math.ceil(q.offsetHeight / (f * 1.16));
    for (t.style.webkitLineClamp = n; !lines && n > 1 && tall(); t.style.webkitLineClamp = n) n--;
    pressable(t, !t.closest('a'), act);
  }
  function pressable(el, on, act) {
    for (const [k, v] of [['role', 'button'], ['tabindex', '0'], ['aria-haspopup', 'dialog'], ['data-act', act]]) if (on) el.setAttribute(k, v); else el.removeAttribute(k);
  }
  // Names are never cut: big words with a name in them shrink to 20, then the name breaks.
  function fitNames(po) {
    for (const e of po.querySelectorAll('.ask')) {
      e.style.cssText = '';
      let f = parseFloat(getComputedStyle(e).fontSize);
      while (f > 20 && e.scrollWidth > e.clientWidth) { f -= 2; e.style.fontSize = `${f}px`; }
      if (e.scrollWidth > e.clientWidth) e.style.overflowWrap = 'anywhere';
    }
  }
  // A picked line: 22 at the least, then the words under it down to 20, then whole lines and …. Buttons and the mark stay inside.
  function fitWon(po) {
    const q = po.querySelector('.won'), ask = po.querySelector('.ask'), lst = q.classList.contains('lst');
    if (!q.clientWidth) return;
    uncut(q);
    if (HANGUL.test(q.textContent)) q.style.wordBreak = 'keep-all';
    const pad = parseFloat(getComputedStyle(po).paddingBottom);
    const tall = () => (lst ? q.offsetHeight > 140 : po.lastElementChild.getBoundingClientRect().bottom > po.getBoundingClientRect().bottom - pad + 0.5);
    let f = +q.dataset.size;
    const set = () => { q.style.fontSize = `${f}px`; q.style.lineHeight = f <= 34 ? '1.08' : ''; q.style.letterSpacing = f <= 34 ? '-.02em' : ''; };
    for (set(); f > 22 && (q.scrollWidth > q.clientWidth || tall()); set()) f -= 2;
    if (q.scrollWidth > q.clientWidth) q.style.overflowWrap = 'anywhere';
    if (ask && !lst) for (let a = parseFloat(getComputedStyle(ask).fontSize); a > 20 && tall();) { a -= 2; ask.style.fontSize = `${a}px`; }
    if (tall()) cutTo(q, f, tall, 'r-line', lst ? 5 : 0);
  }
  // Only words that really are cut can be pressed. Measured again whenever the screen is drawn or changes size.
  function markCut(q) {
    const t = q.firstElementChild;
    pressable(q, t.scrollWidth > t.clientWidth || t.scrollHeight > t.clientHeight + 1, 'r-question');
  }
  // Only the lines near the one on screen are measured: there can be a thousand.
  function fitPick() {
    const px = document.getElementById('px');
    if (!px) return;
    const r = find(x.route().id), list = pickable(r), at = Math.max(0, list.indexOf(selected(r))), size = `${px.clientWidth}x${px.clientHeight}`;
    for (let i = Math.max(0, at - 1); i <= Math.min(list.length - 1, at + 1); i++) { const po = px.children[i]; if (po.dataset.fit !== size) { fitWon(po); markCut(po.querySelector('.pq')); po.dataset.fit = size; } }
    document.getElementById('pk-n').textContent = innerWidth < 360 && list.length >= 7 ? `${at + 1}/${list.length}` : `${at + 1} of ${list.length}`;
    const bar = document.getElementById('pk-bar');
    if (bar) bar.style.flex = `0 0 ${((at + 1) / list.length) * 100}%`;
    else [...document.querySelector('.bars').children].forEach((b, i) => { b.className = i === at ? 'on' : i < at ? 'was' : ''; });
  }
  function showPick(smooth) {
    const px = document.getElementById('px');
    if (!px) return;
    const r = find(x.route().id), at = pickable(r).indexOf(selected(r));
    px.scrollTo({ left: at * px.clientWidth, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'instant' });
    fitPick();
  }
  function movePick(by) {
    const r = find(x.route().id), list = pickable(r), to = list[list.indexOf(selected(r)) + by];
    if (to) { rd.sel[r.id] = to.id; showPick(true); }
  }

  // The poster waiting below shows its prompt small, in whole lines, inside the strip that shows.
  // As it comes up, the small words fade out and the big ones fade in.
  function fitPeek(el) {
    const strip = el.clientHeight - el.firstElementChild.offsetHeight - 10; // the last poster is taller, so measure the first
    for (const pk of el.querySelectorAll('.pk')) {
      const po = pk.parentElement, sm = po.firstElementChild, top = sm.offsetTop + sm.offsetHeight;
      const gap = strip < 100 ? 6 : 10, room = strip - top - gap - 6;
      pk.style.cssText = `top:${top + gap}px`;
      if (HANGUL.test(pk.textContent)) pk.style.wordBreak = 'keep-all';
      let f = 44;
      const set = () => { pk.style.fontSize = `${f}px`; };
      for (set(); f > 24 && (pk.scrollWidth > pk.clientWidth || pk.offsetHeight > room); set()) f -= 2;
      if (pk.scrollWidth > pk.clientWidth) pk.style.overflowWrap = 'anywhere';
      if (pk.offsetHeight <= room) continue;
      const lh = room < f * 1.16 ? 0.98 : 1.16, lines = Math.floor(room / (f * lh)); // tighter, the top of the next line shows under the …
      pk.style.lineHeight = lh; pk.style.cssText += lines > 0 ? `;-webkit-line-clamp:${lines};display:-webkit-box` : ';visibility:hidden';
    }
    showPeek(el);
  }
  function showPeek(el) {
    const ramp = (v) => String(Math.round(Math.min(1, Math.max(0, v)) * 100) / 100);
    const step = el.firstElementChild.offsetHeight + 10;
    for (const po of el.querySelectorAll('article')) {
      const t = (po.offsetTop - el.offsetTop - el.scrollTop) / step; // 1 waiting below, 0 in place
      po.style.setProperty('--small', ramp((t - 0.82) / 0.14)); po.style.setProperty('--large', ramp((0.82 - t) / 0.2));
    }
  }
  function fit() {
    for (const po of $app.querySelectorAll('.po')) if (!po.closest('.px')) fitPoster(po);
    for (const q of $app.querySelectorAll('.pq')) if (!q.closest('.px')) markCut(q);
    if (document.getElementById('px')) showPick();
    const el = document.getElementById('deck');
    if (el) fitPeek(el);
    syncNew(); syncLine();
  }

  // The height without the on-screen keyboard.
  const vv = window.visualViewport;
  function measure() {
    const st = document.documentElement.style;
    st.setProperty('--vh', `${vv ? vv.height * vv.scale : innerHeight}px`); st.setProperty('--vt', `${vv && vv.scale === 1 ? vv.offsetTop : 0}px`);
  }
  let frame = 0;
  const onSize = () => { measure(); cancelAnimationFrame(frame); frame = requestAnimationFrame(fit); };
  measure();
  addEventListener('resize', onSize); vv?.addEventListener('resize', onSize); vv?.addEventListener('scroll', measure);
  document.fonts?.load('800 40px "Bricolage Grotesque"').then(fit, () => {});

  // ---------- after each draw ----------
  let poll = 0;
  function drawn(route) {
    const key = route.name + (route.id || ''), arrived = rd.was !== key;
    rd.was = key;
    clearTimeout(poll);
    if (R.isRoundId(route.id)) need(route, arrived);
    if (!route.poster) return;
    if (route.name === 'results' && arrived && !(now() - rd.results.at < 15000)) loadResults();
    if (route.name === 'mine' && arrived && S.user && now() - rd.at > 15000) load();
    fit();
    const el = document.getElementById('deck');
    if (el) { el.scrollTop = rd.deckY; showPeek(el); el.addEventListener('scroll', () => { rd.deckY = el.scrollTop; showPeek(el); }, { passive: true }); }
    const scr = document.getElementById('scr');
    if (scr) {
      scr.scrollTop = rd.y[key] || 0;
      scr.addEventListener('scroll', () => {
        rd.y[key] = scr.scrollTop;
        if (scr.scrollTop + scr.clientHeight < scr.scrollHeight - 600) return;
        if (route.name === 'results' && rd.results.next != null) loadResults(true);
        if (route.name !== 'all') return;
        const r = find(route.id), from = rd.shown[r.id];
        if (from >= rowsOf(r).length) return;
        rd.shown[r.id] = from + CHUNK;
        const had = scr.children.length;
        scr.insertAdjacentHTML('beforeend', chunk(r, from));
        for (const po of [...scr.children].slice(had)) if (po.matches('.po')) fitPoster(po);
      }, { passive: true });
    }
    const px = document.getElementById('px');
    px?.addEventListener('scroll', () => {
      const e = pickable(find(route.id))[Math.round(px.scrollLeft / px.clientWidth)];
      if (e && e.id !== rd.sel[route.id] ) { rd.sel[route.id] = e.id; fitPick(); }
    }, { passive: true });
    const ta = $app.querySelector('textarea');
    ta?.addEventListener('scroll', () => fade(ta), { passive: true });
  }
  // What this screen needs from the server: a contest never seen, lines that just opened, or a look at what changed since.
  function need(route, arrived) {
    const id = route.id, r = find(id), o = rd.one[id];
    if (o?.loading) return;
    const over = r && now() >= r.closes;
    if ((!r && !o) || (r && !o?.error && (!o?.round || (over && r.stage === 'open')) && (over || !route.poster)) || (arrived && o?.round && now() - o.at > 15000)) load1(id, true);
    // Demo: the made-up people answer a moment later.
    if (DEMO && r && ((r.role === 'host' && ['address', 'sent'].includes(r.stage)) || (r.role === 'winner' && r.stage === 'sending'))) poll = setTimeout(() => load1(id, true), 1500);
  }
  // Write yours: the poster itself grows to fill the screen, and the keyboard opens in the same tap.
  function openWriter(id, from) {
    const a = from?.closest('.po')?.getBoundingClientRect();
    x.push(`#/write/${encodeURIComponent(id)}`);
    const full = $app.querySelector('.po.full'), ta = document.getElementById('line');
    if (!full) return;
    ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length);
    if (!a || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const b = full.getBoundingClientRect();
    const px = (n) => `${Math.max(0, n)}px`;
    full.animate([{ clipPath: `inset(${px(a.top - b.top)} ${px(b.right - a.right)} ${px(b.bottom - a.bottom)} ${px(a.left - b.left)} round 24px)` }, { clipPath: 'inset(0px 0px 0px 0px round 0px)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }

  // ---------- loading ----------
  let asked = 0;
  async function load(manual) {
    const who = S.user?.uid, n = ++asked;
    try {
      const r = await api.rounds();
      if (n !== asked || who !== S.user?.uid) return; // a newer answer is on its way
      const el = document.getElementById('deck');
      // Nobody has scrolled yet: only the poster in front of them stays put.
      rd.order = !rd.fresh && !(el?.scrollTop > 0) ? rd.order.slice(0, 1) : rd.order;
      const blank = !rd.fresh && !rd.items.length && !rd.front;
      Object.assign(rd, { at: now(), items: r.rounds || [], fresh: true, error: false });
      if (r.mine) rd.mine = { items: r.mine.items.map(keepReviewed), fresh: true, error: false };
      for (const v of [...rd.items, ...rd.mine.items]) { const o = rd.one[v.id]; if (o?.round) o.round = { ...o.round, ...v }; }
      if (blank) rd.front = T.frontRound(rd.mine.items)?.id || null; // nothing was on screen yet
      keepList();
      if (manual) x.toast('Up to date');
    } catch {
      if (n !== asked || who !== S.user?.uid) return;
      rd.error = rd.mine.error = true;
      if (manual) x.toast('Still offline');
    }
    if (['home', 'round', 'mine'].includes(x.route().name)) x.redraw();
  }
  async function load1(id, again) {
    if (!again && (find(id) || rd.one[id])) return;
    const who = S.user?.uid, was = rd.one[id];
    rd.one[id] = { ...was, loading: true, error: false };
    let next;
    try { next = { round: (await api.round(id)).round, at: now() }; } catch (e) { next = [404, 410].includes(e.status) ? { missing: true } : { ...was, error: true, loading: false }; }
    if (who !== S.user?.uid) { delete rd.one[id]; if (x.route().id === id) x.redraw(); return; } // signed in or out meanwhile: ask again
    const same = was?.round && next.round && JSON.stringify(was.round) === JSON.stringify(next.round);
    if (next.round) upsert(next.round);
    else { rd.one[id] = next; if (next.missing) for (const l of [rd, rd.mine, rd.results]) l.items = l.items.filter((r) => r.id !== id); }
    if (x.route().id !== id) return;
    if (same) need(x.route()); else x.redraw();
  }

  // ---------- picking, sending, receiving ----------
  // One act at a time. The button says so at once; the server decides.
  async function run(id, act, call, failed = 'Couldn’t save. Try again.') {
    if (rd.doing) return null;
    rd.doing = { id, act }; x.redraw();
    let res = null;
    try { res = (await call()).round; upsert(res); } catch (e) {
      if (e.code === 'signin_required') { S.user = null; x.requireSignIn('signin', () => {}); }
      else { x.toast(e.say || failed); if (e.status === 409) load1(id, true); } // done elsewhere meanwhile: show what is true
    }
    rd.doing = null; x.redraw();
    return res;
  }
  function askPick(id) {
    const r = find(id), e = selected(r);
    if (rd.doing || !e) return;
    const who = esc(e.username || 'The writer');
    x.openSheet(`<h2 class="c2${kr(e.text)}">Pick “${esc(e.text)}”?</h2><p class="note" style="margin:6px 0 18px">${r.prize ? `${who} wins ${tie(T.prizeShort(r.prize))}, and you send it from your Pi Wallet.` : `${who} wins.`} This can’t be changed.</p><button class="btn" data-act="p-go" data-id="${esc(id)}" data-e="${esc(e.id)}">Pick it</button><button class="btn ghost" style="margin-top:8px" data-act="close-sheet">Go back</button>`);
  }
  async function pick(id, eid) {
    x.closeSheet();
    const r = await run(id, 'pick', () => api.pickWinner(id, eid), 'Couldn’t save your pick. Try again.');
    if (!r) return;
    const say = () => x.toast(`${T.winnerOf(r)} won. They can see it now.`);
    if (x.route().name === 'all') x.back(say); else say();
  }
  async function wallet(id) {
    if (!pi.canSignIn()) return x.outsideSheet();
    const r = await run(id, 'r-wallet', async () => {
      const no = () => Object.assign(new Error('no_address'), { say: 'Your wallet didn’t share an address. Try again.' });
      const w = await pi.walletAddress(S.config.sandbox, (p) => { S.incomplete = p; }).catch(() => { throw no(); });
      if (!R.validAddress(w.address)) throw no();
      api.setToken(w.accessToken);
      return api.shareWallet(id, w.address);
    });
    if (r) x.toast(`Shared with ${r.host || 'the host'} only`);
  }
  function askGot(id) {
    const r = find(id);
    if (rd.doing) return;
    x.openSheet(`<h2>Confirm you received ${tie(T.prizeShort(r.prize))}?</h2><p class="note" style="margin:6px 0 18px">This can’t be undone.</p><button class="btn" data-act="r-got-go" data-id="${esc(id)}">Yes, I got it</button><button class="btn ghost" style="margin-top:8px" data-act="close-sheet">Go back</button>`);
  }
  async function got(id) {
    x.closeSheet();
    const r = await run(id, 'r-got', () => api.answerReceived(id, 'yes'));
    if (!r) return;
    const say = () => x.toast('Received. Everyone can see it now.', { label: 'Write a review', run: () => x.push(`#/review/${id}`) }, 8000);
    if (x.route().name === 'home') x.push(`#/r/${id}`);
    say();
  }
  function askSent(id) {
    const r = find(id);
    if (rd.doing) return;
    x.openSheet(`<h2>Mark ${tie(T.prizeShort(r.prize))} as sent?</h2><p class="note" style="margin:6px 0 18px">${esc(T.winnerOf(r))} will be asked if it arrived. This can’t be undone.</p><button class="btn" data-act="r-sent-go" data-id="${esc(id)}">Yes, I sent it</button><button class="btn ghost" style="margin-top:8px" data-act="close-sheet">Go back</button>`);
  }
  function copyAddress(id) {
    const a = find(id).wallet;
    if (!a) return;
    const show = () => x.openSheet(`<h2>Wallet address</h2><p class="scrolls" style="margin:8px 0 18px;user-select:all;-webkit-user-select:all">${esc(a)}</p><button class="btn ghost" data-act="close-sheet">Close</button>`);
    if (navigator.clipboard) navigator.clipboard.writeText(a).then(() => x.toast('Address copied'), show); else show();
  }
  async function appeal(id) {
    const r = find(id);
    if (r.asked || r.mine?.asked) return;
    if (await run(id, 'appeal', () => api.appeal(id, r.stage === 'hidden' ? null : r.mine.id))) x.toast('Asked. We’ll take another look.');
  }
  async function skip(id) {
    await api.skip(id);
    delete rd.one[id];
    await load();
    if (x.route().name === 'round' && x.route().id === id) x.redraw(); else x.push(`#/r/${id}`);
  }

  // ---------- writing ----------
  async function submit() {
    const e = rd.entry, r = e && find(e.id);
    if (!r || e.state === 'sending') return;
    const text = lineOf(r);
    if (e.state === 'closed') { navigator.clipboard?.writeText(text).then(() => x.toast('Copied'), () => document.getElementById('line').select()); return; }
    if (!R.validLine(text)) { document.getElementById('line').focus(); return; }
    if (!S.user) return x.requireSignIn('entry', submit);
    if (r.mine?.text === R.cleanLine(text)) return;
    const replace = !!r.mine || e.state === 'replace';
    e.state = 'sending'; syncLine();
    try {
      const res = await api.submitEntry(r.id, text, replace);
      delete rd.lines[r.id]; cache();
      upsert(res.round); rd.skipId = r.id;
      const say = () => x.toast(`Submitted. Sealed until ${tie(T.dayText(r.closes))}. The result will be in Mine.`, { label: 'Mine', run: () => x.push('#/mine') }, 6000);
      if (rd.entry !== e || x.route().name !== 'write') return say();
      x.back(say);
    } catch (err) {
      e.state = { closed: 'closed', already_entered: 'replace' }[err.code] || 'failed';
      if (err.code === 'signin_required') { S.user = null; e.state = null; x.requireSignIn('entry', submit); }
      if (['hidden', 'no_contest'].includes(err.code)) { rd.items = rd.items.filter((o) => o.id !== r.id); rd.one[r.id] = { missing: true }; keepList(); x.redraw(); return; }
      if (rd.entry === e) syncLine();
    }
  }

  // ---------- opening ----------
  function openContest() {
    if (flow.busy()) return;
    const d = draft(), v = R.validateRound(d, now());
    if (v.errors.prompt) { document.getElementById('np-prompt').focus(); return; }
    if (v.errors.closes) return whenSheet();
    x.requireSignIn('open', () => {
      if (!pi.canSignIn()) return x.outsideSheet();
      const sent = { ...d, prompt: R.cleanLine(d.prompt), details: R.cleanLine(d.details) };
      const show = (s) => () => { rd.pay = s; if (x.route().name === 'new') syncNew(); };
      const started = flow.start({ type: 'contest', uid: S.user.uid, data: { amount: R.PRICE_ROUND, memo: `Duesoon contest: ${sent.prompt}`.slice(0, 100), metadata: { type: 'contest', draft: sent } } }, { ...x.onPaid, cancel: show('cancelled'), fail: show('failed') });
      if (started) show('opening')(); else x.redraw();
    });
  }
  // Same calls for a payment finished on a later visit.
  const paid = {
    confirming() { rd.pay = 'confirming'; if (x.route().name === 'new') x.redraw(); },
    queued(p) {
      rd.pay = null;
      if (p.uid !== payer()) return;
      if (x.route().name === 'new') x.redraw(); else x.toast(QUEUED, null, 5000);
    },
    done(r, p) {
      rd.pay = null;
      if (p.uid !== payer()) return;
      if (rd.draft == null) draft();
      if (R.cleanLine(rd.draft.prompt) === r.round.prompt) { rd.draft = null; try { localStorage.removeItem(LS.draft); } catch { /* nothing kept */ } }
      upsert(r.round); rd.first = rd.skipId = r.round.id; rd.front = null; rd.deckY = 0;
      const say = () => x.toast('Your contest is open.', { label: 'Share it', run: () => share(r.round.id) });
      if (['new', 'newdetails'].includes(x.route().name)) x.swap('#/', say); else { if (x.route().name === 'home') x.redraw(); say(); }
    },
  };

  // ---------- sheets ----------
  function details(id) {
    const r = find(id), ta = document.getElementById('line');
    if (!r) return;
    if (ta) ta.focus({ preventScroll: true }); // closing the sheet gives the cursor back
    x.openSheet(`<h2 class="wt${kr(r.prompt)}">${esc(r.prompt)}</h2><p class="note" style="margin:4px 0 12px">Details from ${esc(r.host || 'the host')}</p><p class="scrolls${kr(r.details)}">${esc(r.details)}</p><button class="btn ghost" data-act="close-sheet" style="margin-top:16px">Close</button>`).classList.add('tall');
  }
  function more(id) {
    const r = find(id);
    if (!r) return;
    x.openSheet(`<h2 class="wt${kr(r.prompt)}">${esc(r.prompt)}</h2><button class="btn ghost" style="margin-top:16px" data-act="r-share" data-id="${esc(id)}">Share this contest</button>${r.role === 'host' ? '' : `<button class="btn ghost" style="margin-top:8px" data-act="r-report" data-id="${esc(id)}">Report this contest</button>`}<button class="not" data-act="close-sheet">Close</button>`);
  }
  // On a result: the parts that have no room on the poster.
  function menu(id) {
    const r = find(id), rows = !askOf(r), pickedOther = r.picked?.text && r.role !== 'winner', eid = esc(r.picked?.entryId), g = (act, t, more = '') => `<button class="btn ghost" style="margin-top:8px" data-act="${act}" data-id="${esc(id)}" ${more}>${t}</button>`;
    x.openSheet(`<h2 class="wt${kr(r.prompt)}">${esc(r.prompt)}</h2><div style="height:8px"></div>${rows ? '' : (r.count > 0 ? g('r-all', 'All entries') : '') + g('r-reviews', 'Reviews')}${r.details ? g('r-details', 'Details') : ''}${g('r-share', 'Share this contest')}${pickedOther ? g('r-report', 'Report the picked entry', `data-e="${eid}"`) : ''}${r.role === 'host' ? '' : g('r-report', 'Report this contest')}<button class="not" data-act="close-sheet">Close</button>`).classList.add('tall', 'roll');
  }
  // Words cut with …: all of them.
  const whole = (title, text, cls = '') => x.openSheet(`<h2>${title}</h2><p class="scrolls${cls}" style="margin-top:8px">${esc(text)}</p><button class="btn ghost" data-act="close-sheet" style="margin-top:16px">Close</button>`).classList.add('tall');
  async function share(id) {
    const url = `${location.origin}/${DEMO ? '?demo=1' : ''}#/r/${encodeURIComponent(id)}`, r = find(id);
    x.closeSheet();
    if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title: r?.prompt, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    navigator.clipboard?.writeText(url).then(() => x.toast('Link copied'), () => x.toast(url));
  }
  let why = null;
  function reportSheet(id, eid) {
    x.requireSignIn('report', () => {
      why = null;
      x.openSheet(`<h2>Report this ${eid ? 'entry' : 'contest'}</h2><p class="note" style="margin:4px 0 6px">${eid ? 'The person who wrote it' : 'The host'} won’t see who reported it.</p><div role="radiogroup" aria-label="Reason">${R.REPORT_REASONS.map((k) => `<button class="opt" role="radio" aria-checked="false" data-why="${k}"><i class="rd"></i>${REASONS[k]}</button>`).join('')}</div><button class="btn" style="margin-top:12px" id="rp-go" data-act="r-report-go" data-id="${esc(id)}" ${eid ? `data-e="${esc(eid)}"` : ''} aria-disabled="true">Report and hide</button>`);
    });
  }
  async function sendReport(id, eid) {
    const btn = document.getElementById('rp-go');
    if (!why || !btn || btn.dataset.busy) return;
    btn.dataset.busy = 1; btn.textContent = 'Reporting'; btn.setAttribute('aria-disabled', 'true');
    try {
      await api.report(id, eid || null, why);
      if (eid) {
        const r = find(id), was = r.picked?.entryId === eid;
        if (r.entries) upsert({ ...r, entries: r.entries.map((e) => (e.id === eid ? { id: eid, hidden: true } : e)) });
        x.closeSheet(); x.redraw(); x.toast(was ? 'Reported. We’ll take a look.' : 'Reported. You won’t see it again.');
        return;
      }
      for (const l of [rd, rd.results]) l.items = l.items.filter((r) => r.id !== id);
      rd.results.at = 0; rd.one[id] = { missing: true }; keepList();
      x.closeSheet(); x.redraw(); x.toast('Reported. You won’t see it again.');
    } catch {
      delete btn.dataset.busy; btn.textContent = 'Report and hide'; btn.setAttribute('aria-disabled', 'false');
      x.toast('Couldn’t send the report. Try again.');
    }
  }
  const local = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  function whenSheet() {
    x.openSheet(`<h2>When does it close?</h2><p class="note" style="margin:4px 0 14px">From 1 hour to 30 days ahead, in your time.</p><input id="when" class="in" type="datetime-local" aria-label="Closing time" value="${local(draft().closes)}" min="${local(now() + R.MIN_OPEN)}" max="${local(now() + R.MAX_OPEN)}"><p class="hint" id="when-h" role="status"></p><button class="btn" style="margin-top:14px" data-act="n-when-ok">Done</button>`);
  }
  function whenOk() {
    const ms = new Date(document.getElementById('when').value).getTime();
    if (!T.closesOk(ms, now())) { document.getElementById('when-h').textContent = 'Pick a time from 1 hour to 30 days ahead'; return; }
    draft().closes = ms; keepDraft(); x.closeSheet(); syncNew();
  }

  // ---------- events ----------
  const acts = {
    'r-write': (t) => openWriter(t.dataset.id, t), 'r-submit': submit, 'r-details': (t) => details(t.dataset.id), 'r-more': (t) => more(t.dataset.id),
    'r-share': (t) => share(t.dataset.id), 'r-report': (t) => reportSheet(t.dataset.id, t.dataset.e), 'r-report-go': (t) => sendReport(t.dataset.id, t.dataset.e),
    'r-question': (t) => whole('The whole question', t.textContent, kr(t.textContent)), 'r-line': (t) => whole('The whole line', t.textContent),
    'r-menu': (t) => menu(t.dataset.id), 'r-all': (t) => x.push(`#/r/${t.dataset.id}/all`), 'r-reviews': (t) => x.push(`#/r/${t.dataset.id}/reviews`),
    'p-ask': (t) => askPick(t.dataset.id), 'p-go': (t) => pick(t.dataset.id, t.dataset.e), 'p-next': () => movePick(1),
    'r-wallet': (t) => wallet(t.dataset.id), 'r-copy': (t) => copyAddress(t.dataset.id), 'r-sent': (t) => askSent(t.dataset.id), 'r-got': (t) => askGot(t.dataset.id), 'r-got-go': (t) => got(t.dataset.id),
    'r-sent-go': (t) => { x.closeSheet(); run(t.dataset.id, 'r-sent', () => api.markSent(t.dataset.id)); }, 'r-notyet': (t) => run(t.dataset.id, 'r-notyet', () => api.answerReceived(t.dataset.id, 'no')),
    'r-appeal': (t) => appeal(t.dataset.id), 's-retry': () => loadResults(), 'd-skip': (t) => skip(t.dataset.id),
    'r-retry': () => load(true), 'r-reload': () => { load1(x.route().id, true); x.redraw(); },
    'n-pay': openContest, 'n-when': whenSheet, 'n-when-ok': whenOk,
    'n-details': () => { x.push('#/new/details'); const ta = document.getElementById('np-details'); ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); },
  };
  document.addEventListener('click', (e) => {
    const p = e.target.closest('[data-pick]'), id = x.route().id;
    if (p) {
      rd.sel[id] = p.dataset.pick;
      for (const b of $app.querySelectorAll('[data-pick]')) b.setAttribute('aria-checked', String(b === p));
      document.getElementById('pl-btn').textContent = `Pick “${selected(find(id)).text}”`;
    }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.pq[role=button],.qt[role=button]')) { e.preventDefault(); e.target.click(); return; }
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by && document.getElementById('px') && !x.sheetOpen()) { e.preventDefault(); movePick(by); }
  });
  // Enter means a space here, and an unfinished syllable (Korean, Japanese) is left alone until it is done.
  function typed(ta, max) {
    const clean = T.oneLine(ta.value, max);
    if (clean !== ta.value) { const at = ta.selectionStart; ta.value = clean; ta.setSelectionRange(at, at); }
    return clean;
  }
  function onType(ev) {
    const t = ev.target;
    if (ev.isComposing) { if (t.id === 'line') { rd.lines[rd.entry.id] = t.value; syncLine(); } else if (t.id === 'np-prompt') { draft().prompt = t.value; syncNew(); } return; }
    if (t.id === 'line') {
      rd.lines[rd.entry.id] = typed(t, R.ENTRY_MAX); cache();
      if (rd.entry.state === 'failed') rd.entry.state = null;
      syncLine();
    } else if (t.id === 'np-prompt') { draft().prompt = typed(t, R.PROMPT_MAX); keepDraft(); syncNew(); } else if (t.id === 'np-details') {
      draft().details = typed(t, R.DETAILS_MAX); keepDraft();
      document.getElementById('np-dn').textContent = `${t.value.length}/${R.DETAILS_MAX}`;
    }
  }
  document.addEventListener('input', onType);
  document.addEventListener('compositionend', (e) => onType({ target: e.target }));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || !['line', 'np-prompt'].includes(e.target.id)) return;
    e.preventDefault(); e.target.blur(); // Done on the phone keyboard
  });
  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-color]'), w = e.target.closest('[data-why]');
    if (c) { draft().color = c.dataset.color; keepDraft(); syncNew(); }
    if (w) {
      why = w.dataset.why;
      for (const b of w.parentElement.children) b.setAttribute('aria-checked', String(b === w));
      document.getElementById('rp-go').setAttribute('aria-disabled', 'false');
    }
  });
  // − and +: a tap is one Pi, holding goes on and speeds up.
  let hold = null, held = false;
  const step = (n) => { draft().prize = T.stepPrize(draft().prize, n); keepDraft(); syncNew(); };
  const stop = () => { clearTimeout(hold); hold = null; };
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-step]');
    held = false;
    if (!b || b.disabled || e.button > 0) return;
    let k = 0;
    const run = () => { held = true; k++; step(+b.dataset.step * (k > 60 ? 100 : k > 25 ? 10 : 1)); hold = setTimeout(run, 70); };
    hold = setTimeout(run, 400);
  });
  for (const t of ['pointerup', 'pointercancel', 'blur']) addEventListener(t, stop, true);
  document.addEventListener('contextmenu', (e) => { if (e.target.closest?.('[data-step]')) e.preventDefault(); });
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b && !held) step(+b.dataset.step); held = false; });
  // Coming back after a while: look again.
  document.addEventListener('visibilitychange', () => { if (!document.hidden && now() - rd.at > 60000 && x.route().poster) load(); });

  const pages = { home, results, mine, round: (id) => one(id), all: allPage, write: writePage, new: newPage, newdetails: detailsPage };
  return {
    page: (route) => pages[route.name](route.id), strip, drawn, load, paid, asContest, absent, entered, pending, askRole,
    reviewed(id) { const r = find(id); if (r) upsert({ ...r, reviewed: true }); },
    act(name, t) { acts[name]?.(t); },
    left(name) {
      if (name === 'home' && rd.was && !rd.was.startsWith('home')) { // opened again: the prize I wait for goes first now
        const f = S.user ? T.frontRound(rd.mine.items)?.id || null : null;
        if (f !== rd.front && rd.first == null) { rd.front = f; rd.deckY = 0; }
      }
      if (name !== 'home') rd.first = null;
      if (name !== 'write') rd.entry = null; if (name !== 'new' && ['cancelled', 'failed'].includes(rd.pay)) rd.pay = null;
    },
    signedIn() { rd.one = {}; rd.results.at = 0; load(); if (x.route().id) x.redraw(); },
    signedOut() { rd.items = rd.items.map((r) => ({ ...r, mine: null, role: null, todo: null })); rd.one = {}; rd.lines = {}; rd.first = rd.front = null; rd.mine = { items: [], fresh: false, error: false }; rd.results = { items: [], counts: null, next: null, error: false, busy: false }; try { localStorage.removeItem(LS.mine); } catch { /* nothing kept */ } cache(); keepList(); load(); },
  };
}
