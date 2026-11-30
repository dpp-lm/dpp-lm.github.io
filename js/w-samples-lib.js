// Pure logic for the samples widget. Mirrors the demo (dpp-lm-demo/js/main.js): same-string rows of the
// Gram matrix are merged, the Sample mode draws from the K-DPP with column scales log(w), MAP runs the
// greedy on log kappa.
import { kdpp, greedyMAPLog, columnLogScale, quality, diversity, mulberry32 } from './vendor/dpp.js';

export const T_RANGE = { sample: { min: 0.43, max: 1.22, log: false }, map: { min: 1, max: 500, log: true } };
export const K_RANGE = { min: 3, max: 8 };

/** Float32 row-major bytes to a Float64Array. */
export function parseGram(buf, N) {
  const f = new Float32Array(buf);
  if (f.length !== N * N) throw new Error('Gram size mismatch');
  return Float64Array.from(f);
}

/** Identical strings get identical rows (copies the row of the first occurrence), as in the demo. */
export function mergeDuplicates(samples, G) {
  const N = samples.length, first = new Map();
  const c = samples.map((s, i) => (first.has(s.text) ? first.get(s.text) : (first.set(s.text, i), i)));
  if (c.every((x, i) => x === i)) return G;
  const H = new Float64Array(N * N);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) H[i * N + j] = G[c[i] * N + c[j]];
  return H;
}

export function makePool(pool, gramBuf) {
  const N = pool.samples.length;
  const G = mergeDuplicates(pool.samples, parseGram(gramBuf, N));
  const out = {
    N, G, texts: pool.samples.map((s) => s.text),
    logp: pool.samples.map((s) => s.logp), logq: pool.samples.map((s) => s.logq),
  };
  return out;
}

/** The k-th window of K consecutive draws, wrapping at N. */
export function windowIndices(counter, K, N) {
  const start = (((counter * K) % N) + N) % N;
  return Array.from({ length: K }, (_, i) => (start + i) % N);
}

/** Slider position in [0, 1] to T and back. */
export function tFromPos(mode, pos) {
  const r = T_RANGE[mode];
  return r.log ? r.min * Math.pow(r.max / r.min, pos) : r.min + pos * (r.max - r.min);
}
export function posFromT(mode, T) {
  const r = T_RANGE[mode];
  return r.log ? Math.log(T / r.min) / Math.log(r.max / r.min) : (T - r.min) / (r.max - r.min);
}

export function seedFor(promptIdx, K, counter) {
  return (promptIdx * 100003 + K * 1009 + counter * 7919 + 17) >>> 0;
}

/** K-DPP selection of the pool. Sample is deterministic in (pool, K, T, seed); MAP ignores the seed. */
export function select(pool, { mode, T, K, seed }) {
  const logScale = columnLogScale(mode, pool.logp, pool.logq, T);
  if (mode === 'map') return greedyMAPLog(pool.G, pool.N, logScale, K).set.slice();
  const set = kdpp(pool.G, pool.N, logScale, K).sample(mulberry32(seed));
  return set ? Array.from(set) : [];
}

/** Everything the panels show for one set of pool indices. */
export function describe(pool, set) {
  const K = set.length;
  const sim = Array.from({ length: K }, (_, a) => Array.from({ length: K }, (_, b) => pool.G[set[a] * pool.N + set[b]]));
  const same = set.map((i, a) => { for (let b = 0; b < a; b++) if (pool.texts[set[b]] === pool.texts[i]) return b; return -1; });
  const div = diversity(pool.G, pool.N, set);
  return {
    set, sim, same,
    diversity: div,
    quality: quality(pool.logp, set),
    hasDuplicate: same.some((x) => x >= 0) || div === -Infinity,
  };
}

export const fmt = (x, d = 2) => (x === -Infinity ? '−∞' : (x < 0 ? '−' : '') + Math.abs(x).toFixed(d));

export const HL_COUNT = 8;

/**
 * Splits `text` into {t, idea} pieces (idea is null for plain text) whose t concatenate to the text.
 * `spans` is a list of [phrase, ideaId]. Every case-sensitive occurrence of each phrase is marked.
 * Overlapping occurrences are resolved left to right, the longer phrase first.
 */
export function ideaSegments(text, spans) {
  const occ = [];
  for (const [phrase, idea] of spans || []) {
    if (!phrase) continue;
    for (let i = text.indexOf(phrase); i >= 0; i = text.indexOf(phrase, i + 1)) occ.push({ start: i, end: i + phrase.length, idea });
  }
  occ.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const out = []; let last = 0;
  for (const o of occ) {
    if (o.start < last) continue;
    if (o.start > last) out.push({ t: text.slice(last, o.start), idea: null });
    out.push({ t: text.slice(o.start, o.end), idea: o.idea }); last = o.end;
  }
  if (last < text.length || !out.length) out.push({ t: text.slice(last), idea: null });
  return out;
}

/**
 * One highlight index (1..HL_COUNT) per idea, shared by both lists. Ideas are ranked by the number of answers
 * (both lists together, a repeated answer counts each time) whose spans contain them, descending, ties by first
 * appearance (list A in order, then list B). The top HL_COUNT get 1..HL_COUNT. Further ideas are not in the map.
 * `spansOf(text)` returns the [phrase, ideaId] list of an answer.
 */
export function ideaColors(textsA, textsB, spansOf) {
  const stat = new Map();
  for (const t of [...textsA, ...textsB]) {
    for (const id of new Set((spansOf(t) || []).map((s) => s[1]))) {
      const e = stat.get(id) || stat.set(id, { id, n: 0, first: stat.size }).get(id);
      e.n++;
    }
  }
  const ranked = [...stat.values()].sort((a, b) => b.n - a.n || a.first - b.first).slice(0, HL_COUNT);
  return new Map(ranked.map((e, i) => [e.id, i + 1]));
}
