// JSON key-value store. Vercel Blob (private) in production, memory in tests.
export function memoryStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async put(k, v) { m.set(k, structuredClone(v)); },
    async list(prefix) { return [...m.entries()].filter(([k]) => k.startsWith(prefix)).map(([, v]) => structuredClone(v)); },
  };
}

export async function blobStore() {
  const blob = await import('@vercel/blob');
  async function read(pathname) {
    const r = await blob.get(pathname, { access: 'private', useCache: false }).catch(() => null);
    if (!r || !r.stream) return null;
    return JSON.parse(await new Response(r.stream).text());
  }
  return {
    get: read,
    async put(k, v) {
      await blob.put(k, JSON.stringify(v), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
    },
    async list(prefix) {
      const out = [];
      let cursor;
      do {
        const page = await blob.list({ prefix, cursor, limit: 1000 });
        out.push(...page.blobs.map((b) => b.pathname));
        cursor = page.hasMore ? page.cursor : undefined;
      } while (cursor);
      return Promise.all(out.slice(0, 300).map(read));
    },
  };
}
