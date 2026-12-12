import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import {
  parseTelegram, parseYouTubeFeed, resolveChannelFromHtml, extractYtInitialData, extractChannels, parseYouTubeInput,
  normalizeTelegramChannel, normalizeXHandle, parseXApiTweets, extractWebBlocks, diffBlocks, parseLengthSeconds, parseCount,
} from '../extension/lib/parsers.js';

const { DOMParser } = new JSDOM('').window;
const fx = (f) => readFileSync(new URL('./fixtures/' + f, import.meta.url), 'utf8');

test('telegram t.me/s parsing', () => {
  const { channelTitle, items } = parseTelegram(fx('tg_durov.html'), DOMParser);
  assert.ok(channelTitle.length > 0);
  assert.equal(items.length, 20);
  const last = items[items.length - 1];
  assert.match(last.id, /^durov\/\d+$/);
  assert.equal(last.url, 'https://t.me/' + last.id);
  assert.match(last.text, /AI lets you build an app/);
  assert.ok(last.text.includes('\n'), 'line breaks kept');
  assert.equal(last.hasMedia, true);
  assert.ok(last.views > 1000);
  assert.ok(last.ts > Date.parse('2020-01-01'));
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
});
test('telegram input normalisation', () => {
  for (const s of ['@durov', 'durov', 'https://t.me/durov', 't.me/s/durov', 'https://t.me/durov/584']) assert.equal(normalizeTelegramChannel(s), 'durov');
  assert.equal(normalizeTelegramChannel('bad name!'), '');
});
test('youtube RSS parsing incl. shorts', () => {
  const { channelTitle, items } = parseYouTubeFeed(fx('yt_feed.xml'), DOMParser);
  assert.equal(channelTitle, 'Marques Brownlee');
  assert.equal(items.length, 15);
  const short = items.find((i) => i.id === 'E-LHnS-93Do');
  assert.equal(short.isShort, true); assert.equal(short.title, '10Gbps!'); assert.ok(short.views > 0);
  const vid = items.find((i) => i.id === 'm4sSThxGQL4');
  assert.equal(vid.isShort, false); assert.equal(vid.url, 'https://www.youtube.com/watch?v=m4sSThxGQL4');
  assert.match(vid.text, /Motorola|Moto/);
});
test('youtube channel page -> channel id', () => {
  const info = resolveChannelFromHtml(fx('yt_channel_page.html'));
  assert.equal(info.channelId, 'UCBJycsmduvYEL83R_U4JriQ');
  assert.equal(info.name, 'Marques Brownlee');
  assert.ok(info.avatar.startsWith('https://'));
});
test('youtube input parsing', () => {
  assert.deepEqual(parseYouTubeInput('UCBJycsmduvYEL83R_U4JriQ'), { channelId: 'UCBJycsmduvYEL83R_U4JriQ' });
  assert.deepEqual(parseYouTubeInput('https://www.youtube.com/channel/UCBJycsmduvYEL83R_U4JriQ/videos'), { channelId: 'UCBJycsmduvYEL83R_U4JriQ' });
  assert.deepEqual(parseYouTubeInput('@mkbhd'), { url: 'https://www.youtube.com/@mkbhd' });
  assert.deepEqual(parseYouTubeInput('https://youtube.com/@mkbhd/videos'), { url: 'https://www.youtube.com/@mkbhd' });
  assert.equal(parseYouTubeInput('???'), null);
});
test('youtube search results (lockupViewModel) -> channels', () => {
  const data = extractYtInitialData(fx('yt_search.html'));
  const { channels } = extractChannels(data);
  assert.ok(channels.length >= 10);
  const cz = channels.find((c) => c.channelId === 'UCFQMnBA3CS502aghlcr0_aw');
  assert.equal(cz.name, 'Coffeezilla'); assert.equal(cz.handle, '@Coffeezilla'); assert.ok(cz.avatar.startsWith('https://'));
});
test('youtube subscriptions page (channelRenderer) -> channels + continuation', () => {
  const { channels, continuation } = extractChannels(JSON.parse(fx('yt_feed_channels.json')));
  assert.equal(channels.length, 2);
  assert.equal(continuation, 'CONT_TOKEN_123');
  assert.equal(channels[0].handle, '@Coffeezilla'); assert.equal(channels[0].avatar, 'https://yt3.ggpht.com/a=s176');
  assert.equal(channels[1].name, 'Marques Brownlee'); assert.equal(channels[1].handle, '@mkbhd');
});
test('watch page length', () => {
  assert.equal(parseLengthSeconds('..."lengthSeconds":"634",...'), 634);
  assert.equal(parseLengthSeconds('<meta itemprop="duration" content="PT1H2M3S">'), 3723);
  assert.equal(parseLengthSeconds('nothing'), undefined);
});
test('x handles and API mapping', () => {
  for (const s of ['@solana', 'solana', 'https://x.com/solana', 'twitter.com/solana/status/1']) assert.equal(normalizeXHandle(s), 'solana');
  assert.equal(normalizeXHandle('waytoolonghandle_123'), '');
  const items = parseXApiTweets(JSON.parse(fx('x_api_tweets.json')), 'solana');
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((i) => [i.isReply, i.isRepost, i.hasLink, i.hasMedia]), [[false, false, true, false], [true, false, false, false], [false, true, false, true]]);
  assert.equal(items[0].likes, 120); assert.equal(items[0].views, 5000); assert.equal(items[0].url, 'https://x.com/solana/status/1001');
});
test('counts', () => {
  assert.equal(parseCount('772K'), 772000); assert.equal(parseCount('1.2M views'), 1200000); assert.equal(parseCount('1,234 Likes'), 1234);
});
test('website extraction + diff', () => {
  const url = 'https://example.com/news';
  const v1 = extractWebBlocks(fx('web_v1.html'), '', url, DOMParser);
  assert.equal(v1.title, 'Example Announcements');
  assert.ok(v1.blocks.some((b) => b.text === 'Mainnet upgrade scheduled' && b.href === 'https://example.com/p/1'));
  assert.ok(!v1.blocks.some((b) => /tracking/.test(b.text)), 'scripts stripped');
  const v2 = extractWebBlocks(fx('web_v2.html'), '', url, DOMParser);
  const added = diffBlocks(v1.blocks.map((b) => b.text), v2.blocks, url);
  assert.equal(added.length, 1);
  assert.match(added[0].text, /\$EXM launches/); assert.equal(added[0].url, 'https://example.com/p/3');
  assert.match(added[0].id, /^w:/);
  // selector restricts to the list
  const sel = extractWebBlocks(fx('web_v2.html'), '.news li', url, DOMParser);
  assert.equal(sel.blocks.length, 3);
  assert.throws(() => extractWebBlocks('<p>x</p>', '[[bad', url, DOMParser), /Invalid CSS selector/);
  // unchanged page -> no items
  assert.equal(diffBlocks(v2.blocks.map((b) => b.text), v2.blocks, url).length, 0);
});
