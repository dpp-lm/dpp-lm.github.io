import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { diversity, quality } from '../js/vendor/dpp.js';
import { makePool, windowIndices, select, describe, seedFor, tFromPos, posFromT, mergeDuplicates } from '../js/w-samples-lib.js';

const dir = new URL('../data/samples/', import.meta.url);
const load = (id) => {
  const j = JSON.parse(fs.readFileSync(new URL(id + '.json', dir)));
  const b = fs.readFileSync(new URL(id + '.G.bin', dir));
  return makePool(j, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};
const pool = load('gift');

test('describe reproduces diversity and quality of dpp.js on a fixture', () => {
  const S = [0, 1, 2, 3, 4];
  const d = describe(pool, S);
  assert.equal(d.diversity, diversity(pool.G, pool.N, S));
  assert.equal(d.quality, quality(pool.logp, S));
  assert.ok(Number.isFinite(d.diversity) && d.diversity < 0);
  assert.equal(d.sim[1][1], pool.G[1 * pool.N + 1]);
});

test('duplicate strings give -Infinity diversity and a marker', () => {
  const samples = [{ text: 'a' }, { text: 'b' }, { text: 'a' }];
  const G = Float64Array.from([1, 0.2, 0.9, 0.2, 1, 0.1, 0.9, 0.1, 1]);
  const H = mergeDuplicates(samples, G);
  assert.equal(H[2 * 3 + 0], 1);
  const p = { N: 3, G: H, texts: ['a', 'b', 'a'], logp: [-1, -2, -1] };
  const d = describe(p, [0, 1, 2]);
  assert.equal(d.diversity, -Infinity);
  assert.deepEqual(d.same, [-1, -1, 0]);
  assert.ok(d.hasDuplicate);
});

test('consecutive-draw windows wrap at N', () => {
  assert.deepEqual(windowIndices(0, 5, 200), [0, 1, 2, 3, 4]);
  assert.deepEqual(windowIndices(1, 5, 200), [5, 6, 7, 8, 9]);
  assert.deepEqual(windowIndices(39, 5, 200), [195, 196, 197, 198, 199]);
  assert.deepEqual(windowIndices(40, 5, 200), [0, 1, 2, 3, 4]);
  assert.deepEqual(windowIndices(26, 7, 200), [182 % 200, 183, 184, 185, 186, 187, 188]);
  assert.deepEqual(windowIndices(28, 7, 200), [196, 197, 198, 199, 0, 1, 2]);
});

test('MAP selection is deterministic and has K distinct strings', () => {
  const a = select(pool, { mode: 'map', T: 10, K: 5, seed: 1 });
  const b = select(pool, { mode: 'map', T: 10, K: 5, seed: 99 });
  assert.deepEqual(a, b);
  assert.equal(new Set(a.map((i) => pool.texts[i])).size, 5);
});

test('Sample selection has K distinct strings and repeats for the same call', () => {
  for (const K of [3, 5, 8]) for (let c = 0; c < 6; c++) {
    const args = { mode: 'sample', T: 0.8, K, seed: seedFor(0, K, c) };
    const s = select(pool, args);
    assert.equal(s.length, K);
    assert.equal(new Set(s.map((i) => pool.texts[i])).size, K);
    assert.deepEqual(select(pool, args), s);
  }
  const x = select(pool, { mode: 'sample', T: 0.8, K: 5, seed: seedFor(0, 5, 0) });
  const y = select(pool, { mode: 'sample', T: 0.8, K: 5, seed: seedFor(0, 5, 1) });
  assert.notDeepEqual(x, y);
});

test('temperature slider mapping round-trips over the stated ranges', () => {
  assert.ok(Math.abs(tFromPos('sample', 0) - 0.43) < 1e-12 && Math.abs(tFromPos('sample', 1) - 1.22) < 1e-12);
  assert.ok(Math.abs(tFromPos('map', 0) - 1) < 1e-12 && Math.abs(tFromPos('map', 1) - 500) < 1e-9);
  for (const m of ['sample', 'map']) assert.ok(Math.abs(posFromT(m, tFromPos(m, 0.37)) - 0.37) < 1e-12);
});

import { ideaSegments, ideaColors } from '../js/w-samples-lib.js';
test('ideaSegments marks every occurrence, keeps the text, is case-sensitive', () => {
  const text = 'A photo album, a Photo album and another photo album.';
  const segs = ideaSegments(text, [['photo album', 'pa']]);
  assert.equal(segs.map((s) => s.t).join(''), text);
  assert.deepEqual(segs.filter((s) => s.idea).map((s) => s.t), ['photo album', 'photo album']);
  const none = ideaSegments('Nothing here', [['plant', 'pl']]);
  assert.deepEqual(none, [{ t: 'Nothing here', idea: null }]);
  assert.deepEqual(ideaSegments('x', []), [{ t: 'x', idea: null }]);
});
test('ideaSegments resolves overlaps left to right, longer phrase first', () => {
  const segs = ideaSegments('a photo album b', [['photo', 'p'], ['photo album', 'pa'], ['album b', 'ab']]);
  assert.deepEqual(segs.filter((s) => s.idea).map((s) => [s.t, s.idea]), [['photo album', 'pa']]);
  assert.equal(segs.map((s) => s.t).join(''), 'a photo album b');
});
test('ideaColors ranks ideas by answer count, ties by first appearance (A before B), top 8 only', () => {
  const sp = { a1: [['x', 'red'], ['y', 'big']], a2: [['y', 'big']], b1: [['k', 'kite'], ['x', 'red']], b2: [['y', 'big']], a3: [['b', 'ball'], ['b2', 'ball']] };
  const m = ideaColors(['a1', 'a2', 'a3'], ['b1', 'b2'], (t) => sp[t]);
  // big 3, red 2, ball 1 (A3) before kite 1 (B1)
  assert.deepEqual([...m], [['big', 1], ['red', 2], ['ball', 3], ['kite', 4]]);
  assert.deepEqual([...ideaColors(['a1', 'a1'], [], (t) => sp[t])], [['red', 1], ['big', 2]]);   // duplicate counts each time; tie by appearance
  const ids = Array.from({ length: 9 }, (_, i) => 'i' + i);
  const c = ideaColors(['t'], [], () => ids.map((id) => ['p', id]));
  assert.deepEqual(ids.map((id) => c.get(id)), [1, 2, 3, 4, 5, 6, 7, 8, undefined]);
  assert.equal(ideaColors([], [], () => []).size, 0);
});
