// Storage layout (chrome.storage.local):
//   settings  – owned by UI     { paused, quiet:{enabled,start,end}, xBackground:{enabled}, xApi:{enabled,bearer}, notifyBaseline }
//   sources   – owned by UI     [ {id,type,name,enabled,intervalMin,addedAt,snoozeUntil,config,rules} ]
//   runtime   – owned by worker { [sourceId]: {lastChecked,lastError,baselined,meta} }
//   stats     – owned by worker { [sourceId]: {fetched,matched,notified,lastMatchAt} }
//   history   – owned by worker [ newest first ]
//   seen      – owned by worker { [sourceId]: [ids] }
//   snapshots – owned by worker { [sourceId]: [texts] }   (website sources)
export const DEFAULT_SETTINGS = {
  paused: false,
  quiet: { enabled: false, start: '23:00', end: '07:00' },
  xBackground: { enabled: false },
  xApi: { enabled: false, bearer: '' },
};

export const DEFAULT_INTERVAL = { x: 10, web: 15, telegram: 5, youtube: 15 };
export const HISTORY_CAP = 1500;

export async function getAll() {
  const d = await chrome.storage.local.get(['settings', 'sources', 'runtime', 'stats', 'history', 'seen', 'snapshots']);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(d.settings || {}), quiet: { ...DEFAULT_SETTINGS.quiet, ...((d.settings || {}).quiet || {}) } },
    sources: d.sources || [],
    runtime: d.runtime || {},
    stats: d.stats || {},
    history: d.history || [],
    seen: d.seen || {},
    snapshots: d.snapshots || {},
  };
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function sourceLabel(s) {
  if (!s) return '?';
  if (s.name) return s.name;
  const c = s.config || {};
  return s.type === 'x' ? '@' + c.handle : s.type === 'telegram' ? 't.me/' + c.channel : s.type === 'youtube' ? (c.name || c.input) : c.url;
}
