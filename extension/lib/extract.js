// Website text extraction. Written as a self-contained classic script so it can be
// imported as a module, run in the offscreen document, or injected into a tab.
(function () {
  const BLOCK = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TD', 'TH', 'DT', 'DD', 'BLOCKQUOTE',
    'PRE', 'ARTICLE', 'SECTION', 'DIV', 'TR', 'FIGCAPTION', 'SUMMARY', 'OPTION', 'LABEL', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'TABLE', 'UL', 'OL', 'DL', 'FORM', 'SPAN', 'A']);
  const CONTAINER = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TD', 'TH', 'DT', 'DD', 'BLOCKQUOTE',
    'PRE', 'ARTICLE', 'SECTION', 'DIV', 'TR', 'FIGCAPTION', 'SUMMARY', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'NAV', 'TABLE', 'UL', 'OL', 'DL', 'FORM']);
  const SKIP = 'script,style,noscript,template,svg,iframe,canvas,head,link,meta';

  function clean(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }

  function hasBlockChild(el) {
    for (const c of el.children) if (CONTAINER.has(c.tagName.toUpperCase())) return true;
    return false;
  }

  /**
   * Returns [{ text, href }] of "leaf" text blocks under the selector (or body).
   * pageUrl is used to absolutise links.
   */
  function extractTextBlocks(doc, selector, pageUrl) {
    let roots;
    try { roots = selector ? Array.from(doc.querySelectorAll(selector)) : [doc.body || doc.documentElement]; }
    catch (e) { throw new Error('Invalid CSS selector: ' + selector); }
    roots = roots.filter(Boolean);
    const out = [], seen = new Set();
    const push = (el) => {
      const c = el.cloneNode(true);
      if (c.querySelectorAll) c.querySelectorAll(SKIP).forEach((n) => n.remove());
      c.querySelectorAll && c.querySelectorAll('br').forEach((b) => b.replaceWith(' '));
      const text = clean(c.textContent).slice(0, 1000);
      if (!text || seen.has(text)) return;
      seen.add(text);
      let href = '';
      const a = el.tagName && el.tagName.toUpperCase() === 'A' ? el : el.querySelector && el.querySelector('a[href]');
      if (a) { try { href = new URL(a.getAttribute('href'), pageUrl || undefined).href; } catch (e) { href = ''; } }
      out.push({ text, href });
    };
    for (const root of roots) {
      if (root.closest && root.closest(SKIP)) continue;
      const leaves = [];
      const walk = (el) => {
        const tag = el.tagName ? el.tagName.toUpperCase() : '';
        if (el.matches && el.matches(SKIP)) return;
        if (CONTAINER.has(tag) && !hasBlockChild(el)) { leaves.push(el); return; }
        for (const c of el.children || []) walk(c);
      };
      walk(root);
      if (!leaves.length) push(root); else leaves.forEach(push);
      if (out.length > 3000) break;
    }
    return out.slice(0, 3000);
  }

  const api = { extractTextBlocks };
  globalThis.PN_extract = api;
})();
