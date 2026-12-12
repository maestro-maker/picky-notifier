// Picky Notifier – MV3 service worker.
import { evaluate, inQuietHours } from './lib/rules.js';
import { filterNew, markSeen } from './lib/dedup.js';
import {
  resolveChannelFromHtml, parseYouTubeInput, parseLengthSeconds, extractYtInitialData, extractChannels,
  parseXApiTweets, diffBlocks,
} from './lib/parsers.js';
import { getAll, HISTORY_CAP, sourceLabel, DEFAULT_INTERVAL } from './lib/store.js';

const TICK = 'pn-tick';
const UA_FETCH = { credentials: 'omit', cache: 'no-store' };

/* ---------- lifecycle ---------- */
chrome.runtime.onInstalled.addListener(async (d) => {
  await ensureAlarm();
  if (d.reason === 'install') chrome.runtime.openOptionsPage();
});
chrome.runtime.onStartup.addListener(ensureAlarm);
async function ensureAlarm() {
  const a = await chrome.alarms.get(TICK);
  if (!a) await chrome.alarms.create(TICK, { periodInMinutes: 1, delayInMinutes: 0.1 });
}
ensureAlarm();

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === TICK) serial(() => runDue()).catch((e) => console.warn('tick', e));
  else if (a.name.startsWith('pn-close-')) closeTab(Number(a.name.slice(9)));
});

/* ---------- serial queue so state writes never interleave ---------- */
let chain = Promise.resolve();
function serial(fn) {
  const p = chain.then(fn, fn);
  chain = p.catch(() => {});
  return p;
}

/* ---------- scheduling ---------- */
async function runDue(force = false, onlyId = null) {
  const st = await getAll();
  if (st.settings.paused && !force) return { skipped: 'paused' };
  const now = Date.now();
  const results = [];
  for (const s of st.sources) {
    if (onlyId && s.id !== onlyId) continue;
    if (!s.enabled && !onlyId) continue;
    const rt = st.runtime[s.id] || {};
    const interval = Math.max(1, Number(s.intervalMin) || DEFAULT_INTERVAL[s.type] || 10) * 60000;
    if (!force && rt.lastChecked && now - rt.lastChecked < interval - 5000) continue;
    if (s.type === 'x' && !(st.settings.xApi.enabled && st.settings.xApi.bearer)) {
      // X without API: background tab scan (if enabled); items arrive via the content script.
      if (st.settings.xBackground.enabled || force) {
        if (!pendingXScan || force) { await scanXInTab(s, st); results.push({ id: s.id, scanning: true }); }
      }
      continue;
    }
    results.push(await checkSource(s, st));
  }
  return { results };
}

async function checkSource(s, st) {
  const rt = (st.runtime[s.id] = st.runtime[s.id] || {});
  rt.lastChecked = Date.now();
  let summary;
  try {
    let items = [];
    let baselineAll = !rt.baselined;
    if (s.type === 'telegram') items = await fetchTelegram(s);
    else if (s.type === 'youtube') items = await fetchYouTube(s, rt, st);
    else if (s.type === 'web') ({ items, baselineAll } = await fetchWeb(s, st));
    else if (s.type === 'x') items = await fetchXApi(s, rt, st);
    summary = await processItems(s, items, st, { baselineAll });
    rt.baselined = true;
    rt.lastError = '';
    rt.lastOk = Date.now();
  } catch (e) {
    rt.lastError = String((e && e.message) || e).slice(0, 300);
    summary = { error: rt.lastError };
  }
  await chrome.storage.local.set({ runtime: st.runtime, stats: st.stats, history: st.history, seen: st.seen, snapshots: st.snapshots });
  return { id: s.id, ...summary };
}

/* ---------- processing / notifications ---------- */
async function processItems(s, items, st, { baselineAll = false, cutoffTs = 0 } = {}) {
  const fresh = filterNew(st.seen, s.id, items);
  const stats = (st.stats[s.id] = st.stats[s.id] || { fetched: 0, matched: 0, notified: 0, lastMatchAt: 0 });
  const quiet = inQuietHours(st.settings.quiet);
  const snoozed = s.snoozeUntil && s.snoozeUntil > Date.now();
  let matched = 0, notified = 0;
  const now = Date.now();
  for (const it of fresh) {
    stats.fetched++;
    let status, reason;
    if (baselineAll) { status = 'baseline'; reason = 'already there when the source was added'; }
    else if (cutoffTs && it.ts && it.ts < cutoffTs) { status = 'dropped'; reason = 'posted before you started watching'; }
    else {
      const r = evaluate(s.rules, it, s.type);
      if (!r.matched) { status = 'dropped'; reason = r.reason; }
      else {
        matched++; stats.matched++; stats.lastMatchAt = now; reason = r.reason;
        if (st.settings.paused) status = 'paused';
        else if (snoozed) status = 'snoozed';
        else if (quiet) status = 'quiet';
        else {
          status = 'matched'; notified++; stats.notified++;
          try { await notify(s, it, r.reason); } catch (e) { console.warn('notification failed', e); }
        }
      }
    }
    st.history.unshift({
      key: s.id + ':' + it.id, sourceId: s.id, sourceName: sourceLabel(s), type: s.type, id: it.id,
      title: (it.title || '').slice(0, 200), text: (it.text || '').slice(0, 600), url: it.url || '',
      ts: it.ts || null, fetchedAt: now, status, reason,
      tags: { isShort: !!it.isShort, isReply: !!it.isReply, isRepost: !!it.isRepost },
    });
  }
  if (st.history.length > HISTORY_CAP) st.history.length = HISTORY_CAP;
  markSeen(st.seen, s.id, fresh.map((i) => i.id));
  if (fresh.length && matched) updateBadge(st);
  return { fetched: items.length, new: fresh.length, matched, notified };
}

async function notify(s, it, reason) {
  const nid = 'pn-' + s.id + '-' + String(it.id).slice(-40) + '-' + Date.now().toString(36);
  const body = (it.type === 'youtube' || s.type === 'youtube') ? it.title : (it.text || it.title || '');
  await chrome.notifications.create(nid, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon128.png'),
    title: sourceLabel(s),
    message: String(body || '(no text)').slice(0, 300),
    contextMessage: 'Matched: ' + reason,
    priority: 1,
  });
  const { notifUrls = {} } = await chrome.storage.session.get('notifUrls');
  notifUrls[nid] = it.url;
  const keys = Object.keys(notifUrls);
  if (keys.length > 200) delete notifUrls[keys[0]];
  await chrome.storage.session.set({ notifUrls });
}

chrome.notifications.onClicked.addListener(async (nid) => {
  const { notifUrls = {} } = await chrome.storage.session.get('notifUrls');
  if (notifUrls[nid]) chrome.tabs.create({ url: notifUrls[nid] });
  chrome.notifications.clear(nid);
});

async function updateBadge(st) {
  const since = Date.now() - 24 * 3600e3;
  const n = st.history.filter((h) => h.status === 'matched' && h.fetchedAt > since && !h.read).length;
  await chrome.action.setBadgeBackgroundColor({ color: '#7c5cff' });
  await chrome.action.setBadgeText({ text: n ? String(Math.min(n, 99)) : '' });
}

/* ---------- offscreen DOM parsing ---------- */
let creatingOffscreen = null;
async function parseOffscreen(kind, text, extra = {}) {
  const has = await chrome.offscreen.hasDocument?.();
  if (!has) {
    creatingOffscreen = creatingOffscreen || chrome.offscreen.createDocument({
      url: 'offscreen.html', reasons: ['DOM_PARSER'], justification: 'Parse fetched Telegram/YouTube/website HTML locally',
    }).catch((e) => { if (!/single offscreen/i.test(String(e))) throw e; });
    await creatingOffscreen;
    creatingOffscreen = null;
  }
  const res = await chrome.runtime.sendMessage({ target: 'offscreen', kind, text, ...extra });
  if (!res) throw new Error('offscreen parser did not answer');
  if (!res.ok) throw new Error(res.error);
  return res.result;
}

async function fetchText(url, opts = {}) {
  const r = await fetch(url, { ...UA_FETCH, ...opts });
  if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
  return r.text();
}

/* ---------- Telegram ---------- */
async function fetchTelegram(s) {
  const ch = s.config.channel;
  const html = await fetchText(`https://t.me/s/${encodeURIComponent(ch)}`);
  const { items } = await parseOffscreen('telegram', html);
  if (!items.length && !/tgme_channel_info/.test(html)) throw new Error('No public preview for this channel (private, or t.me/s disabled)');
  return items;
}

/* ---------- YouTube ---------- */
async function resolveYouTube(input) {
  const p = parseYouTubeInput(input);
  if (!p) throw new Error('Not a YouTube channel URL, @handle or UC… id');
  const url = p.url || `https://www.youtube.com/channel/${p.channelId}`;
  const html = await fetchText(url, { credentials: 'omit' });
  const info = resolveChannelFromHtml(html);
  if (!info.channelId) info.channelId = p.channelId || '';
  if (!info.channelId) throw new Error('Could not find the channel id on ' + url);
  return info;
}

async function fetchYouTube(s, rt) {
  let id = s.config.channelId || (rt.meta && rt.meta.channelId);
  if (!id) { const info = await resolveYouTube(s.config.input); id = info.channelId; rt.meta = { ...(rt.meta || {}), channelId: id, name: info.name }; }
  const xml = await fetchText(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`);
  const { items } = await parseOffscreen('youtube', xml);
  const r = s.rules || {};
  if (Number(r.minDurationSec) > 0 && rt.baselined) {
    const st = await chrome.storage.local.get('seen');
    const seen = new Set(((st.seen || {})[s.id]) || []);
    let budget = 6;
    for (const it of items) {
      if (seen.has(it.id) || it.isShort || budget-- <= 0) continue;
      try { it.durationSec = parseLengthSeconds(await fetchText(`https://www.youtube.com/watch?v=${it.id}`)); } catch (e) { /* unknown length */ }
    }
  }
  return items;
}

async function ytSearch(q) {
  const html = await fetchText(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAg%253D%253D`);
  const data = extractYtInitialData(html);
  if (!data) throw new Error('Could not read YouTube search results');
  return extractChannels(data).channels;
}

/* ---------- Website ---------- */
async function fetchWeb(s, st) {
  const { url, selector = '', render = 'fetch' } = s.config;
  const origin = new URL(url).origin + '/*';
  if (!(await chrome.permissions.contains({ origins: [origin] }))) throw new Error('Permission for ' + new URL(url).origin + ' not granted – open Options and re-save this source');
  let title = '', blocks;
  if (render === 'tab') ({ title, blocks } = await renderInTab(url, selector));
  else ({ title, blocks } = await parseOffscreen('web', await fetchText(url, { credentials: 'include' }), { selector, url }));
  if (selector && !blocks.length) throw new Error(`Selector "${selector}" matched nothing${render === 'fetch' ? ' (page may need "Render in a tab")' : ''}`);
  const prev = st.snapshots[s.id];
  const items = diffBlocks(prev || [], blocks, url).map((i) => ({ ...i, title: title || url }));
  st.snapshots[s.id] = blocks.map((b) => b.text).slice(0, 3000);
  return { items, baselineAll: !prev };
}

async function renderInTab(url, selector) {
  if (!(await chrome.permissions.contains({ permissions: ['scripting'] }))) throw new Error('"Render in a tab" needs the scripting permission – re-save the source in Options');
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitTabComplete(tab.id, 30000);
    await new Promise((r) => setTimeout(r, 3500));
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['lib/extract.js'] });
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (sel, u) => ({ title: document.title, blocks: globalThis.PN_extract.extractTextBlocks(document, sel, u) }),
      args: [selector || null, url],
    });
    return res.result;
  } finally { closeTab(tab.id); }
}

function waitTabComplete(tabId, ms) {
  return new Promise((resolve) => {
    const t = setTimeout(done, ms);
    function done() { clearTimeout(t); chrome.tabs.onUpdated.removeListener(l); resolve(); }
    function l(id, info) { if (id === tabId && info.status === 'complete') done(); }
    chrome.tabs.onUpdated.addListener(l);
    chrome.tabs.get(tabId).then((tb) => { if (tb.status === 'complete') done(); }).catch(done);
  });
}

async function closeTab(id) { try { await chrome.tabs.remove(id); } catch (e) { /* already closed */ } }

/* ---------- X ---------- */
async function fetchXApi(s, rt, st) {
  const bearer = st.settings.xApi.bearer;
  const h = { Authorization: 'Bearer ' + bearer };
  const handle = s.config.handle;
  if (!rt.meta || !rt.meta.xUserId) {
    const r = await fetch(`https://api.x.com/2/users/by/username/${handle}`, { headers: h });
    if (!r.ok) throw new Error(`X API user lookup HTTP ${r.status}`);
    const j = await r.json();
    if (!j.data) throw new Error('X API: user not found');
    rt.meta = { ...(rt.meta || {}), xUserId: j.data.id };
  }
  const r = await fetch(`https://api.x.com/2/users/${rt.meta.xUserId}/tweets?max_results=10&tweet.fields=created_at,public_metrics,referenced_tweets,entities,attachments&expansions=attachments.media_keys`, { headers: h });
  if (!r.ok) throw new Error(`X API timeline HTTP ${r.status}${r.status === 402 || r.status === 403 ? ' (your API plan may not include reads)' : ''}`);
  return parseXApiTweets(await r.json(), handle);
}

let pendingXScan = null;
async function scanXInTab(s, st) {
  const rt = (st.runtime[s.id] = st.runtime[s.id] || {});
  rt.lastChecked = Date.now();
  await chrome.storage.local.set({ runtime: st.runtime });
  const tab = await chrome.tabs.create({ url: `https://x.com/${s.config.handle}`, active: false });
  pendingXScan = tab.id;
  tabJobs.set(tab.id, { job: 'xscan' });
  chrome.alarms.create('pn-close-' + tab.id, { when: Date.now() + 45000 });
  setTimeout(() => { if (pendingXScan === tab.id) pendingXScan = null; }, 60000);
}

// Items from the x.com content script (user's own tabs or our background scan tab).
async function handleXItems(items) {
  const st = await getAll();
  if (st.settings.paused) return;
  const xs = st.sources.filter((s) => s.type === 'x' && s.enabled);
  let dirty = false;
  for (const s of xs) {
    const h = s.config.handle.toLowerCase();
    const mine = items.filter((it) => it.author === h || (it.isRepost && it.repostedBy === h));
    if (!mine.length) continue;
    const rt = (st.runtime[s.id] = st.runtime[s.id] || {});
    const res = await processItems(s, mine.map((i) => ({ ...i, title: '@' + (i.isRepost && i.repostedBy === h ? h + ' reposted @' + i.author : i.author) })), st, { cutoffTs: (s.addedAt || 0) - 10 * 60000 });
    if (res.new) dirty = true;
    rt.lastSeenInTab = Date.now(); rt.baselined = true; rt.lastError = '';
    if (!rt.lastChecked || Date.now() - rt.lastChecked > 60000) rt.lastChecked = Date.now();
  }
  if (dirty || xs.length) await chrome.storage.local.set({ runtime: st.runtime, stats: st.stats, history: st.history, seen: st.seen });
}

/* ---------- tab jobs: subscription / following pickers ---------- */
const tabJobs = new Map(); // tabId -> { job, resolve }

function runTabJob(url, job, timeoutMs) {
  return new Promise(async (resolve) => {
    const tab = await chrome.tabs.create({ url, active: false });
    let quiet = null;
    const finish = (res) => {
      clearTimeout(t); clearTimeout(quiet); chrome.tabs.onUpdated.removeListener(onUpd);
      tabJobs.delete(tab.id); closeTab(tab.id); resolve(res);
    };
    const t = setTimeout(() => finish({ error: 'Timed out – is the site signed in and loading in this Chrome profile?' }), timeoutMs);
    // If the page finished loading but our content script never said hello (e.g. we were
    // redirected to a sign-in page), give up early.
    const onUpd = (id, info) => {
      if (id !== tab.id || info.status !== 'complete') return;
      clearTimeout(quiet);
      quiet = setTimeout(() => { const j = tabJobs.get(tab.id); if (j && !j.helloAt) finish({ error: 'not-signed-in' }); }, 12000);
    };
    chrome.tabs.onUpdated.addListener(onUpd);
    tabJobs.set(tab.id, { job, resolve: finish });
  });
}

async function ytSubscriptions() {
  const res = await runTabJob('https://www.youtube.com/feed/channels', 'ytsubs', 120000);
  if (res.channels && res.channels.length) return res;
  // Fallback: plain fetch with the user's cookies (first page only).
  try {
    const r = await fetch('https://www.youtube.com/feed/channels', { credentials: 'include', cache: 'no-store' });
    if (/accounts\.google\.com/.test(r.url)) return { error: 'You are not signed in to YouTube in this Chrome profile. Sign in at youtube.com, then try again.' };
    const html = await r.text();
    const data = extractYtInitialData(html);
    const ch = data ? extractChannels(data).channels : [];
    if (ch.length) return { channels: ch, partial: true, note: 'Only the first page could be read.' };
    if (/"LOGGED_IN":false/.test(html)) return { error: 'You are not signed in to YouTube in this Chrome profile.' };
  } catch (e) { /* ignore */ }
  if (res.error === 'not-signed-in') return { error: 'Could not open your subscriptions – sign in to YouTube in this Chrome profile.' };
  return res.error ? res : { error: 'No subscriptions found.' };
}

/* ---------- messages ---------- */
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.target === 'offscreen') return;
  const tabId = sender.tab && sender.tab.id;
  const handle = async () => {
    switch (msg.cmd) {
      case 'hello': { // content scripts ask whether this tab has a job
        const j = tabId != null && tabJobs.get(tabId);
        if (j) j.helloAt = Date.now();
        return { job: j ? j.job : null };
      }
      case 'xItems': await serial(() => handleXItems(msg.items || [])); return { ok: true };
      case 'jobResult': {
        const j = tabId != null && tabJobs.get(tabId);
        if (j && j.resolve) j.resolve(msg.result || {});
        else if (j && j.job === 'xscan') { tabJobs.delete(tabId); closeTab(tabId); pendingXScan = null; }
        return { ok: true };
      }
      case 'checkNow': return serial(() => runDue(true, msg.id || null));
      case 'ytResolve': return resolveYouTube(msg.input);
      case 'ytSearch': return { channels: await ytSearch(msg.q) };
      case 'ytSubs': return ytSubscriptions();
      case 'xFollowing': {
        const url = msg.handle ? `https://x.com/${msg.handle}/following` : 'https://x.com/home';
        const r = await runTabJob(url, 'xfollowing', 180000);
        return r.error === 'not-signed-in' ? { error: 'Could not read X – sign in to x.com in this Chrome profile.' } : r;
      }
      case 'resetSource': return serial(async () => {
        const st = await getAll();
        delete st.runtime[msg.id]; delete st.seen[msg.id]; delete st.snapshots[msg.id]; delete st.stats[msg.id];
        if (msg.purge) st.history = st.history.filter((h) => h.sourceId !== msg.id);
        await chrome.storage.local.set({ runtime: st.runtime, seen: st.seen, snapshots: st.snapshots, stats: st.stats, history: st.history });
        return { ok: true };
      });
      case 'testNotification': return sendTestNotification();
      case 'clearHistory': return serial(async () => { await chrome.storage.local.set({ history: [] }); await chrome.action.setBadgeText({ text: '' }); return { ok: true }; });
      case 'markRead': return serial(async () => {
        const { history = [] } = await chrome.storage.local.get('history');
        history.forEach((h) => { if (h.status === 'matched') h.read = true; });
        await chrome.storage.local.set({ history }); await chrome.action.setBadgeText({ text: '' }); return { ok: true };
      });
      default: return { error: 'unknown command' };
    }
  };
  handle().then(reply, (e) => reply({ error: String((e && e.message) || e) }));
  return true;
});

chrome.tabs.onRemoved.addListener((id) => {
  const j = tabJobs.get(id);
  if (j && j.resolve) j.resolve({ error: 'The helper tab was closed.' });
  tabJobs.delete(id);
  if (pendingXScan === id) pendingXScan = null;
});

// Expose for the smoke test / debugging from the service-worker console.
globalThis.PN = { runDue, getAll, checkSource };

// "Send test notification": lets the user check that OS toasts actually show.
async function sendTestNotification() {
  let level = 'granted';
  try { level = await chrome.notifications.getPermissionLevel(); } catch (e) { /* older chrome */ }
  if (level !== 'granted') {
    return { ok: false, level, error: 'Chrome notifications are not allowed for this extension (permission: ' + level + ').' };
  }
  const id = 'pn-test-' + Date.now().toString(36);
  try {
    await chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: 'Picky Notifier',
      message: 'Test notification – if you can see this, alerts are working.',
      priority: 2,
    });
  } catch (e) {
    return { ok: false, level, error: 'Chrome could not create the notification: ' + String((e && e.message) || e) };
  }
  setTimeout(() => chrome.notifications.clear(id).catch(() => {}), 15000);
  return { ok: true, level, id };
}
