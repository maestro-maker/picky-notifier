import { bindTestNotification } from './test-notification.js';
import { evaluate, normalizeRules, DEFAULT_RULES, toList } from './lib/rules.js';
import { normalizeTelegramChannel, normalizeXHandle, parseYouTubeInput } from './lib/parsers.js';
import { getAll, uid, sourceLabel, DEFAULT_SETTINGS, DEFAULT_INTERVAL } from './lib/store.js';
import { $, esc, ago, toast, send, typeIcon } from './ui-common.js';

let state = null;
let editingId = null;
let curType = 'x';
let ytResolved = null; // {channelId,name,avatar,handle}

/* ---------- rendering ---------- */
async function load() {
  state = await getAll();
  $('#pauseAll').checked = !!state.settings.paused;
  const q = state.settings.quiet;
  $('#qEnabled').checked = !!q.enabled; $('#qStart').value = q.start; $('#qEnd').value = q.end;
  $('#xBg').checked = !!state.settings.xBackground.enabled;
  $('#xApiOn').checked = !!state.settings.xApi.enabled;
  if (document.activeElement !== $('#xBearer')) $('#xBearer').value = state.settings.xApi.bearer || '';
  renderSources();
}

function renderSources() {
  const box = $('#sources');
  $('#noSources').style.display = state.sources.length ? 'none' : '';
  box.innerHTML = state.sources.map((s) => {
    const rt = state.runtime[s.id] || {}, st = state.stats[s.id] || {};
    const snoozed = s.snoozeUntil && s.snoozeUntil > Date.now();
    const status = rt.lastError ? `<span class="pill bad" title="${esc(rt.lastError)}">error</span>` : rt.lastChecked ? '<span class="pill ok">ok</span>' : '<span class="pill">new</span>';
    const detail = s.type === 'web' ? esc(s.config.url) + (s.config.selector ? ` · <code>${esc(s.config.selector)}</code>` : '')
      : s.type === 'youtube' ? esc(s.config.handle || s.config.channelId || s.config.input) : s.type === 'telegram' ? 't.me/' + esc(s.config.channel) : '@' + esc(s.config.handle);
    return `<div class="src ${s.enabled ? '' : 'off'}" data-id="${s.id}">
      ${typeIcon(s.type)}
      <div><div class="name">${esc(sourceLabel(s))} ${status} ${snoozed ? `<span class="pill warn">snoozed until ${new Date(s.snoozeUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>` : ''}</div>
        <div class="meta">${detail} · every ${s.intervalMin} min · checked ${ago(rt.lastChecked)} · ${st.matched || 0} matched / ${st.fetched || 0} seen</div>
        ${rt.lastError ? `<div class="meta" style="color:var(--bad)">${esc(rt.lastError)}</div>` : ''}</div>
      <div class="actions">
        <button class="small" data-act="check">Check now</button>
        <select class="small" data-act="snooze" style="width:auto;padding:4px 6px;font-size:12px">
          <option value="">${snoozed ? 'Snoozed' : 'Snooze…'}</option><option value="60">1 hour</option><option value="480">8 hours</option><option value="1440">24 hours</option><option value="0">Unsnooze</option></select>
        <button class="small" data-act="toggle">${s.enabled ? 'Disable' : 'Enable'}</button>
        <button class="small" data-act="edit">Edit</button>
        <button class="small danger" data-act="del">Delete</button>
      </div></div>`;
  }).join('');
}

/* ---------- editor ---------- */
function setType(t) {
  curType = t;
  document.querySelectorAll('#typeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  document.querySelectorAll('.typeonly').forEach((el) => { el.style.display = el.dataset.for === t ? 'block' : 'none'; });
  if (!editingId) $('#srcInterval').value = DEFAULT_INTERVAL[t];
  runTest();
}

function readRules() {
  return normalizeRules({
    include: $('#rInclude').value, exclude: $('#rExclude').value,
    includeMode: document.querySelector('input[name=imode]:checked').value,
    caseSensitive: $('#rCase').checked, wholeWords: $('#rWhole').checked,
    regex: $('#rRegex').value.trim(), contract: $('#rContract').value,
    cashtags: $('#rCashtags').value, requireCashtag: $('#rReqCash').checked,
    requireLink: $('#rLink').checked, requireMedia: $('#rMedia').checked,
    allowReplies: $('#rReplies').checked, allowReposts: $('#rReposts').checked,
    minLikes: $('#rLikes').value, minViews: $('#rViews').value,
    skipShorts: $('#rShorts').checked, minDurationSec: Math.round((Number($('#rMinLen').value) || 0) * 60),
  });
}

function writeRules(r) {
  r = normalizeRules(r);
  $('#rInclude').value = r.include.join(', '); $('#rExclude').value = r.exclude.join(', ');
  document.querySelector(`input[name=imode][value=${r.includeMode}]`).checked = true;
  $('#rCase').checked = r.caseSensitive; $('#rWhole').checked = r.wholeWords;
  $('#rRegex').value = r.regex; $('#rContract').value = r.contract;
  $('#rCashtags').value = r.cashtags.map((t) => '$' + t).join(', ');
  $('#rReqCash').checked = r.requireCashtag; $('#rLink').checked = r.requireLink; $('#rMedia').checked = r.requireMedia;
  $('#rReplies').checked = r.allowReplies; $('#rReposts').checked = r.allowReposts;
  $('#rLikes').value = r.minLikes; $('#rViews').value = r.minViews;
  $('#rShorts').checked = r.skipShorts; $('#rMinLen').value = r.minDurationSec ? r.minDurationSec / 60 : 0;
  runTest();
}

function runTest() {
  const text = $('#tText').value;
  const res = $('#tResult');
  if (!text.trim()) { res.className = 'result no'; res.textContent = 'Paste some text to test.'; $('#tFound').textContent = ''; return; }
  const item = {
    text, hasLink: $('#tLink').checked || /https?:\/\//.test(text), hasMedia: $('#tMedia').checked,
    isReply: $('#tReply').checked, isRepost: $('#tRepost').checked, isShort: $('#tShort').checked,
    likes: Number($('#tLikes').value) || 0, views: Number($('#tViews').value) || 0,
    durationSec: $('#tLen').value === '' ? undefined : Number($('#tLen').value),
  };
  const r = evaluate(readRules(), item, curType);
  res.className = 'result ' + (r.matched ? 'yes' : 'no');
  res.textContent = (r.matched ? '✔ Would notify – ' : '✘ Dropped – ') + r.reason;
  const f = r.found;
  $('#tFound').textContent = `Found: ${f.cashtags.map((t) => '$' + t).join(' ') || 'no cashtags'} · ${f.sol.length} Solana address(es) · ${f.evm.length} EVM address(es)`;
}

function resetEditor() {
  editingId = null; ytResolved = null;
  $('#edTitle').textContent = 'Add a source'; $('#saveBtn').textContent = 'Add source'; $('#cancelBtn').style.display = 'none';
  for (const id of ['xHandle', 'webUrl', 'webSel', 'tgChannel', 'ytInput', 'srcName']) $('#' + id).value = '';
  $('#webRender').value = 'fetch'; $('#srcEnabled').checked = true; $('#ytResolved').textContent = '';
  writeRules(DEFAULT_RULES);
  setType(curType);
}

function editSource(s) {
  editingId = s.id;
  $('#edTitle').textContent = 'Edit source'; $('#saveBtn').textContent = 'Save changes'; $('#cancelBtn').style.display = '';
  setType(s.type);
  const c = s.config;
  $('#xHandle').value = c.handle && s.type === 'x' ? '@' + c.handle : '';
  $('#webUrl').value = c.url || ''; $('#webSel').value = c.selector || ''; $('#webRender').value = c.render || 'fetch';
  $('#tgChannel').value = c.channel || '';
  $('#ytInput').value = s.type === 'youtube' ? (c.handle || c.input || c.channelId || '') : '';
  ytResolved = s.type === 'youtube' && c.channelId ? { channelId: c.channelId, name: c.name, avatar: c.avatar, handle: c.handle } : null;
  $('#ytResolved').textContent = ytResolved ? '✔ ' + (ytResolved.name || ytResolved.channelId) : '';
  $('#srcName').value = s.name || ''; $('#srcInterval').value = s.intervalMin; $('#srcEnabled').checked = s.enabled;
  writeRules(s.rules);
  $('#editor').scrollIntoView({ behavior: 'smooth' });
}

async function saveSource() {
  const msg = $('#saveMsg'); msg.textContent = '';
  const existing = editingId ? state.sources.find((s) => s.id === editingId) : null;
  let config;
  try {
    if (curType === 'x') {
      const h = normalizeXHandle($('#xHandle').value); if (!h) throw new Error('Enter a valid X handle');
      config = { handle: h };
    } else if (curType === 'telegram') {
      const ch = normalizeTelegramChannel($('#tgChannel').value); if (!ch) throw new Error('Enter a public channel name');
      config = { channel: ch };
    } else if (curType === 'web') {
      let u; try { u = new URL($('#webUrl').value.trim()); } catch (e) { throw new Error('Enter a full URL (https://…)'); }
      if (!/^https?:$/.test(u.protocol)) throw new Error('Only http(s) pages are supported');
      const render = $('#webRender').value;
      const sel = $('#webSel').value.trim();
      if (sel) { try { document.createDocumentFragment().querySelector(sel); } catch (e) { throw new Error('That CSS selector is not valid'); } }
      // Must run directly in the click handler (user gesture) before other awaits.
      const ok = await chrome.permissions.request({ origins: [u.origin + '/*'], permissions: render === 'tab' ? ['scripting'] : [] });
      if (!ok) throw new Error('Chrome access to ' + u.origin + ' was not granted');
      config = { url: u.href, selector: sel, render };
    } else if (curType === 'youtube') {
      const input = $('#ytInput').value.trim();
      if (!ytResolved || (input && ![ytResolved.handle, ytResolved.channelId, ytResolved.input].includes(input))) {
        if (!parseYouTubeInput(input)) throw new Error('Enter a channel @handle, URL or UC… id');
        msg.textContent = 'Looking up channel…';
        const r = await send({ cmd: 'ytResolve', input });
        if (r.error) throw new Error(r.error);
        ytResolved = { ...r, input };
      }
      config = { input: input || ytResolved.handle, channelId: ytResolved.channelId, name: ytResolved.name, avatar: ytResolved.avatar, handle: ytResolved.handle };
    }
  } catch (e) { msg.textContent = e.message; msg.style.color = 'var(--bad)'; return; }
  msg.style.color = '';
  const src = {
    ...(existing || { id: uid(), addedAt: Date.now(), snoozeUntil: 0 }),
    type: curType, name: $('#srcName').value.trim() || (curType === 'youtube' ? config.name || '' : ''),
    enabled: $('#srcEnabled').checked, intervalMin: Math.max(1, Number($('#srcInterval').value) || DEFAULT_INTERVAL[curType]),
    config, rules: readRules(),
  };
  const configChanged = existing && JSON.stringify(existing.config) !== JSON.stringify(config);
  const sources = existing ? state.sources.map((s) => (s.id === src.id ? src : s)) : [...state.sources, src];
  await chrome.storage.local.set({ sources });
  if (configChanged) await send({ cmd: 'resetSource', id: src.id });
  toast(existing ? 'Saved' : 'Source added – taking a first snapshot…');
  resetEditor();
  if (!existing || configChanged) send({ cmd: 'checkNow', id: src.id });
}

/* ---------- picker (YouTube subs / search, X following) ---------- */
let pk = { items: [], kind: '', selected: new Set() };
function openPicker(title, kind) {
  pk = { items: [], kind, selected: new Set() };
  $('#pkTitle').textContent = title; $('#pkFilter').value = ''; $('#pkInfo').textContent = '';
  $('#pkList').innerHTML = '<p class="muted">Loading… this opens a background tab for a moment.</p>';
  $('#pkAdd').disabled = true;
  $('#picker').classList.add('show');
}
function pkKey(it) { return pk.kind === 'x' ? it.handle.toLowerCase() : it.channelId || it.handle || it.url; }
function existingKeys() {
  return new Set(state.sources.filter((s) => s.type === (pk.kind === 'x' ? 'x' : 'youtube'))
    .flatMap((s) => [s.config.handle && s.config.handle.toLowerCase(), s.config.channelId].filter(Boolean)));
}
function renderPicker() {
  const f = $('#pkFilter').value.toLowerCase();
  const have = existingKeys();
  const shown = pk.items.filter((it) => !f || (it.name + ' ' + (it.handle || '')).toLowerCase().includes(f));
  $('#pkList').innerHTML = shown.length ? shown.map((it) => {
    const k = pkKey(it), added = have.has(k) || have.has(String(it.handle || '').toLowerCase());
    return `<label class="pick" data-k="${esc(k)}"><input type="checkbox" ${pk.selected.has(k) ? 'checked' : ''} ${added ? 'disabled' : ''}>
      ${it.avatar ? `<img src="${esc(it.avatar)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<span class="ph"></span>'}
      <span class="grow"><div class="n">${esc(it.name || it.handle)}</div><div class="hd">${esc(pk.kind === 'x' ? '@' + it.handle : it.handle || it.channelId)}${added ? ' · already added' : ''}</div></span></label>`;
  }).join('') : '<p class="muted">Nothing to show.</p>';
  $('#pkAdd').disabled = !pk.selected.size;
  $('#pkAdd').textContent = pk.selected.size ? `Add ${pk.selected.size} selected` : 'Add selected';
  pk.shown = shown;
}
async function fillPicker(promise, note = '') {
  const r = await promise;
  if (r.error) { $('#pkList').innerHTML = `<p style="color:var(--bad)">${esc(r.error)}</p>`; return; }
  pk.items = r.channels || r.accounts || [];
  $('#pkInfo').textContent = `${pk.items.length} found. ${r.note || note || ''} New sources use the rules currently set in the editor.`;
  renderPicker();
}
async function addPicked() {
  const rules = readRules();
  const add = [];
  for (const it of pk.items) {
    if (!pk.selected.has(pkKey(it))) continue;
    if (pk.kind === 'x') add.push({ type: 'x', name: '', config: { handle: it.handle } });
    else {
      let info = it;
      if (!info.channelId) { const r = await send({ cmd: 'ytResolve', input: it.url || it.handle }); if (r.error) continue; info = { ...it, ...r }; }
      add.push({ type: 'youtube', name: info.name || '', config: { input: info.handle || info.channelId, channelId: info.channelId, name: info.name, avatar: info.avatar, handle: info.handle } });
    }
  }
  const now = Date.now();
  const fresh = add.map((a) => ({ id: uid(), addedAt: now, snoozeUntil: 0, enabled: true, intervalMin: Number($('#srcInterval').value) || DEFAULT_INTERVAL[a.type], rules, ...a }));
  await chrome.storage.local.set({ sources: [...state.sources, ...fresh] });
  $('#picker').classList.remove('show');
  toast(`Added ${fresh.length} source(s)`);
  for (const s of fresh) if (s.type !== 'x') send({ cmd: 'checkNow', id: s.id });
}

/* ---------- import / export ---------- */
function exportJson() {
  const settings = JSON.parse(JSON.stringify(state.settings));
  if (!$('#exportSecret').checked) settings.xApi.bearer = '';
  const blob = new Blob([JSON.stringify({ app: 'picky-notifier', version: 1, exportedAt: new Date().toISOString(), settings, sources: state.sources }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = `picky-notifier-${new Date().toISOString().slice(0, 10)}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function importJson(file) {
  try {
    const j = JSON.parse(await file.text());
    if (!j || !Array.isArray(j.sources)) throw new Error('Not a Picky Notifier export');
    const valid = j.sources.filter((s) => s && ['x', 'web', 'telegram', 'youtube'].includes(s.type) && s.config).map((s) => ({
      id: s.id || uid(), addedAt: s.addedAt || Date.now(), snoozeUntil: 0, enabled: s.enabled !== false,
      intervalMin: Math.max(1, Number(s.intervalMin) || DEFAULT_INTERVAL[s.type]), name: s.name || '', type: s.type, config: s.config, rules: normalizeRules(s.rules),
    }));
    const replace = $('#importMode').value === 'replace';
    const ids = new Set(state.sources.map((s) => s.id));
    const sources = replace ? valid : [...state.sources, ...valid.filter((s) => !ids.has(s.id))];
    const settings = { ...DEFAULT_SETTINGS, ...(replace ? {} : state.settings), ...(j.settings || {}) };
    if (!replace && j.settings && j.settings.xApi && !j.settings.xApi.bearer) settings.xApi = { ...settings.xApi, bearer: state.settings.xApi.bearer };
    await chrome.storage.local.set({ sources, settings });
    const webNeeding = valid.filter((s) => s.type === 'web');
    toast(`Imported ${valid.length} source(s).` + (webNeeding.length ? ' Website sources need site access: open each and press Save.' : ''));
  } catch (e) { toast('Import failed: ' + e.message); }
}

/* ---------- events ---------- */
function bind() {
  document.querySelectorAll('#typeSeg button').forEach((b) => b.addEventListener('click', () => setType(b.dataset.t)));
  $('#editor').addEventListener('input', runTest);
  $('#editor').addEventListener('change', runTest);
  $('#saveBtn').addEventListener('click', saveSource);
  $('#cancelBtn').addEventListener('click', resetEditor);
  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => {
    const p = b.dataset.preset, r = readRules();
    if (p === 'all') return writeRules(DEFAULT_RULES);
    if (p === 'ca') r.contract = 'any';
    if (p === 'sol') r.contract = 'sol';
    if (p === 'evm') r.contract = 'evm';
    if (p === 'cash') { const v = prompt('Cashtags to allow (comma separated), e.g. $SOL, $BONK', r.cashtags.map((t) => '$' + t).join(', ')); if (v == null) return; r.cashtags = toList(v); }
    writeRules(r);
  }));
  $('#sources').addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const id = e.target.closest('.src').dataset.id;
    const s = state.sources.find((x) => x.id === id);
    const act = b.dataset.act;
    if (act === 'edit') editSource(s);
    if (act === 'del' && confirm(`Delete ${sourceLabel(s)}?`)) {
      await chrome.storage.local.set({ sources: state.sources.filter((x) => x.id !== id) });
      send({ cmd: 'resetSource', id, purge: false });
    }
    if (act === 'toggle') await chrome.storage.local.set({ sources: state.sources.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x)) });
    if (act === 'check') {
      b.disabled = true; b.textContent = 'Checking…';
      const r = await send({ cmd: 'checkNow', id });
      const one = r.results && r.results[0];
      toast(one ? (one.error ? 'Error: ' + one.error : one.scanning ? 'Opened a background X tab to scan' : `${one.fetched} items, ${one.new} new, ${one.matched} matched`) : (r.skipped || r.error || 'Done'));
      load();
    }
  });
  $('#sources').addEventListener('change', async (e) => {
    if (e.target.dataset.act !== 'snooze' || e.target.value === '') return;
    const id = e.target.closest('.src').dataset.id, mins = Number(e.target.value);
    await chrome.storage.local.set({ sources: state.sources.map((x) => (x.id === id ? { ...x, snoozeUntil: mins ? Date.now() + mins * 60000 : 0 } : x)) });
  });
  $('#checkAll').addEventListener('click', async () => { toast('Checking all sources…'); await send({ cmd: 'checkNow' }); toast('Done'); });
  $('#pauseAll').addEventListener('change', () => saveSettings({ paused: $('#pauseAll').checked }));
  for (const id of ['qEnabled', 'qStart', 'qEnd']) $('#' + id).addEventListener('change', () => saveSettings({ quiet: { enabled: $('#qEnabled').checked, start: $('#qStart').value || '23:00', end: $('#qEnd').value || '07:00' } }));
  $('#xBg').addEventListener('change', () => saveSettings({ xBackground: { enabled: $('#xBg').checked } }));
  const api = () => saveSettings({ xApi: { enabled: $('#xApiOn').checked, bearer: $('#xBearer').value.trim() } });
  $('#xApiOn').addEventListener('change', api); $('#xBearer').addEventListener('change', api);
  $('#exportBtn').addEventListener('click', exportJson);
  $('#importBtn').addEventListener('click', () => $('#importFile').click());
  $('#importFile').addEventListener('change', (e) => { if (e.target.files[0]) importJson(e.target.files[0]); e.target.value = ''; });

  $('#ytResolveBtn').addEventListener('click', async () => {
    $('#ytResolved').textContent = 'Looking up…';
    const r = await send({ cmd: 'ytResolve', input: $('#ytInput').value.trim() });
    if (r.error) { $('#ytResolved').textContent = r.error; ytResolved = null; return; }
    ytResolved = { ...r, input: $('#ytInput').value.trim() };
    $('#ytResolved').textContent = `✔ ${r.name} (${r.channelId})`;
    if (!$('#srcName').value) $('#srcName').value = r.name;
  });
  $('#ytSubsBtn').addEventListener('click', () => { openPicker('Pick from your YouTube subscriptions', 'yt'); fillPicker(send({ cmd: 'ytSubs' })); });
  const search = () => { const q = $('#ytSearchQ').value.trim(); if (!q) return; openPicker(`YouTube channels matching "${q}"`, 'yt'); fillPicker(send({ cmd: 'ytSearch', q })); };
  $('#ytSearchBtn').addEventListener('click', search);
  $('#ytSearchQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') search(); });
  $('#xFollowBtn').addEventListener('click', () => { openPicker('Pick from accounts you follow on X', 'x'); fillPicker(send({ cmd: 'xFollowing' }), 'Scrolls your following list in a background tab.'); });
  $('#pkClose').addEventListener('click', () => $('#picker').classList.remove('show'));
  $('#pkFilter').addEventListener('input', renderPicker);
  $('#pkList').addEventListener('change', (e) => {
    const k = e.target.closest('.pick').dataset.k;
    e.target.checked ? pk.selected.add(k) : pk.selected.delete(k);
    $('#pkAdd').disabled = !pk.selected.size; $('#pkAdd').textContent = pk.selected.size ? `Add ${pk.selected.size} selected` : 'Add selected';
  });
  $('#pkAll').addEventListener('click', () => { const have = existingKeys(); (pk.shown || []).forEach((it) => { if (!have.has(pkKey(it))) pk.selected.add(pkKey(it)); }); renderPicker(); });
  $('#pkNone').addEventListener('click', () => { pk.selected.clear(); renderPicker(); });
  $('#pkAdd').addEventListener('click', addPicked);
  chrome.storage.onChanged.addListener(() => load());
}

async function saveSettings(patch) {
  const { settings = {} } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...settings, ...patch } });
}

bind();
resetEditor();
setType('x');
load();
if (location.hash === '#add-youtube') setType('youtube');

bindTestNotification(document.getElementById('testNotif'), document.getElementById('testHint'));
