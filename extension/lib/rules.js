// Picky Notifier rule engine. Pure functions, no chrome.* calls, so it runs in the
// service worker, the options page ("test rules") and Node unit tests.

export const DEFAULT_RULES = Object.freeze({
  include: [],            // keywords / phrases
  includeMode: 'any',     // 'any' | 'all'
  exclude: [],
  regex: '',
  caseSensitive: false,
  wholeWords: false,
  contract: 'off',        // 'off' | 'any' | 'sol' | 'evm'
  requireCashtag: false,
  cashtags: [],           // only these cashtags (without $), empty = any
  requireLink: false,
  requireMedia: false,
  // X
  allowReplies: true,
  allowReposts: true,
  minLikes: 0,
  minViews: 0,
  // YouTube
  skipShorts: false,
  minDurationSec: 0,
});

export function normalizeRules(r = {}) {
  const out = { ...DEFAULT_RULES, ...(r || {}) };
  out.include = toList(out.include);
  out.exclude = toList(out.exclude);
  out.cashtags = toList(out.cashtags).map((t) => t.replace(/^\$/, '').toUpperCase());
  for (const k of ['minLikes', 'minViews', 'minDurationSec']) out[k] = Math.max(0, Number(out[k]) || 0);
  if (!['any', 'all'].includes(out.includeMode)) out.includeMode = 'any';
  if (!['off', 'any', 'sol', 'evm'].includes(out.contract)) out.contract = 'off';
  return out;
}

export function toList(v) {
  if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
  if (typeof v === 'string') return v.split(/[\n,]+/).map((s) => s.trim()).filter(Boolean);
  return [];
}

const EVM_RE = /(?<![0-9a-zA-Z])0x[a-fA-F0-9]{40}(?![0-9a-zA-Z])/g;
const SOL_RE = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/g;
const CASHTAG_RE = /(?<![\w$])\$([A-Za-z][A-Za-z0-9_]{0,14})(?![\w])/g;

export function findEvmAddresses(text = '') {
  return uniq(text.match(EVM_RE) || []);
}

// Base58 strings of 32-44 chars. To avoid matching ordinary long words we require
// a mix of digits, upper and lower case, which virtually every real Solana mint has.
export function findSolanaAddresses(text = '') {
  return uniq((text.match(SOL_RE) || []).filter((s) => /\d/.test(s) && /[A-Z]/.test(s) && /[a-z]/.test(s)));
}

export function findCashtags(text = '') {
  const out = [];
  for (const m of text.matchAll(CASHTAG_RE)) out.push(m[1].toUpperCase());
  return uniq(out);
}

function uniq(a) { return [...new Set(a)]; }

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export function containsKeyword(text, kw, { caseSensitive = false, wholeWords = false } = {}) {
  if (!kw) return false;
  if (wholeWords) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(kw)}(?![\\p{L}\\p{N}_])`, caseSensitive ? 'u' : 'iu');
    return re.test(text);
  }
  return caseSensitive ? text.includes(kw) : text.toLowerCase().includes(kw.toLowerCase());
}

export function itemText(item) {
  return [item.title, item.text].filter(Boolean).join('\n');
}

/**
 * Evaluate rules against an item.
 * item: { title, text, hasLink, hasMedia, isReply, isRepost, likes, views, isShort, durationSec }
 * returns { matched: boolean, reason: string, found: { cashtags, sol, evm } }
 */
export function evaluate(rawRules, item, type = '') {
  const r = normalizeRules(rawRules);
  const text = itemText(item);
  const found = { cashtags: findCashtags(text), sol: findSolanaAddresses(text), evm: findEvmAddresses(text) };
  const drop = (reason) => ({ matched: false, reason, found });
  const why = [];

  if (type === 'x' || type === '') {
    if (!r.allowReplies && item.isReply) return drop('reply (replies are off)');
    if (!r.allowReposts && item.isRepost) return drop('repost (reposts are off)');
    if (r.minLikes > 0) {
      if (typeof item.likes !== 'number') return drop('likes not readable');
      if (item.likes < r.minLikes) return drop(`likes ${item.likes} < ${r.minLikes}`);
    }
    if (r.minViews > 0) {
      if (typeof item.views !== 'number') return drop('views not readable');
      if (item.views < r.minViews) return drop(`views ${item.views} < ${r.minViews}`);
    }
  }
  if (type === 'youtube' || type === '') {
    if (r.skipShorts && item.isShort) return drop('YouTube Short');
    if (r.minDurationSec > 0 && !item.isShort) {
      if (typeof item.durationSec === 'number' && item.durationSec < r.minDurationSec)
        return drop(`video ${item.durationSec}s < ${r.minDurationSec}s`);
    }
    if (r.minDurationSec > 0 && item.isShort) return drop('YouTube Short (below min length)');
  }
  if (r.requireLink && !item.hasLink) return drop('no link');
  if (r.requireMedia && !item.hasMedia) return drop('no media');

  const opts = { caseSensitive: r.caseSensitive, wholeWords: r.wholeWords };
  const ex = r.exclude.find((k) => containsKeyword(text, k, opts));
  if (ex) return drop(`excluded word "${ex}"`);

  if (r.include.length) {
    const hits = r.include.filter((k) => containsKeyword(text, k, opts));
    if (r.includeMode === 'all' && hits.length !== r.include.length) {
      const missing = r.include.filter((k) => !hits.includes(k));
      return drop(`missing keyword "${missing[0]}"`);
    }
    if (r.includeMode === 'any' && !hits.length) return drop('no include keyword');
    why.push(`keyword ${hits.map((h) => `"${h}"`).join(', ')}`);
  }

  if (r.regex) {
    let re;
    try { re = new RegExp(r.regex, r.caseSensitive ? 'u' : 'iu'); } catch (e) { return drop('invalid regex'); }
    if (!re.test(text)) return drop('regex did not match');
    why.push('regex');
  }

  if (r.contract !== 'off') {
    const sol = found.sol.length > 0, evm = found.evm.length > 0;
    const ok = r.contract === 'any' ? sol || evm : r.contract === 'sol' ? sol : evm;
    if (!ok) return drop(r.contract === 'any' ? 'no contract address' : `no ${r.contract.toUpperCase()} contract address`);
    why.push(`CA ${sol ? 'SOL' : ''}${sol && evm ? '+' : ''}${evm ? 'EVM' : ''}`);
  }

  if (r.cashtags.length) {
    const hit = found.cashtags.filter((t) => r.cashtags.includes(t));
    if (!hit.length) return drop(found.cashtags.length ? `cashtag not in list (${found.cashtags.slice(0, 3).map((t) => '$' + t).join(' ')})` : 'no listed cashtag');
    why.push(hit.map((t) => '$' + t).join(' '));
  } else if (r.requireCashtag) {
    if (!found.cashtags.length) return drop('no cashtag');
    why.push(found.cashtags.slice(0, 3).map((t) => '$' + t).join(' '));
  }

  return { matched: true, reason: why.length ? why.join(' · ') : 'all items (no filters)', found };
}

// "HH:MM" quiet hours window; handles windows that cross midnight.
export function inQuietHours(quiet, date = new Date()) {
  if (!quiet || !quiet.enabled) return false;
  const toMin = (s) => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const start = toMin(quiet.start), end = toMin(quiet.end);
  const now = date.getHours() * 60 + date.getMinutes();
  if (start === end) return false;
  return start < end ? now >= start && now < end : now >= start || now < end;
}
