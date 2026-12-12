import { parseTelegram, parseYouTubeFeed, extractWebBlocks } from './lib/parsers.js';

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (!msg || msg.target !== 'offscreen') return;
  try {
    let result;
    if (msg.kind === 'telegram') result = parseTelegram(msg.text, DOMParser);
    else if (msg.kind === 'youtube') result = parseYouTubeFeed(msg.text, DOMParser);
    else if (msg.kind === 'web') result = extractWebBlocks(msg.text, msg.selector, msg.url, DOMParser);
    else throw new Error('unknown kind ' + msg.kind);
    reply({ ok: true, result });
  } catch (e) {
    reply({ ok: false, error: String(e && e.message || e) });
  }
  return true;
});
