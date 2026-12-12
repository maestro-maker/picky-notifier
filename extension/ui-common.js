export const $ = (s) => document.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function ago(ts) {
  if (!ts) return 'never';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return s + 's ago';
  if (s < 3600) return Math.round(s / 60) + 'm ago';
  if (s < 86400) return Math.round(s / 3600) + 'h ago';
  return Math.round(s / 86400) + 'd ago';
}
export function toast(msg) {
  const t = document.getElementById('toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3500);
}
export async function send(msg) {
  try { return (await chrome.runtime.sendMessage(msg)) || { error: 'no answer from the background worker' }; }
  catch (e) { return { error: String(e.message || e) }; }
}
const LETTER = { x: '𝕏', web: 'W', telegram: 'TG', youtube: '▶' };
export function typeIcon(t) { return `<div class="ticon t-${t}">${LETTER[t] || '?'}</div>`; }
