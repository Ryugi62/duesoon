// HTTP routing on top of handlers. Shared by the Vercel function and tests.
import * as H from './handlers.js';

export async function route(deps, { method, path, token, body, query }) {
  try {
    const p = path.replace(/^\/?(api\/)?/, '').replace(/\/$/, '');
    if (method === 'GET' && p === 'config') return [200, { sandbox: deps.sandbox, piReady: deps.piReady }];
    if (method === 'GET' && p === 'listings') return [200, await H.listListings(deps)];
    if (method === 'GET' && p === 'me') return [200, await H.getState(deps, token)];
    if (method === 'PUT' && p === 'me') return [200, await H.putState(deps, token, body)];
    if (method === 'GET' && p === 'reviews') return [200, await H.getReviews(deps, String(query.c || ''), token)];
    if (method === 'GET' && p === 'past') return [200, await H.getPast(deps, token)];
    if (method === 'POST' && p === 'reviews') return [200, await H.postReview(deps, token, body)];
    if (method === 'POST' && p === 'payments/approve') return [200, await H.approvePayment(deps, token, body?.paymentId)];
    if (method === 'POST' && p === 'payments/complete') {
      const r = await H.completePayment(deps, token, body?.paymentId, body?.txid);
      return [r.queued ? 202 : 200, r];
    }
    return [404, { error: 'not_found' }];
  } catch (e) {
    return [e.status || 500, { error: e.code || 'server_error' }];
  }
}
