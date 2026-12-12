// Picky Notifier – x.com content script.
// Reads posts as they render in the user's own logged-in X tabs and passes them to the
// extension (data stays local). Also runs the optional "background scan" and the
// "pick from accounts I follow" collector when the worker asks for it.
(() => {
  if (window.__pnX) return; window.__pnX = true;
  const sent = new Set();
  let queue = [];
  let flushTimer = null;

  const num = (s) => {
    if (!s) return undefined;
    const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
    if (!m) return undefined;
    return Math.round(parseFloat(m[1]) * ({ K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1));
  };

  function parseArticle(a) {
    const timeEl = a.querySelector('a[href*="/status/"] time');
    const link = timeEl && timeEl.closest('a');
    if (!link) return null;
    const m = link.getAttribute('href').match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d+)/);
    if (!m) return null;
    const textEl = a.querySelector('[data-testid="tweetText"]');
    const ctx = a.querySelector('[data-testid="socialContext"]');
    const ctxText = ctx ? ctx.innerText : '';
    let repostedBy = '';
    if (/repost/i.test(ctxText)) {
      const l = ctx.closest('a') || ctx.querySelector('a') || a.querySelector('a[href^="/"][role="link"]');
      const rm = l && (l.getAttribute('href') || '').match(/^\/([A-Za-z0-9_]{1,15})$/);
      repostedBy = rm ? rm[1].toLowerCase() : '';
    }
    const likeBtn = a.querySelector('[data-testid="like"],[data-testid="unlike"]');
    const viewsEl = a.querySelector('a[href$="/analytics"]');
    const links = textEl ? [...textEl.querySelectorAll('a[href]')].map((x) => x.href).filter((h) => /^https?:\/\/(t\.co|(?!x\.com|twitter\.com))/.test(h)) : [];
    return {
      id: m[2],
      author: m[1].toLowerCase(),
      text: textEl ? textEl.innerText : '',
      url: 'https://x.com/' + m[1] + '/status/' + m[2],
      ts: Date.parse(timeEl.getAttribute('datetime')) || undefined,
      isRepost: /repost/i.test(ctxText),
      repostedBy,
      isReply: /Replying to/i.test(a.innerText.slice(0, 400)),
      hasMedia: !!a.querySelector('[data-testid="tweetPhoto"],[data-testid="videoPlayer"],[data-testid="videoComponent"]'),
      hasLink: links.length > 0 || !!a.querySelector('[data-testid="card.wrapper"]'),
      likes: likeBtn ? num(likeBtn.getAttribute('aria-label')) ?? 0 : undefined,
      views: viewsEl ? num(viewsEl.getAttribute('aria-label')) : undefined,
    };
  }

  function scan() {
    for (const a of document.querySelectorAll('article[data-testid="tweet"]')) {
      let it;
      try { it = parseArticle(a); } catch (e) { continue; }
      if (!it || sent.has(it.id)) continue;
      sent.add(it.id);
      queue.push(it);
    }
    if (queue.length && !flushTimer) flushTimer = setTimeout(flush, 1500);
  }

  function flush() {
    flushTimer = null;
    const items = queue; queue = [];
    if (!items.length) return;
    try { chrome.runtime.sendMessage({ cmd: 'xItems', items }); } catch (e) { /* extension reloaded */ }
  }

  new MutationObserver(() => { clearTimeout(scan.t); scan.t = setTimeout(scan, 400); })
    .observe(document.documentElement, { childList: true, subtree: true });
  setTimeout(scan, 1500);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function backgroundScan() {
    for (let i = 0; i < 6; i++) { await sleep(2500); scan(); window.scrollBy(0, 1200); }
    await sleep(2000); scan(); flush();
    chrome.runtime.sendMessage({ cmd: 'jobResult', result: { ok: true } });
  }

  async function collectFollowing() {
    if (!/\/following\/?$/.test(location.pathname)) {
      // Find the signed-in user's own handle from the side bar, then go to their following page.
      for (let i = 0; i < 20; i++) {
        const p = document.querySelector('a[data-testid="AppTabBar_Profile_Link"]');
        if (p) { location.assign(p.getAttribute('href') + '/following'); return; }
        await sleep(500);
      }
      chrome.runtime.sendMessage({ cmd: 'jobResult', result: { error: 'Could not find your profile – are you signed in to X in this Chrome profile?' } });
      return;
    }
    const accounts = new Map();
    let still = 0;
    const t0 = Date.now();
    while (still < 4 && Date.now() - t0 < 150000 && accounts.size < 5000) {
      await sleep(1600);
      const before = accounts.size;
      for (const c of document.querySelectorAll('[data-testid="UserCell"]')) {
        const l = [...c.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href')).find((h) => /^\/[A-Za-z0-9_]{1,15}$/.test(h));
        if (!l) continue;
        const handle = l.slice(1);
        if (accounts.has(handle.toLowerCase())) continue;
        const img = c.querySelector('img[src*="profile_images"]');
        const nameEl = c.querySelector('a[href="' + l + '"] span') || c.querySelector('span');
        accounts.set(handle.toLowerCase(), { handle, name: nameEl ? nameEl.innerText.split('\n')[0] : handle, avatar: img ? img.src : '' });
      }
      still = accounts.size === before ? still + 1 : 0;
      window.scrollBy(0, 2500);
    }
    chrome.runtime.sendMessage({ cmd: 'jobResult', result: { accounts: [...accounts.values()], partial: Date.now() - t0 >= 150000 } });
  }

  chrome.runtime.sendMessage({ cmd: 'hello' }).then((r) => {
    if (!r || !r.job) return;
    if (r.job === 'xscan') backgroundScan();
    if (r.job === 'xfollowing') collectFollowing();
  }).catch(() => {});
})();
