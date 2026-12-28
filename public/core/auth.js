// Who is asking. Shared by every use case.
export class HttpError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}
export async function me(deps, token) {
  if (!token) throw new HttpError(401, 'signin_required');
  const u = await deps.pi.me(token).catch(() => null);
  if (!u || !u.uid) throw new HttpError(401, 'signin_required');
  return u;
}
// For pages anyone can read: null when signed out or when Pi does not answer.
export const maybeMe = async (deps, token) => (token ? (await deps.pi.me(token).catch(() => null))?.uid || null : null);
