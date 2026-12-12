import { getAll, sourceLabel } from './lib/store.js';
import { $, esc, send } from './ui-common.js';
const PILL = { matched: 'ok', dropped: 'bad', baseline: '', quiet: 'warn', snoozed: 'warn', paused: 'warn' };
let st;
async function load() {
  st = await getAll();
  const cur = $('#fSource').value;
  $('#fSource').innerHTML = '<option value="">All sources</option>' + st.sources.map((s) => `<option value="${s.id}">${esc(sourceLabel(s))}</option>`).join('');
  $('#fSource').value = cur;
  render();
}
function render() {
  const src = $('#fSource').value, status = $('#fStatus').value, q = $('#fText').value.toLowerCase();
  const rows = st.history.filter((h) => (!src || h.sourceId === src)
    && (!status || (status === 'hit' ? ['matched', 'quiet', 'snoozed', 'paused'].includes(h.status) : h.status === status))
    && (!q || (h.title + ' ' + h.text + ' ' + h.reason).toLowerCase().includes(q)));
  $('#count').textContent = `${rows.length} of ${st.history.length}`;
  $('#rows').innerHTML = rows.slice(0, 800).map((h) => `<tr>
    <td class="muted">${new Date(h.ts || h.fetchedAt).toLocaleString()}</td>
    <td>${esc(h.sourceName)}</td>
    <td><a href="${esc(h.url)}" target="_blank" rel="noreferrer">${esc((h.type === 'youtube' ? h.title : h.text || h.title).slice(0, 280)) || '(no text)'}</a></td>
    <td><span class="pill ${PILL[h.status] || ''}">${h.status}</span></td>
    <td class="muted">${esc(h.reason)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Nothing here yet.</td></tr>';
}
for (const id of ['fSource', 'fStatus']) $('#' + id).addEventListener('change', render);
$('#fText').addEventListener('input', render);
$('#clear').addEventListener('click', async () => { if (confirm('Clear all history? (Already-seen items still won’t repeat.)')) { await send({ cmd: 'clearHistory' }); load(); } });
chrome.storage.onChanged.addListener(load);
load();
