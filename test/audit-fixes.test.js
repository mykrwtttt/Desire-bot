import test from 'node:test';
import assert from 'node:assert/strict';
import { nicknameWithRank, rankLabel } from '../src/lib/rank.js';
import { isProgressPhoto } from '../src/lib/streak.js';

test('nickname keeps full rank suffix within 32 chars', () => {
  const n = nicknameWithRank('a'.repeat(40), 'SS');
  assert.equal(n.length, 32);
  assert.ok(n.endsWith('[SS Rank]'));
});

test('rank label is plain, no prestige star (prestige removed)', () => {
  assert.equal(rankLabel('SS'), 'SS');
  assert.equal(rankLabel('A'), 'A');
  assert.equal(rankLabel(''), 'E');
  assert.equal(rankLabel(undefined), 'E');
  const nick = nicknameWithRank('a'.repeat(40), 'SS');
  assert.ok(nick.length <= 32);
  assert.ok(nick.endsWith('[SS Rank]'));
  assert.doesNotMatch(nick, /★/);
});

test('gif and tiny images are not progress photos', () => {
  assert.equal(isProgressPhoto({ name: 'a.gif', contentType: 'image/gif' }), false);
  assert.equal(isProgressPhoto({ name: 'a.png', contentType: 'image/png',
    width: 50, height: 50, size: 50000 }), false);
  assert.equal(isProgressPhoto({ name: 'a.jpg', contentType: 'image/jpeg',
    width: 1080, height: 1080, size: 200000 }), true);
});
