// One payment at a time, and money that moved is never reported as "nothing was charged".
// Pure apart from injected deps: { create, approve, complete, box: {read, write}, wait, now }.
const RETRY = [2, 5, 15, 30, 60, 120, 120, 240].map((s) => s * 1000); // about 10 minutes
export const MAX_AGE = 7 * 86400000;

export function createPayments({ create, approve, complete, box, wait, now }) {
  let open = null; // the attempt the wallet or the server is working on
  const settling = new Set();
  const release = (a) => { if (open === a) open = null; };
  const drop = (id) => box.write(box.read().filter((x) => x.id !== id));

  // The Pi is sent. Keep telling the server until it has it (complete is safe to repeat).
  async function settle(p, on) {
    if (settling.has(p.id)) return;
    settling.add(p.id);
    for (let k = 0; ; k++) {
      const r = await complete(p.id, p.txid).catch(() => null);
      if (r && !r.queued) { drop(p.id); settling.delete(p.id); on.done(r, p); return; }
      if (k === 0) on.queued(p);
      if (k >= RETRY.length) break;
      await wait(RETRY[k]);
    }
    settling.delete(p.id); // still in the box: resume() tries again on the next visit
  }

  async function approveSafely(id, giveUp) {
    for (let k = 0; ; k++) {
      try { return await approve(id); } catch (e) {
        if (k >= 2 || (e.status >= 400 && e.status < 500)) return giveUp(e);
        await wait(700);
      }
    }
  }

  const waiting = (type, uid) => box.read().find((x) => x.type === type && x.uid === uid && now() - x.at <= MAX_AGE) || null;
  const pending = (type, uid) => !!waiting(type, uid);

  // Returns false when nothing was started.
  function start({ type, uid, data }, on) {
    if (open || (type === 'reminders' && pending(type, uid))) return false;
    const me = {};
    open = me;
    let over = false, paid = false;
    const end = (tell) => { if (over || paid) return; over = true; release(me); tell(); };
    const moneySent = (id, txid) => {
      if (paid) return;
      paid = true;
      if (!open) open = me;
      const p = { id, txid, type, uid, at: now() };
      box.write([...box.read().filter((x) => x.id !== id), p]);
      on.confirming(p);
      settle(p, {
        done: (r) => { release(me); on.done(r, p); },
        queued: () => { release(me); on.queued(p); },
      });
    };
    create(data, {
      onReadyForServerApproval: (id) => { approveSafely(id, () => end(on.fail)); },
      onReadyForServerCompletion: moneySent,
      onCancel: () => end(on.cancel),
      onError: (_e, payment) => (payment?.transaction?.txid ? moneySent(payment.identifier, payment.transaction.txid) : end(on.fail)),
    }).catch(() => end(on.fail));
    return true;
  }

  function resume(uid, on) {
    const fresh = box.read().filter((x) => now() - x.at <= MAX_AGE);
    box.write(fresh);
    for (const p of fresh) if (p.uid === uid) settle(p, on);
  }

  return { start, resume, pending, waiting, busy: () => !!open };
}
