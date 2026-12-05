// Deleting many records at once. Instead of one request per record, the paths go in a single update of the database's
// top level with each path set to null: one request, and each group of paths is removed together or not at all. The
// database rules still check every path on its own, exactly as for a single delete.

const refused = e => /HTTP 40[13]\b/.test(e && e.message);

/** Deletes every path (like 'log/abc' or '/resets/x'), up to size per request. q: a database caller (lib/pickem.mjs
 *  database() or lib/admin.mjs adminDb()). If the rules refuse a group (older rules that don't know one of the paths
 *  yet), its paths are deleted one at a time, so the others still go. Returns how many were deleted. */
export async function removeAll(q, paths, size = 200) {
  const list = [...new Set(paths.map(p => String(p).replace(/^\/+/, '')).filter(Boolean))];
  let n = 0;
  for (let i = 0; i < list.length; i += size) {
    const part = list.slice(i, i + size);
    try {
      await q('PATCH', '/', Object.fromEntries(part.map(p => [p, null])));
      n += part.length;
    } catch (e) {
      if (!refused(e)) throw e;
      for (const p of part) { try { await q('DELETE', '/' + p); n++; } catch (e2) { /* refused: left for later */ } }
    }
  }
  return n;
}
