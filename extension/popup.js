import { bindTestNotification } from './test-notification.js';
import { getAll, sourceLabel, DEFAULT_SETTINGS } from './lib/store.js';
import { $, esc, ago, send } from './ui-common.js';

async function render() {
  const st = await getAll();
  $('#pause').checked = !!st.settings.paused;
  $('#pausedPill').style.display = st.settings.paused ? '' : 'none';
  $('#counters').innerHTML = st.sources.length ? st.sources.map((s) => {
    const c = st.stats[s.id] || {}, rt = st.runtime[s.id] || {};
    return `<span class="ctr" title="${esc(rt.lastError || 'checked ' + ago(rt.lastChecked))}">${rt.lastError ? '⚠ ' : ''}${esc(sourceLabel(s))} <b>${c.matched || 0}</b><span class="muted">/${c.fetched || 0}</span></span>`;
  }).join('') : '<span class="muted small">No sources yet. Click “Sources &amp; rules” to add one.</span>';
  const items = st.history.filter((h) => ['matched', 'quiet', 'snoozed', 'paused'].includes(h.status)).slice(0, 40);
  $('#items').innerHTML = items.length ? items.map((h) => `<a class="item" href="${esc(h.url)}" data-url="${esc(h.url)}">
      <div class="h"><span class="pill acc">${esc(h.sourceName)}</span>${h.status !== 'matched' ? `<span class="pill warn">${h.status}</span>` : ''}<span>${ago(h.ts || h.fetchedAt)}</span></div>
      <div class="b">${esc(h.type === 'youtube' ? h.title : (h.text || h.title))}</div>
      <div class="h" style="margin-top:2px">${esc(h.reason)}</div></a>`).join('')
    : '<p class="muted small" style="padding:12px">No matched items yet. Everything that didn’t pass your rules is in History.</p>';
}

$('#items').addEventListener('click', (e) => {
  const a = e.target.closest('a.item'); if (!a) return;
  e.preventDefault(); if (a.dataset.url) chrome.tabs.create({ url: a.dataset.url });
});
$('#pause').addEventListener('change', async () => {
  const { settings = {} } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, ...settings, paused: $('#pause').checked } });
});
$('#check').addEventListener('click', async () => { $('#check').textContent = 'Checking…'; await send({ cmd: 'checkNow' }); $('#check').textContent = 'Check now'; render(); });
$('#options').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('#history').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('history.html') }));
chrome.storage.onChanged.addListener(render);
render();
send({ cmd: 'markRead' });

bindTestNotification(document.getElementById('testNotif'), document.getElementById('testHint'));
