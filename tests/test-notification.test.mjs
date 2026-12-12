import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HINT } from '../extension/test-notification.js';

const read = (f) => readFileSync(new URL('../extension/' + f, import.meta.url), 'utf8');

test('manifest is 0.1.1 and keeps notifications permission', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.version, '0.1.1');
  assert.ok(m.permissions.includes('notifications'));
});
test('every HTML page declares utf-8 charset', () => {
  for (const f of ['options.html', 'popup.html', 'history.html', 'offscreen.html']) assert.match(read(f), /<meta charset="utf-8">/, f);
});
test('test notification button exists on options and popup, wired to the worker', () => {
  assert.match(read('options.html'), /id="testNotif"/);
  assert.match(read('popup.html'), /id="testNotif"/);
  assert.match(read('options.js'), /test-notification\.js/);
  assert.match(read('popup.js'), /test-notification\.js/);
  assert.match(read('background.js'), /case 'testNotification'/);
  assert.match(read('background.js'), /getPermissionLevel/);
});
test('hint text names Windows and Mac notification settings', () => {
  assert.match(HINT, /Windows: Settings > System > Notifications/);
  assert.match(HINT, /Do not disturb/);
  assert.match(HINT, /Mac: System Settings > Notifications > Google Chrome/);
  assert.ok(!/Ã|Â|â€/.test(HINT));
});
