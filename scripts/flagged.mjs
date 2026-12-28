// Reported or asked about and not looked at yet. Run: BLOB_READ_WRITE_TOKEN=... node scripts/flagged.mjs
import { flagged } from '../public/core/round-handlers.js';
import { blobStore } from '../lib/store.js';
const list = await flagged({ store: await blobStore() });
console.log(list.length ? list : 'Nothing to look at');
