import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FRIEND_LINK, FRIEND_MESSAGE } from '../src/tellFriend';
test('Tell a friend carries one plain address: no tag, no code', () => {
  assert.deepEqual(FRIEND_MESSAGE.match(/https?:\S+/g), [FRIEND_LINK]);
  const u = new URL(FRIEND_LINK);
  assert.equal(u.search + u.hash, ''); assert.equal(u.pathname, '/');
});
