// Source parsers. HTML/XML parsers take a DOMParser constructor so the same code runs
// in the extension's offscreen document and in Node tests (jsdom).
import './extract.js';
import { hashString } from './dedup.js';

const clean = (s) => String(s || '').replace(/[ \t\f\v\u00a0]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

export function parseCount(s) {
  if (s == null) return undefined;
  const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return undefined;
  const mult = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] || '').toUpperCase()] || 1;
  return Math.round(parseFloat(m[1]) * mult);
}

/* ---------------- Telegram ---------------- */
export function normalizeTelegramChannel(input) {
  let s = String(input || '').trim();
  s = s.replace(/^https?:\/\//, '').replace(/^(www\.)?(t\.me|telegram\.me)\/(s\/)?/i, '').replace(/^@/, '');
  s = s.split(/[/?#]/)[0];
  return /^[A-Za-z0-9_]{4,64}$/.test(s) ? s : '';
}

export function parseTelegram(html, DOMParserImpl) {
  const doc = new DOMParserImpl().parseFromString(html, 'text/html');
  const titleEl = doc.querySelector('.tgme_channel_info_header_title');
  const channelTitle = clean(titleEl && titleEl.textContent);
  const items = [];
  for (const m of doc.querySelectorAll('.tgme_widget_message[data-post]')) {
    const post = m.getAttribute('data-post');
    const textEl = m.querySelector('.tgme_widget_message_text');
    let text = '';
    const links = [];
    if (textEl) {
      const c = textEl.cloneNode(true);
      c.querySelectorAll('br').forEach((b) => b.replaceWith('\n'));
      text = clean(c.textContent);
      textEl.querySelectorAll('a[href]').forEach((a) => {
        const h = a.getAttribute('href');
        if (/^https?:/i.test(h)) links.push(h);
      });
    }
    const preview = m.querySelector('a.tgme_widget_message_link_preview');
    if (preview) links.push(preview.getAttribute('href'));
    const hasMedia = !!m.querySelector('.tgme_widget_message_photo_wrap, .tgme_widget_message_video_player, .tgme_widget_message_video, .tgme_widget_message_document_wrap, .tgme_widget_message_roundvideo_player, .tgme_widget_message_voice_player, .tgme_widget_message_sticker_wrap');
    const time = m.querySelector('.tgme_widget_message_date time[datetime], time[datetime]');
    const views = m.querySelector('.tgme_widget_message_views');
    items.push({
      id: post,
      title: channelTitle,
      text,
      url: 'https://t.me/' + post,
      links,
      hasLink: links.length > 0,
      hasMedia,
      isRepost: !!m.querySelector('.tgme_widget_message_forwarded_from'),
      isReply: !!m.querySelector('.tgme_widget_message_reply'),
      views: views ? parseCount(views.textContent) : undefined,
      ts: time ? Date.parse(time.getAttribute('datetime')) : undefined,
    });
  }
  return { channelTitle, items };
}

/* ---------------- YouTube ---------------- */
export function parseYouTubeInput(input) {
  const s = String(input || '').trim();
  let m;
  if ((m = s.match(/^(UC[\w-]{22})$/))) return { channelId: m[1] };
  if ((m = s.match(/youtube\.com\/channel\/(UC[\w-]{22})/i))) return { channelId: m[1] };
  if ((m = s.match(/^@([\w.\-·]{2,100})$/))) return { url: `https://www.youtube.com/@${m[1]}` };
  if ((m = s.match(/youtube\.com\/(@[^/?#]+)/i))) return { url: `https://www.youtube.com/${m[1]}` };
  if ((m = s.match(/youtube\.com\/((?:c|user)\/[^/?#]+)/i))) return { url: `https://www.youtube.com/${m[1]}` };
  if (/^[\w.\-]{3,100}$/.test(s)) return { url: `https://www.youtube.com/@${s}` };
  return null;
}

export function resolveChannelFromHtml(html) {
  let channelId = '';
  let m = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)
    || html.match(/"externalId":"(UC[\w-]{22})"/)
    || html.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/)
    || html.match(/"browseId":"(UC[\w-]{22})"/);
  if (m) channelId = m[1];
  const t = html.match(/<meta property="og:title" content="([^"]*)"/);
  const img = html.match(/<meta property="og:image" content="([^"]*)"/);
  const h = html.match(/"vanityChannelUrl":"https?:\/\/www\.youtube\.com\/(@[^"]+)"/) || html.match(/"canonicalBaseUrl":"\/(@[^"]+)"/);
  return { channelId, name: t ? decodeEntities(t[1]) : '', avatar: img ? img[1] : '', handle: h ? decodeURIComponent(h[1]) : '' };
}

function decodeEntities(s) {
  return s.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

export function parseYouTubeFeed(xml, DOMParserImpl) {
  const doc = new DOMParserImpl().parseFromString(xml, 'text/xml');
  const one = (el, tag) => el.getElementsByTagName(tag)[0];
  const feedTitle = (() => { const t = doc.documentElement && Array.from(doc.documentElement.children).find((c) => c.tagName === 'title'); return t ? t.textContent : ''; })();
  const items = [];
  for (const e of Array.from(doc.getElementsByTagName('entry'))) {
    const vid = (one(e, 'yt:videoId') || {}).textContent;
    if (!vid) continue;
    const link = one(e, 'link');
    const url = link ? link.getAttribute('href') : `https://www.youtube.com/watch?v=${vid}`;
    const stats = one(e, 'media:statistics');
    const desc = (one(e, 'media:description') || {}).textContent || '';
    const thumb = one(e, 'media:thumbnail');
    items.push({
      id: vid,
      title: (one(e, 'title') || {}).textContent || '',
      text: desc,
      url,
      author: ((one(e, 'author') && one(one(e, 'author'), 'name')) || {}).textContent || feedTitle,
      isShort: /\/shorts\//.test(url),
      hasLink: /https?:\/\//.test(desc),
      hasMedia: true,
      views: stats ? Number(stats.getAttribute('views')) : undefined,
      thumbnail: thumb ? thumb.getAttribute('url') : '',
      ts: Date.parse((one(e, 'published') || {}).textContent || '') || undefined,
    });
  }
  return { channelTitle: feedTitle, items };
}

export function parseLengthSeconds(watchHtml) {
  const m = watchHtml.match(/"lengthSeconds":"(\d+)"/) || watchHtml.match(/<meta itemprop="duration" content="PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?"/);
  if (!m) return undefined;
  if (m.length === 2) return Number(m[1]);
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

export function extractYtInitialData(html) {
  const m = html.match(/(?:var ytInitialData|window\["ytInitialData"\])\s*=\s*/);
  if (!m) return null;
  const json = sliceBalancedJson(html, m.index + m[0].length);
  if (!json) return null;
  try { return JSON.parse(json); } catch (e) { return null; }
}

// Returns the JSON object text starting at `start` by matching braces (string-aware).
export function sliceBalancedJson(s, start) {
  if (s[start] !== '{') return '';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return s.slice(start, i + 1);
  }
  return '';
}

export function extractYtcfg(html) {
  const out = {};
  for (const m of html.matchAll(/ytcfg\.set\((\{.*?\})\);/gs)) {
    try { Object.assign(out, JSON.parse(m[1])); } catch (e) { /* ignore */ }
  }
  return out;
}

const fixUrl = (u) => (u && u.startsWith('//') ? 'https:' + u : u || '');
const txt = (t) => (t ? t.simpleText || (t.runs || []).map((r) => r.text).join('') || t.content || '' : '');

/** Walks ytInitialData / browse responses for channel entries and a continuation token. */
export function extractChannels(data) {
  const channels = new Map();
  let continuation = '';
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (o.channelRenderer && o.channelRenderer.channelId) {
      const c = o.channelRenderer;
      const thumbs = (c.thumbnail && c.thumbnail.thumbnails) || [];
      const base = c.navigationEndpoint && c.navigationEndpoint.browseEndpoint && c.navigationEndpoint.browseEndpoint.canonicalBaseUrl;
      let handle = base && base.startsWith('/@') ? base.slice(1) : '';
      const sub = txt(c.subscriberCountText);
      if (!handle && sub.startsWith('@')) handle = sub;
      channels.set(c.channelId, { channelId: c.channelId, name: txt(c.title), avatar: fixUrl(thumbs.length ? thumbs[thumbs.length - 1].url : ''), handle: decodeURIComponent(handle) });
    }
    if (o.lockupViewModel && o.lockupViewModel.contentType === 'LOCKUP_CONTENT_TYPE_CHANNEL') {
      const l = o.lockupViewModel;
      const id = l.contentId;
      let avatar = '', handle = '';
      try { const s = l.contentImage.decoratedAvatarViewModel.avatar.avatarViewModel.image.sources; avatar = fixUrl(s[s.length - 1].url); } catch (e) { /* none */ }
      try { handle = l.contentImage.decoratedAvatarViewModel.rendererContext.commandContext.onTap.innertubeCommand.browseEndpoint.canonicalBaseUrl.replace(/^\//, ''); } catch (e) { /* none */ }
      const name = (l.metadata && l.metadata.lockupMetadataViewModel && txt(l.metadata.lockupMetadataViewModel.title)) || '';
      if (id && id.startsWith('UC')) channels.set(id, { channelId: id, name, avatar, handle: decodeURIComponent(handle) });
    }
    if (!continuation && o.continuationCommand && o.continuationCommand.token) continuation = o.continuationCommand.token;
    for (const k in o) if (k !== 'channelRenderer' && k !== 'lockupViewModel') walk(o[k]);
  };
  walk(data);
  return { channels: [...channels.values()], continuation };
}

/* ---------------- X ---------------- */
export function normalizeXHandle(input) {
  let s = String(input || '').trim();
  s = s.replace(/^https?:\/\//, '').replace(/^(www\.|mobile\.)?(x|twitter)\.com\//i, '').replace(/^@/, '');
  s = s.split(/[/?#]/)[0];
  return /^[A-Za-z0-9_]{1,15}$/.test(s) ? s : '';
}

// Map an X API v2 /users/:id/tweets response to items.
export function parseXApiTweets(json, handle) {
  const media = new Set(((json.includes && json.includes.media) || []).map((m) => m.media_key));
  return (json.data || []).map((t) => {
    const refs = t.referenced_tweets || [];
    const urls = ((t.entities && t.entities.urls) || []).filter((u) => !(u.media_key && media.has(u.media_key)) && !/\/(photo|video)\/\d/.test(u.expanded_url || ''));
    return {
      id: t.id,
      title: '@' + handle,
      text: t.text || '',
      url: `https://x.com/${handle}/status/${t.id}`,
      author: handle.toLowerCase(),
      isReply: refs.some((r) => r.type === 'replied_to'),
      isRepost: refs.some((r) => r.type === 'retweeted'),
      hasLink: urls.length > 0,
      hasMedia: !!(t.attachments && t.attachments.media_keys && t.attachments.media_keys.length),
      likes: t.public_metrics ? t.public_metrics.like_count : undefined,
      views: t.public_metrics && typeof t.public_metrics.impression_count === 'number' ? t.public_metrics.impression_count : undefined,
      ts: t.created_at ? Date.parse(t.created_at) : undefined,
    };
  });
}

/* ---------------- Website ---------------- */
export function extractWebBlocks(html, selector, pageUrl, DOMParserImpl) {
  const doc = new DOMParserImpl().parseFromString(html, 'text/html');
  const title = (doc.querySelector('title') || {}).textContent || '';
  return { title: clean(title), blocks: globalThis.PN_extract.extractTextBlocks(doc, selector, pageUrl) };
}

/** Compare a previous snapshot (array of texts) with current blocks; returns added blocks as items. */
export function diffBlocks(prevTexts, blocks, pageUrl) {
  const prev = new Set(prevTexts || []);
  return blocks.filter((b) => !prev.has(b.text)).map((b) => ({
    id: 'w:' + hashString(b.text),
    title: '',
    text: b.text,
    url: b.href || pageUrl,
    hasLink: !!b.href,
    hasMedia: false,
  }));
}
