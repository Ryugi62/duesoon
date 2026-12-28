// HTTP routing on top of handlers. Shared by the Vercel function and tests.
import * as H from './handlers.js';
import * as RH from './round-handlers.js';

const POST = {
  reviews: H.postReview, entries: RH.submitEntry, pick: RH.pickWinner, wallet: RH.shareWallet,
  sent: RH.markSent, received: RH.answerReceived, reports: RH.report, appeals: RH.appeal, moderate: RH.moderate,
};
// Pages everyone sees alike when signed out. The front server may keep them a minute, so many visitors cost one read.
export const sharable = (method, path, token) => method === 'GET' && !token && ['listings', 'past', 'rounds', 'results'].includes(path);

export async function route(deps, { method, path, token, body, query }) {
  try {
    const p = path.replace(/^\/?(api\/)?/, '').replace(/\/$/, '');
    if (method === 'GET' && p === 'config') return [200, { sandbox: deps.sandbox, piReady: deps.piReady }];
    if (method === 'GET' && p === 'listings') return [200, await H.listListings(deps)];
    if (method === 'GET' && p === 'me') return [200, await H.getState(deps, token)];
    if (method === 'PUT' && p === 'me') return [200, await H.putState(deps, token, body)];
    if (method === 'GET' && p === 'reviews') return [200, await H.getReviews(deps, String(query.c || ''), token)];
    if (method === 'GET' && p === 'past') return [200, await H.getPast(deps, token)];
    if (method === 'GET' && p === 'rounds') return [200, await RH.listRounds(deps, token)];
    if (method === 'GET' && p === 'round') return [200, await RH.getRound(deps, token, query.id)];
    if (method === 'GET' && p === 'results') return [200, await RH.listResults(deps, token, query.from)];
    if (method === 'GET' && p === 'mine') return [200, await RH.listMine(deps, token)];
    if (method === 'POST' && Object.hasOwn(POST, p)) return [200, await POST[p](deps, token, body)];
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
