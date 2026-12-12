import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, findSolanaAddresses, findEvmAddresses, findCashtags, inQuietHours, normalizeRules } from '../extension/lib/rules.js';

const SOL = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const PUMP = '8Mi9E1V2bdPeAaRkR5yxUsAvpzP6UBUEEUrYmgKNpump';
const EVM = '0x6B175474E89094C44Da98b954EedeAC495271d0F';

test('no rules passes everything', () => {
  assert.equal(evaluate({}, { text: 'hello' }).matched, true);
});
test('include any / all, case-insensitive by default', () => {
  assert.equal(evaluate({ include: 'Airdrop, launch' }, { text: 'big AIRDROP soon' }).matched, true);
  assert.equal(evaluate({ include: ['airdrop', 'launch'], includeMode: 'all' }, { text: 'airdrop soon' }).matched, false);
  assert.equal(evaluate({ include: ['airdrop', 'launch'], includeMode: 'all' }, { text: 'Airdrop + LAUNCH' }).matched, true);
  assert.equal(evaluate({ include: ['Airdrop'], caseSensitive: true }, { text: 'airdrop' }).matched, false);
});
test('whole words', () => {
  assert.equal(evaluate({ include: ['sol'], wholeWords: true }, { text: 'solution' }).matched, false);
  assert.equal(evaluate({ include: ['sol'], wholeWords: true }, { text: 'buy SOL now' }).matched, true);
});
test('exclude wins', () => {
  const r = evaluate({ include: ['launch'], exclude: ['giveaway'] }, { text: 'Launch GIVEAWAY' });
  assert.equal(r.matched, false); assert.match(r.reason, /giveaway/);
});
test('regex, invalid regex', () => {
  assert.equal(evaluate({ regex: '\\bmint(ed)?\\b' }, { text: 'Just MINTED it' }).matched, true);
  assert.equal(evaluate({ regex: '(' }, { text: 'x' }).reason, 'invalid regex');
});
test('contract address detection', () => {
  assert.deepEqual(findSolanaAddresses(`ca ${SOL} and ${PUMP}`), [SOL, PUMP]);
  assert.deepEqual(findSolanaAddresses('thisisaverylongenglishwordwithoutdigitsatallxx'), []);
  assert.deepEqual(findEvmAddresses(`token ${EVM}.`), [EVM]);
  assert.deepEqual(findEvmAddresses('0x123'), []);
  assert.equal(evaluate({ contract: 'sol' }, { text: `CA: ${PUMP}` }).matched, true);
  assert.equal(evaluate({ contract: 'sol' }, { text: `CA: ${EVM}` }).matched, false);
  assert.equal(evaluate({ contract: 'evm' }, { text: `CA: ${EVM}` }).matched, true);
  assert.equal(evaluate({ contract: 'any' }, { text: 'no address here' }).matched, false);
  // EVM address must not also count as Solana
  assert.deepEqual(findSolanaAddresses(EVM), []);
});
test('cashtags', () => {
  assert.deepEqual(findCashtags('$sol $BONK, $100 and US$5 $WIF.'), ['SOL', 'BONK', 'WIF']);
  assert.equal(evaluate({ cashtags: '$bonk, WIF' }, { text: 'aping $BONK' }).matched, true);
  assert.equal(evaluate({ cashtags: ['BONK'] }, { text: 'aping $PEPE' }).matched, false);
  assert.equal(evaluate({ requireCashtag: true }, { text: 'no tags' }).matched, false);
  assert.equal(evaluate({ requireCashtag: true }, { text: '$JUP up' }).matched, true);
});
test('link and media', () => {
  assert.equal(evaluate({ requireLink: true }, { text: 'x', hasLink: false }).matched, false);
  assert.equal(evaluate({ requireMedia: true }, { text: 'x', hasMedia: true }).matched, true);
});
test('X replies / reposts / likes / views', () => {
  assert.equal(evaluate({ allowReplies: false }, { text: 'x', isReply: true }, 'x').matched, false);
  assert.equal(evaluate({ allowReposts: false }, { text: 'x', isRepost: true }, 'x').matched, false);
  assert.equal(evaluate({ minLikes: 100 }, { text: 'x', likes: 50 }, 'x').matched, false);
  assert.equal(evaluate({ minLikes: 100 }, { text: 'x', likes: 150 }, 'x').matched, true);
  assert.equal(evaluate({ minViews: 1000 }, { text: 'x' }, 'x').reason, 'views not readable');
  // X filters don't apply to telegram
  assert.equal(evaluate({ allowReplies: false }, { text: 'x', isReply: true }, 'telegram').matched, true);
});
test('YouTube shorts and length', () => {
  assert.equal(evaluate({ skipShorts: true }, { title: 'a', isShort: true }, 'youtube').matched, false);
  assert.equal(evaluate({ minDurationSec: 300 }, { title: 'a', durationSec: 120 }, 'youtube').matched, false);
  assert.equal(evaluate({ minDurationSec: 300 }, { title: 'a', durationSec: 900 }, 'youtube').matched, true);
  assert.equal(evaluate({ minDurationSec: 300 }, { title: 'a', isShort: true }, 'youtube').matched, false);
});
test('quiet hours across midnight', () => {
  const q = { enabled: true, start: '23:00', end: '07:00' };
  const at = (h, m = 0) => new Date(2026, 11, 11, h, m);
  assert.equal(inQuietHours(q, at(23, 30)), true);
  assert.equal(inQuietHours(q, at(3)), true);
  assert.equal(inQuietHours(q, at(7)), false);
  assert.equal(inQuietHours(q, at(12)), false);
  assert.equal(inQuietHours({ ...q, start: '09:00', end: '17:00' }, at(12)), true);
  assert.equal(inQuietHours({ ...q, enabled: false }, at(3)), false);
});
test('normalizeRules parses strings', () => {
  const r = normalizeRules({ include: 'a,\n b ,', cashtags: '$sol, bonk', minLikes: '-5' });
  assert.deepEqual(r.include, ['a', 'b']); assert.deepEqual(r.cashtags, ['SOL', 'BONK']); assert.equal(r.minLikes, 0);
});
