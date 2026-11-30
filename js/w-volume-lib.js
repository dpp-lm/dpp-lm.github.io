// Pure functions for the "volume" widget: K = 2 DPP over a small set of answers with unit embeddings in the plane.
// An item is { p, angle } with p its probability and angle (degrees) the direction of its unit embedding.

const RAD = Math.PI / 180;

export const quality = (p, T) => Math.pow(p, 1 / T);

/** Length of the quality-scaled embedding: sqrt(kappa) = p^(1/(2T)). */
export const length = (p, T) => Math.pow(p, 1 / (2 * T));

/** sin^2 of the angle between two items, computed from the cross product of their unit embeddings. */
export function sin2(a, b) {
  const cross = Math.cos(a.angle * RAD) * Math.sin(b.angle * RAD) - Math.sin(a.angle * RAD) * Math.cos(b.angle * RAD);
  const c2 = cross * cross;
  return c2 < 1e-12 ? 0 : c2; // opposite or equal directions: drop rounding noise (angle within about 1e-6 rad of 0 or 180 degrees)
}

/** det(L_S) for S = {a, b} = kappa(a) kappa(b) sin^2(angle). */
export function pairDet(a, b, T) {
  return quality(a.p, T) * quality(b.p, T) * sin2(a, b);
}

/** All index pairs i < j. */
export function pairs(n) {
  const out = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) out.push([i, j]);
  return out;
}

/** Normalizer Z: the sum of det(L_S) over all pairs. */
export function normalizer(items, T) {
  let z = 0;
  for (const [i, j] of pairs(items.length)) z += pairDet(items[i], items[j], T);
  return z;
}

/** 2-DPP probability of every pair, sorted by probability (ties by index). */
export function dppPairs(items, T) {
  const z = normalizer(items, T);
  const rows = pairs(items.length).map(([i, j]) => {
    const det = pairDet(items[i], items[j], T);
    return { i, j, det, prob: z > 0 ? det / z : 0 };
  });
  rows.sort((x, y) => y.prob - x.prob || x.i - y.i || x.j - y.j);
  return { rows, z };
}

/** Probability that two independent draws from p give the unordered pair {i, j}: 2 p_i p_j. */
export function indepPairs(items) {
  const rows = pairs(items.length).map(([i, j]) => ({ i, j, prob: 2 * items[i].p * items[j].p }));
  const same = items.reduce((s, it) => s + it.p * it.p, 0);
  return { rows, same };
}

export function topPair(items, T) {
  const { rows } = dppPairs(items, T);
  return rows[0];
}

/** Angle between two directions in degrees, folded into [0, 180]: min(d, 360 - d) with d = |a - b| mod 360. */
export function foldAngle(a, b) {
  const d = (((Math.abs(a - b) % 360) + 360) % 360);
  return Math.min(d, 360 - d);
}

/**
 * The pair with the largest diversity term, sin^2 of the angle between the arrows. Past 90 degrees the area shrinks
 * again, so the pair that is farthest apart on screen is not the one with the largest diversity term. Pairs whose
 * sin^2 differ by less than 1e-9 are tied and go to the lower index pair (lower i, then lower j), so floating point
 * does not decide between pairs at the same angle. Returns { i, j, angle } with the folded angle in degrees.
 */
export function mostDiversePair(items) {
  let best = null, bestS = -1;
  for (const [i, j] of pairs(items.length)) {
    const v = sin2(items[i], items[j]);
    if (v > bestS + 1e-9) { bestS = v; best = { i, j, angle: foldAngle(items[i].angle, items[j].angle) }; }
  }
  return best;
}

// ---- label placement in the full plane (pure; pixel coordinates with y pointing down)

const HANDLE_R = 6.5;
const HARD = 1e4;
const DIRS = 12; // candidate directions every 30 degrees
const GAPS = [6, 18, 34, 56, 80]; // 34 and up are fallbacks when the two near rings are blocked (leader lines are drawn)
const STAY = 8; // cost bonus for keeping the previous slot

const rectsOverlap = (a, b, pad = 0) => a.x0 < b.x1 + pad && b.x0 < a.x1 + pad && a.y0 < b.y1 + pad && b.y0 < a.y1 + pad;
const overlapArea = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
const rectPointDist = (r, x, y) => Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.y0 - y, 0, y - r.y1));
function segHitsRect(r, x1, y1, x2, y2) { // Liang-Barsky
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  for (const [p, q] of [[-dx, x1 - r.x0], [dx, r.x1 - x1], [-dy, y1 - r.y0], [dy, r.y1 - y1]]) {
    if (p === 0) { if (q < 0) return false; continue; }
    const t = q / p;
    if (p < 0) { if (t > t1) return false; if (t > t0) t0 = t; } else { if (t < t0) return false; if (t < t1) t1 = t; }
  }
  return true;
}
function inQuad(q, x, y) { // q: four vertices in order (either orientation)
  let pos = 0, neg = 0;
  for (let k = 0; k < 4; k++) {
    const [ax, ay] = q[k], [bx, by] = q[(k + 1) % 4];
    const c = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    if (c > 1e-9) pos++; else if (c < -1e-9) neg++;
  }
  return pos === 0 || neg === 0;
}

/**
 * Place one label per answer in a W x H frame. tips[i] = { x, y } in px, (ox, oy) the origin, widths[i] the text
 * width, h the label height, titles a list of axis-title boxes { x0, y0, x1, y1 }, sel the selected pair, and prev
 * the boxes returned by the previous call (or null).
 * Candidates for each label are 12 directions (every 30 degrees) at three gaps from the handle. Hard rules, as large
 * costs so that the least-overlap candidate wins when none is feasible: inside the frame (2 px), no overlap with
 * another label, a handle (radius 6.5 + 3), or an axis title. Soft rules, in decreasing weight: covering the selected
 * parallelogram (heaviest when the pair is within 20 degrees, a thin sliver), crossing an arrow shaft, crossing an
 * axis line, then the distance from the tip and the preference for the outward direction (or, for a tip within 30 px
 * of another tip, the perpendicular side facing away from it). A label keeps its previous slot while it is feasible.
 * Returns boxes { i, w, h, cx, cy, key } (centers), never throws.
 */
export function placeLabelsPlane({ tips, ox, oy, W, H, widths, h = 17, titles = [], sel = [0, 1], prev = null }) {
  const n = tips.length;
  const [sa, sb] = sel;
  const quad = [[ox, oy], [tips[sa].x, tips[sa].y], [tips[sa].x + tips[sb].x - ox, tips[sa].y + tips[sb].y - oy], [tips[sb].x, tips[sb].y]];
  const dA = Math.atan2(oy - tips[sa].y, tips[sa].x - ox), dB = Math.atan2(oy - tips[sb].y, tips[sb].x - ox);
  let between = Math.abs(dA - dB) % (2 * Math.PI);
  between = Math.min(between, 2 * Math.PI - between);
  const wSliver = between < (20 * Math.PI) / 180 ? 900 : 150;
  const frame = { x0: 2, y0: 2, x1: W - 2, y1: H - 2 };

  // Candidate boxes and their unary costs (everything except label-label overlap).
  const cands = [], unary = [];
  for (let i = 0; i < n; i++) {
    const t = tips[i], w = widths[i] + 6, hw = w / 2, hh = h / 2;
    const len = Math.hypot(t.x - ox, t.y - oy) || 1;
    const out = [(t.x - ox) / len, (t.y - oy) / len];
    let pref = out, wPref = 5;
    let near = Infinity, nj = -1;
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const d = Math.hypot(tips[j].x - t.x, tips[j].y - t.y);
      if (d < 30 && d < near) { near = d; nj = j; }
    }
    if (nj >= 0) {
      const n1 = [-out[1], out[0]], n2 = [out[1], -out[0]];
      const dot = n1[0] * (tips[nj].x - t.x) + n1[1] * (tips[nj].y - t.y);
      pref = dot < -1e-9 || (Math.abs(dot) <= 1e-9 && i < nj) ? n1 : n2;
      wPref = 14;
    }
    const ci = [], ui = [];
    for (let g = 0; g < GAPS.length; g++) {
      for (let k = 0; k < DIRS; k++) {
        const th = (k * 2 * Math.PI) / DIRS, ux = Math.cos(th), uy = Math.sin(th);
        const support = Math.min(hw / Math.max(Math.abs(ux), 1e-9), hh / Math.max(Math.abs(uy), 1e-9));
        const d = HANDLE_R + GAPS[g] + support;
        const cx = t.x + ux * d, cy = t.y + uy * d;
        const r = { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh, cx, cy, w, h, key: g * DIRS + k };
        let c = 0;
        // hard rules
        const over = Math.max(0, frame.x0 - r.x0, r.x1 - frame.x1, frame.y0 - r.y0, r.y1 - frame.y1);
        if (over > 0) c += HARD + 100 * over;
        for (const tt of titles) if (rectsOverlap(r, tt, 0)) c += HARD + overlapArea(r, tt) + 50;
        for (let j = 0; j < n; j++) {
          const dd = rectPointDist(r, tips[j].x, tips[j].y);
          if (dd < HANDLE_R + 3) c += HARD + 500 * (HANDLE_R + 3 - dd);
        }
        // soft rules
        if (segHitsRect(r, quad[0][0], quad[0][1], quad[1][0], quad[1][1]) || segHitsRect(r, quad[1][0], quad[1][1], quad[2][0], quad[2][1])
          || segHitsRect(r, quad[2][0], quad[2][1], quad[3][0], quad[3][1]) || segHitsRect(r, quad[3][0], quad[3][1], quad[0][0], quad[0][1])) {
          let inside = 0, tot = 0;
          for (let a = 0; a < 6; a++) for (let b = 0; b < 3; b++) { tot++; if (inQuad(quad, r.x0 + ((a + 0.5) * w) / 6, r.y0 + ((b + 0.5) * h) / 3)) inside++; }
          c += wSliver * (0.4 + (0.6 * inside) / tot);
        } else if (inQuad(quad, cx, cy)) c += wSliver;
        for (let j = 0; j < n; j++) if (segHitsRect(r, ox, oy, tips[j].x, tips[j].y)) c += 50;
        if (r.y0 < oy && r.y1 > oy) c += 18;
        if (r.x0 < ox && r.x1 > ox) c += 18;
        c += 0.35 * (d - support) + wPref * (1 - (ux * pref[0] + uy * pref[1]));
        if (prev && prev[i] && prev[i].key === r.key) c -= STAY;
        ci.push(r); ui.push(c);
      }
    }
    cands.push(ci); unary.push(ui);
  }

  const pairCost = (a, b) => (rectsOverlap(a, b, 0) ? HARD + overlapArea(a, b) + 50 : 0);
  const total = (pick) => {
    let c = 0;
    for (let i = 0; i < n; i++) {
      c += unary[i][pick[i]];
      for (let j = i + 1; j < n; j++) c += pairCost(cands[i][pick[i]], cands[j][pick[j]]);
    }
    return c;
  };
  const descend = (pick) => {
    for (let sweep = 0; sweep < 8; sweep++) {
      let moved = false;
      for (let i = 0; i < n; i++) {
        let best = pick[i], bc = Infinity;
        for (let c = 0; c < cands[i].length; c++) {
          let v = unary[i][c];
          for (let j = 0; j < n; j++) if (j !== i) v += pairCost(cands[i][c], cands[j][pick[j]]);
          if (v < bc - 1e-9) { bc = v; best = c; }
        }
        if (best !== pick[i]) { pick[i] = best; moved = true; }
      }
      if (!moved) break;
    }
  };
  const argmin = (a) => a.reduce((m, v, k) => (v < a[m] ? k : m), 0);
  let pick = unary.map(argmin);
  descend(pick);
  let bestPick = pick, bestCost = total(pick);
  // Pair moves for labels still in conflict, then seeded restarts, until no hard rule is broken.
  const conflicts = (pk) => {
    const bad = new Set();
    for (let i = 0; i < n; i++) {
      if (unary[i][pk[i]] >= HARD) bad.add(i);
      for (let j = i + 1; j < n; j++) if (pairCost(cands[i][pk[i]], cands[j][pk[j]]) > 0) { bad.add(i); bad.add(j); }
    }
    return [...bad];
  };
  let bad = conflicts(bestPick);
  if (bad.length) {
    for (const i of bad) for (const j of bad) {
      if (j <= i) continue;
      const base = bestPick.slice();
      for (let a = 0; a < cands[i].length; a++) for (let b = 0; b < cands[j].length; b++) {
        const pk = base.slice(); pk[i] = a; pk[j] = b;
        const c = total(pk);
        if (c < bestCost - 1e-9) { descend(pk); const c2 = total(pk); if (c2 < bestCost - 1e-9) { bestCost = c2; bestPick = pk.slice(); } }
      }
    }
    bad = conflicts(bestPick);
  }
  let seed = 12345;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let r = 0; r < 60 && bad.length; r++) {
    const pk = unary.map((u) => { const order = u.map((_, k) => k).sort((x, y) => u[x] - u[y]); return order[Math.floor(rnd() * rnd() * 10)]; });
    descend(pk);
    const c = total(pk);
    if (c < bestCost - 1e-9) { bestCost = c; bestPick = pk; bad = conflicts(bestPick); }
  }
  return bestPick.map((c, i) => { const r = cands[i][c]; return { i, w: r.w, h: r.h, cx: r.cx, cy: r.cy, key: r.key }; });
}
