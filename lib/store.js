// JSON key-value store. Vercel Blob (private) in production, memory in tests.
export function memoryStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async put(k, v) { m.set(k, structuredClone(v)); },
    async create(k, v) { if (m.has(k)) return false; m.set(k, structuredClone(v)); return true; },
    async entries(prefix) { return [...m.entries()].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v)]); },
    async list(prefix) { return (await this.entries(prefix)).map(([, v]) => v); },
  };
}

// blob is injectable for tests.
export async function blobStore(blob) {
  blob ||= await import('@vercel/blob');
  const seen = new Map(); // pathname -> { tag, value }: only files that changed are read again
  // null only when the file is not there. A failed read throws: taken for "nothing there", the next save would wipe it.
  async function read(pathname) {
    const r = await blob.get(pathname, { access: 'private', useCache: false });
    if (!r || !r.stream) return null;
    return JSON.parse(await new Response(r.stream).text());
  }
  // Every file under the prefix, however many there are.
  async function entries(prefix) {
    const files = [];
    let cursor;
    do {
      const page = await blob.list({ prefix, cursor, limit: 1000 });
      files.push(...page.blobs);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    const out = new Array(files.length);
    let next = 0;
    await Promise.all(Array.from({ length: 24 }, async () => {
      while (next < files.length) {
        const k = next++, f = files[k];
        const tag = `${f.etag || ''}|${+new Date(f.uploadedAt)}|${f.size}`;
        let hit = seen.get(f.pathname);
        if (!hit || hit.tag !== tag) {
          hit = { tag, value: await read(f.pathname) };
          if (hit.value) seen.set(f.pathname, hit);
        }
        out[k] = [f.pathname, structuredClone(hit.value)];
      }
    }));
    return out;
  }
  const write = (k, v, allowOverwrite) => blob.put(k, JSON.stringify(v), { access: 'private', addRandomSuffix: false, allowOverwrite, contentType: 'application/json' });
  return {
    get: read,
    async put(k, v) { await write(k, v, true); },
    // Only when nothing is there yet. false = something is, and it stays.
    async create(k, v) {
      try { await write(k, v, false); return true; } catch (e) {
        if (await read(k) !== null) return false;
        throw e;
      }
    },
    entries,
    async list(prefix) { return (await entries(prefix)).map(([, v]) => v); },
  };
}
