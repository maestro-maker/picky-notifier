// Picky Notifier – youtube.com content script (only acts in a helper tab the extension
// opened for "Pick from my subscriptions"). Reads the subscriptions list of the
// signed-in user; nothing leaves the browser.
(() => {
  if (window.__pnYt) return; window.__pnYt = true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const fix = (u) => (u && u.startsWith('//') ? 'https:' + u : u || '');
  const txt = (t) => (t ? t.simpleText || (t.runs || []).map((r) => r.text).join('') || t.content || '' : '');

  function extract(data, out) {
    let cont = '';
    const walk = (o) => {
      if (!o || typeof o !== 'object') return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      const c = o.channelRenderer;
      if (c && c.channelId) {
        const th = (c.thumbnail && c.thumbnail.thumbnails) || [];
        const base = (((c.navigationEndpoint || {}).browseEndpoint) || {}).canonicalBaseUrl || '';
        let handle = base.startsWith('/@') ? base.slice(1) : '';
        const sub = txt(c.subscriberCountText);
        if (!handle && sub.startsWith('@')) handle = sub;
        out.set(c.channelId, { channelId: c.channelId, name: txt(c.title), avatar: fix(th.length ? th[th.length - 1].url : ''), handle: decodeURIComponent(handle) });
      }
      const l = o.lockupViewModel;
      if (l && l.contentType === 'LOCKUP_CONTENT_TYPE_CHANNEL' && l.contentId) {
        let avatar = '';
        try { const s = l.contentImage.decoratedAvatarViewModel.avatar.avatarViewModel.image.sources; avatar = fix(s[s.length - 1].url); } catch (e) { /* */ }
        out.set(l.contentId, { channelId: l.contentId, name: txt(((l.metadata || {}).lockupMetadataViewModel || {}).title), avatar, handle: '' });
      }
      if (!cont && o.continuationCommand && o.continuationCommand.token) cont = o.continuationCommand.token;
      for (const k in o) if (k !== 'channelRenderer' && k !== 'lockupViewModel') walk(o[k]);
    };
    walk(data);
    return cont;
  }

  function scriptJson(re) {
    for (const s of document.querySelectorAll('script')) {
      const m = s.textContent.match(re);
      if (m) { try { return JSON.parse(m[1]); } catch (e) { /* */ } }
    }
    return null;
  }

  async function sapisidHash() {
    const ck = document.cookie.split('; ').map((c) => c.split('=')).find(([k]) => k === 'SAPISID' || k === '__Secure-3PAPISID');
    if (!ck) return '';
    const ts = Math.floor(Date.now() / 1000);
    const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${ts} ${ck[1]} https://www.youtube.com`));
    return `SAPISIDHASH ${ts}_${[...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
  }

  function domFallback(out) {
    for (const r of document.querySelectorAll('ytd-channel-renderer')) {
      const a = r.querySelector('a#main-link, a.channel-link');
      const href = a ? a.getAttribute('href') || '' : '';
      const name = (r.querySelector('#channel-title #text, #channel-title') || {}).textContent || '';
      const img = r.querySelector('#avatar img, img');
      const key = href || name;
      if (!key || [...out.values()].some((c) => c.handle === href.slice(1))) continue;
      out.set(key, { channelId: '', name: name.trim(), avatar: img ? img.src : '', handle: href.startsWith('/@') ? decodeURIComponent(href.slice(1)) : '', url: href ? 'https://www.youtube.com' + href : '' });
    }
  }

  async function collect() {
    await sleep(1500);
    const out = new Map();
    const data = scriptJson(/ytInitialData\s*=\s*(\{.*?\});\s*$/s) || scriptJson(/ytInitialData\s*=\s*(\{.*\});/s);
    if (!data) {
      const signedOut = !!document.querySelector('a[href*="ServiceLogin"], ytd-button-renderer a[href*="accounts.google.com"]');
      return { error: signedOut ? 'You are not signed in to YouTube in this Chrome profile.' : 'Could not read the subscriptions page.' };
    }
    let cont = extract(data, out);
    const cfg = {};
    for (const s of document.querySelectorAll('script')) for (const m of s.textContent.matchAll(/ytcfg\.set\((\{.*?\})\);/gs)) { try { Object.assign(cfg, JSON.parse(m[1])); } catch (e) { /* */ } }
    let pages = 0, note = '';
    while (cont && pages < 60) {
      pages++;
      try {
        const auth = await sapisidHash();
        const r = await fetch(`/youtubei/v1/browse?prettyPrint=false`, {
          method: 'POST', credentials: 'include',
          headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth, 'X-Origin': 'https://www.youtube.com', 'X-Goog-AuthUser': '0' } : {}) },
          body: JSON.stringify({ context: cfg.INNERTUBE_CONTEXT, continuation: cont }),
        });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        cont = extract(await r.json(), out);
      } catch (e) {
        note = 'Could not load every page (' + e.message + '); scrolled the page instead.';
        for (let i = 0; i < 25; i++) { window.scrollTo(0, document.documentElement.scrollHeight); await sleep(900); }
        domFallback(out);
        break;
      }
    }
    if (!out.size) {
      const signedOut = /"LOGGED_IN":false/.test(JSON.stringify(cfg));
      return { error: signedOut ? 'You are not signed in to YouTube in this Chrome profile.' : 'No subscriptions found on youtube.com/feed/channels.' };
    }
    return { channels: [...out.values()], note };
  }

  chrome.runtime.sendMessage({ cmd: 'hello' }).then(async (r) => {
    if (!r || r.job !== 'ytsubs') return;
    let result;
    try { result = await collect(); } catch (e) { result = { error: String(e.message || e) }; }
    chrome.runtime.sendMessage({ cmd: 'jobResult', result });
  }).catch(() => {});
})();
