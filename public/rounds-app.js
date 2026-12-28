// Poster screens: contests opened and entered inside the app. State lives in S.rd, rules in core/rounds.js, words in core/round-text.js.
import * as R from './core/rounds.js';
import * as T from './core/round-text.js';

const LS = { rounds: 'duesoon-rounds', draft: 'duesoon-round-draft', lines: 'duesoon-lines' };
const COLOR_NAMES = ['Coral', 'Sky', 'Lime', 'Pink', 'Green', 'Bone'];
const REASONS = { hate: 'Hateful or threatening', sexual: 'Sexual content', private: 'Someone’s private info', spam: 'Spam or an ad', other: 'Something else' };
const QUEUED = 'We got your payment. Your contest will appear within 10 minutes.';
const HANGUL = /[\uac00-\ud7a3]/;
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
  const upsert = (r) => { rd.items = [...rd.items.filter((o) => o.id !== r.id), r]; if (rd.one[r.id]) rd.one[r.id] = { round: r }; keepList(); };
  const keepList = () => write(LS.rounds, { at: rd.at, items: rd.items });
  const find = (id) => rd.items.find((r) => r.id === id) || rd.one[id]?.round || null;
  const deck = () => { const list = T.homeOrder(rd.items, now(), { keep: rd.order, first: rd.first }); rd.order = list.map((r) => r.id); return list; };
  const draft = () => (rd.draft ||= T.reviveDraft(read(LS.draft, null), now(), T.homeOrder(rd.items, now())));
  const keepDraft = () => write(LS.draft, rd.draft);
  const cache = () => write(LS.lines, rd.lines);
  const paidEarlier = () => !!flow.waiting('contest', payer());

  // ---------- parts ----------
  const strip = DEMO ? '<p class="demo">Demo wallet and sample contests. No real Pi.</p>' : '';
  const x44 = (act, label, ic, extra = '') => `<button class="ic44" data-act="${act}" aria-label="${label}" ${extra}>${icon(ic)}</button>`;
  const tabs = (n) => `<header class="top bare">${logo()}<nav class="two" aria-label="Contests"><a href="#/" ${n ? '' : 'aria-current="page"'}>Open now</a><a href="#/results" ${n ? 'aria-current="page"' : ''}>Results</a></nav><div class="sp"></div>${account()}</header>`;
  const foot = (open = true) => `<footer class="hfoot"><a href="#/elsewhere">Contests elsewhere</a><a href="#/mine">Mine</a>${open ? '<a class="ac" href="#/new">Open one</a>' : ''}</footer>`;
  const dashed = (title, text, btn) => `<section class="po dash"><div class="sp"></div><h1 class="q" data-size="58">${title}</h1>${text ? `<p class="sub">${text}</p>` : ''}<div class="sp"></div>${btn}</section>`;
  const inv = (act, t) => `<button class="btn inv" data-act="${act}">${t}</button>`;
  function poster(r, stacked = false) {
    const left = T.leftOf(r, now()), over = now() >= r.closes, host = r.role === 'host', id = esc(r.id);
    const who = host ? 'You’re the host' : `by ${esc(r.host || 'a Pi account')}`;
    return `<article class="po" style="background:${esc(r.color)}" data-round="${id}">
<div class="sm"><span class="${left.hot ? 'soon' : ''}">${esc(left.text)}</span>${x44('r-more', 'More about this contest', 'dots', `data-id="${id}"`)}</div>
<h2 class="q" data-size="${T.promptSize(r.prompt)}">${esc(r.prompt)}</h2>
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
    const list = deck();
    const offline = rd.error && list.length ? `<div class="ban" role="status"><span>Offline. Showing contests from ${x.ago(rd.at)}.</span><button class="lnk" data-act="r-retry">Retry</button></div>` : '';
    const own = '<a class="po own" href="#/new">Open your own for 1 Pi</a>';
    let body, one = false;
    if (list.length === 1) { one = true; body = `<div class="solo">${poster(list[0])}${own}</div>`; }
    else if (list.length) body = `<div class="deck" id="deck">${list.map((r) => poster(r, true)).join('')}</div>`;
    else if (rd.error) body = `<div class="solo">${dashed('Couldn’t load contests', '', inv('r-retry', 'Retry'))}</div>`;
    else if (!rd.fresh) body = '<div class="solo"><section class="po wait" role="status"><div class="sm"><span>Loading contests…</span></div></section></div>';
    else body = `<div class="solo">${dashed('No contests open right now', '', '<a class="btn inv" href="#/new">Open the first one for 1 Pi</a>')}</div>`;
    return strip + tabs(0) + offline + body + foot(!one);
  }
  // Pieces of the next step (picking, prize, Mine, Results).
  const soon = (n) => strip + (n ? tabs(1) : `<header class="top bare">${x44('back', 'Back', 'bk')}<b>Mine</b></header>`) + `<div class="solo">${dashed('Not built yet', 'This part comes in the next step.', '<a class="btn inv" href="#/">See what’s open</a>')}</div>` + foot();

  function one(id) {
    const r = find(id), o = rd.one[id];
    const top = `${strip}<header class="top bare">${x44('back', 'Back', 'bk')}<div class="sp"></div>${account()}</header>`;
    if (r) return top + `<div class="solo last">${poster(r)}</div>`;
    if (o?.missing) return top + `<div class="solo last">${dashed('This contest isn’t listed anymore', 'It was removed, or the link is wrong.', '<a class="btn inv" href="#/">See what’s open</a>')}</div>`;
    if (o?.error) return top + `<div class="solo last">${dashed('Couldn’t load this contest', '', inv('r-reload', 'Retry'))}</div>`;
    return top + '<div class="solo last"><section class="po wait" role="status"><div class="sm"><span>Loading contest…</span></div></section></div>';
  }

  function newPage() {
    const d = draft(), top = `${strip}<header class="top bare">${x44('back', 'Close', 'x')}<div class="sp"></div><span class="note">Your contest</span></header>`;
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
    return `${strip}<header class="top bare">${x44('back', 'Back', 'bk')}<b>Details</b><div class="sp"></div><button class="tx done" data-act="back">Done</button></header>
<div class="solo last"><section class="po" style="background:${d.color}"><h2 class="dq">${esc(d.prompt || 'Your contest')}</h2><div class="wf grow"><textarea id="np-details" class="body" maxlength="${R.DETAILS_MAX}" aria-label="Details">${esc(d.details)}</textarea></div><div class="sm"><span>Everyone can read this</span><span id="np-dn">${d.details.length}/${R.DETAILS_MAX}</span></div></section></div>`;
  }

  function writePage(id) {
    const r = find(id);
    if (!r || r.role === 'host') return one(id);
    if (rd.entry?.id !== id) rd.entry = { id, state: now() >= r.closes ? 'closed' : null };
    const text = lineOf(r);
    return `<section class="po full" style="background:${esc(r.color)}">${strip}
<div class="sm">${x44('back', 'Close', 'x')}<span>${esc(T.leftOf(r, now()).text)} · ${T.prizeShort(r.prize)}</span></div>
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
  // Prompt on a poster: 36 → details on one line → 28 → details become a word next to the host.
  function fitPoster(po) {
    const q = po.querySelector('.q'), d = po.querySelector('.pdt');
    if (!q || q.tagName === 'TEXTAREA') return;
    q.style.cssText = ''; d?.classList.remove('one', 'no');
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
      const lines = Math.floor(room / (f * 0.98));
      if (pk.offsetHeight > room) pk.style.cssText += lines > 0 ? `;-webkit-line-clamp:${lines};display:-webkit-box` : ';visibility:hidden';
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
    for (const po of $app.querySelectorAll('.po')) fitPoster(po);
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
  function drawn(route) {
    if (!route.poster) return;
    if (route.name === 'write' && !document.getElementById('line')) load1(route.id);
    if (route.name === 'round') load1(route.id);
    fit();
    const el = document.getElementById('deck');
    if (el) { el.scrollTop = rd.deckY; showPeek(el); el.addEventListener('scroll', () => { rd.deckY = el.scrollTop; showPeek(el); }, { passive: true }); }
    const ta = $app.querySelector('textarea');
    ta?.addEventListener('scroll', () => fade(ta), { passive: true });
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
      Object.assign(rd, { at: now(), items: r.rounds || [], fresh: true, error: false });
      keepList();
      if (manual) x.toast('Up to date');
    } catch {
      if (n !== asked || who !== S.user?.uid) return;
      rd.error = true;
      if (manual) x.toast('Still offline');
    }
    if (['home', 'round'].includes(x.route().name)) x.redraw();
  }
  async function load1(id, again) {
    if (find(id) || (rd.one[id] && !again)) return;
    const who = S.user?.uid;
    rd.one[id] = {};
    let next;
    try { next = { round: (await api.round(id)).round }; } catch (e) { next = [404, 410].includes(e.status) ? { missing: true } : { error: true }; }
    if (who !== S.user?.uid) { delete rd.one[id]; next = null; }
    if (next) rd.one[id] = next;
    if (x.route().id === id) x.redraw();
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
      upsert(res.round);
      const say = () => x.toast(`Submitted. Sealed until ${T.dayText(r.closes)}`);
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
      upsert(r.round); rd.first = r.round.id; rd.deckY = 0;
      const say = () => x.toast('Your contest is open.', { label: 'Share it', run: () => share(r.round.id) });
      if (['new', 'newdetails'].includes(x.route().name)) x.swap('#/', say); else { if (x.route().name === 'home') x.redraw(); say(); }
    },
  };

  // ---------- sheets ----------
  function details(id) {
    const r = find(id), ta = document.getElementById('line');
    if (!r) return;
    if (ta) ta.focus({ preventScroll: true }); // closing the sheet gives the cursor back
    x.openSheet(`<h2 class="c2">${esc(r.prompt)}</h2><p class="note" style="margin:4px 0 12px">Details from ${esc(r.host || 'the host')}</p><p class="scrolls">${esc(r.details)}</p><button class="btn ghost" data-act="close-sheet" style="margin-top:16px">Close</button>`).classList.add('tall');
  }
  function more(id) {
    const r = find(id);
    if (!r) return;
    x.openSheet(`<h2 class="c2">${esc(r.prompt)}</h2><button class="btn ghost" style="margin-top:16px" data-act="r-share" data-id="${esc(id)}">Share this contest</button>${r.role === 'host' ? '' : `<button class="btn ghost" style="margin-top:8px" data-act="r-report" data-id="${esc(id)}">Report this contest</button>`}<button class="not" data-act="close-sheet">Close</button>`);
  }
  async function share(id) {
    const url = `${location.origin}/${DEMO ? '?demo=1' : ''}#/r/${encodeURIComponent(id)}`, r = find(id);
    x.closeSheet();
    if (navigator.share && matchMedia('(pointer:coarse)').matches) { try { await navigator.share({ title: r?.prompt, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    navigator.clipboard?.writeText(url).then(() => x.toast('Link copied'), () => x.toast(url));
  }
  let why = null;
  function reportSheet(id) {
    x.requireSignIn('report', () => {
      why = null;
      x.openSheet(`<h2>Report this contest</h2><p class="note" style="margin:4px 0 6px">The host won’t see who reported it.</p><div role="radiogroup" aria-label="Reason">${R.REPORT_REASONS.map((k) => `<button class="opt" role="radio" aria-checked="false" data-why="${k}"><i class="rd"></i>${REASONS[k]}</button>`).join('')}</div><button class="btn" style="margin-top:12px" id="rp-go" data-act="r-report-go" data-id="${esc(id)}" aria-disabled="true">Report and hide</button>`);
    });
  }
  async function sendReport(id) {
    const btn = document.getElementById('rp-go');
    if (!why || !btn || btn.dataset.busy) return;
    btn.dataset.busy = 1; btn.textContent = 'Reporting'; btn.setAttribute('aria-disabled', 'true');
    try {
      await api.report(id, null, why);
      rd.items = rd.items.filter((r) => r.id !== id); rd.one[id] = { missing: true }; keepList();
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
    'r-share': (t) => share(t.dataset.id), 'r-report': (t) => reportSheet(t.dataset.id), 'r-report-go': (t) => sendReport(t.dataset.id),
    'r-retry': () => load(true), 'r-reload': () => { load1(x.route().id, true); x.redraw(); },
    'n-pay': openContest, 'n-when': whenSheet, 'n-when-ok': whenOk,
    'n-details': () => { x.push('#/new/details'); const ta = document.getElementById('np-details'); ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); },
  };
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

  const pages = { home, results: () => soon(1), mine: () => soon(0), round: one, write: writePage, new: newPage, newdetails: detailsPage };
  return {
    page: (route) => pages[route.name](route.id), drawn, load, paid,
    act(name, t) { acts[name]?.(t); },
    left(name) { if (name !== 'write') rd.entry = null; if (name !== 'new' && ['cancelled', 'failed'].includes(rd.pay)) rd.pay = null; },
    signedIn() { rd.one = {}; load(); },
    signedOut() { rd.items = rd.items.map((r) => ({ ...r, mine: null, role: null, todo: null })); rd.one = {}; rd.lines = {}; rd.first = null; cache(); keepList(); load(); },
  };
}
