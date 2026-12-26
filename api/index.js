// Vercel entry. All /api/* requests are rewritten here (vercel.json).
import { readFileSync } from 'node:fs';
import { route } from '../public/core/router.js';
import { realPi } from '../lib/pi.js';
import { blobStore } from '../lib/store.js';

const contests = JSON.parse(readFileSync(new URL('../lib/contests.json', import.meta.url), 'utf8')).contests;
let storeP;

export default async function handler(req, res) {
  storeP ||= blobStore();
  const deps = {
    pi: realPi(), store: await storeP, contests, now: () => Date.now(),
    sandbox: process.env.PI_SANDBOX === '1', piReady: !!process.env.PI_API_KEY,
  };
  const url = new URL(req.url, 'http://x');
  const path = url.searchParams.get('path') || url.pathname;
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  const [status, json] = await route(deps, { method: req.method, path, token, body: body || {}, query: Object.fromEntries(url.searchParams) });
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(json);
}
