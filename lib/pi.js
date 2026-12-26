// Pi Platform API adapter. https://github.com/pi-apps/pi-platform-docs
const BASE = 'https://api.minepi.com/v2';
const cache = new Map(); // token -> { user, until }

export function realPi(apiKey = process.env.PI_API_KEY) {
  async function call(path, init = {}) {
    if (!apiKey) throw Object.assign(new Error('pi_not_configured'), { status: 503, code: 'pi_not_configured' });
    const r = await fetch(BASE + path, { ...init, headers: { Authorization: `Key ${apiKey}`, 'Content-Type': 'application/json', ...(init.headers || {}) } });
    if (!r.ok) throw Object.assign(new Error(`pi ${r.status}`), { status: 502, code: 'pi_error' });
    return r.json();
  }
  return {
    async me(token) {
      const hit = cache.get(token);
      if (hit && hit.until > Date.now()) return hit.user;
      const r = await fetch(BASE + '/me', { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) return null;
      const user = await r.json();
      cache.set(token, { user, until: Date.now() + 5 * 60000 });
      return user;
    },
    getPayment: (id) => call(`/payments/${encodeURIComponent(id)}`),
    approve: (id) => call(`/payments/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
    complete: (id, txid) => call(`/payments/${encodeURIComponent(id)}/complete`, { method: 'POST', body: JSON.stringify({ txid }) }),
  };
}
