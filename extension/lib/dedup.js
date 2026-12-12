// Dedup helpers: a per-source list of seen item ids, newest last, capped.
export const SEEN_CAP = 600;

export function isSeen(seen, sourceId, id) {
  const list = seen[sourceId];
  return Array.isArray(list) && list.includes(id);
}

// Returns only items whose id has not been seen (also dedups inside the batch).
export function filterNew(seen, sourceId, items) {
  const known = new Set(seen[sourceId] || []);
  const out = [];
  for (const it of items) {
    if (!it || !it.id || known.has(it.id)) continue;
    known.add(it.id);
    out.push(it);
  }
  return out;
}

export function markSeen(seen, sourceId, ids, cap = SEEN_CAP) {
  const list = (seen[sourceId] || []).filter((x) => !ids.includes(x));
  list.push(...ids);
  seen[sourceId] = list.length > cap ? list.slice(list.length - cap) : list;
  return seen;
}

// Small stable string hash (FNV-1a 32 bit) used for website item ids.
export function hashString(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0') + s.length.toString(36);
}
