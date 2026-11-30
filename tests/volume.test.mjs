import test from 'node:test';
import assert from 'node:assert/strict';
import { TOY } from '../js/toy.js';
import { kernel, logDetSub } from '../js/vendor/dpp.js';
import { pairDet, normalizer, dppPairs, indepPairs, topPair, sin2, length, quality, foldAngle, mostDiversePair, placeLabelsPlane, pairs } from '../js/w-volume-lib.js';

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const close = (a, b, tol = 1e-12) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

test('2-DPP probabilities sum to 1 for several T', () => {
  for (const T of [0.3, 0.5, 1, 2, 5]) {
    const { rows } = dppPairs(TOY, T);
    assert.equal(rows.length, 15);
    close(sum(rows.map((r) => r.prob)), 1);
  }
});

test('determinant equals the 2x2 determinant of the kernel from dot products', () => {
  const T = 1.7;
  const phi = TOY.map((t) => [Math.cos((t.angle * Math.PI) / 180), Math.sin((t.angle * Math.PI) / 180)]);
  const N = TOY.length;
  const G = new Float64Array(N * N);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) G[i * N + j] = phi[i][0] * phi[j][0] + phi[i][1] * phi[j][1];
  const { L } = kernel(G, N, TOY.map((t) => Math.log(quality(t.p, T))));
  // kernel() rescales by the max column; recompute the unscaled L for the direct check.
  const ka = TOY.map((t) => quality(t.p, T));
  for (let i = 0; i < N; i++) {
    for (let j = i + 1; j < N; j++) {
      const lii = ka[i], ljj = ka[j], lij = Math.sqrt(ka[i] * ka[j]) * G[i * N + j];
      close(pairDet(TOY[i], TOY[j], T), lii * ljj - lij * lij, 1e-14);
    }
  }
  // Cholesky log-det on the rescaled kernel differs by the log of the column scales.
  const m = Math.max(...ka.map(Math.log));
  for (const [i, j] of [[0, 2], [1, 4], [3, 5]]) {
    const ld = logDetSub(L, N, [i, j]) + 2 * m;
    close(Math.exp(ld), pairDet(TOY[i], TOY[j], T), 1e-12);
  }
});

test('parallel arrows give zero determinant', () => {
  const a = { p: 0.3, angle: 40 };
  const b = { p: 0.2, angle: 40 };
  assert.equal(pairDet(a, b, 1), 0);
  close(sin2(a, { p: 0.1, angle: 40 + 180 }), 0, 1e-15);
  close(sin2(a, { p: 0.1, angle: 130 }), 1, 1e-15);
});

test('squared parallelogram area from quality-scaled vectors equals the determinant', () => {
  const T = 0.8;
  const [a, b] = [TOY[1], TOY[4]];
  const va = [length(a.p, T) * Math.cos((a.angle * Math.PI) / 180), length(a.p, T) * Math.sin((a.angle * Math.PI) / 180)];
  const vb = [length(b.p, T) * Math.cos((b.angle * Math.PI) / 180), length(b.p, T) * Math.sin((b.angle * Math.PI) / 180)];
  const area = Math.abs(va[0] * vb[1] - va[1] * vb[0]);
  close(area * area, pairDet(a, b, T), 1e-14);
});

test('independent pair probabilities plus the same answer twice sum to 1', () => {
  const { rows, same } = indepPairs(TOY);
  close(sum(rows.map((r) => r.prob)) + same, 1);
  close(same, sum(TOY.map((t) => t.p * t.p)));
});

test('normalizer equals the sum of the pair determinants', () => {
  const T = 1;
  const { rows, z } = dppPairs(TOY, T);
  close(z, normalizer(TOY, T));
  close(z, sum(rows.map((r) => r.det)));
});

test('default configuration: top pairs and the (Photo album, Photo book) probability', () => {
  const { rows } = dppPairs(TOY, 1);
  const ind = indepPairs(TOY).rows;
  const top3 = rows.slice(0, 3).map((r) => `${TOY[r.i].short} + ${TOY[r.j].short}: ${(100 * r.prob).toFixed(1)}%`);
  const np = rows.find((r) => r.i === 0 && r.j === 1);
  const npInd = ind.find((r) => r.i === 0 && r.j === 1);
  console.log('top three at T = 1:', top3.join('; '));
  console.log(`(Photo album, Photo book): 2-DPP ${(100 * np.prob).toFixed(2)}%, independent ${(100 * npInd.prob).toFixed(2)}%`);
  assert.equal(topPair(TOY, 1).i, rows[0].i);
  assert.ok(np.prob < npInd.prob);
});

test('toy numbers at T = 1: normalizer, top pair, album + book', () => {
  const { rows, z } = dppPairs(TOY, 1);
  close(z, 0.220636, 1e-5);
  assert.deepEqual([rows[0].i, rows[0].j], [0, 2]);
  close(rows[0].prob, 0.1561, 1e-3);
  close(rows.find((r) => r.i === 0 && r.j === 1).prob, 0.0048, 1e-3);
});

test('sin2 is exactly 0 for opposite or equal directions and positive for a small angle', () => {
  assert.equal(sin2({ angle: 144 }, { angle: 324 }), 0);
  assert.equal(sin2({ angle: 144 }, { angle: 144 }), 0);
  assert.ok(sin2({ angle: 144 }, { angle: 144.001 }) > 0);
});

test('folded angle is in [0, 180]', () => {
  assert.equal(foldAngle(144, 257), 113);
  assert.equal(foldAngle(264, 17), 113);
  assert.equal(foldAngle(10, 350), 20);
  assert.equal(foldAngle(0, 180), 180);
  assert.equal(foldAngle(359.5, 0.5), 1);
  for (const [i, j] of pairs(6)) { const f = foldAngle(TOY[i].angle, TOY[j].angle); assert.ok(f >= 0 && f <= 180); }
});

test('most diverse pair: largest sin2, ties to the lower index pair, folded angle', () => {
  const m = mostDiversePair(TOY);
  assert.deepEqual([m.i, m.j], [0, 4]);
  assert.equal(m.angle, 113);
  // answers 2 and 5 are also 113 degrees apart
  assert.equal(foldAngle(TOY[2].angle, TOY[5].angle), 113);
  const t = topPair(TOY, 1);
  assert.notDeepEqual([m.i, m.j], [t.i, t.j]);
});

// ---- label placement
const FONT_W = 6.4, LABEL_H = 17, MARGIN = 12;
const REACH = (() => { const l = TOY.map((t) => length(t.p, 5)).sort((a, b) => b - a); return 1 + l[1] / l[0]; })();
function scene(items, T, W, sel) {
  const R = (W / 2 - MARGIN) / REACH, ox = W / 2, oy = W / 2;
  const mx = Math.max(...items.map((it) => length(it.p, T)));
  const tips = items.map((it) => {
    const L = (length(it.p, T) / mx) * R, a = (it.angle * Math.PI) / 180;
    return { x: ox + L * Math.cos(a), y: oy - L * Math.sin(a) };
  });
  const widths = items.map((it) => it.short.length * FONT_W);
  const tw = ['Object', 'Experience', 'Personal', 'Generic'].map((t) => t.length * 6 + 2);
  const titles = [
    { x0: 3, x1: 3 + tw[0], y0: oy - 17, y1: oy - 2 },
    { x0: W - 4 - tw[1], x1: W - 4, y0: oy - 17, y1: oy - 2 },
    { x0: ox + 5, x1: ox + 5 + tw[2], y0: 3, y1: 18 },
    { x0: ox + 5, x1: ox + 5 + tw[3], y0: W - 17, y1: W - 2 },
  ];
  const boxes = placeLabelsPlane({ tips, ox, oy, W, H: W, widths, h: LABEL_H, titles, sel });
  return { tips, titles, boxes, ox, oy };
}
const rectOf = (b) => ({ x0: b.cx - b.w / 2, x1: b.cx + b.w / 2, y0: b.cy - b.h / 2, y1: b.cy + b.h / 2 });
const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function checkHard(sc, W, { titles = true } = {}) {
  const rs = sc.boxes.map(rectOf);
  rs.forEach((r, i) => {
    assert.ok(r.x0 >= 2 - 1e-9 && r.y0 >= 2 - 1e-9 && r.x1 <= W - 2 + 1e-9 && r.y1 <= W - 2 + 1e-9, `label ${i} outside the frame`);
    for (let j = i + 1; j < rs.length; j++) assert.ok(!hit(r, rs[j]), `labels ${i}, ${j} overlap`);
    sc.tips.forEach((t, k) => assert.ok(Math.hypot(Math.max(r.x0 - t.x, 0, t.x - r.x1), Math.max(r.y0 - t.y, 0, t.y - r.y1)) >= 9.5 - 1e-9, `label ${i} on handle ${k}`));
    if (titles) sc.titles.forEach((t, k) => assert.ok(!hit(r, t), `label ${i} on title ${k}`));
  });
}
// Does the label box touch the parallelogram of the selected pair?
function touchesQuad(sc, r, sel) {
  const A = sc.tips[sel[0]], B = sc.tips[sel[1]];
  const q = [[sc.ox, sc.oy], [A.x, A.y], [A.x + B.x - sc.ox, A.y + B.y - sc.oy], [B.x, B.y]];
  const inside = (x, y) => { let p = 0, n = 0; for (let k = 0; k < 4; k++) { const [ax, ay] = q[k], [bx, by] = q[(k + 1) % 4]; const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax); if (c > 1e-9) p++; else if (c < -1e-9) n++; } return p === 0 || n === 0; };
  const seg = (x1, y1, x2, y2) => { let t0 = 0, t1 = 1; const dx = x2 - x1, dy = y2 - y1; for (const [p, qq] of [[-dx, x1 - r.x0], [dx, r.x1 - x1], [-dy, y1 - r.y0], [dy, r.y1 - y1]]) { if (p === 0) { if (qq < 0) return false; continue; } const t = qq / p; if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; } } return true; };
  for (let k = 0; k < 4; k++) if (seg(q[k][0], q[k][1], q[(k + 1) % 4][0], q[(k + 1) % 4][1])) return true;
  return inside((r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2);
}

test('placeLabelsPlane at the home angles: hard rules hold for every pair, T, and W, and same-gift slivers stay clear', () => {
  for (const W of [520, 340]) for (const T of [0.3, 1, 5]) for (const sel of pairs(6)) {
    const sc = scene(TOY, T, W, sel);
    checkHard(sc, W);
    if (sel[1] - sel[0] === 1 && sel[0] % 2 === 0) sc.boxes.forEach((b, i) => assert.ok(!touchesQuad(sc, rectOf(b), sel), `W ${W} T ${T} sel ${sel}: label ${i} covers the sliver`));
  }
});

test('placeLabelsPlane for random angles: no overlap between labels or with a handle, labels inside the frame', () => {
  let seed = 99;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let failed = 0, trials = 0;
  for (const W of [520, 340]) for (let k = 0; k < 150; k++) {
    const items = TOY.map((t) => ({ ...t, angle: 360 * rnd() }));
    const T = 0.3 * Math.pow(5 / 0.3, rnd());
    const i = Math.floor(rnd() * 6); let j = Math.floor(rnd() * 6); if (j === i) j = (i + 1) % 6;
    const sc = scene(items, T, W, [i, j]);
    trials++;
    try { checkHard(sc, W, { titles: false }); } catch (e) { failed++; console.log(`random case ${trials} W ${W}: ${e.message}`); }
  }
  console.log(`placeLabelsPlane random cases: ${trials - failed} of ${trials} satisfy the hard rules`);
  assert.equal(failed, 0);
});

test('placeLabelsPlane takes under 5 ms per call on average', () => {
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const cases = [];
  for (let k = 0; k < 1000; k++) cases.push({ items: TOY.map((t) => ({ ...t, angle: 360 * rnd() })), T: 0.3 * Math.pow(5 / 0.3, rnd()), sel: [Math.floor(rnd() * 5), 5] });
  const t0 = performance.now();
  for (const c of cases) scene(c.items, c.T, 520, c.sel);
  const ms = (performance.now() - t0) / cases.length;
  console.log(`placeLabelsPlane: ${ms.toFixed(3)} ms per call`);
  assert.ok(ms < 5);
});
