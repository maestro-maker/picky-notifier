import test from 'node:test';
import assert from 'node:assert/strict';
import { filterNew, markSeen, isSeen, hashString } from '../extension/lib/dedup.js';

test('filterNew drops seen ids and in-batch duplicates', () => {
  const seen = { a: ['1', '2'] };
  const out = filterNew(seen, 'a', [{ id: '1' }, { id: '3' }, { id: '3' }, { id: '4' }, {}]);
  assert.deepEqual(out.map((i) => i.id), ['3', '4']);
});
test('markSeen caps and keeps newest', () => {
  const seen = {};
  markSeen(seen, 'a', ['1', '2', '3'], 4);
  markSeen(seen, 'a', ['4', '5'], 4);
  assert.deepEqual(seen.a, ['2', '3', '4', '5']);
  assert.ok(isSeen(seen, 'a', '5')); assert.ok(!isSeen(seen, 'a', '1')); assert.ok(!isSeen(seen, 'b', '5'));
  markSeen(seen, 'a', ['3'], 4);
  assert.deepEqual(seen.a, ['2', '4', '5', '3']);
});
test('second pass over same items yields nothing new', () => {
  const seen = {}; const items = [{ id: 'x' }, { id: 'y' }];
  markSeen(seen, 's', filterNew(seen, 's', items).map((i) => i.id));
  assert.equal(filterNew(seen, 's', items).length, 0);
});
test('hashString stable and distinct', () => {
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
});
